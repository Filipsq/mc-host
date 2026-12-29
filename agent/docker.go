package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
)

// Docker is a minimal client for the Docker Engine API over its unix socket.
// We only need a handful of endpoints, so this avoids pulling in the full SDK.
type Docker struct {
	http    *http.Client
	changes atomic.Int64 // server containers made or removed (servercache.go)
}

var errNotFound = errors.New("not found")

func NewDocker(socket string) *Docker {
	return &Docker{http: &http.Client{Transport: &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", socket)
		},
	}}}
}

func (d *Docker) do(ctx context.Context, method, path string, query url.Values, body any) (*http.Response, error) {
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		r = bytes.NewReader(b)
	}
	u := "http://docker" + path
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, u, r)
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := d.http.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode == http.StatusNotFound {
		resp.Body.Close()
		return nil, errNotFound
	}
	if resp.StatusCode >= 300 && resp.StatusCode != http.StatusNotModified {
		defer resp.Body.Close()
		msg, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("docker %s %s: %d %s", method, path, resp.StatusCode, strings.TrimSpace(string(msg)))
	}
	return resp, nil
}

// call runs a request and decodes a JSON response into out (if non-nil).
func (d *Docker) call(ctx context.Context, method, path string, query url.Values, body, out any) error {
	resp, err := d.do(ctx, method, path, query, body)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if out == nil {
		_, err = io.Copy(io.Discard, resp.Body)
		return err
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

func (d *Docker) ImageExists(ctx context.Context, image string) (bool, error) {
	err := d.call(ctx, http.MethodGet, "/images/"+image+"/json", nil, nil, nil)
	if errors.Is(err, errNotFound) {
		return false, nil
	}
	return err == nil, err
}

// PullImage pulls image:tag and waits until the pull finishes.
func (d *Docker) PullImage(ctx context.Context, image string) error {
	name, tag, _ := strings.Cut(image, ":")
	if tag == "" {
		tag = "latest"
	}
	resp, err := d.do(ctx, http.MethodPost, "/images/create", url.Values{"fromImage": {name}, "tag": {tag}}, nil)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	// The body is a stream of JSON progress messages; errors arrive in-band.
	dec := json.NewDecoder(resp.Body)
	for {
		var msg struct {
			Error string `json:"error"`
		}
		if err := dec.Decode(&msg); err == io.EOF {
			return nil
		} else if err != nil {
			return err
		}
		if msg.Error != "" {
			return fmt.Errorf("pull %s: %s", image, msg.Error)
		}
	}
}

func (d *Docker) CreateContainer(ctx context.Context, name string, spec map[string]any) error {
	defer d.changed(name)
	return d.call(ctx, http.MethodPost, "/containers/create", url.Values{"name": {name}}, spec, nil)
}

// EnsureNetwork creates the bridge network with these options unless it exists.
func (d *Docker) EnsureNetwork(ctx context.Context, name string, options map[string]string) error {
	err := d.call(ctx, http.MethodGet, "/networks/"+name, nil, nil, nil)
	if !errors.Is(err, errNotFound) {
		return err
	}
	return d.call(ctx, http.MethodPost, "/networks/create", nil, map[string]any{"Name": name, "Driver": "bridge", "Options": options}, nil)
}

func (d *Docker) StartContainer(ctx context.Context, name string) error {
	return d.call(ctx, http.MethodPost, "/containers/"+name+"/start", nil, nil, nil)
}

// StopContainer asks the server to shut down cleanly, giving it time to save the world.
func (d *Docker) StopContainer(ctx context.Context, name string, timeoutSec int) error {
	return d.call(ctx, http.MethodPost, "/containers/"+name+"/stop", url.Values{"t": {fmt.Sprint(timeoutSec)}}, nil, nil)
}

// KillContainer ends a server at once, without saving: for one stuck in a
// long start or shutdown (e.g. a big modpack still loading). One already off
// is fine. Docker counts a kill as a manual stop, so on-failure doesn't start it again.
func (d *Docker) KillContainer(ctx context.Context, name string) error {
	resp, err := d.do(ctx, http.MethodPost, "/containers/"+name+"/kill", nil, nil)
	if err != nil {
		if strings.Contains(err.Error(), ": 409 ") {
			return nil // not running
		}
		return err
	}
	resp.Body.Close()
	return nil
}

// RemoveContainer removes a container and the unnamed volumes its image asked
// for (Terraria's images declare a few the servers don't use); the named
// volume holding a server's world stays.
func (d *Docker) RemoveContainer(ctx context.Context, name string) error {
	defer d.changed(name)
	return d.call(ctx, http.MethodDelete, "/containers/"+name, url.Values{"force": {"true"}, "v": {"true"}}, nil, nil)
}

// RunOnce runs a short-lived container to completion and removes it,
// returning its exit code and the last lines of its output.
func (d *Docker) RunOnce(ctx context.Context, name string, spec map[string]any) (int, string, error) {
	// A container left over from an interrupted run would block the name.
	if err := d.RemoveContainer(ctx, name); err != nil && !errors.Is(err, errNotFound) {
		return 0, "", err
	}
	if err := d.CreateContainer(ctx, name, spec); err != nil {
		return 0, "", err
	}
	defer d.RemoveContainer(context.Background(), name)
	if err := d.StartContainer(ctx, name); err != nil {
		return 0, "", err
	}
	var res struct {
		StatusCode int `json:"StatusCode"`
	}
	if err := d.call(ctx, http.MethodPost, "/containers/"+name+"/wait", nil, nil, &res); err != nil {
		return 0, "", err
	}
	var out strings.Builder
	_ = d.Logs(ctx, name, LogOptions{Tail: 20}, func(line string) error {
		out.WriteString(line + "\n")
		return nil
	})
	return res.StatusCode, strings.TrimSpace(out.String()), nil
}

// VolumeMountpoint returns where the volume's files are on the host.
func (d *Docker) VolumeMountpoint(ctx context.Context, name string) (string, error) {
	var v struct {
		Mountpoint string `json:"Mountpoint"`
	}
	err := d.call(ctx, http.MethodGet, "/volumes/"+name, nil, nil, &v)
	return v.Mountpoint, err
}

func (d *Docker) RemoveVolume(ctx context.Context, name string) error {
	return d.call(ctx, http.MethodDelete, "/volumes/"+name, url.Values{"force": {"true"}}, nil, nil)
}

type ContainerInfo struct {
	State struct {
		Status     string `json:"Status"`
		StartedAt  string `json:"StartedAt"`
		FinishedAt string `json:"FinishedAt"`
		ExitCode   int    `json:"ExitCode"`
		OOMKilled  bool   `json:"OOMKilled"`
		Health     *struct {
			Status string `json:"Status"`
		} `json:"Health"`
	} `json:"State"`
	Config struct {
		Tty    bool              `json:"Tty"`
		Labels map[string]string `json:"Labels"`
		Env    []string          `json:"Env"`
	} `json:"Config"`
	HostConfig struct {
		Memory       int64 `json:"Memory"` // bytes
		NanoCpus     int64 `json:"NanoCpus"`
		PortBindings map[string][]struct {
			HostPort string `json:"HostPort"`
		} `json:"PortBindings"`
	} `json:"HostConfig"`
	RestartCount    int `json:"RestartCount"`
	NetworkSettings struct {
		Networks map[string]struct {
			IPAddress string `json:"IPAddress"`
		} `json:"Networks"`
	} `json:"NetworkSettings"`
}

// IP returns the container's address on its Docker network, if it has one.
func (c *ContainerInfo) IP() string {
	for _, n := range c.NetworkSettings.Networks {
		if n.IPAddress != "" {
			return n.IPAddress
		}
	}
	return ""
}

func (d *Docker) InspectContainer(ctx context.Context, name string) (*ContainerInfo, error) {
	var info ContainerInfo
	if err := d.call(ctx, http.MethodGet, "/containers/"+name+"/json", nil, nil, &info); err != nil {
		return nil, err
	}
	return &info, nil
}

type LogOptions struct {
	Tail       int   // last N lines; 0 = all
	Follow     bool  // keep streaming new lines
	Since      int64 // unix seconds; 0 = from the start
	Timestamps bool  // prefix each line with an RFC 3339 timestamp
}

// Logs streams container output line by line to fn until ctx ends or (without Follow) the log is read.
func (d *Docker) Logs(ctx context.Context, name string, opts LogOptions, fn func(line string) error) error {
	info, err := d.InspectContainer(ctx, name)
	if err != nil {
		return err
	}
	q := url.Values{"stdout": {"1"}, "stderr": {"1"}, "tail": {"all"}}
	if opts.Tail > 0 {
		q.Set("tail", fmt.Sprint(opts.Tail))
	}
	if opts.Follow {
		q.Set("follow", "1")
	}
	if opts.Since > 0 {
		q.Set("since", fmt.Sprint(opts.Since))
	}
	if opts.Timestamps {
		q.Set("timestamps", "1")
	}
	resp, err := d.do(ctx, http.MethodGet, "/containers/"+name+"/logs", q, nil)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	var r io.Reader = resp.Body
	if !info.Config.Tty {
		// Without a TTY Docker multiplexes stdout/stderr with 8-byte frame headers.
		pr, pw := io.Pipe()
		go func() { pw.CloseWithError(demux(resp.Body, pw)) }()
		r = pr
	}
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		if err := fn(strings.TrimRight(sc.Text(), "\r")); err != nil {
			return err
		}
	}
	if ctx.Err() != nil {
		return nil
	}
	return sc.Err()
}

// Exec runs cmd inside the container and returns its combined output.
func (d *Docker) Exec(ctx context.Context, name string, cmd []string) (string, error) {
	return d.exec(ctx, name, "", cmd)
}

// ExecRoot is Exec as root, whatever user the image runs as.
func (d *Docker) ExecRoot(ctx context.Context, name string, cmd []string) (string, error) {
	return d.exec(ctx, name, "0", cmd)
}

func (d *Docker) exec(ctx context.Context, name, user string, cmd []string) (string, error) {
	var created struct {
		ID string `json:"Id"`
	}
	err := d.call(ctx, http.MethodPost, "/containers/"+name+"/exec", nil, map[string]any{
		"Cmd": cmd, "User": user, "AttachStdout": true, "AttachStderr": true,
	}, &created)
	if err != nil {
		return "", err
	}
	resp, err := d.do(ctx, http.MethodPost, "/exec/"+created.ID+"/start", nil, map[string]any{"Detach": false, "Tty": false})
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	var out bytes.Buffer
	if err := demux(resp.Body, &out); err != nil {
		return "", err
	}
	return out.String(), nil
}

// demux strips Docker's stream framing: [type, 0, 0, 0, size(4 bytes BE)] + payload.
func demux(r io.Reader, w io.Writer) error {
	header := make([]byte, 8)
	for {
		if _, err := io.ReadFull(r, header); err == io.EOF {
			return nil
		} else if err != nil {
			return err
		}
		size := int64(binary.BigEndian.Uint32(header[4:]))
		if _, err := io.CopyN(w, r, size); err != nil {
			return err
		}
	}
}

// changed notes that a container was made or removed. The helpers that
// pack backups don't matter.
func (d *Docker) changed(name string) {
	if strings.HasPrefix(name, "mcb-") {
		return
	}
	d.changes.Add(1)
}
