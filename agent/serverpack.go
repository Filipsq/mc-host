package main

import (
	"errors"
	"regexp"
	"strings"
)

// Some CurseForge packs hold mods whose authors let others download them only
// on CurseForge: those files have no download link, and the image stops and
// asks for them by hand. Many packs also have an official server pack on
// CurseForge, made by the pack's author with every mod inside, which others may
// download. For such a pack the panel sends the server pack's file ID and the
// names of the blocked mods (src/lib/curseforge.ts); before the image starts,
// serverPackScript downloads the server pack from CurseForge and keeps just
// those mods in serverPackRepo, where the image looks for them
// (CF_DOWNLOADS_REPO). Everything still comes from CurseForge.

const (
	serverPackRepo = "/data/" + packUploadDir + "/serwerowa"
	maxHandFiles   = 300
)

// A mod's file name as CurseForge gives it: no folders, nothing the script can't pass on.
var validHandFile = regexp.MustCompile(`^[^/\\\x00\n]{1,200}$`)

// validServerPack checks the server pack fields: both or neither, only on a CurseForge pack the image downloads.
func validServerPack(req *createRequest) error {
	if req.ModpackServerPack == "" && len(req.ModpackHandFiles) == 0 {
		return nil
	}
	switch {
	case req.Kind != "modpack" || req.ModpackSource != "curseforge":
		return errors.New("modpackServerPack is for a CurseForge modpack the image downloads")
	case !validCurseFile.MatchString(req.ModpackServerPack):
		return errors.New("modpackServerPack must be a CurseForge file ID")
	case len(req.ModpackHandFiles) == 0 || len(req.ModpackHandFiles) > maxHandFiles:
		return errors.New("modpackHandFiles must name 1 to 300 files")
	}
	for _, f := range req.ModpackHandFiles {
		if !validHandFile.MatchString(f) || f == "." || f == ".." {
			return errors.New("modpackHandFiles must be plain file names")
		}
	}
	return nil
}

// serverPackEnv tells serverPackScript what to fetch, and the image where to find it.
func serverPackEnv(req *createRequest) []string {
	if req.ModpackServerPack == "" {
		return nil
	}
	return []string{
		"MCHOST_CF_SERVERPACK=" + req.ModpackServerPack,
		"MCHOST_CF_HAND=" + strings.Join(req.ModpackHandFiles, "/"),
		"CF_DOWNLOADS_REPO=" + serverPackRepo,
	}
}

// serverPackScript fills serverPackRepo with the blocked mods from the pack's
// server pack, unless they're all there already (a later start). If it can't,
// the image's own message names what's missing.
const serverPackScript = `if [ -n "$MCHOST_CF_SERVERPACK" ] && [ -n "$MCHOST_CF_HAND" ]; then (
  repo=` + serverPackRepo + `
  zip=/data/` + packUploadDir + `/.serwerowa.zip
  tmp=/data/` + packUploadDir + `/.serwerowa
  IFS=/ read -ra hand <<<"$MCHOST_CF_HAND"
  lacking() { local n=0 f; for f in "${hand[@]}"; do [ -s "$repo/$f" ] || n=$((n + 1)); done; echo $n; }
  if [ "$(lacking)" -gt 0 ]; then
    echo "[mchost] downloading the pack's server pack from CurseForge for $(lacking) mods their authors let others download only there"
    mkdir -p "$repo"
    url=
    if command -v curl >/dev/null && command -v jq >/dev/null && command -v unzip >/dev/null; then
      url=$(curl -fsS --max-time 30 -H "x-api-key: $CF_API_KEY" -H "Content-Type: application/json" \
        -d "{\"fileIds\":[$MCHOST_CF_SERVERPACK]}" https://api.curseforge.com/v1/mods/files | jq -r '.data[0].downloadUrl // empty' 2>/dev/null)
    fi
    if [ -n "$url" ]; then
      url=${url//+/%2B}
      for u in "$url" "${url/\/\/edge.forgecdn.net\///mediafilez.forgecdn.net/}"; do
        curl -fsSL --retry 2 --max-time 1800 -H "x-api-key: $CF_API_KEY" -o "$zip" "$u" && break
        rm -f "$zip"
      done
      if [ -s "$zip" ] && rm -rf "$tmp" && mkdir -p "$tmp"; then
        # Only mods and resource packs, without their folders; unzip complains when one kind is missing.
        unzip -qq -o -j "$zip" '*.jar' '*.zip' -d "$tmp" 2>/dev/null
        for f in "${hand[@]}"; do [ -s "$tmp/$f" ] && mv -f "$tmp/$f" "$repo/$f"; done
      fi
      rm -rf "$zip" "$tmp"
    fi
    left=$(lacking)
    if [ "$left" -gt 0 ]; then
      echo "[mchost] the server pack didn't give $left of those mods; the pack's install below names the ones it still needs"
    else
      echo "[mchost] took ${#hand[@]} mods from the pack's server pack"
    fi
  fi
) fi
`

// withServerPack runs serverPackScript first in an entrypoint.
func withServerPack(entrypoint []string) []string {
	return []string{entrypoint[0], entrypoint[1], serverPackScript + entrypoint[2]}
}
