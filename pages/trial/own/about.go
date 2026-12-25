package own

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
)

type (
	// Episode is one episode of a title and its subtitles.
	Episode struct {
		ID    int       `json:"id"`
		Name  string    `json:"name"`
		Have  int       `json:"have"`
		Want  int       `json:"want"`
		State State     `json:"state"`
		Seen  time.Time `json:"seen"`
	}
	// Subtitle is one file, there or offered.
	Subtitle struct {
		Release  string    `json:"release"`
		Language Language  `json:"language"`
		Lines    int       `json:"lines"`
		Machine  bool      `json:"machine"` // Translated by a machine.
		Site     string    `json:"site"`
		Made     time.Time `json:"made"`
	}
	// Cover is how many subtitles are there in one language.
	Cover struct {
		Language Language `json:"language"`
		Have     int      `json:"have"`
		Want     int      `json:"want"`
	}
	// TitleAbout is one title with everything about it.
	TitleAbout struct {
		Title
		Coverage []Cover   `json:"coverage"`
		Episodes []Episode `json:"episodes"`
		Now      *Subtitle `json:"now"`   // The file that is there.
		Offer    *Subtitle `json:"offer"` // The best one a site has.
		// The end of the log of its last search.
		Log string `json:"log"`
	}
	// Day is what the searches of one day came to; null where nobody counted.
	Day struct {
		Day     time.Time `json:"day"`
		Found   *int      `json:"found"`
		Nothing *int      `json:"nothing"`
		Failed  *int      `json:"failed"`
	}
	// Waiting is how many titles waited from then on.
	Waiting struct {
		At    time.Time `json:"at"`
		Count int       `json:"count"`
	}
	// Busy is a title that is searched often.
	Busy struct {
		Title    int    `json:"title"`
		Name     string `json:"name"`
		Searches int    `json:"searches"`
	}
	// Share is how many titles are in a state.
	Share struct {
		State  State `json:"state"`
		Titles int   `json:"titles"`
	}
	// Overview is the library at a glance.
	Overview struct {
		Titles    int       `json:"titles"`
		Gaps      int       `json:"gaps"`
		Searching int       `json:"searching"`
		Found     int       `json:"found"` // Subtitles found in the last 14 days.
		Days      []Day     `json:"days"`
		Waited    []Waiting `json:"waited"`
		Busiest   []Busy    `json:"busiest"`
		States    []Share   `json:"states"`
	}
)

func (a *App) about(_ context.Context, in titleRef) (TitleAbout, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	t, err := a.one(in.ID)
	if err != nil {
		return TitleAbout{}, err
	}
	out := TitleAbout{Title: *t, Episodes: []Episode{}, Coverage: []Cover{}}
	per := len(t.Languages)
	for i, left := 0, t.Have; i < per; i++ {
		c := Cover{Language: t.Languages[i], Want: t.Want / per}
		c.Have = min(c.Want, left)
		left -= c.Have
		out.Coverage = append(out.Coverage, c)
	}
	for i, have := 0, t.Have; t.Kind == "series" && i < t.Want/per; i++ {
		e := Episode{ID: i + 1, Name: fmt.Sprintf("Season %d, episode %d", 1+i/12, 1+i%12), Want: per, Have: min(per, max(0, have)), State: "complete", Seen: t.Seen}
		if have -= per; e.Have < e.Want {
			e.State = "gaps"
		}
		out.Episodes = append(out.Episodes, e)
	}
	if t.Have > 0 {
		out.Now = &Subtitle{Release: "WEB-DL 1080p", Language: "en", Lines: 412 + t.ID%90, Machine: t.ID%4 == 0, Site: "OpenSubtitles", Made: a.asOf.Add(-90 * 24 * time.Hour)}
	}
	if t.State != "paused" {
		out.Offer = &Subtitle{Release: "BluRay 1080p", Language: "en", Lines: 418 + t.ID%90, Site: "SubSource", Made: a.asOf.Add(-20 * 24 * time.Hour)}
	}
	var log strings.Builder
	for i := range 40 {
		fmt.Fprintf(&log, "%s  asked site %d of 3, answer %d of 40\n", t.Seen.Add(time.Duration(i)*time.Second).Format("15:04:05"), 1+i%3, i+1)
	}
	if t.ID%7 != 0 {
		out.Log = log.String()
	}
	return out, nil
}

func (a *App) overview(context.Context, none) (Overview, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	out := Overview{Titles: len(a.titles), Days: []Day{}, Waited: []Waiting{}, Busiest: []Busy{}, States: []Share{}}
	states, often := map[State]int{}, map[int]int{}
	for _, t := range a.titles {
		states[t.State]++
	}
	out.Gaps, out.Searching = states["gaps"], states["searching"]
	for _, v := range State("").Values() {
		out.States = append(out.States, Share{State(v), states[State(v)]})
	}
	y, m, d := time.Now().Date()
	first := time.Date(y, m, d-13, 0, 0, 0, 0, time.Local)
	for i := range 14 {
		day := Day{Day: first.AddDate(0, 0, i)}
		if i != 4 { // the app was off that day
			day.Found, day.Nothing, day.Failed = new(int), new(int), new(int)
		}
		out.Days = append(out.Days, day)
	}
	for _, s := range a.ran {
		often[s.Title]++
		for i := range out.Days {
			day := &out.Days[i]
			if day.Found == nil || s.Started.Before(day.Day) || !s.Started.Before(day.Day.AddDate(0, 0, 1)) {
				continue
			}
			switch s.Result {
			case "found":
				*day.Found++
				out.Found += s.Found
			case "failed":
				*day.Failed++
			case "nothing":
				*day.Nothing++
			}
		}
	}
	for i := range 28 {
		out.Waited = append(out.Waited, Waiting{first.Add(time.Duration(i) * 12 * time.Hour), 40 + (i*37)%29 - i})
	}
	for id, n := range often {
		out.Busiest = append(out.Busiest, Busy{id, a.titles[id].Name, n})
	}
	slices.SortFunc(out.Busiest, func(x, y Busy) int {
		return cmp.Or(cmp.Compare(y.Searches, x.Searches), cmp.Compare(strconv.Itoa(x.Title), strconv.Itoa(y.Title)))
	})
	out.Busiest = out.Busiest[:min(5, len(out.Busiest))]
	return out, nil
}
