package main

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// What an owner deletes in Pliki goes to the server's trash for a few days, so
// a wrong click can be taken back. The trash is a hidden folder in the server's
// own files: moving there is instant and it counts towards the plan's disk.
// When the files and the trash together no longer fit, the trash is emptied
// first (measureDisk in disk.go). Each thing has a folder of its own there,
// "<when>-<random>", with the thing as "item" and where it was in "path".

const (
	trashDir     = ".mchosting-kosz"
	trashKeep    = 3 * 24 * time.Hour
	trashListMax = 300
)

var trashID = regexp.MustCompile(`^(\d{10})-[0-9a-f]{12}$`)

type trashEntry struct {
	ID      string    `json:"id"`
	Path    string    `json:"path"`
	Type    string    `json:"type"` // dir or file
	Size    int64     `json:"size"` // files only
	Deleted time.Time `json:"deleted"`
}

// trash moves a file or folder to the trash.
func (s *serverFiles) trash(name string, now time.Time) error {
	suffix := make([]byte, 6)
	_, _ = rand.Read(suffix)
	dir := path.Join(trashDir, fmt.Sprintf("%010d-%s", now.Unix(), hex.EncodeToString(suffix)))
	if _, err := s.writeFile(dir+"/path", strings.NewReader(name)); err != nil {
		return err
	}
	if err := s.root.Rename(name, dir+"/item"); err != nil {
		s.root.RemoveAll(dir)
		return err
	}
	return nil
}

// trashIDs lists what is in the trash, oldest first.
func (s *serverFiles) trashIDs() []string {
	f, err := s.root.Open(trashDir)
	if err != nil {
		return nil
	}
	defer f.Close()
	names, _ := f.Readdirnames(-1)
	names = slices.DeleteFunc(names, func(n string) bool { return !trashID.MatchString(n) })
	slices.Sort(names)
	return names
}

func trashedAt(id string) time.Time {
	sec, _ := strconv.ParseInt(id[:10], 10, 64)
	return time.Unix(sec, 0).UTC()
}

// trashPath is where a thing in the trash was, as cleanPath would give it.
func (s *serverFiles) trashPath(id string) (string, error) {
	f, err := s.root.Open(path.Join(trashDir, id, "path"))
	if err != nil {
		return "", err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, 1025))
	if err != nil {
		return "", err
	}
	// The game can write in this folder too, so the name isn't trusted.
	name, err := cleanPath(string(b))
	if err == nil && name == "." {
		err = errBadPath
	}
	return name, err
}

// purgeTrash deletes for good what has been in the trash for trashKeep.
func (s *serverFiles) purgeTrash(now time.Time) {
	for _, id := range s.trashIDs() {
		if now.Sub(trashedAt(id)) < trashKeep {
			return
		}
		if err := s.root.RemoveAll(path.Join(trashDir, id)); err != nil {
			log.Printf("trash %s/%s: %v", s.id, id, err)
		}
	}
}

func (a *agent) trashList(w http.ResponseWriter, r *http.Request) {
	_, s, ok := a.filesFrom(w, r)
	if !ok {
		return
	}
	defer s.Close()
	entries := []trashEntry{}
	ids := s.trashIDs()
	slices.Reverse(ids) // newest first
	for _, id := range ids {
		if len(entries) == trashListMax {
			break
		}
		name, err := s.trashPath(id)
		if err != nil {
			continue
		}
		fi, err := s.root.Lstat(path.Join(trashDir, id, "item"))
		if err != nil {
			continue
		}
		e := trashEntry{ID: id, Path: name, Type: "dir", Deleted: trashedAt(id)}
		if !fi.IsDir() {
			e.Type, e.Size = "file", fi.Size()
		}
		entries = append(entries, e)
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries, "keepDays": int(trashKeep.Hours() / 24)})
}

// trashRestore puts a thing back where it was, never over something there now.
func (a *agent) trashRestore(w http.ResponseWriter, r *http.Request) {
	a.filesChange(w, r, func(s *serverFiles) (any, error) {
		id := r.PathValue("item")
		if !trashID.MatchString(id) {
			return nil, errBadPath
		}
		name, err := s.trashPath(id)
		if err != nil {
			return nil, err
		}
		if _, err := s.root.Lstat(name); err == nil {
			return nil, errExists
		}
		if err := s.mkdirAll(path.Dir(name)); err != nil {
			return nil, err
		}
		if err := s.root.Rename(path.Join(trashDir, id, "item"), name); err != nil {
			return nil, err
		}
		s.root.RemoveAll(path.Join(trashDir, id))
		s.forgetOwnerDelete(name) // ownerfiles.go
		return map[string]string{"path": name}, nil
	})
}

func (a *agent) trashEmpty(w http.ResponseWriter, r *http.Request) {
	a.filesChange(w, r, func(s *serverFiles) (any, error) {
		if err := s.root.RemoveAll(trashDir); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return nil, err
		}
		return nil, nil
	})
}
