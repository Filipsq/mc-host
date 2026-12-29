package main

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func TestServerListAsksAboutStoppedServersOnce(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "docker.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	state := map[string]string{"c1": "running", "c2": "running", "c3": "exited"}
	var asked []string
	fake := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet { // CreateContainer
			w.WriteHeader(201)
			return
		}
		var f struct{ ID []string }
		json.Unmarshal([]byte(r.URL.Query().Get("filters")), &f)
		all := r.URL.Query().Get("all") == "1"
		kind := "running"
		if f.ID != nil {
			kind = "ids"
		} else if all {
			kind = "all"
		}
		asked = append(asked, kind)
		list := []map[string]any{}
		for _, id := range []string{"c1", "c2", "c3", "c4"} {
			if s := state[id]; s != "" && (all || s == "running") && (f.ID == nil || slices.Contains(f.ID, id)) {
				list = append(list, map[string]any{"Id": id, "State": s, "Labels": map[string]string{"mchost.server": id}})
			}
		}
		writeJSON(w, 200, list)
	})}
	go fake.Serve(ln)
	t.Cleanup(func() { fake.Close() })
	a := &agent{docker: NewDocker(sock)}
	look := func(want string, kinds ...string) {
		t.Helper()
		asked = nil
		a.forgetServerList()
		list, err := a.listServers(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		got := ""
		for _, c := range list {
			got += c.ID + ":" + c.State + " "
		}
		if got != want || !slices.Equal(asked, kinds) {
			t.Fatalf("got %q asking %q, want %q asking %q", got, asked, want, kinds)
		}
	}
	look("c1:running c2:running c3:exited ", "all")
	look("c1:running c2:running c3:exited ", "running")
	state["c2"] = "exited"
	look("c1:running c2:exited c3:exited ", "running", "ids")
	state["c3"] = "running"
	look("c1:running c2:exited c3:running ", "running")
	delete(state, "c1") // removed behind the agent's back while it ran
	look("c2:exited c3:running ", "running", "ids", "all")
	state["c4"] = "running" // unknown
	look("c2:exited c3:running c4:running ", "running", "all")
	state["c1"] = "created" // made by the agent
	if err := a.docker.CreateContainer(context.Background(), "mc-c1", nil); err != nil {
		t.Fatal(err)
	}
	look("c1:created c2:exited c3:running c4:running ", "all")
	delete(state, "c2")
	a.serverList.fullAt = time.Now().Add(-serverListFull)
	look("c1:created c3:running c4:running ", "all")
}
