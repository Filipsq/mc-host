package main

import (
	"errors"
	"io/fs"
	"net/http"
	"path"
	"sort"
	"strings"
	"time"
)

// Searching a server's files by name, so owners don't have to click through
// folders to find a config. Every word of the query must be in a file's or
// folder's name; a word with a "/" in it is looked for in the whole path
// ("essentials/config" finds plugins/Essentials/config.yml).

const (
	searchMaxResults = 200     // matches sent back
	searchMaxSeen    = 300_000 // files and folders looked at before giving up
	searchMaxTime    = 5 * time.Second
)

type searchHit struct {
	Path     string    `json:"path"`
	Type     string    `json:"type"` // dir, file, link or other
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
	rank     int
}

var errSearchStop = errors.New("search limit")

// searchWords splits a query into lower-case words; nil if there's nothing to look for.
func searchWords(q string) []string {
	if len(q) > 200 {
		q = q[:200]
	}
	return strings.Fields(strings.ToLower(q))
}

// searchRank says how well a path fits the words: -1 for not at all, lower is better.
func searchRank(p string, words []string) int {
	name := strings.ToLower(path.Base(p))
	full := strings.ToLower(p)
	for _, w := range words {
		in := name
		if strings.Contains(w, "/") {
			in = full
		}
		if !strings.Contains(in, w) {
			return -1
		}
	}
	rank := 2
	if len(words) == 1 {
		w := words[0]
		stem := strings.TrimSuffix(name, path.Ext(name))
		switch {
		case name == w || stem == w:
			rank = 0
		case strings.HasPrefix(name, w):
			rank = 1
		}
	}
	// Shallow paths first: server.properties before world/datapacks/x/server.properties.
	return rank*100 + min(strings.Count(p, "/"), 99)
}

// filesSearch finds files and folders by name anywhere under ?path= (the whole server by default).
func (a *agent) filesSearch(w http.ResponseWriter, r *http.Request) {
	_, s, ok := a.filesFrom(w, r)
	if !ok {
		return
	}
	defer s.Close()
	dir, err := cleanPath(r.URL.Query().Get("path"))
	if err != nil {
		writeFileError(w, err)
		return
	}
	words := searchWords(r.URL.Query().Get("q"))
	if len(words) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"hits": []searchHit{}, "truncated": false})
		return
	}
	ctx := r.Context()
	deadline := time.Now().Add(searchMaxTime)
	var hits []searchHit
	seen := 0
	partial := false
	err = fs.WalkDir(s.root.FS(), dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if p == dir {
				return err
			}
			return nil // a folder that can't be read or vanished meanwhile
		}
		if p == dir {
			return nil
		}
		if p == trashDir {
			return fs.SkipDir
		}
		seen++
		if seen > searchMaxSeen || (seen%1000 == 0 && (time.Now().After(deadline) || ctx.Err() != nil)) {
			partial = true
			return errSearchStop
		}
		rank := searchRank(p, words)
		if rank < 0 {
			return nil
		}
		h := searchHit{Path: p, Type: "other", rank: rank}
		if fi, err := d.Info(); err == nil {
			h.Modified = fi.ModTime().UTC().Truncate(time.Second)
			switch m := fi.Mode(); {
			case m.IsDir():
				h.Type = "dir"
			case m.IsRegular():
				h.Type, h.Size = "file", fi.Size()
			case m&fs.ModeSymlink != 0:
				h.Type = "link"
			}
		}
		hits = append(hits, h)
		return nil
	})
	if err != nil && !errors.Is(err, errSearchStop) {
		writeFileError(w, err)
		return
	}
	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].rank != hits[j].rank {
			return hits[i].rank < hits[j].rank
		}
		return strings.ToLower(hits[i].Path) < strings.ToLower(hits[j].Path)
	})
	more := len(hits) > searchMaxResults
	if more {
		hits = hits[:searchMaxResults]
	}
	if hits == nil {
		hits = []searchHit{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"hits": hits, "truncated": more, "partial": partial})
}
