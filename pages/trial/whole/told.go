package whole

import (
	"context"
	"log/slog"

	"github.com/cplieger/bolttable/v2"
	"github.com/cplieger/go/api"
	"github.com/cplieger/go/api/serve"
	"github.com/cplieger/go/parts/messages"
	"github.com/cplieger/go/parts/problems"
	"github.com/cplieger/go/process/problem"
)

// What can be wrong with this app, and what it tells people. A problem is
// told as a message, too.
var (
	wrong = []problem.ProblemKind{
		{Code: "site_refuses", About: "A site refuses the key. Nothing more is asked of it until the key changes.", Grave: true},
		{Code: serve.CallersUnseen, About: serve.CallersUnseenAbout},
	}
	tells = append([]messages.Kind{
		{Name: "found", About: "Subtitles were found.", Level: messages.Ordinary, Needs: "titles.read"},
		{Name: "gap", About: "Subtitles are missing.", Level: messages.Important, Needs: "titles.read"},
	}, messages.OfProblems(problems.Read.Name, wrong...)...)
	said = bolttable.Must(messages.Define(schema, "trial.messages"))
	ways = bolttable.Must(messages.DefineWays(allSettings, "settings.read", "settings.edit", tells))
)

type tell struct {
	Body struct {
		Kind string `json:"kind"`
		Name string `json:"name"`
		// What it was about has ended.
		Over bool `json:"over"`
	}
}

// tellCall raises a message or takes it back, for the scenes.
func tellCall(db *bolttable.DB, told *messages.Messages) api.Call {
	return api.Call{
		Name: "trial.tell", Method: "POST", Path: "/api/trial/tell", Needs: "titles.edit", About: "Raises a message or takes it back, for a try.",
		Handle: api.Do(func(ctx context.Context, in tell) (api.None, error) {
			return api.None{}, db.Update(ctx, func(tx *bolttable.Tx) error {
				if in.Body.Over {
					return told.Settle(tx, in.Body.Kind, in.Body.Name)
				}
				return told.Raise(tx, messages.Message{Kind: in.Body.Kind, Subject: in.Body.Name, To: "/titles/1", Values: map[string]any{"name": in.Body.Name}})
			})
		}),
	}
}

func openMessages(ctx context.Context, db *bolttable.DB, c *messages.Config) (*messages.Messages, []api.Call, error) {
	c.DB, c.Kinds, c.Ways, c.App, c.Log = db, tells, ways, "Trial", slog.Default()
	told, calls, err := messages.New(ctx, said, *c)
	if err != nil {
		return nil, nil, err
	}
	return told, append(calls, tellCall(db, told)), nil
}
