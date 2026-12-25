// Command trial is what the pages are tried on: two apps on this machine, and
// a login service for one of them. Never published.
package main

import (
	"log"
	"os"

	"github.com/cplieger/ui/pages/trial/idp"
	"github.com/cplieger/ui/pages/trial/own"
	"github.com/cplieger/ui/pages/trial/whole"
)

func main() {
	run := map[string]func([]string){"own": own.Main, "whole": whole.Main, "idp": idp.Main}
	if len(os.Args) < 2 || run[os.Args[1]] == nil {
		log.Fatal("trial own|whole|idp [flags]")
	}
	run[os.Args[1]](os.Args[2:])
}
