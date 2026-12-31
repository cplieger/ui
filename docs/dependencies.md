# Dependencies

This page lists the packages an app installs beside `@cplieger/ui`, for anyone who adds it to an app.

`@cplieger/ui` has three runtime dependencies, all optional peers. An app installs one beside ui only when it imports a subpath that needs it.

## @cplieger/access

[`@cplieger/access`](https://github.com/cplieger/access) 1.0.0-dev.107 or later is the client of the server that signs people in. Only `./account` needs it: [account](screens/account.md).

## @cplieger/httpwire

`@cplieger/httpwire` 1.0.0-dev.112 or later reads the server's RFC 3339 instants. These subpaths need it:

- `./account`: [account](screens/account.md)
- `./chart`: [chart](data/chart.md)
- `./frame`: [frame](data/frame.md)
- `./outcome`: [outcome](feedback/outcome.md)

## @cplieger/reactive

[`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.21 or later runs the button cycle, sends a page's calls and keeps a keyed list's focus. These subpaths need it:

- [account](screens/account.md)
- [batch-report](feedback/batch-report.md)
- [confirm](buttons/confirm.md)
- [copy](forms/copy.md)
- [file](forms/file.md)
- [form](forms/form.md)
- [header-status](navigation/header-status.md)
- [keyed-list](data/keyed-list.md)
- [list](data/list.md)
- [load-more](data/load-more.md)
- [loading-region](feedback/loading-region.md)
- [markdown](content/markdown.md)
- [outcome](feedback/outcome.md)
- [output](content/output.md)
- [parts](layout/parts.md)
- [proposal](feedback/proposal.md)
- [settings](layout/settings.md)
- [setup](screens/setup.md)
- [thread](data/thread.md)
- [tools](screens/tools.md)
- [backups](screens/backups.md)
- [needs](screens/needs.md)
- [turn](buttons/turn.md)

## ESLint

ESLint 9 or later is an optional peer too, for an app's checks and not for its page. Only the [eslint](eslint/eslint.md) subpath needs it.
