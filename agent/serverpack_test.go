package main

import (
	"archive/zip"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func serverPackRequest() createRequest {
	return createRequest{
		ID: "abc12345", Name: "Paczka", Edition: "JAVA", MemoryMb: 8192, CPUs: 2, Port: 30001, Hostname: "paczka.mchost.pl", Version: "1.20.1",
		Kind: "modpack", ModpackSource: "curseforge", Modpack: "some-pack", ModpackVersion: "5000001",
		ModpackServerPack: "5000002", ModpackHandFiles: []string{"blocked-mod-1.0.jar", "Other Mod [Forge] 2.jar"},
	}
}

func TestServerPackEnv(t *testing.T) {
	req := serverPackRequest()
	if err := req.validate(); err != nil {
		t.Fatal(err)
	}
	keyed := &agent{idle: 5 * time.Minute, cfKey: "key"}
	spec := keyed.containerSpec(req, imageFor(req.Edition, req.Version, req.Kind))
	env := strings.Join(spec["Env"].([]string), "\n") + "\n"
	for _, want := range []string{"CF_FILE_ID=5000001\n", "MCHOST_CF_SERVERPACK=5000002\n", "MCHOST_CF_HAND=blocked-mod-1.0.jar/Other Mod [Forge] 2.jar\n", "CF_DOWNLOADS_REPO=/data/paczka-curseforge/serwerowa\n"} {
		if !strings.Contains(env, want) {
			t.Errorf("env missing %q:\n%s", want, env)
		}
	}
	entry := spec["Entrypoint"].([]string)
	if !strings.Contains(entry[2], "MCHOST_CF_SERVERPACK") || !strings.HasSuffix(entry[2], "exec /image/scripts/start\n") {
		t.Errorf("entrypoint doesn't fetch the server pack before starting:\n%s", entry[2])
	}

	plain := req
	plain.ModpackServerPack, plain.ModpackHandFiles = "", nil
	spec = keyed.containerSpec(plain, imageFor(plain.Edition, plain.Version, plain.Kind))
	if env := strings.Join(spec["Env"].([]string), "\n"); strings.Contains(env, "MCHOST_CF") || strings.Contains(env, "CF_DOWNLOADS_REPO") {
		t.Errorf("a pack without a server pack gets none:\n%s", env)
	}
	if strings.Contains(spec["Entrypoint"].([]string)[2], "MCHOST_CF_SERVERPACK") {
		t.Error("a pack without a server pack doesn't run the script")
	}
}

func TestServerPackValidate(t *testing.T) {
	for name, change := range map[string]func(*createRequest){
		"folder in name": func(r *createRequest) { r.ModpackHandFiles = []string{"../../etc/passwd"} },
		"dot dot":        func(r *createRequest) { r.ModpackHandFiles = []string{".."} },
		"newline":        func(r *createRequest) { r.ModpackHandFiles = []string{"a\nb.jar"} },
		"no files":       func(r *createRequest) { r.ModpackHandFiles = nil },
		"bad file ID":    func(r *createRequest) { r.ModpackServerPack = "12; rm -rf /" },
		"modrinth pack":  func(r *createRequest) { r.ModpackSource, r.ModpackVersion = "modrinth", "BpTjgzL8" },
		"uploaded zip":   func(r *createRequest) { r.ModpackSource = "curseforge-zip" },
		"too many": func(r *createRequest) {
			r.ModpackHandFiles = make([]string, maxHandFiles+1)
			for i := range r.ModpackHandFiles {
				r.ModpackHandFiles[i] = "m.jar"
			}
		},
	} {
		req := serverPackRequest()
		change(&req)
		if req.validate() == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

// The script against a stand-in curl: it asks the API for the server pack's
// link, downloads it and keeps only the blocked mods; a second start downloads nothing.
func TestServerPackScript(t *testing.T) {
	for _, tool := range []string{"bash", "jq", "unzip"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skip(tool + " not installed")
		}
	}
	dir := t.TempDir()
	data := filepath.Join(dir, "data")
	bin := filepath.Join(dir, "bin")
	if err := os.MkdirAll(bin, 0o755); err != nil {
		t.Fatal(err)
	}

	// The server pack: the blocked mods among others, in folders.
	pack := filepath.Join(dir, "server.zip")
	f, _ := os.Create(pack)
	z := zip.NewWriter(f)
	for name, body := range map[string]string{
		"Pack Server/mods/blocked-mod-1.0.jar":     "blocked",
		"Pack Server/mods/Other Mod [Forge] 2.jar": "other",
		"Pack Server/mods/free-mod.jar":            "free",
		"Pack Server/config/x.toml":                "cfg",
	} {
		w, _ := z.Create(name)
		w.Write([]byte(body))
	}
	z.Close()
	f.Close()

	// curl: the API answer for POSTs, the zip for downloads (only from the CDN with the key); every call logged.
	curl := `#!/bin/bash
echo "$@" >>"` + dir + `/calls"
out=; post=; key=
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out=$2; shift ;;
    -d) post=$2; shift ;;
    -H) [ "$2" = "x-api-key: key" ] && key=1; shift ;;
  esac
  shift
done
[ -n "$key" ] || exit 22
if [ -n "$post" ]; then echo '{"data":[{"id":5000002,"downloadUrl":"https://edge.forgecdn.net/files/5000/2/Server+Pack.zip"}]}'; exit 0; fi
cp "` + pack + `" "$out"
`
	if err := os.WriteFile(filepath.Join(bin, "curl"), []byte(curl), 0o755); err != nil {
		t.Fatal(err)
	}
	script := strings.ReplaceAll(serverPackScript, "/data/", data+"/")
	run := func() string {
		cmd := exec.Command("bash", "-c", script)
		cmd.Env = append(os.Environ(), "PATH="+bin+":"+os.Getenv("PATH"), "CF_API_KEY=key",
			"MCHOST_CF_SERVERPACK=5000002", "MCHOST_CF_HAND=blocked-mod-1.0.jar/Other Mod [Forge] 2.jar")
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("script failed: %v\n%s", err, out)
		}
		return string(out)
	}

	out := run()
	if !strings.Contains(out, "took 2 mods") {
		t.Errorf("first start: %s", out)
	}
	repo := filepath.Join(data, "paczka-curseforge", "serwerowa")
	entries, _ := os.ReadDir(repo)
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	if strings.Join(names, ",") != "Other Mod [Forge] 2.jar,blocked-mod-1.0.jar" {
		t.Errorf("repo holds %v, want just the two blocked mods", names)
	}
	if leftovers, _ := filepath.Glob(filepath.Join(data, "paczka-curseforge", ".serwerowa*")); len(leftovers) > 0 {
		t.Errorf("download left behind: %v", leftovers)
	}
	calls, _ := os.ReadFile(filepath.Join(dir, "calls"))
	if !strings.Contains(string(calls), "Server%2BPack.zip") {
		t.Errorf("a + in the link must be escaped:\n%s", calls)
	}

	os.Remove(filepath.Join(dir, "calls"))
	if out := run(); out != "" {
		t.Errorf("second start should do nothing, said: %s", out)
	}
	if _, err := os.Stat(filepath.Join(dir, "calls")); err == nil {
		t.Error("second start downloaded again")
	}
}
