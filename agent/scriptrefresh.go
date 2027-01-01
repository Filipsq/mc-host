package main

import "strings"

// currentScripts are the scripts an entrypoint writes into a container before
// the image starts, by the path it writes each to, as this agent has them.
func currentScripts() map[string]string {
	return map[string]string{
		loginScriptPath:  "#!/bin/bash\n" + packRemoveScript + loginScript + "exit 0\n",
		packScriptPath:   packScript,
		addonsScriptPath: addonsScript,
	}
}

// refreshScripts puts this agent's version of each script into a container's
// entrypoint. The entrypoint is fixed when the container is made, so a fixed
// script never reached servers made before it (MineMenu came back in a
// CurseForge pack after the fix, 2026-12-13). Anything around the scripts stays.
func refreshScripts(entry string) string {
	for path, body := range currentScripts() {
		head := "cat >" + path + " <<'MCHOST'\n"
		i := strings.Index(entry, head)
		if i < 0 {
			continue
		}
		from := i + len(head)
		n := strings.Index(entry[from:], "\nMCHOST\n")
		if n < 0 {
			continue
		}
		entry = entry[:from] + body + entry[from+n+1:]
	}
	return refreshIslandsVersion(entry)
}
