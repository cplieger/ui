package whole

import (
	"github.com/cplieger/bolttable/v2"
	"github.com/cplieger/bolttable/v2/settings"
)

// ShelfSettings say where the titles stand.
type ShelfSettings struct {
	// The folder the app reads.
	Folder string `json:"folder" min:"1" max:"200"`
	// Whether it puts new titles in order by itself.
	Tidy bool `json:"tidy"`
	// Days until a title nobody opened is put away.
	Away int `json:"away" min:"1" max:"365" form:"days"`
}

var shelfSettings = bolttable.Must(settings.Define(allSettings, "shelf", settings.Options[ShelfSettings]{
	About: "Where the titles stand.", Read: "settings.read", Edit: "settings.edit",
	Default: ShelfSettings{Folder: "/media", Away: 30},
}))
