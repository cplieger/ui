// Package idp is a small login service: it signs its one person in without
// asking.
package idp

import (
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"
	"testing"

	"github.com/cplieger/access/accesstest"
)

// tb is just enough of a test for accesstest.
type tb struct {
	testing.TB
	done []func()
}

func (*tb) Helper()                   {}
func (*tb) Fatal(a ...any)            { log.Fatal(a...) }
func (*tb) Fatalf(f string, a ...any) { log.Fatalf(f, a...) }
func (*tb) Errorf(f string, a ...any) { log.Printf(f, a...) }
func (*tb) Logf(f string, a ...any)   { log.Printf(f, a...) }
func (t *tb) Cleanup(f func())        { t.done = append(t.done, f) }

// Main runs it, and says on one line where it is and how an app signs in there.
func Main(args []string) {
	flag := flag.NewFlagSet("idp", flag.ExitOnError)
	who := flag.String("who", "eve", "the person who is signed in there: their name and their number")
	_ = flag.Parse(args)
	t := &tb{}
	p := accesstest.NewIdP(t, accesstest.IdPOptions{Subject: who, PreferredUsername: who})
	fmt.Printf("{\"issuer\":%q,\"client_id\":%q,\"secret\":%q}\n", p.Issuer(), p.ClientID(), p.ClientSecret())
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
	for _, f := range t.done {
		f()
	}
}
