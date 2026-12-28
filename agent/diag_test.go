package main

import (
	"compress/gzip"
	"encoding/json"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const testContainer = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

func TestParseProcess(t *testing.T) {
	p, ok := parseProcess("42 (Server (x) thread) D 1 42 42 0 -1 4194560 100 0 0 0 250 50 0 0 20 0 80 0 777 7516192768 262144 18446744073709551615")
	if !ok || p.name != "Server (x) thread" || p.state != "D" || p.ticks != 300 || p.started != 777 || p.rssMb != int64(262144*os.Getpagesize())>>20 {
		t.Fatalf("%v %+v", ok, p)
	}
	if _, ok := parseProcess("garbage"); ok {
		t.Fatal("garbage taken")
	}
}

func TestCPUSince(t *testing.T) {
	got := cpuTimes{160, 0, 20, 110, 5, 0, 0, 5}.since(cpuTimes{100, 0, 10, 90, 0, 0, 0, 0})
	if got["busy"] != 70 || got["wait"] != 5 || got["steal"] != 5 {
		t.Fatal(got)
	}
}

func TestParseKernel(t *testing.T) {
	booted := time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC)
	l, ok := parseKernel("6,1234,90000000,-;Out of memory: Killed process 77 (java) total-vm:1kB\n SUBSYSTEM=x", "boot", booted)
	if !ok || l.Seq != 1234 || !l.Time.Equal(booted.Add(90*time.Second)) || l.Text != "Out of memory: Killed process 77 (java) total-vm:1kB" {
		t.Fatalf("%v %+v", ok, l)
	}
	if _, ok := parseKernel("4,1,1,-;[UFW BLOCK] IN=eth0 SRC=1.2.3.4", "boot", booted); ok {
		t.Fatal("firewall line kept")
	}
	var k kernelLog
	if !k.add(l) || k.add(l) || len(k.lines) != 1 {
		t.Fatal("the same message is kept once")
	}
}

// Docker hanging, as on n4: the machine's numbers still come, with servers named from the last list.
func TestDiagWithStuckDocker(t *testing.T) {
	_, a, _ := filesAgent(t)
	proc := t.TempDir()
	os.MkdirAll(filepath.Join(proc, "77"), 0o755)
	os.WriteFile(filepath.Join(proc, "77", "stat"), []byte("77 (java) R 1 1 1 0 -1 0 0 0 0 0 5 5 0 0 20 0 80 0 7 1 262144 0"), 0o644)
	os.WriteFile(filepath.Join(proc, "77", "cgroup"), []byte("0::/../docker-"+testContainer+".scope\n"), 0o644)
	os.WriteFile(filepath.Join(proc, "stat"), []byte("cpu  1 0 0 1 0 0 0 0 0 0\n"), 0o644)
	was := procDir
	procDir = proc
	defer func() { procDir = was }()

	sock := filepath.Join(t.TempDir(), "d.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	stuck := &http.Server{Handler: http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { <-r.Context().Done() })}
	go stuck.Serve(ln)
	defer stuck.Close()
	a.docker = NewDocker(sock)
	a.serverList.list = []containerSummary{{ID: testContainer, State: "running", Labels: map[string]string{"mchost.server": "abc12345", "mchost.autostop": "true"}}}
	a.kernel.add(kernelLine{Text: "oom-kill:task_memcg=/system.slice/docker-" + testContainer + ".scope", Seq: 1})

	at := time.Now()
	rec := call(t, a.routes(), "GET", "/diag", nil)
	if took := time.Since(at); took > diagDockerMax+2*time.Second {
		t.Fatalf("took %s", took)
	}
	var d diagMachine
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil || rec.Code != 200 {
		t.Fatal(rec.Code, err)
	}
	if d.Docker.Error == "" || len(d.Servers) != 1 || d.Servers[0].ID != "abc12345" || !d.Servers[0].Free || d.Servers[0].MemMb == 0 {
		t.Fatalf("%+v", d)
	}
	if len(d.Kernel) != 1 || !strings.Contains(d.Kernel[0].Text, "server:abc12345") || d.Containers["running"] != 1 {
		t.Fatalf("%+v %+v", d.Kernel, d.Containers)
	}
}

func TestDiagServerFiles(t *testing.T) {
	h, _, data := filesAgent(t)
	write := func(name, text string) {
		p := filepath.Join(data, name)
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("world/level.dat", "x")
	write("world/region/r.0.0.mca", strings.Repeat("x", 3<<20))
	write("logs/latest.log", "one\nTimed Out\nthree\nfour\n")
	write("crash-reports/crash-1-server.txt", "---- Crash ----\nDescription: boom\nend\n")
	write("server.properties", "rcon.password=hunter2\n")
	f, _ := os.Create(filepath.Join(data, "logs", "2026-12-27-1.log.gz"))
	z := gzip.NewWriter(f)
	z.Write([]byte("yesterday\n"))
	z.Close()
	f.Close()

	var d diagFiles
	json.Unmarshal(call(t, h, "GET", "/diag/servers/abc12345", nil).Body.Bytes(), &d)
	if !d.Here || d.SizeMb != 3 || len(d.Worlds) != 1 || d.Worlds[0].Path != "world" || d.Worlds[0].SizeMb != 3 || len(d.CrashReports) != 1 {
		t.Fatalf("%+v", d)
	}
	d = diagFiles{}
	json.Unmarshal(call(t, h, "GET", "/diag/servers/zzz99999", nil).Body.Bytes(), &d)
	if d.Here {
		t.Fatal("files of a server that isn't here")
	}

	lines := func(query string) string {
		var out struct{ Lines []string }
		json.Unmarshal(call(t, h, "GET", "/diag/servers/abc12345/log?"+query, nil).Body.Bytes(), &out)
		return strings.Join(out.Lines, "|")
	}
	for query, want := range map[string]string{
		"lines=2":                   "three|four",
		"q=timed+out%7Cfour":        "Timed Out|four",
		"file=crash&lines=2":        "---- Crash ----|Description: boom",
		"file=previous":             "yesterday",
		"file=jvm":                  "",
		"file=../server.properties": "",
	} {
		if got := lines(query); got != want {
			t.Errorf("%s: %q, want %q", query, got, want)
		}
	}
	// A log that is a link out of the server's files isn't followed.
	secret := filepath.Join(t.TempDir(), "secret")
	os.WriteFile(secret, []byte("secret\n"), 0o644)
	os.Remove(filepath.Join(data, "logs", "latest.log"))
	os.Symlink(secret, filepath.Join(data, "logs", "latest.log"))
	if got := lines(""); got != "" {
		t.Fatalf("followed a link: %q", got)
	}
}

func TestRotatingLog(t *testing.T) {
	p := filepath.Join(t.TempDir(), "agent.log")
	l, err := newRotatingLog(p)
	if err != nil {
		t.Fatal(err)
	}
	l.Write([]byte("old\n"))
	l.size = agentLogMax
	l.Write([]byte("new\n"))
	now, _ := os.ReadFile(p)
	old, _ := os.ReadFile(p + ".1")
	if string(now) != "new\n" || string(old) != "old\n" {
		t.Fatalf("%q %q", now, old)
	}
}
