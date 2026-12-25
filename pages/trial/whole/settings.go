package whole

import (
	"context"

	"github.com/cplieger/bolttable/v2"
	"github.com/cplieger/bolttable/v2/settings"
	"github.com/cplieger/go/api"
	copycalls "github.com/cplieger/go/parts/copies"
	calls "github.com/cplieger/go/parts/settings"
)

// Site is one place to look for subtitles.
type Site struct {
	ID string `json:"id"`
	// Where it answers.
	URL string          `json:"url" min:"1" max:"200" form:"address"`
	Key settings.Secret `json:"key,omitempty" for:"url"`
}

// SearchSettings say where the app looks, and how often.
type SearchSettings struct {
	// Minutes between two rounds.
	Every     int        `json:"every" min:"5" max:"1440" form:"minutes"`
	Languages []Language `json:"languages" max:"10"`
	Sites     []Site     `json:"sites" max:"20"`
}

// siteDown is the app's own word for a faulty field.
const siteDown = "no_answer"

var (
	allSettings    = bolttable.Must(settings.New(library, "trial.settings"))
	searchSettings = bolttable.Must(settings.Define(allSettings, "search", settings.Options[SearchSettings]{
		About: "Where it looks, and how often.", Read: "settings.read", Edit: "settings.edit",
		Default: SearchSettings{Every: 60, Languages: []Language{"en"}, Sites: []Site{}},
		Check: func(_ context.Context, _, next *SearchSettings) (out []settings.Fault) {
			for i, s := range next.Sites {
				if s.URL == "https://down.example" { // stands for a site that does not answer
					out = append(out, settings.Fault{Path: "sites[" + string(rune('0'+i)) + "].url", Code: siteDown})
				}
			}
			return out
		},
	}))
)

func settingsCalls(db *bolttable.DB, changes *api.Changes, cp *copycalls.Config) []api.Call {
	return calls.Calls(calls.Config{All: allSettings, DB: db, Changes: changes, Copies: cp}, calls.Of(searchSettings, "settings.secrets"), calls.Of(shelfSettings, "settings.secrets"), calls.Of(ways.Section, "settings.secrets"))
}
