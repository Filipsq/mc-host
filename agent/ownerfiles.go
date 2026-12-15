package main

import (
	"bufio"
	"io"
	"slices"
	"strings"
)

// A mod pack's installer puts the pack's own files back on every start, so an
// owner who fixed a script or a config in Pliki saw the fix gone after a
// restart (RAD3: kubejs/server_scripts/startingItems.js, 2026-12-15), and a
// mod deleted there came back. On a pack server the agent keeps a copy of what
// the owner saves in the pack's folders, and a list of what they delete;
// packRemoveScript puts both back over the installed pack before each start.
const (
	ownerDir     = ".mchost-owner"
	ownerKeep    = ownerDir + "/keep"
	ownerDeleted = ownerDir + "/deleted"
	ownerKeepMax = 1 << 20 // the panel's editor opens files up to 1 MB
)

// ownerKeptDirs are the pack folders whose edits are kept; ownerDeletedDirs
// also those whose deletions are (an owner's own jar in mods/ isn't the pack's).
var (
	ownerKeptDirs    = []string{"config", "defaultconfigs", "kubejs", "scripts"}
	ownerDeletedDirs = append([]string{"mods"}, ownerKeptDirs...)
)

func topDir(name string) string {
	top, _, _ := strings.Cut(name, "/")
	return top
}

// isPack tells a mod pack server by the list packRemoveScript writes on every start.
func (s *serverFiles) isPack() bool {
	_, err := s.root.Lstat(".mchost-pack-removed")
	return err == nil
}

// keepOwnerEdit keeps a copy of a file the owner just saved, so the next start
// puts it back over the pack's.
func (s *serverFiles) keepOwnerEdit(name string) {
	if !strings.Contains(name, "/") || !slices.Contains(ownerKeptDirs, topDir(name)) || !s.isPack() {
		return
	}
	s.forgetOwnerDelete(name)
	keep := ownerKeep + "/" + name
	f, err := s.root.Open(name)
	if err != nil {
		return
	}
	defer f.Close()
	if fi, err := f.Stat(); err != nil || !fi.Mode().IsRegular() || fi.Size() > ownerKeepMax {
		s.root.RemoveAll(keep) // too big to keep; the pack's wins again
		return
	}
	s.writeFile(keep, f)
}

// noteOwnerDelete remembers a file or folder the owner deleted, so the next
// start deletes it again after the pack puts it back.
func (s *serverFiles) noteOwnerDelete(name string) {
	if !strings.Contains(name, "/") || !slices.Contains(ownerDeletedDirs, topDir(name)) || !s.isPack() {
		return
	}
	s.root.RemoveAll(ownerKeep + "/" + name)
	list := s.ownerDeletes()
	if slices.Contains(list, name) {
		return
	}
	s.writeOwnerDeletes(append(list, name))
}

// forgetOwnerDelete takes a path off the deleted list once the owner saves it again.
func (s *serverFiles) forgetOwnerDelete(name string) {
	list := s.ownerDeletes()
	kept := slices.DeleteFunc(slices.Clone(list), func(p string) bool { return p == name || strings.HasPrefix(name, p+"/") })
	if len(kept) != len(list) {
		s.writeOwnerDeletes(kept)
	}
}

func (s *serverFiles) ownerDeletes() []string {
	f, err := s.root.Open(ownerDeleted)
	if err != nil {
		return nil
	}
	defer f.Close()
	var list []string
	sc := bufio.NewScanner(io.LimitReader(f, 1<<20))
	for sc.Scan() {
		if p := strings.TrimSpace(sc.Text()); p != "" {
			list = append(list, p)
		}
	}
	return list
}

func (s *serverFiles) writeOwnerDeletes(list []string) {
	if len(list) == 0 {
		s.root.Remove(ownerDeleted)
		return
	}
	s.writeFile(ownerDeleted, strings.NewReader(strings.Join(list, "\n")+"\n"))
}

// ownerFilesScript is the part of packRemoveScript that puts the owner's
// changes back over the installed pack.
const ownerFilesScript = `if [ -d ` + ownerKeep + ` ]; then
  (cd ` + ownerKeep + ` && find . -type f) | while read -r f; do
    f=${f#./}
    case "$f" in /*|*..*) continue ;; esac
    cmp -s "` + ownerKeep + `/$f" "$f" && continue
    mkdir -p "$(dirname "$f")" && cp "` + ownerKeep + `/$f" "$f" && echo "[mchost] kept your change to $f (the pack puts its own version back on every start)"
  done
fi
if [ -f ` + ownerDeleted + ` ]; then
  while read -r f; do
    case "$f" in ""|/*|*..*) continue ;; esac
    [ -e "$f" ] && rm -rf -- "$f" && echo "[mchost] removed $f again (you deleted it; the pack puts it back on every start)"
  done <` + ownerDeleted + `
fi
`
