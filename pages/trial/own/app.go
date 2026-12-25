// Package main is ui's trial server: an invented subtitle library with the
// calls a page needs.
package own

import (
	"cmp"
	"context"
	"fmt"
	"log"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/cplieger/access/door"
	"github.com/cplieger/bolttable/v2"
	"github.com/cplieger/go/api"
	"github.com/cplieger/go/parts/messages"
)

// Kind says what a title is.
type Kind string

// Values lists the kinds.
func (Kind) Values() []string { return []string{"series", "film"} }

// State says how far the subtitles of a title are.
type State string

// Values lists the states.
func (State) Values() []string { return []string{"complete", "gaps", "searching", "paused"} }

// Language is a subtitle language.
type Language string

// Values lists the languages.
func (Language) Values() []string { return []string{"en", "fr", "de", "es", "ja"} }

// Order says when a title is searched.
type Order string

// Values lists the orders.
func (Order) Values() []string { return []string{"first", "normal", "last"} }

// Outcome says how a search ended.
type Outcome string

// Values lists the results.
func (Outcome) Values() []string { return []string{"running", "found", "nothing", "failed"} }

// Search is one search for the subtitles of a title.
type Search struct {
	ID      int       `json:"id"`
	Title   int       `json:"title"`
	Name    string    `json:"name"` // The title's name.
	By      string    `json:"by"`   // Who asked for it.
	Found   int       `json:"found"`
	Result  Outcome   `json:"result"`
	Started time.Time `json:"started"`
}

// SortBy orders a list of titles.
type SortBy string

// Values lists the orders.
func (SortBy) Values() []string { return []string{"name", "gaps", "year"} }

// Tag is a word titles are found by.
type Tag struct {
	Name   string `json:"name"`
	Titles int    `json:"titles"`
}

var tagWords = []string{"seasonal", "for the train", "rewatch", "with Bob", "short", "silent", "black and white", "winter", "waiting for a dub", "documentary"}

func (a *App) tags(_ context.Context, in api.Page) (api.List[Tag], error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	n := map[string]int{}
	for _, t := range a.titles {
		for _, x := range t.Tags {
			n[x]++
		}
	}
	all := []Tag{}
	for name, k := range n {
		all = append(all, Tag{name, k})
	}
	slices.SortFunc(all, func(x, y Tag) int { return cmp.Or(y.Titles-x.Titles, cmp.Compare(x.Name, y.Name)) })
	return api.List[Tag]{Items: all[:min(in.Limit, len(all))]}, nil
}

// TitleEdit is what a person can change on a title.
type TitleEdit struct {
	// The name as shown in lists.
	Name string `json:"name" min:"1" max:"200"`
	// The languages it should have.
	Languages []Language `json:"languages" min:"1" max:"5"`
	Order     Order      `json:"order"`
	// Hours to wait after a new episode before the first search.
	Delay int `json:"delay" min:"0" max:"72"`
	// Nothing is searched while it is paused.
	Paused bool `json:"paused"`
	// Words to find it by.
	Tags []string `json:"tags" max:"8"`
	// Free text, null when there is none.
	Note *string `json:"note,omitempty" max:"500"`
}

// Title is one series or film.
type Title struct {
	ID int `json:"id"`
	TitleEdit
	Kind  Kind      `json:"kind"`
	Year  int       `json:"year"`
	Have  int       `json:"have"` // Subtitles that are there.
	Want  int       `json:"want"` // Subtitles it should have.
	State State     `json:"state"`
	Seen  time.Time `json:"seen"` // When it was last searched.
	// Goes up with every save.
	Revision int `json:"revision"`
}

// Tag changes with every save of a person, not with a search.
func (t Title) Tag() string { return strconv.Itoa(t.Revision) }

type (
	titleRef struct {
		ID int `path:"id" min:"1"`
	}
	titleList struct {
		api.Page
		Search string  `query:"search,optional" max:"100"`
		Sort   SortBy  `query:"sort,optional"`
		State  []State `query:"state,optional" max:"4"`
		Kind   []Kind  `query:"kind,optional" max:"2"`
	}
	searchList struct {
		api.Page
		Search string    `query:"search,optional" max:"100"`
		Result []Outcome `query:"result,optional" max:"4"`
	}
	titleSave struct {
		ID   int `path:"id" min:"1"`
		Read api.IfMatch
		Body TitleEdit
	}
	none struct{}
)

// Wiped says how much a wipe took.
type Wiped struct {
	Searches int `json:"searches"`
}

// NoTitle is the app's own refusal.
var NoTitle = api.Code{Name: "no_such_title", Status: 404, About: "No title has this number."}

// App holds everything in memory.
type App struct {
	mu     sync.Mutex
	titles map[int]*Title
	ran    []*Search // the newest last
	asOf   time.Time
	away   []string // sources that could not be read
	slow   time.Duration
	holds  []string

	told  *messages.Messages
	store *bolttable.DB

	changes       *api.Changes
	kind, kindRan *api.Kind
	kindPulls     *api.Kind
	pulls         map[int]*Pull
	kindFiles     *api.Kind
	files         map[int]*CaptionFile
}

var (
	early  = []string{"A Field of Salt", "A Year in Lisbon", "Above the Harbour", "Acrobats", "After the Rain", "Albatross", "All the Small Rivers", "Almanac", "Amber Road", "Another Winter", "Apricot Season", "Archive of Birds", "Ash and Clover", "At the Edge of the Map", "Atlas for Two", "Aurora Line"}
	first  = []string{"Silent", "Northern", "Paper", "Glass", "Winter", "Hidden", "Golden", "Broken", "Quiet", "Distant", "Electric", "Hollow", "Scarlet", "Second", "Borrowed", "Endless"}
	second = []string{"Harbour", "Garden", "Orchard", "Signal", "Letters", "River", "Station", "Kingdom", "Summer", "Mountain", "Library", "Voyage", "Lantern", "Theatre", "Market", "Island"}
	third  = []string{"", "", "", " of Salt", " at Dawn", " in Lisbon", " and the Sea", " Road", " Club", " Part Two"}
	odd    = []string{
		"葬送のフリーレン", "قطار منتصف الليل", "Les Misérables: L’Intégrale",
		"Quoted <img src=x onerror=alert(1)>", "The Extraordinarily Long and Winding Story of the Lighthouse Keeper Who Never Once Looked at the Sea",
		"Ärzte ohne Schlaf", "\u202egnp.exe", "O'Brien & Sons",
	}
)

// NewApp fills the app with n invented titles.
func NewApp(n int) *App {
	a := &App{titles: map[int]*Title{}, asOf: time.Now(), holds: []string{"titles.read", "titles.edit", "titles.search"}}
	a.changes = api.NewChanges(Version)
	a.kind, a.kindRan = a.changes.Kind("titles", "titles.read"), a.changes.Kind("searches", "titles.read")
	a.kindPulls, a.pulls = a.changes.Kind("pulls", "titles.read"), newPulls(a.asOf)
	a.kindFiles, a.files = a.changes.Kind("files", "titles.read"), map[int]*CaptionFile{
		1: {ID: 1, Name: "Acrobats.en.srt", Language: "en", Video: "/api/files/1/video", Captions: "/api/files/1/captions", Version: 1},
		2: {ID: 2, Name: "Albatross.fr.srt", Language: "fr", Version: 1},
	}
	for i := 1; i <= n; i++ {
		x := i * 7919
		name := first[x%len(first)] + " " + second[(x/16)%len(second)] + third[(x/256)%len(third)]
		if i <= len(odd) {
			name = odd[i-1]
		} else if i <= len(odd)+len(early) {
			name = early[i-len(odd)-1]
		} else if i > 2560 {
			name += " " + strconv.Itoa(i/2560+1)
		}
		t := &Title{ID: i, Revision: 1, Kind: "film", Year: 1960 + x%67, Want: 1, Seen: a.asOf.Add(-time.Duration(x*37%9000) * time.Minute)}
		t.TitleEdit = TitleEdit{Name: name, Languages: []Language{"en", "fr"}, Order: "normal", Delay: x % 24, Tags: []string{}}
		if x%5 == 0 {
			t.Tags = []string{tagWords[x%len(tagWords)], tagWords[(x+3)%len(tagWords)]}
		}
		if x%3 != 0 {
			t.Kind, t.Want = "series", 6+x%30
		}
		t.Want *= len(t.Languages)
		t.Have = t.Want
		if x%5 < 2 {
			t.Have = t.Want * (x % 9) / 9
		}
		t.Paused = x%41 == 0
		t.settle()
		a.titles[i] = t
	}
	for i := 1; i <= min(n, 640); i++ {
		t := a.titles[1+(i*389)%n]
		s := &Search{ID: i, Title: t.ID, Name: t.Name, By: "the schedule", Result: "nothing", Started: a.asOf.Add(-time.Duration(640-i) * 17 * time.Minute)}
		switch {
		case i%23 == 0:
			s.Result = "failed"
		case i%3 == 0:
			s.Result, s.Found = "found", 1+i%7
		}
		if i%6 == 0 {
			s.By = "Ann"
		}
		a.ran = append(a.ran, s)
	}
	return a
}

func (t *Title) settle() {
	switch {
	case t.Paused:
		t.State = "paused"
	case t.Have < t.Want:
		t.State = "gaps"
	default:
		t.State = "complete"
	}
}

// Permissions is the app's list.
var Permissions = []api.Permission{
	{Name: "titles.read", About: "See titles."},
	{Name: "titles.edit", About: "Change titles."},
	{Name: "titles.search", About: "Search subtitles for a title."},
}

// The list without the real sign-in also names what one calls grave.
func init() {
	pretended = append(slices.Clone(Permissions), api.Permission{Name: "titles.wipe", About: "Forget every search."})
}

var pretended []api.Permission

// Calls is the whole API.
func (a *App) Calls() []api.Call {
	one := []api.Code{NoTitle}
	return []api.Call{
		{Name: "titles.list", Method: "GET", Path: "/api/titles", Needs: "titles.read", Shows: []string{"titles"}, About: "Lists titles.", Handle: api.Do(a.list)},
		{Name: "titles.get", Method: "GET", Path: "/api/titles/{id}", Needs: "titles.read", Shows: []string{"titles"}, About: "Reads one title.", Codes: one, Handle: api.Do(a.get)},
		{Name: "titles.about", Method: "GET", Path: "/api/titles/{id}/about", Needs: "titles.read", Shows: []string{"titles"}, About: "Reads one title with its episodes and files.", Codes: one, Handle: api.Do(a.about)},
		{Name: "overview.get", Method: "GET", Path: "/api/overview", Needs: "titles.read", Shows: []string{"searches", "titles"}, About: "Counts the library.", Handle: api.Do(a.overview)},
		{Name: "tags.list", Method: "GET", Path: "/api/tags", Needs: "titles.read", About: "Lists the words titles are found by, the most used first.", Handle: api.Do(a.tags)},
		{Name: "titles.save", Method: "PUT", Path: "/api/titles/{id}", Needs: "titles.edit", About: "Saves a title.", Codes: one, Handle: api.Do(a.save)},
		{Name: "titles.search", Method: "POST", Path: "/api/titles/{id}/search", Needs: "titles.search", About: "Searches subtitles for one title. While it runs, the title says searching.", Status: 202, Codes: one, Handle: api.Do(a.search)},
		{Name: "searches.list", Method: "GET", Path: "/api/searches", Needs: "titles.read", Shows: []string{"searches"}, About: "Lists the searches, the newest first.", Handle: api.Do(a.searches)},
		{Name: "searches.wipe", Method: "DELETE", Path: "/api/searches", Needs: "titles.wipe", About: "Forgets every search.", Handle: api.Do(a.wipe)},
		{Name: "me.get", Method: "GET", Path: "/api/me", Needs: api.SignedIn, About: "Says who you are and what you may do.", Handle: api.Do(a.me)},
	}
}

func (a *App) guard(r *http.Request, need string) (*api.Who, error) {
	c, err := r.Cookie("session")
	switch {
	case err != nil || c.Value != "trial-ann":
		return nil, api.Refuse(api.SignInNeeded, "")
	case need != api.SignedIn && !slices.Contains(a.holds, need):
		e := api.Refuse(api.PermissionNeeded, "")
		e.Detail = map[string]any{"permission": need}
		return nil, e
	}
	return &api.Who{Context: context.Background(), ID: "person:1", Name: "Ann", Holds: a.holds}, nil
}

func (a *App) list(ctx context.Context, in titleList) (api.List[Title], error) {
	select {
	case <-time.After(a.slow):
	case <-ctx.Done():
		return api.List[Title]{}, ctx.Err()
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	counts := map[string]map[string]int{"state": {}, "kind": {}}
	for _, v := range (State("")).Values() {
		counts["state"][v] = 0
	}
	for _, v := range (Kind("")).Values() {
		counts["kind"][v] = 0
	}
	all := []Title{}
	want := strings.ToLower(in.Search)
	for _, t := range a.titles {
		if want != "" && !strings.Contains(strings.ToLower(t.Name), want) {
			continue
		}
		state := len(in.State) == 0 || slices.Contains(in.State, t.State)
		kind := len(in.Kind) == 0 || slices.Contains(in.Kind, t.Kind)
		if kind {
			counts["state"][string(t.State)]++
		}
		if state {
			counts["kind"][string(t.Kind)]++
		}
		if state && kind {
			all = append(all, *t)
		}
	}
	// A position is the sort value and the number of the last item, so a
	// record that comes in between moves nothing.
	key := func(t *Title) string {
		switch in.Sort {
		case "gaps":
			return fmt.Sprintf("%06d-%09d", 999999-(t.Want-t.Have), t.ID)
		case "year":
			return fmt.Sprintf("%06d-%09d", 9999-t.Year, t.ID)
		}
		return strings.ToLower(t.Name) + fmt.Sprintf("-%09d", t.ID)
	}
	slices.SortFunc(all, func(x, y Title) int { return cmp.Compare(key(&x), key(&y)) })
	total, at := len(all), 0
	for in.Position != "" && at < total && key(&all[at]) <= in.Position {
		at++
	}
	end := min(at+in.Limit, total)
	out := api.List[Title]{Items: all[at:end], Total: &total, AsOf: &a.asOf, Missing: a.away, Counts: counts}
	if end < total {
		next := key(&all[end-1])
		out.Next = &next
	}
	return out, nil
}

func (a *App) searches(_ context.Context, in searchList) (api.List[Search], error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	counts := map[string]map[string]int{"result": {}}
	for _, v := range (Outcome("")).Values() {
		counts["result"][v] = 0
	}
	from, _ := strconv.Atoi(in.Position)
	all, total := []Search{}, 0
	for _, s := range slices.Backward(a.ran) {
		if in.Search != "" && !strings.Contains(strings.ToLower(s.Name), strings.ToLower(in.Search)) {
			continue
		}
		counts["result"][string(s.Result)]++
		if len(in.Result) > 0 && !slices.Contains(in.Result, s.Result) {
			continue
		}
		total++
		if from == 0 || s.ID < from {
			all = append(all, *s)
		}
	}
	out := api.List[Search]{Items: all[:min(in.Limit, len(all))], Total: &total, Counts: counts}
	if len(all) > in.Limit {
		next := strconv.Itoa(all[in.Limit-1].ID)
		out.Next = &next
	}
	return out, nil
}

func (a *App) wipe(context.Context, none) (Wiped, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	n := len(a.ran)
	a.ran = nil
	a.kindRan.Changed()
	return Wiped{n}, nil
}

func (a *App) one(id int) (*Title, error) {
	if t := a.titles[id]; t != nil {
		return t, nil
	}
	return nil, api.Refuse(NoTitle, "")
}

func (a *App) get(_ context.Context, in titleRef) (Title, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	t, err := a.one(in.ID)
	if err != nil {
		return Title{}, err
	}
	return *t, nil
}

func (a *App) save(_ context.Context, in titleSave) (Title, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	t, err := a.one(in.ID)
	if err != nil {
		return Title{}, err
	}
	if string(in.Read) != t.Tag() {
		return Title{}, api.Refuse(api.Changed, "")
	}
	t.TitleEdit = in.Body
	t.Revision++
	if t.State != "searching" {
		t.settle()
	}
	a.kind.Changed(strconv.Itoa(in.ID))
	return *t, nil
}

func (a *App) search(_ context.Context, in titleRef) (Title, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	t, err := a.one(in.ID)
	if err != nil {
		return Title{}, err
	}
	if t.State != "searching" { // a second press joins the running search
		t.State = "searching"
		s := &Search{ID: len(a.ran) + 1, Title: t.ID, Name: t.Name, By: "Ann", Result: "running", Started: time.Now()}
		a.ran = append(a.ran, s)
		a.kind.Changed(strconv.Itoa(in.ID))
		a.kindRan.Changed(strconv.Itoa(s.ID))
		time.AfterFunc(5*time.Second, func() {
			a.mu.Lock()
			defer a.mu.Unlock()
			s.Result, s.Found = "found", min(t.Want-t.Have, 1+t.Want/4)
			t.Have += s.Found
			t.Seen = time.Now()
			t.settle()
			a.kind.Changed(strconv.Itoa(in.ID))
			a.kindRan.Changed(strconv.Itoa(s.ID))
			if s.Found > 0 {
				if err := a.say(context.Background(), "found", "title "+strconv.Itoa(t.ID), t, s.Found); err != nil {
					log.Print(err)
				}
			}
		})
	}
	return *t, nil
}

func (a *App) me(context.Context, none) (door.Me, error) {
	return door.Me{Person: 1, Name: "ann", Shown: "Ann", Holds: a.holds}, nil
}
