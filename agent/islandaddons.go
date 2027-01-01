package main

import "strings"

// BentoBox loads its game modes (AOneBlock, BSkyBlock) and its other add-ons
// only from plugins/BentoBox/addons, but the image puts everything it gets
// from Modrinth in plugins/, where an add-on loads as an empty plugin: the game
// mode never starts, so there's no island world and no /ob or /island, and
// players stay in the ordinary world. The image runs a script of ours
// (PRE_START_SCRIPT) after its downloads and just before the server starts;
// addonsScript moves the add-ons to BentoBox's folder there. The image
// downloads them into plugins/ again on every start, so the script replaces
// the ones it moved the time before, which also brings in newer versions.
//
// The add-ons our Skyblock and OneBlock start with (Level, Challenges, Warps)
// come out for a new Minecraft days after BentoBox does. The image then skips
// them with only a line in the console, and /island level, /challenges and
// /warps do nothing (Paper 26.4.1, 2027-01-01). Two things prevent that:
//
//   - On a patch (26.4.1) the script installs their newest build for the same
//     family (26.4). Only those three, which use BentoBox's API and not
//     Minecraft's insides, and only year-based versions: 1.21.1 and 1.21.11 are
//     far apart though they look like a family.
//   - Before the image starts, the script ("version") picks the Minecraft
//     version: a new family (26.5) waits until all three have a build for it.
//     A world never goes back to an older version: one that ran already stays
//     on the version it has.
//
// Add-ons the owner uploaded are theirs: they stay where the script put them,
// and of two copies of one add-on only the newer loads (the owner's older one is
// renamed to .old, not deleted). The script never keeps the server from starting.
const addonsScript = `#!/bin/bash
addons=plugins/BentoBox/addons
moved=$addons/.mchost-moved
declare -A own=([OWzL9XSJ]=Level [XtkUkQ7A]=Challenges [P08aFayx]=Warps)
IFS=', ' read -ra projects <<<"${MODRINTH_PROJECTS//$'\n'/,}"

# family 26.4.1 prints ["26.4.1","26.4"]; nothing for 1.x.
family() {
  [[ $1 =~ ^([0-9]+)\.([0-9]+)(\.([0-9]+))?$ ]] && [ "${BASH_REMATCH[1]}" -ge 26 ] || return 1
  local base="${BASH_REMATCH[1]}.${BASH_REMATCH[2]}" n=${BASH_REMATCH[4]:-0} list=
  for ((; n > 0; n--)); do list+="\"$base.$n\","; done
  echo "[$list\"$base\"]"
}
# builds <project> <version>: its releases for the version's family, newest first. Fails when Modrinth doesn't answer.
builds() {
  local versions url
  versions=$(family "$2") || return 1
  url="https://api.modrinth.com/v2/project/$1/version?include_changelog=false&loaders=[\"paper\",\"spigot\",\"bukkit\"]&game_versions=$versions"
  url=${url//\"/%22} url=${url//[/%5B} url=${url//]/%5D}
  curl -fsS --max-time 15 "$url" | jq -ce 'map(select(.version_type == "release")) | sort_by(.date_published) | reverse'
}
newer() { [ "$1" != "$2" ] && [ "$(printf '%s\n' "$1" "$2" | sort -V | tail -1)" = "$1" ]; }

if [ "$1" = version ]; then
  # Prints the version to run; nothing leaves the choice to the image.
  cd /data 2>/dev/null
  ours=() strict=()
  for p in "${projects[@]}"; do
    if [ -n "${own[${p%\?}]}" ]; then ours+=("${p%\?}") strict+=("${p%\?}"); else strict+=("$p"); fi
  done
  [ ${#ours[@]} -gt 0 ] || exit 0
  now=$(mc-image-helper version-from-modrinth-projects --projects "$MODRINTH_PROJECTS") || exit 0
  family "$now" >/dev/null || exit 0
  waiting=()
  for id in "${ours[@]}"; do
    list=$(builds "$id" "$now") || continue
    [ "$list" = "[]" ] && waiting+=("${own[$id]}")
  done
  if [ ${#waiting[@]} -eq 0 ]; then echo "$now"; exit 0; fi
  w=${LEVEL:-world} stay=
  last=$(head -c 64 "$w/.mchost-version" 2>/dev/null | tr -d '[:space:]')
  if family "$last" >/dev/null; then
    newer "$now" "$last" && stay=$last
  elif [ ! -e "$w" ]; then
    stay=$(IFS=,; mc-image-helper version-from-modrinth-projects --projects "${strict[*]}") || stay=
    family "$stay" >/dev/null || stay=
  fi
  if [ -n "$stay" ] && [ "$stay" != "$now" ]; then
    echo "[mchost] Minecraft $now waits: no build of ${waiting[*]} for it yet, so the server runs $stay" >&2
    now=$stay
  fi
  echo "$now"
  exit 0
fi

mkdir -p "$addons" || exit 0
has() {
  if command -v unzip >/dev/null; then unzip -Z1 "$1" 2>/dev/null | grep -qxF "$2"; else grep -qaF "$2" "$1"; fi
}
# field <jar> <name|version>: from its addon.yml.
field() { unzip -p "$1" addon.yml 2>/dev/null | tr -d "\r\"'" | sed -n "s/^$2:[ ]*//p" | head -1; }
# An add-on has an addon.yml; BentoBox itself, which loads them, stays put.
is_addon() { has "$1" addon.yml && ! has "$1" world/bentobox/bentobox/BentoBox.class; }

declare -A old=() new=()
if [ -f "$moved" ]; then
  while IFS= read -r n; do [ -n "$n" ] && old[$n]=1; done <"$moved"
fi
# What the image downloaded; any other jar in plugins/ is the owner's upload.
declare -A image=()
manifest=
if [ -f .modrinth-manifest.json ] && command -v jq >/dev/null; then
  manifest=1
  while IFS= read -r n; do [ -n "$n" ] && image[${n##*/}]=1; done < <(jq -r '.files[]?' .modrinth-manifest.json 2>/dev/null)
fi
# owners <add-on name>: the owner's own jar of it in BentoBox's folder.
owners() {
  local j
  [ -n "$1" ] || return 1
  for j in "$addons"/*.jar; do
    [ -f "$j" ] && [ -z "${old[${j##*/}]}${new[${j##*/}]}" ] && [ "$(field "$j" name)" = "$1" ] && echo "$j" && return 0
  done
  return 1
}
# beaten <add-on name> <version>: whether the owner has the same or a newer copy. An older one is set aside.
beaten() {
  local mine
  mine=$(owners "$1") || return 1
  newer "$2" "$(field "$mine" version)" || return 0
  mv -f "$mine" "$mine.old" && echo "[mchost] ${mine##*/} set aside as ${mine##*/}.old: $1 $2 is newer"
  return 1
}

# keep <add-on name>: the copy the script brought before stays.
keep() {
  local n
  for n in "${!old[@]}"; do [ -f "$addons/$n" ] && [ "$(field "$addons/$n" name)" = "$1" ] && new[$n]=1; done
}

for jar in plugins/*.jar; do
  name=${jar##*/}
  [ -f "$jar" ] && [ -n "$manifest" ] && [ -z "${image[$name]}" ] && is_addon "$jar" || continue
  mine=$(owners "$(field "$jar" name)") && [ "${mine##*/}" != "$name" ] && mv -f "$mine" "$mine.old"
  if mv -f "$jar" "$addons/$name"; then
    unset 'old[$name]'
    echo "[mchost] $name (uploaded) moved to $addons, where BentoBox loads it"
  fi
done

for p in "${projects[@]}"; do
  id=${p%\?} title=${own[${p%\?}]}
  [ -n "$title" ] && command -v jq >/dev/null && command -v curl >/dev/null && family "$VERSION" >/dev/null || continue
  if ! list=$(builds "$id" "$VERSION"); then
    # Modrinth doesn't answer: the copy from the last start stays.
    keep "$title"
    continue
  fi
  jq -e --arg v "$VERSION" 'any(.[]; .game_versions | index($v))' <<<"$list" >/dev/null && continue # the image has it
  read -r number sha url name < <(jq -r '.[0] // empty | (([.files[] | select(.primary)] + .files)[0]) as $f | "\(.version_number) \($f.hashes.sha1) \($f.url) \($f.filename)"' <<<"$list")
  if [ -z "$url" ]; then
    echo "[mchost] $title has no build for Minecraft $VERSION yet, so the server runs without it"
    continue
  fi
  beaten "$title" "$number" && continue
  if [ -n "${old[$name]}" ] && echo "$sha  $addons/$name" | sha1sum -c --status 2>/dev/null; then
    new[$name]=1
  elif curl -fsSL --max-time 60 -o "$addons/.mchost-download" "$url" && echo "$sha  $addons/.mchost-download" | sha1sum -c --status &&
    mv -f "$addons/.mchost-download" "$addons/$name"; then
    new[$name]=1
    echo "[mchost] $title $number added: it has no build for Minecraft $VERSION yet, so this is the one for its family"
  else
    keep "$title"
  fi
  rm -f "$addons/.mchost-download"
done

for jar in plugins/*.jar; do
  name=${jar##*/}
  [ -f "$jar" ] && is_addon "$jar" || continue
  if beaten "$(field "$jar" name)" "$(field "$jar" version)"; then
    rm -f "$jar" # the image brings it again
    continue
  fi
  if mv -f "$jar" "$addons/$name"; then
    new[$name]=1
    echo "[mchost] $name moved to $addons, where BentoBox loads it"
  fi
done
if [ ${#new[@]} -gt 0 ]; then
  for n in "${!old[@]}"; do [ -n "${new[$n]}" ] || rm -f "$addons/$n"; done
  printf '%s\n' "${!new[@]}" >"$moved"
fi
exit 0
`

const addonsScriptPath = "/tmp/mchost-addons"

const (
	imageStart = "exec /image/scripts/start\n"
	// The image takes the version the script prints instead of choosing one itself.
	islandsVersion = "v=$(" + addonsScriptPath + " version) && [ -n \"$v\" ] && export VERSION=\"$v\" VERSION_FROM_MODRINTH_PROJECTS=FALSE\n"
	addonsReady    = "MCHOST\nchmod 755 " + addonsScriptPath + "\n"
)

// islandsEntrypoint puts addonsScript where PRE_START_SCRIPT points, lets it
// pick the Minecraft version, then starts the image as usual.
var islandsEntrypoint = []string{"/bin/bash", "-c", "cat >" + addonsScriptPath + " <<'MCHOST'\n" + addonsScript +
	addonsReady + islandsVersion + imageStart}

// refreshIslandsVersion adds islandsVersion to an island server's entrypoint made before there was one.
func refreshIslandsVersion(entry string) string {
	return strings.Replace(entry, addonsReady+imageStart, addonsReady+islandsVersion+imageStart, 1)
}
