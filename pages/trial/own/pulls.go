package own

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/cplieger/go/api"
)

// A list as forge-scout has it: somebody else's things, one site away, with
// presses that end elsewhere and later.
type (
	// Checks says how the checks of a pull request ended.
	Checks string
	// PullState says how far a pull request is.
	PullState string
	// Why says what a pull request waits for, with its values in told.
	Why string
	// PullSort orders pull requests.
	PullSort string

	// Pull is one pull request.
	Pull struct {
		ID       int            `json:"id"`
		Number   int            `json:"number"`
		Name     string         `json:"name"`
		Repo     string         `json:"repo"`
		Author   string         `json:"author"`
		Checks   Checks         `json:"checks"`
		State    PullState      `json:"state"`
		Why      Why            `json:"why"`
		Told     map[string]any `json:"told"` // The values of the sentence for why.
		Version  string         `json:"version"`
		Branch   string         `json:"branch"`
		Mergable bool           `json:"mergable"` // The site's key may merge here.
		URL      string         `json:"url"`
		Hidden   bool           `json:"hidden"`
		Changed  time.Time      `json:"changed"`
	}
	// PullAbout is one with its text.
	PullAbout struct {
		Pull
		Text string `json:"text"` // As its author wrote it, in Markdown.
	}
	pullList struct {
		api.Page
		Search string      `query:"search,optional" max:"100"`
		Sort   PullSort    `query:"sort,optional"`
		Checks []Checks    `query:"checks,optional" max:"3"`
		State  []PullState `query:"state,optional" max:"4"`
	}
	pullMerge struct {
		ID   int `path:"id"`
		Body struct {
			Version string `json:"version"` // The one that was seen; another one is not merged.
		}
	}
	pullClose struct {
		ID   int `path:"id"`
		Body struct {
			Version string `json:"version"` // The one that was seen.
		}
	}
	pullRef struct {
		ID int `path:"id"`
	}
	pullHide struct {
		Body struct {
			IDs    []int `json:"ids" max:"100"`
			Hidden bool  `json:"hidden"`
		}
	}
)

// Values lists them.
func (Checks) Values() []string { return []string{"passed", "running", "failed"} }

// Values lists them.
func (PullState) Values() []string { return []string{"open", "merging", "merged", "closed"} }

// Values lists them.
func (Why) Values() []string {
	return []string{"ready", "checks_run", "checks_failed", "behind", "no_right"}
}

// Values lists them.
func (PullSort) Values() []string { return []string{"changed", "name", "repo"} }

var (
	noPull     = api.Code{Name: "no_such_pull", Status: http.StatusNotFound, About: "It is gone."}
	newerPull  = api.Code{Name: "newer_version", Status: http.StatusConflict, About: "Somebody pushed since you read it. Read it again."}
	workingNow = api.Code{Name: "merge_runs", Status: http.StatusConflict, About: "It is being merged and cannot be hidden now."}
)

const pullText = `## What changes

The **offset** of a subtitle is now read from the file, not guessed.

- one call less for each film
- ` + "`retime`" + ` keeps its name

See [the issue](https://example.org/issues/12) and [this one](javascript:alert(1)).

<img src=x onerror=alert(1)> ![a picture](https://example.org/tracker.png)

` + "```go\nfunc Retime(by time.Duration) error\n```\n"

func newPulls(now time.Time) map[int]*Pull {
	all := map[int]*Pull{}
	repos := []string{"subflux", "grelot", "manade", "ui", "bolttable", "seadex-scout", "a-very-long-repository-name-that-somebody-chose"}
	for i := 1; i <= 140; i++ {
		p := &Pull{
			ID: i, Number: 400 + i, Repo: repos[i%len(repos)], Author: []string{"ann", "renovate[bot]", "bob"}[i%3], State: "open", Checks: "passed", Why: "ready", Told: map[string]any{},
			Name:    first[i%len(first)] + " " + strings.ToLower(second[(i*7)%len(second)]) + ": " + []string{"read it once", "update a dependency", "say why it failed", "keep the order"}[i%4],
			Version: fmt.Sprintf("%07x", i*7919%0xfffffff), Branch: "main", Mergable: i%9 != 0, Changed: now.Add(-time.Duration(i*i) * time.Minute),
		}
		p.URL = "https://example.org/" + p.Repo + "/pull/" + strconv.Itoa(p.Number)
		switch {
		case i%9 == 0:
			p.Why, p.Told = "no_right", map[string]any{"repo": p.Repo}
		case i%5 == 1:
			p.Checks, p.Why, p.Told = "failed", "checks_failed", map[string]any{"count": 1 + i%3, "name": "lint"}
		case i%7 == 3:
			p.Checks, p.Why, p.Told = "running", "checks_run", map[string]any{"done": i % 12, "all": 12}
		case i%11 == 2:
			p.Why, p.Told = "behind", map[string]any{"count": i, "branch": p.Branch}
		}
		all[i] = p
	}
	return all
}

func (a *App) pullCalls() []api.Call {
	one := []api.Code{noPull}
	shows := []string{"pulls"}
	return []api.Call{
		{Name: "pulls.list", Method: "GET", Path: "/api/pulls", Needs: "titles.read", Shows: shows, About: "Lists pull requests.", Handle: api.Do(a.pullsList)},
		{Name: "pulls.get", Method: "GET", Path: "/api/pulls/{id}", Needs: "titles.read", Shows: shows, About: "Reads one with its text.", Codes: one, Handle: api.Do(a.pullsGet)},
		{Name: "pulls.merge", Method: "POST", Path: "/api/pulls/{id}/merge", Needs: "titles.edit", About: "Merges the version that was seen. While the site works, it says merging.", Status: 202, Codes: []api.Code{noPull, newerPull}, Handle: api.Do(a.pullsMerge)},
		{Name: "pulls.close", Method: "POST", Path: "/api/pulls/{id}/close", Needs: "titles.edit", About: "Closes one without merging.", Codes: []api.Code{noPull, newerPull}, Handle: api.Do(a.pullsClose)},
		{Name: "pulls.rerun", Method: "POST", Path: "/api/pulls/{id}/rerun", Needs: "titles.edit", About: "Runs its failed checks again.", Status: 202, Codes: one, Handle: api.Do(a.pullsRerun)},
		{Name: "pulls.hide", Method: "POST", Path: "/api/pulls/hide", Needs: "titles.edit", About: "Hides many, or shows them again.", Codes: []api.Code{noPull, workingNow}, Handle: api.Do(a.pullsHide)},
	}
}

func (a *App) pullsList(_ context.Context, in pullList) (api.List[Pull], error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	counts := map[string]map[string]int{"checks": {}, "state": {}}
	for _, v := range Checks("").Values() {
		counts["checks"][v] = 0
	}
	for _, v := range PullState("").Values() {
		counts["state"][v] = 0
	}
	all := []Pull{}
	for _, p := range a.pulls {
		if p.Hidden || in.Search != "" && !strings.Contains(strings.ToLower(p.Name+" "+p.Repo), strings.ToLower(in.Search)) {
			continue
		}
		counts["checks"][string(p.Checks)]++
		counts["state"][string(p.State)]++
		if len(in.Checks) > 0 && !slices.Contains(in.Checks, p.Checks) || len(in.State) > 0 && !slices.Contains(in.State, p.State) {
			continue
		}
		all = append(all, *p)
	}
	slices.SortFunc(all, func(x, y Pull) int {
		switch in.Sort {
		case "name":
			return cmp.Or(cmp.Compare(x.Name, y.Name), x.ID-y.ID)
		case "repo":
			return cmp.Or(cmp.Compare(x.Repo, y.Repo), x.ID-y.ID)
		}
		return cmp.Or(y.Changed.Compare(x.Changed), x.ID-y.ID)
	})
	total := len(all)
	at := 0
	if in.Position != "" {
		at, _ = strconv.Atoi(in.Position)
	}
	at = min(at, len(all))
	end := min(at+in.Limit, len(all))
	asOf := time.Now().Add(-4 * time.Minute)
	out := api.List[Pull]{Items: all[at:end], Total: &total, AsOf: &asOf, Missing: []string{"gitlab.example.org"}, Counts: counts}
	if end < len(all) {
		next := strconv.Itoa(end)
		out.Next = &next
	}
	return out, nil
}

func (a *App) onePull(id int) (*Pull, error) {
	if p := a.pulls[id]; p != nil {
		return p, nil
	}
	return nil, api.Refuse(noPull, "")
}

func (a *App) pullsGet(_ context.Context, in pullRef) (PullAbout, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	p, err := a.onePull(in.ID)
	if err != nil {
		return PullAbout{}, err
	}
	return PullAbout{*p, pullText}, nil
}

// later changes one after a while, as a site does.
func (a *App) later(p *Pull, d time.Duration, change func()) {
	a.kindPulls.Changed(strconv.Itoa(p.ID))
	time.AfterFunc(d, func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		change()
		a.kindPulls.Changed(strconv.Itoa(p.ID))
	})
}

func (a *App) pullsMerge(_ context.Context, in pullMerge) (Pull, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	p, err := a.onePull(in.ID)
	if err != nil {
		return Pull{}, err
	}
	if p.Version != in.Body.Version {
		return Pull{}, api.Refuse(newerPull, "")
	}
	if p.State == "open" {
		p.State = "merging"
		a.later(p, 4*time.Second, func() { p.State = "merged" })
	}
	return *p, nil
}

func (a *App) pullsClose(_ context.Context, in pullClose) (Pull, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	p, err := a.onePull(in.ID)
	if err != nil {
		return Pull{}, err
	}
	if p.Version != in.Body.Version || p.State != "open" {
		return Pull{}, api.Refuse(newerPull, "")
	}
	p.State = "closed"
	a.kindPulls.Changed(strconv.Itoa(p.ID))
	return *p, nil
}

func (a *App) pullsRerun(_ context.Context, in pullRef) (Pull, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	p, err := a.onePull(in.ID)
	if err != nil {
		return Pull{}, err
	}
	p.Checks, p.Why, p.Told = "running", "checks_run", map[string]any{"done": 0, "all": 12}
	a.later(p, 3*time.Second, func() { p.Checks, p.Why, p.Told = "passed", "ready", map[string]any{} })
	return *p, nil
}

func (a *App) pullsHide(ctx context.Context, in pullHide) (api.Many[int], error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	defer a.kindPulls.Changed()
	return api.Each(ctx, in.Body.IDs, func(_ context.Context, id int) error {
		p, err := a.onePull(id)
		if err != nil {
			return err
		}
		if p.State == "merging" {
			return api.Refuse(workingNow, "")
		}
		p.Hidden = in.Body.Hidden
		return nil
	})
}
