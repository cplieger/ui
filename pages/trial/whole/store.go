package whole

import (
	"context"
	"encoding/binary"
	"errors"
	"path/filepath"
	"slices"
	"strconv"
	"time"

	"github.com/cplieger/bolttable/v2"
	"github.com/cplieger/bolttable/v2/ordkey"
	"github.com/cplieger/go/parts/jobtable"
)

// record is a title as the store keeps it.
type record struct {
	Name     string   `json:"name"`
	Season   int      `json:"season"`
	Language Language `json:"language"`
	Note     *string  `json:"note,omitempty"`
	Tags     []string `json:"tags"`
	Revision int      `json:"revision"`
}

func (r *record) title(id uint64) Title {
	return Title{ID: int(id), Revision: r.Revision, TitleEdit: TitleEdit{Name: r.Name, Season: r.Season, Language: r.Language, Note: r.Note, Tags: r.Tags}}
}

func recordOf(e TitleEdit, revision int) *record {
	return &record{Name: e.Name, Season: e.Season, Language: e.Language, Note: e.Note, Tags: e.Tags, Revision: revision}
}

var (
	schema   = bolttable.Must(bolttable.NewSchema("trial"))
	library  = bolttable.Must(schema.Namespace("library", bolttable.NamespaceOptions{ID: "trial"}))
	titles   = bolttable.Must(bolttable.DefineTable(library, "titles", bolttable.Uint64Key{}, bolttable.JSON[record](), bolttable.TableOptions{ID: "trial.titles"}))
	kept     = bolttable.Must(jobtable.Define(library, "trial.jobs"))
	bySeason = bolttable.Must(bolttable.DefineIndex(titles, "season", bolttable.IndexOptions{Revision: "1"}, func(id uint64, r *record) ([]bolttable.Entry, error) {
		return []bolttable.Entry{{Key: seasonKey(r.Season, id)}}, nil
	}))
)

func seasonKey(season int, id uint64) []byte {
	return binary.BigEndian.AppendUint64(ordkey.AppendInt64(nil, int64(season)), id)
}

// openStore opens the app's file and, when it is new, fills it with n
// titles. changed hears of every title a save changed.
func openStore(ctx context.Context, data string, n int, changed func(ids ...string)) (*bolttable.DB, error) {
	db, err := bolttable.Open(ctx, filepath.Join(data, "titles.db"), schema, bolttable.Options{Name: "titles", OnCommit: func(_ context.Context, all []bolttable.Change) {
		for _, c := range all {
			if c.Table == titles.ID() {
				if id, err := titles.ParseKey(c.Key); err == nil {
					changed(strconv.FormatUint(id, 10))
				}
			}
		}
	}})
	if err != nil {
		return nil, err
	}
	err = db.Update(ctx, func(tx *bolttable.Tx) error {
		if _, filled, err := titles.Get(tx.Read(), 1); err != nil || filled {
			return err
		}
		for i := range n {
			id, err := titles.NextID(tx)
			if err != nil {
				return err
			}
			if err := titles.Put(tx, id, &record{Name: "Title " + strconv.Itoa(i+1), Season: (i + 1) % 7, Language: "en", Tags: []string{}, Revision: 1}); err != nil {
				return err
			}
		}
		return nil
	})
	return db, err
}

func closeStore(db *bolttable.DB) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return db.Close(ctx)
}

// page reads one page of titles in the order of sort after position, and how
// many there are in all.
func page(ctx context.Context, db *bolttable.DB, sort SortBy, only []Language, position []byte, limit int) (items []Title, total int, next []byte, err error) {
	items = []Title{}
	var last []byte
	take := func(key []byte, t Title) {
		if len(only) > 0 && !slices.Contains(only, t.Language) {
			return
		}
		total++
		if slices.Compare(key, position) <= 0 {
			return
		}
		if len(items) < limit {
			items, last = append(items, t), key
		} else if next == nil {
			next = last
		}
	}
	err = db.View(ctx, func(r *bolttable.ReadTx) error {
		all := map[uint64]record{}
		if err := titles.Scan(r, bolttable.Range{}, func(id uint64, v *record) (bool, error) {
			if sort == "season" {
				all[id] = *v
			} else {
				take(binary.BigEndian.AppendUint64(nil, id), v.title(id))
			}
			return true, nil
		}); err != nil || sort != "season" {
			return err
		}
		return bySeason.Scan(r, bolttable.Range{}, func(h bolttable.IndexHit[uint64]) (bool, error) {
			v := all[h.RowKey]
			take(h.IndexKey, v.title(h.RowKey))
			return true, nil
		})
	})
	return items, total, next, err
}

var errStale = errors.New("somebody saved meanwhile")

// change saves edit over title id when read is what the caller saw.
func change(ctx context.Context, db *bolttable.DB, id uint64, read string, edit TitleEdit) (t Title, found bool, err error) {
	err = db.Update(ctx, func(tx *bolttable.Tx) error {
		old, ok, err := titles.Get(tx.Read(), id)
		if err != nil || !ok {
			return err
		}
		found = true
		if strconv.Itoa(old.Revision) != read {
			return errStale
		}
		v := recordOf(edit, old.Revision+1)
		t = v.title(id)
		return titles.Put(tx, id, v)
	})
	return t, found, err
}
