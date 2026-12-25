// Package whole is an app with every library plugged in: accounts, settings,
// jobs, copies and problems, on the ports a real one has. The ready pages and
// the sign-in are tried on it.
package whole

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"log/slog"
	"maps"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/cplieger/access/door"
	"github.com/cplieger/access/rights"
	"github.com/cplieger/bolttable/v2"
	"github.com/cplieger/bolttable/v2/copies"
	"github.com/cplieger/go/api"
	"github.com/cplieger/go/api/serve"
	"github.com/cplieger/go/core/sealed"
	copycalls "github.com/cplieger/go/parts/copies"
	"github.com/cplieger/go/parts/jobs"
	"github.com/cplieger/go/parts/messages"
	"github.com/cplieger/go/parts/problems"
	settingcalls "github.com/cplieger/go/parts/settings"
	"github.com/cplieger/go/parts/stopped"
	"github.com/cplieger/go/process/command"
	"github.com/cplieger/go/process/job"
	"github.com/cplieger/go/process/measure"
	"github.com/cplieger/go/process/problem"
)

func must[T any](v T, err error) T {
	if err != nil {
		log.Fatal(err)
	}
	return v
}

// search is the work of a background job: 20 steps in two seconds.
func search(ctx context.Context, w *job.Run) error {
	for i := range 20 {
		w.Progress(i+1, 20)
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	return nil
}

// Main runs the app, or one of its commands.
func Main(args []string) {
	flag := flag.NewFlagSet("whole", flag.ExitOnError)
	data := flag.String("data", "", "absolute path of the data folder")
	page := flag.String("page", "", "folder with the page's files")
	describe := flag.String("describe", "", "write the OpenAPI description to this file and end")
	code := flag.String("code", "", "write the page code to this file and end")
	listen := flag.String("listen", "127.0.0.1", "IP address the two ports for people and programs listen on; the numbers stay on this machine")
	site := flag.String("site", "", "https address people open the app under, such as https://trial.example.org")
	proxies := flag.String("proxy", "", "addresses of the proxies in front, with commas between; no networks, and not Docker's gateway")
	secret := flag.String("proxy-secret-file", "", "file with the secret the proxy sends as X-Proxy-Secret, for where its address is hidden")
	shift := flag.Int("shift", 0, "added to every port, for a second app beside the first")
	described := flag.String("description", "", "the file -describe wrote, for the commands")
	words := flag.String("words", "", "the file cp-message-words wrote")
	must(0, flag.Parse(args))
	var description []byte
	if *described != "" {
		description = must(os.ReadFile(*described))
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	folder := filepath.Join(*data, "copies")
	if flag.NArg() > 0 { // a command: it asks the running app, or works on the files of the stopped one
		os.Exit(command.Run(ctx, command.Env{
			In: os.Stdin, Out: os.Stdout, Err: os.Stderr, Socket: filepath.Join(*data, "app.sock"), Describe: description,
			Stopped: stoppedCommands(*data, folder),
		}, flag.Args()))
	}
	running := *describe+*code == "" // else it only lists the calls
	accounts, seal := filepath.Join(*data, "accounts.db"), sealed.NewEphemeral()
	if running {
		seal = must(sealed.KeyFileFor(filepath.Join(*data, "key", "seal.key"), accounts, filepath.Join(*data, "titles.db"))).Sealer()
	} else {
		dir := must(os.MkdirTemp("", "trial"))
		defer func() { _ = os.RemoveAll(dir) }()
		accounts = filepath.Join(dir, "accounts.db")
	}

	a := NewApp()
	var told *messages.Messages
	d := must(door.Open(ctx, door.Options{
		Ended:     func(numbers []int64) error { return told.Ended(numbers) },
		SignedOut: func(person, except int64) error { return told.SignedOut(person, except) },
		Path:      accounts, App: "trial", Site: *site, Sealer: seal, Changes: a.Changes, Permissions: []rights.Permission{
			{Name: "titles.read", About: "See titles."},
			{Name: "titles.edit", About: "Change titles."},
			{Name: "jobs.start", About: "Start a search."},
			{Name: jobs.Read.Name, About: jobs.Read.About},
			{Name: jobs.Stop.Name, About: jobs.Stop.About},
			{Name: problems.Read.Name, About: problems.Read.About},
			{Name: copycalls.Read.Name, About: copycalls.Read.About},
			{Name: copycalls.Make.Name, About: copycalls.Make.About, Grave: true, Fresh: true},
			{Name: copycalls.Restore.Name, About: copycalls.Restore.About, Grave: true, Fresh: true},
			{Name: "settings.read", About: "See the settings, never their secrets."},
			{Name: "settings.edit", About: "Change the settings."},
			{Name: "settings.secrets", About: "Send a stored secret to another address.", Grave: true},
		}}))
	defer func() { _ = d.Close() }()
	a.db = must(openStore(ctx, filepath.Dir(accounts), 5500, a.Titles.Changed))
	defer func() { _ = closeStore(a.db) }()

	daily := copies.Set{App: "trial", Version: "v0.9", Folder: folder, Stores: []copies.Store{{DB: a.db, Name: "titles.db"}, d.Store()}}
	runner, jobCalls, err := jobs.New(ctx, job.Config{Store: kept.In(a.db), Kinds: []job.Kind{
		{Name: "copy", Cadence: job.Daily(3, 30, time.Local).Retry(time.Hour), Work: func(ctx context.Context, _ *job.Run) error {
			_, err := daily.Make(ctx)
			return err
		}},
		{Name: "search", Work: search, Limit: time.Minute},
		{Name: "tidy", Work: search, Cadence: job.Every(time.Hour), Keep: 3},
	}}, a.Changes)
	must(0, err)

	said := messages.Config{Changes: a.Changes, Holders: d.Holders, PersonOf: door.PersonOf, SessionOf: door.SessionOf, Site: *site, Sealer: seal, Contact: "https://example.org/trial"}
	if *words != "" {
		said.Words = must(os.ReadFile(*words))
	}
	var messageCalls []api.Call
	told, messageCalls, err = openMessages(ctx, a.db, &said)
	must(0, err)

	open, problemCalls := problems.New(problem.Config{Kinds: wrong, Changed: told.Problem("/settings/problems")}, a.Changes)

	cfg := a.Config()
	copyCalls := copycalls.Calls(copycalls.Config{Set: &daily, DB: a.db, Restart: stop}) // ends the app; the container starts it again
	calls := slices.Concat(d.Calls(), jobCalls, problemCalls, messageCalls, settingsCalls(a.db, a.Changes, &copycalls.Config{Set: &daily, DB: a.db}), copyCalls)
	calls = append(calls, jobs.Start(runner, "copy", "/api/copies", copycalls.Make.Name, "Makes a copy of all data now.",
		func(context.Context, struct{}) (string, any, error) { return "", nil, nil }))
	cfg.FieldCodes = map[string]string{siteDown: "Nothing answers at this address."}
	maps.Copy(cfg.FieldCodes, settingcalls.FieldCodes)
	maps.Copy(cfg.FieldCodes, door.FieldCodes())
	maps.Copy(cfg.FieldCodes, messages.WayFaults)
	calls = append(calls, jobs.Start(runner, "search", "/api/searches", "jobs.start", "Searches subtitles for one title.",
		func(_ context.Context, in jobStart) (string, any, error) {
			if !a.Has(in.Body.Title) {
				return "", nil, api.Refuse(NoTitle, "")
			}
			return fmt.Sprint(in.Body.Title), nil, nil
		}, NoTitle))
	for _, c := range cfg.Calls {
		switch c.Name {
		case "me.get", "session.start", "jobs.start": // the pretended ones
		default:
			calls = append(calls, c)
		}
	}
	cfg.HoldsPerCaller = 0 // the tests want 2; here laptop and phone both listen
	cfg.Description = description
	cfg.Permissions, cfg.Calls, cfg.Guard, cfg.GuardCodes = d.Permissions(), calls, d.Guard, door.GuardCodes()
	h := must(api.New(cfg))

	if *describe+*code != "" {
		description, pageCode, err := h.Generate()
		for path, text := range map[string][]byte{*describe: description, *code: pageCode} {
			if path != "" {
				must(0, errors.Join(err, os.WriteFile(path, text, 0o600)))
			}
		}
	}
	if !running {
		return
	}

	numbers := measure.New("trial", "v0.9", slog.Default())
	open.Numbers(numbers)
	open.Set("site_refuses", "example", nil)
	conf := serve.Config{
		Name: "trial", Data: *data, HTTPS: at(*listen, 18643+*shift), Plain: at(*listen, 18681+*shift), Ops: at("127.0.0.1", 18690+*shift),
		Cookies: d.Cookies(), Count: numbers.Requests(), Metrics: numbers,
		Foreign: []serve.Foreign{{Path: "/feed", Handler: http.HandlerFunc(feed), Refuse: refuseFeed}},
	}
	if *site != "" {
		conf.PublicURLs = []string{*site}
	}
	conf.Blind = func() { open.Set(serve.CallersUnseen, "", nil) }
	if *secret != "" {
		conf.ProxySecret = strings.TrimSpace(string(must(os.ReadFile(*secret))))
	}
	if *proxies != "" {
		conf.Proxies = strings.Split(*proxies, ",")
	}
	if *page != "" {
		conf.Files = os.DirFS(*page)
	}
	s := must(serve.Open(ctx, h, conf))
	log.Print("trial: https ", s.HTTPS, ", plain ", s.Plain, ", numbers ", s.Ops)
	var side sync.WaitGroup
	side.Go(func() { runner.Run(ctx) })
	side.Go(func() { _ = told.Run(ctx) })
	side.Go(func() {
		if err := command.Serve(ctx, filepath.Join(*data, "app.sock"), h.For(d.ServerGuard), slog.Default()); err != nil {
			log.Print("socket: ", err)
		}
	})
	err = s.Run()
	stop()
	side.Wait()
	log.Print("ended: ", err, " ", d.Close(), " ", closeStore(a.db))
}

// stoppedCommands bring back a copy, or what was there before an update,
// while the app is stopped.
func stoppedCommands(data, folder string) []command.Stopped {
	set := &copies.Set{App: "trial", Folder: folder}
	titles, accounts, keyFile := filepath.Join(data, "titles.db"), filepath.Join(data, "accounts.db"), filepath.Join(data, "key", "seal.key")
	return []command.Stopped{
		stopped.Restore("restore", "Replaces the data by a copy; the accounts stay.", set, stopped.File{Name: "titles.db", Restore: func(ctx context.Context, from string) error {
			_, err := bolttable.Restore(ctx, titles, from, schema, bolttable.Options{Name: "titles"})
			return err
		}}),
		stopped.Restore("restore-accounts", "Replaces everybody's accounts by those of a copy; afterwards everybody sleeps.", set, stopped.File{Name: "accounts.db", Restore: func(ctx context.Context, from string) error {
			key, err := sealed.OpenKeyFile(keyFile)
			if err != nil {
				return err
			}
			return door.RestoreFile(ctx, accounts, from, key.Sealer(), slog.Default())
		}}),
		stopped.GoBack("go-back", "Goes back to the data from before the last update.", titles),
		stopped.NewKey("new-key", "Gives the app a new key for its stored secrets.", keyFile, stopped.Sealed{Path: accounts, Change: func(ctx context.Context, both, fresh *sealed.Sealer) error {
			return door.ChangeKey(ctx, accounts, both, fresh, slog.Default())
		}}),
	}
}

func at(ip string, port int) string { return net.JoinHostPort(ip, strconv.Itoa(port)) }

// feed is what Sonarr reads: XML, a secret of its own, status 200 whatever
// happens.
func feed(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/xml")
	if r.URL.Query().Get("apikey") != "trial-feed" { // invented, opens nothing else
		_, _ = fmt.Fprint(w, `<error code="100" description="Wrong key"/>`)
		return
	}
	_, _ = fmt.Fprint(w, `<rss version="2.0"><channel><title>Trial</title></channel></rss>`)
}

func refuseFeed(w http.ResponseWriter, _ *http.Request, code api.Code) {
	w.Header().Set("Content-Type", "application/xml")
	_, _ = fmt.Fprintf(w, `<error code="900" description=%q/>`, code.About)
}
