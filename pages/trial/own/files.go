package own

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/cplieger/go/api"
)

// A subtitle file beside its video, as subflux has it.
type (
	// CaptionFile is a file with captions and the video it belongs to.
	CaptionFile struct {
		ID       int      `json:"id"`
		Name     string   `json:"name"`
		Language Language `json:"language"`
		Video    string   `json:"video"`    // Where the video is, or empty.
		Captions string   `json:"captions"` // Where the captions are, as they were before anybody moved them.
		Shift    float64  `json:"shift"`    // By how many seconds they are moved.
		Version  int      `json:"version"`
	}
	fileRef struct {
		ID int `path:"id"`
	}
	fileMove struct {
		ID   int `path:"id"`
		Body struct {
			Version int     `json:"version"` // The one that was seen.
			Shift   float64 `json:"shift" min:"-600" max:"600"`
		}
	}
)

var (
	noFile    = api.Code{Name: "no_such_file", Status: http.StatusNotFound, About: "It is gone."}
	newerFile = api.Code{Name: "file_changed", Status: http.StatusConflict, About: "The file changed since you read it. Read it again."}
)

func (a *App) fileCalls(media string) []api.Call {
	one := []api.Code{noFile}
	return []api.Call{
		{Name: "files.get", Method: "GET", Path: "/api/files/{id}", Needs: "titles.read", Shows: []string{"files"}, About: "Reads one subtitle file.", Codes: one, Handle: api.Do(a.fileGet)},
		{Name: "files.move", Method: "PUT", Path: "/api/files/{id}/shift", Needs: "titles.edit", About: "Moves its captions and saves the file.", Codes: []api.Code{noFile, newerFile}, Handle: api.Do(a.fileMove)},
		{Name: "files.video", Method: "GET", Path: "/api/files/{id}/video", Needs: "titles.read", Types: []string{"video/webm"}, About: "Gives the video, also in parts.", Codes: one, Handle: api.Do(func(_ context.Context, in fileRef) (api.File, error) {
			if in.ID != 1 {
				return api.File{}, api.Refuse(noFile, "")
			}
			f, err := os.Open(filepath.Join(media, "sample.webm"))
			return api.File{Content: f}, err
		})},
		{Name: "files.captions", Method: "GET", Path: "/api/files/{id}/captions", Needs: "titles.read", Types: []string{"text/vtt"}, About: "Gives the captions as they were before anybody moved them.", Codes: one, Handle: api.Do(a.fileText)},
	}
}

func (a *App) file(id int) (*CaptionFile, error) {
	if f := a.files[id]; f != nil {
		return f, nil
	}
	return nil, api.Refuse(noFile, "")
}

func (a *App) fileGet(_ context.Context, in fileRef) (CaptionFile, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	f, err := a.file(in.ID)
	if err != nil {
		return CaptionFile{}, err
	}
	return *f, nil
}

func (a *App) fileMove(_ context.Context, in fileMove) (CaptionFile, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	f, err := a.file(in.ID)
	if err != nil {
		return CaptionFile{}, err
	}
	if f.Version != in.Body.Version {
		return CaptionFile{}, api.Refuse(newerFile, "")
	}
	f.Shift = math.Round(in.Body.Shift*100) / 100
	f.Version++
	a.kindFiles.Changed()
	return *f, nil
}

// spoken are the lines of the sample, at the seconds where they belong.
var spoken = []struct {
	from, to float64
	words    string
}{{0.5, 2.8, "The first line of the sample."}, {3.2, 5.6, "A second line, a little longer than the first."}, {6, 8.4, "A third line arrives on time."}, {8.9, 11.5, "The last line, before the sample ends."}}

func (a *App) fileText(_ context.Context, in fileRef) (api.File, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, err := a.file(in.ID); err != nil {
		return api.File{}, err
	}
	at := func(s float64) string {
		d := time.Duration(max(0, s) * float64(time.Second))
		return fmt.Sprintf("00:00:%02d.%03d", int(d.Seconds()), d.Milliseconds()%1000)
	}
	var b strings.Builder
	b.WriteString("WEBVTT\n")
	for _, l := range spoken {
		// The file is 1.5 seconds late as it came.
		fmt.Fprintf(&b, "\n%s --> %s\n%s\n", at(l.from+1.5), at(l.to+1.5), l.words)
	}
	return api.File{Content: strings.NewReader(b.String())}, nil
}
