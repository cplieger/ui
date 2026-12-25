// Package trial is the small trial app of SPEC.md.
package whole

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/cplieger/bolttable/v2"
	"github.com/cplieger/go/api"
)

// Language is a subtitle language.
type Language string

// Values lists the languages.
func (Language) Values() []string { return []string{"en", "fr", "de"} }

// SortBy orders a list of titles.
type SortBy string

// Values lists the orders.
func (SortBy) Values() []string { return []string{"name", "season"} }

// Title is one film or episode.
type Title struct {
	ID int `json:"id"`
	TitleEdit
	Revision int `json:"revision"` // Goes up with every save.
}

// Tag changes with every save.
func (t Title) Tag() string { return strconv.Itoa(t.Revision) }

// TitleEdit is what a person can change on a title.
type TitleEdit struct {
	// Name as shown in lists.
	Name     string   `json:"name" min:"1" max:"200"`
	Season   int      `json:"season"`
	Language Language `json:"language"`
	// Note is free text, left out when there is none.
	Note *string  `json:"note,omitempty" max:"500"`
	Tags []string `json:"tags" max:"10"`
}

// Job is a search that was started.
type Job struct {
	ID    string `json:"id"`
	State string `json:"state"`
	Title int    `json:"title"`
}

// JobStart says what to search.
type JobStart struct {
	Title int `json:"title"`
}

// SignIn stands for the sign-in library's call.
type SignIn struct {
	Name     string `json:"name" max:"20"`
	Password string `json:"password" max:"200"`
}

// Me is the caller.
type Me struct {
	Name        string   `json:"name"`
	Permissions []string `json:"permissions"`
	Agent       string   `json:"agent,omitempty"`
}

// News is what a waiting caller gets; count is 0 when nothing came.
type News struct {
	Count int `json:"count"`
}

// Health says that the server answers.
type Health struct {
	OK bool `json:"ok"`
}

type (
	titleRef struct {
		ID int `path:"id" min:"1"`
	}
	titleList struct {
		api.Page
		Sort     SortBy     `query:"sort,optional"`             // By number when left out.
		Language []Language `query:"language,optional" max:"3"` // Only these languages.
	}
	titleSave struct {
		ID   int `path:"id" min:"1"`
		Read api.IfMatch
		Body TitleEdit
	}
	jobStart struct {
		Body JobStart
	}
	signIn struct {
		Body SignIn
	}
	waitFor struct{}
	none    struct{}
)

// NoTitle is the app's own refusal.
var NoTitle = api.Code{Name: "no_such_title", Status: 404, About: "No title has this number."}

// App holds everything in memory.
type App struct {
	mu      sync.Mutex
	db      *bolttable.DB // the titles
	jobs    []Job
	news    chan struct{}
	Session map[string]*api.Who // by session cookie
	Keys    map[string]*api.Who // by key
	posters map[int][]byte

	// How the calls of kinds.go go wrong, for the tests.
	ExportHangs, ShelfLocked bool
	NotesBreakAt             int
	OrderTakes               time.Duration
	orders                   int

	Changes       *api.Changes
	Titles, Staff *api.Kind // Staff only for who manages people
}

// Has reports that there is a title of this number.
func (a *App) Has(id int) bool {
	found := false
	err := a.db.View(context.Background(), func(r *bolttable.ReadTx) (err error) {
		_, found, err = titles.Get(r, uint64(id))
		return err
	})
	return err == nil && found
}

// NewApp is the app without its store.
func NewApp() *App {
	a := &App{posters: map[int][]byte{}, news: make(chan struct{}), Changes: api.NewChanges("v0.9")}
	a.Titles, a.Staff = a.Changes.Kind("titles", readTitles), a.Changes.Kind("staff", managePeople)
	return a
}

const (
	readTitles   = "titles.read"
	editTitles   = "titles.edit"
	startJobs    = "jobs.start"
	managePeople = "people.manage"
)

// Permissions is the app's list.
var Permissions = []api.Permission{
	{Name: readTitles, About: "See titles."},
	{Name: editTitles, About: "Change titles."},
	{Name: startJobs, About: "Start a search."},
	{Name: managePeople, About: "Add, change and remove people.", Grave: true, Fresh: true},
}

// Calls is the whole API.
func (a *App) Calls() []api.Call {
	return append([]api.Call{
		{Name: "titles.list", Method: http.MethodGet, Path: "/api/titles", Needs: readTitles, About: "Lists titles.", Shows: []string{"titles"}, Handle: api.Do(a.list)},
		{Name: "titles.get", Method: http.MethodGet, Path: "/api/titles/{id}", Needs: readTitles, About: "Reads one title.", Codes: []api.Code{NoTitle}, Handle: api.Do(a.get)},
		{Name: "titles.save", Method: http.MethodPut, Path: "/api/titles/{id}", Needs: editTitles, About: "Saves a title.", Codes: []api.Code{NoTitle}, Handle: api.Do(a.save)},
		{Name: "jobs.start", Method: http.MethodPost, Path: "/api/jobs", Needs: startJobs, About: "Starts a search for one title.", Status: 202, Handle: api.Do(a.start)},
		{Name: "news.wait", Method: http.MethodGet, Path: "/api/wait", Needs: readTitles, About: "Waits for news. A count of 0 says that none came.", Hold: 2 * time.Second, Handle: api.Do(a.wait)},
		{Name: "me.get", Method: http.MethodGet, Path: "/api/me", Needs: api.SignedIn, About: "Says who you are and what you may do.", Handle: api.Do(a.me)},
		{Name: "session.start", Method: http.MethodPost, Path: "/api/sign-in", Needs: api.Public, About: "Signs in.", Handle: api.Do(a.signIn)},
		{Name: "health.get", Method: http.MethodGet, Path: "/api/health", Needs: api.Public, About: "Says that the server answers.", Handle: api.Do(a.health)},
	}, a.kinds()...)
}

// Config is the API of a.
func (a *App) Config() api.Config {
	return api.Config{Title: "Trial", Version: "1.3", Permissions: Permissions, Calls: a.Calls(), Changes: a.Changes, Guard: a.guard, HoldsPerCaller: 2, Translate: []func(error) *api.Error{translate}}
}

// guard stands for the sign-in library.
func (a *App) guard(r *http.Request, need string) (*api.Who, error) {
	who := a.Keys[strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")]
	if c, err := r.Cookie("session"); err == nil && r.Header.Get("Authorization") == "" {
		who = a.Session[c.Value]
	}
	switch {
	case who == nil:
		return nil, api.Refuse(api.SignInNeeded, "")
	case need != api.SignedIn && !slices.Contains(who.Holds, need):
		e := api.Refuse(api.PermissionNeeded, "")
		e.Detail = map[string]any{"permission": need}
		return nil, e
	}
	if who.Context == nil { // this pretended sign-in never ends
		lasting := *who
		lasting.Context = context.Background()
		who = &lasting
	}
	return who, nil
}

func (a *App) list(ctx context.Context, in titleList) (api.List[Title], error) {
	position, err := hex.DecodeString(in.Position)
	if err != nil {
		return api.List[Title]{}, api.Refuse(api.InvalidNext, "")
	}
	items, total, next, err := page(ctx, a.db, in.Sort, in.Language, position, in.Limit)
	out := api.List[Title]{Items: items, Total: &total}
	if next != nil {
		n := hex.EncodeToString(next)
		out.Next = &n
	}
	return out, err
}

func (a *App) get(ctx context.Context, in titleRef) (t Title, err error) {
	switch in.ID {
	case 666:
		panic("secret of the panic")
	case 667:
		return Title{}, errors.New("secret of the store")
	}
	found := false
	err = a.db.View(ctx, func(r *bolttable.ReadTx) error {
		v, ok, err := titles.Get(r, uint64(in.ID))
		t, found = v.title(uint64(in.ID)), ok
		return err
	})
	if err == nil && !found {
		return Title{}, api.Refuse(NoTitle, "")
	}
	return t, err
}

func (a *App) save(ctx context.Context, in titleSave) (Title, error) {
	t, found, err := change(ctx, a.db, uint64(in.ID), string(in.Read), in.Body)
	switch {
	case errors.Is(err, errStale):
		return Title{}, api.Refuse(api.Changed, "")
	case err == nil && !found:
		return Title{}, api.Refuse(NoTitle, "")
	}
	return t, err
}

func (a *App) start(_ context.Context, in jobStart) (Job, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, j := range a.jobs {
		if j.Title == in.Body.Title {
			return j, nil // the same order again is the job that runs
		}
	}
	j := Job{ID: rand.Text(), State: "running", Title: in.Body.Title}
	a.jobs = append(a.jobs, j)
	return j, nil
}

func (a *App) wait(ctx context.Context, _ waitFor) (News, error) {
	select {
	case <-a.news:
		return News{1}, nil
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return News{}, nil
		}
		return News{}, ctx.Err()
	}
}

// asAgent is the part of a call that says which agent speaks.
type asAgent struct {
	Agent string `header:"Agent,optional" max:"40"` // Which agent speaks, when several share a key.
}

// NoSuchAgent refuses an agent nobody registered.
var NoSuchAgent = api.Code{Name: "no_such_agent", Status: 409, About: "No agent has this name."}

// Check knows one agent.
func (a asAgent) Check(context.Context) error {
	if a.Agent != "" && a.Agent != "ann" {
		return api.Refuse(NoSuchAgent, "")
	}
	return nil
}

// Codes are the refusals of Check.
func (asAgent) Codes() []api.Code { return []api.Code{NoSuchAgent} }

func (*App) me(ctx context.Context, in struct{ asAgent }) (Me, error) {
	w := api.Caller(ctx)
	return Me{w.Name, w.Holds, in.Agent}, nil
}

func (*App) signIn(_ context.Context, in signIn) (api.None, error) {
	if in.Body.Name == "boom" {
		panic("no sign-in for " + in.Body.Password)
	}
	return api.None{}, nil
}

func (*App) health(context.Context, none) (Health, error) { return Health{true}, nil }
