package main

import (
	"errors"
	"io"
	"net/http"
	"os"
	"path"
	"strconv"
)

// Big uploads come in parts (PUT /servers/{id}/files/part), each its own
// short request: one long request for a whole 1 GB zip on a slow home
// connection was cut off by the panel's time limits, and a site update in the
// middle of it lost everything sent so far. A part that fails is simply sent
// again: a part at an offset the file already passed overwrites from there.

var errPartOffset = errors.New("part offset")

// partName is the hidden file a part upload grows in until its last part,
// next to the file it becomes. Always the same name, so a part sent again
// after a failure finds it.
func partName(name string) string {
	return path.Join(path.Dir(name), "."+path.Base(name)+".part")
}

// filesWritePart writes ?offset= of a ?total= byte file; the part that reaches
// total renames it into place.
func (a *agent) filesWritePart(w http.ResponseWriter, r *http.Request) {
	a.filesChange(w, r, func(s *serverFiles) (any, error) {
		q := r.URL.Query()
		name, err := cleanPath(q.Get("path"))
		if err != nil {
			return nil, err
		}
		if name == "." {
			return nil, errIsServerTop
		}
		offset, err1 := strconv.ParseInt(q.Get("offset"), 10, 64)
		total, err2 := strconv.ParseInt(q.Get("total"), 10, 64)
		if err1 != nil || err2 != nil || offset < 0 || total < 0 || offset > total || r.ContentLength < 0 || offset+r.ContentLength > total {
			return nil, errBadPath
		}
		if total > a.uploadMax {
			return nil, errTooBig
		}
		tmp := partName(name)
		var f *os.File
		if offset == 0 {
			// The whole file must fit before the first byte is written.
			room, err := a.quotaRoom(r.Context(), s, name)
			if err != nil {
				return nil, err
			}
			free := a.freeSpace(s)
			switch {
			case total > free || free <= 0:
				return nil, errNoSpace
			case total > room:
				return nil, errQuota
			}
			if err := s.mkdirAll(path.Dir(name)); err != nil {
				return nil, err
			}
			if fi, err := s.root.Lstat(name); err == nil && fi.IsDir() {
				return nil, errNotFile
			}
			if f, err = s.root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644); err != nil {
				return nil, err
			}
			if err := f.Chown(s.uid, s.gid); err != nil {
				f.Close()
				return nil, err
			}
		} else {
			if fi, err := s.root.Lstat(tmp); err != nil || !fi.Mode().IsRegular() || fi.Size() < offset {
				// The earlier parts aren't there (sent to another file, or cleaned up): start again.
				return nil, errPartOffset
			}
			if f, err = s.root.OpenFile(tmp, os.O_WRONLY, 0); err != nil {
				return nil, err
			}
			// The rest of the file must still fit (the part file already counts as used).
			if a.freeSpace(s) < total-offset {
				f.Close()
				return nil, errNoSpace
			}
		}
		// Drops whatever a failed try of this part left after the offset.
		err = f.Truncate(offset)
		if err == nil {
			_, err = f.Seek(offset, io.SeekStart)
		}
		var n int64
		if err == nil {
			n, err = io.Copy(f, http.MaxBytesReader(w, r.Body, total-offset))
		}
		if cerr := f.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			return nil, err
		}
		if offset+n < total {
			return map[string]any{"size": offset + n}, nil
		}
		if fi, err := s.root.Lstat(name); err == nil && fi.IsDir() {
			s.root.Remove(tmp)
			return nil, errNotFile
		}
		if err := s.root.Rename(tmp, name); err != nil {
			return nil, err
		}
		s.keepOwnerEdit(name) // ownerfiles.go
		return map[string]any{"size": total, "done": true}, nil
	})
}
