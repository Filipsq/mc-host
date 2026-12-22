package main

import (
	"os"
	"testing"
	"time"
)

func TestBackupMaking(t *testing.T) {
	a := &agent{backupDir: t.TempDir()}
	if got := a.backupMaking("srv"); got != 0 {
		t.Fatalf("no backups yet: got %d", got)
	}
	if err := os.MkdirAll(a.backupPath("srv"), 0o755); err != nil {
		t.Fatal(err)
	}
	for name, size := range map[string]int{"20261222-200000.tar.gz": 900, "20261222-210000.tar.gz.partial": 300} {
		if err := os.WriteFile(a.backupPath("srv", name), make([]byte, size), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if got := a.backupMaking("srv"); got != 300 {
		t.Errorf("being made: got %d, want 300", got)
	}
	old := time.Now().Add(-time.Hour)
	if err := os.Chtimes(a.backupPath("srv", "20261222-210000.tar.gz.partial"), old, old); err != nil {
		t.Fatal(err)
	}
	if got := a.backupMaking("srv"); got != 0 {
		t.Errorf("left behind: got %d, want 0", got)
	}
}
