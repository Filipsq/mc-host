package main

import (
	"errors"
	"io/fs"
	"log"
	"net/http"
	"os"
	"strings"
)

// The owner may protect one backup, e.g. from before a big change: new backups
// don't push it out. It takes one of the plan's places and counts in the
// server's backup budget. Its name is in BACKUP_DIR/<server id>/kept.

const keptFile = "kept"

// keptBackup is the protected backup's file name, "" when there is none.
func (a *agent) keptBackup(id string) string {
	b, err := os.ReadFile(a.backupPath(id, keptFile))
	if err != nil {
		return ""
	}
	name := strings.TrimSpace(string(b))
	if !backupFile.MatchString(name) {
		return ""
	}
	return name
}

// backupsToDrop picks which of list (newest first) go: the newest always
// stays, and so does the protected one if protect is set (a plan with two places
// or more: with one, new backups would have nowhere to go). The
// others stay while there are places left and all of them fit in budget bytes
// (0: no budget). A plan without backups keeps none.
func backupsToDrop(list []backupInfo, keep int, budget int64, protect bool) (drop []backupInfo) {
	var sum int64
	places := keep
	stays := func(i int) bool { return protect && i > 0 && list[i].Kept }
	for i, b := range list {
		if stays(i) {
			sum += b.Size
			places--
		}
	}
	full := false
	for i, b := range list {
		if stays(i) {
			continue
		}
		if keep <= 0 || i > 0 && (full || places <= 0 || (budget > 0 && sum+b.Size > budget)) {
			full = true
			drop = append(drop, b)
			continue
		}
		sum += b.Size
		places--
	}
	return drop
}

// PUT protects a backup (instead of the one protected before), DELETE stops protecting it.
func (a *agent) backupKeep(w http.ResponseWriter, r *http.Request) {
	id, file, ok := a.backupFileFrom(w, r)
	if !ok {
		return
	}
	unlock, ok := a.tryLockServer(id)
	if !ok {
		writeFileError(w, errBusy)
		return
	}
	defer unlock()
	var err error
	if r.Method == http.MethodDelete {
		if a.keptBackup(id) == file {
			err = os.Remove(a.backupPath(id, keptFile))
		}
	} else if _, err = os.Stat(a.backupPath(id, file)); err == nil {
		tmp := a.backupPath(id, "."+keptFile+".tmp")
		if err = os.WriteFile(tmp, []byte(file+"\n"), 0o644); err == nil {
			err = os.Rename(tmp, a.backupPath(id, keptFile))
		}
	}
	if errors.Is(err, fs.ErrNotExist) {
		writeError(w, http.StatusNotFound, errBackupNotFound.Error())
		return
	} else if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	log.Printf("backup %s/%s protected: %v", id, file, r.Method != http.MethodDelete)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
