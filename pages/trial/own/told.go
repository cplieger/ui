package own

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"time"

	"github.com/cplieger/bolttable/v2"
	"github.com/cplieger/go/api"
	"github.com/cplieger/go/core/sealed"
	"github.com/cplieger/go/parts/messages"
)

// kinds are the messages of the trial app.
var kinds = []messages.Kind{
	{Name: "found", About: "Subtitles were found.", Level: messages.Ordinary, Needs: "titles.read"},
	{Name: "nothing_found", About: "A search found nothing.", Level: messages.Ordinary, Needs: "titles.read", Off: true},
	{Name: "damaged", About: "A subtitle file is damaged.", Level: messages.Important, Needs: "titles.read"},
	{Name: "source_down", About: "A source does not answer.", Level: messages.Urgent, Needs: "titles.read"},
	{Name: "signed_in", About: "Somebody signed in as you.", Level: messages.Important, Always: true},
}

type raise struct {
	Body struct {
		Kind    string `json:"kind"`
		Title   int    `json:"title"`
		Subject string `json:"subject"`
	}
}

// tells opens the messages in a store of their own in dir. This trial never
// sends anything out: whoever asks for a way there is refused.
func (a *App) tells(ctx context.Context, dir string) ([]api.Call, error) {
	s := bolttable.Must(bolttable.NewSchema("uitrial-told"))
	kept, err := messages.Define(s, "uitrial.messages")
	if err != nil {
		return nil, err
	}
	db, err := bolttable.Open(ctx, filepath.Join(dir, "told.db"), s, bolttable.Options{Name: "told"})
	if err != nil {
		return nil, err
	}
	a.store = db
	told, calls, err := messages.New(ctx, kept, messages.Config{
		DB: db, Kinds: kinds, Changes: a.changes, Log: slog.Default(),
		Holders:  func(context.Context, string) ([]int64, error) { return []int64{1}, nil },
		PersonOf: func(context.Context) int64 { return 1 }, SessionOf: func(context.Context) int64 { return 1 },
		App: "Trial library", Site: "https://trial.example.org", Contact: "https://example.org/trial", Sealer: sealed.NewEphemeral(),
		Proxy: func(*http.Request) (*url.URL, error) { return nil, errors.New("this trial sends nothing out") },
	})
	if err != nil {
		return nil, err
	}
	a.told = told
	go func() { _ = told.Run(ctx) }()
	return append(calls, api.Call{
		Name: "trial.raise", Method: "POST", Path: "/api/trial/messages", Needs: "titles.read", Codes: []api.Code{NoTitle},
		About: "Raises a message, for the trial.",
		Handle: api.Do(func(ctx context.Context, in raise) (api.None, error) {
			a.mu.Lock()
			defer a.mu.Unlock()
			t, err := a.one(in.Body.Title)
			if err != nil {
				return api.None{}, err
			}
			return api.None{}, a.say(ctx, in.Body.Kind, in.Body.Subject, t, 3)
		}),
	}), nil
}

func (a *App) say(ctx context.Context, kind, subject string, t *Title, n int) error {
	if a.told == nil {
		return nil
	}
	m := messages.Message{Kind: kind, Subject: subject, To: "/titles/" + strconv.Itoa(t.ID) + "/about", Values: map[string]any{"name": t.Name, "count": n}}
	if kind == "signed_in" {
		m.Person, m.To = 1, "/account"
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return a.store.Update(ctx, func(tx *bolttable.Tx) error { return a.told.Raise(tx, m) })
}
