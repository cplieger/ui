// Package own is an app with screens of its own: a library of titles, changes to
// look over, files with captions, an overview and messages. Its sign-in is a
// pretended one, so a scene begins in the middle.
package own

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/cplieger/go/api"
)

// Version is the app's version, told to every open page.
const Version = "0.1.0"

// rules are what every page the server sends must carry.
const rules = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"

func must[T any](v T, err error) T {
	if err != nil {
		log.Fatal(err)
	}
	return v
}

// Main runs the app until it is told to end.
func Main(args []string) {
	flag := flag.NewFlagSet("own", flag.ExitOnError)
	listen := flag.String("listen", "127.0.0.1:18090", "address; keep it on this machine")
	n := flag.Int("n", 5500, "how many titles")
	slow := flag.Duration("slow", 0, "how long a list takes")
	away := flag.String("away", "", "a source that could not be read")
	readOnly := flag.Bool("read-only", false, "the person may only read")
	page := flag.String("page", "", "write the page code to this file and end")
	web := flag.String("web", "dist", "folder of the built page")
	must(0, flag.Parse(args))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	a := NewApp(*n)
	a.slow = *slow
	if *away != "" {
		a.away, a.asOf = []string{*away}, time.Now().Add(-50*time.Minute)
	}
	if *readOnly {
		a.holds = a.holds[:1]
	}

	data := must(os.MkdirTemp("", "own"))
	defer func() { _ = os.RemoveAll(data) }()
	calls := append(append(append(a.Calls(), a.pullCalls()...), a.fileCalls(filepath.Join(*web, "media"))...), must(a.tells(ctx, data))...)
	cfg := api.Config{Title: "Trial library", Version: "1.0", Permissions: pretended, Calls: calls, Changes: a.changes, Guard: a.guard}
	h := must(api.New(cfg))
	if *page != "" {
		_, b, err := h.Generate()
		must(0, errors.Join(err, os.WriteFile(*page, b, 0o600)))
		return
	}

	files := func(w http.ResponseWriter, r *http.Request) {
		file := filepath.Join(*web, filepath.FromSlash(path.Clean("/"+r.URL.Path)))
		if s, err := os.Stat(file); err != nil || s.IsDir() || strings.HasSuffix(file, ".html") {
			if !strings.Contains(r.Header.Get("Accept"), "text/html") { // an icon or a map a browser asks for by itself
				http.NotFound(w, r)
				return
			}
			// Every other address is a place inside the page.
			http.SetCookie(w, &http.Cookie{Name: "session", Value: "trial-ann", Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
			file = filepath.Join(*web, "index.html")
		}
		http.ServeFile(w, r, file)
	}
	mux := http.NewServeMux()
	mux.Handle("/api/", h.Bare()) // no ports in front of it: a trial on this machine only
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", rules)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		files(w, r)
	})
	log.Print("own on ", *listen)
	go func() { <-ctx.Done(); os.Exit(0) }()
	log.Fatal((&http.Server{Addr: *listen, Handler: mux, ReadHeaderTimeout: 10 * time.Second}).ListenAndServe())
}
