package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

func TestFilesWritePart(t *testing.T) {
	h, _, data := filesAgent(t)
	whole := bytes.Repeat([]byte("abcdefghij"), 30) // 300 bytes
	put := func(offset, end int) int {
		target := "/servers/abc12345/files/part?path=" + q("mods/big.zip") + "&total=300&offset=" + strconv.Itoa(offset)
		return call(t, h, "PUT", target, bytes.NewReader(whole[offset:end])).Code
	}
	if c := put(0, 100); c != 200 {
		t.Fatalf("first part: %d", c)
	}
	if _, err := os.Stat(filepath.Join(data, "mods", "big.zip")); err == nil {
		t.Fatal("file in place before its last part")
	}
	// A failed try that wrote only half of the second part, then the part again.
	if c := put(100, 150); c != 200 {
		t.Fatalf("half part: %d", c)
	}
	if c := put(100, 200); c != 200 {
		t.Fatalf("part sent again: %d", c)
	}
	// A part past what arrived can't be placed.
	if c := call(t, h, "PUT", "/servers/abc12345/files/part?path="+q("mods/big.zip")+"&total=300&offset=250", bytes.NewReader(whole[250:])).Code; c != 409 {
		t.Fatalf("gap: %d", c)
	}
	if c := put(200, 300); c != 200 {
		t.Fatalf("last part: %d", c)
	}
	got, err := os.ReadFile(filepath.Join(data, "mods", "big.zip"))
	if err != nil || !bytes.Equal(got, whole) {
		t.Fatalf("file = %q, %v", got, err)
	}
	if _, err := os.Stat(filepath.Join(data, "mods", ".big.zip.part")); err == nil {
		t.Fatal("part file left behind")
	}
	// More than the parts say, or over the upload limit.
	if c := call(t, h, "PUT", "/servers/abc12345/files/part?path=x&total=5&offset=0", bytes.NewReader(make([]byte, 10))).Code; c != 400 {
		t.Fatalf("body over total: %d", c)
	}
	if c := call(t, h, "PUT", "/servers/abc12345/files/part?path=x&total="+strconv.Itoa(2<<20)+"&offset=0", bytes.NewReader(make([]byte, 10))).Code; c != 413 {
		t.Fatalf("over limit: %d", c)
	}
}
