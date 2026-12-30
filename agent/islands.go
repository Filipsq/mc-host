package main

import (
	"context"
	"io"
	"log"
	"regexp"
	"strings"
)

// Skyblock and OneBlock run on BentoBox, whose islands live in a world of
// their own: a player who joins lands in the server's ordinary world and gets
// an island only by typing /island or /ob. BentoBox can make every new
// player's island as they first join and take them there; prepareIslands turns
// that on. On a new server it writes just that part of the game mode's
// settings, which BentoBox fills in with the rest on its first start; on one
// that already has its settings, it switches the setting on once, so an owner
// who turns it off again keeps it off.

var islandAddons = map[string]string{"skyblock": "BSkyBlock", "oneblock": "AOneBlock"}

const islandsConfig = `island:
  create-island-on-first-login:
    enable: true
    delay: 2
    abort-on-logout: true
`

// The setting in a file BentoBox wrote: "enable: false" under create-island-on-first-login.
var firstLoginOff = regexp.MustCompile(`(?m)^(\s*create-island-on-first-login:\s*\n(?:\s*#.*\n)*\s+enable:\s*)false\b`)

func (a *agent) prepareIslands(ctx context.Context, id, kind string) {
	addon := islandAddons[kind]
	if addon == "" || a.volumesDir == "" {
		return
	}
	s, err := a.openFiles(ctx, id)
	if err != nil {
		log.Printf("island settings %s: %v", id, err)
		return
	}
	defer s.Close()
	dir := "plugins/BentoBox/addons/" + addon
	name, marker := dir+"/config.yml", dir+"/.mchost-first-login"
	if _, err := s.root.Lstat(marker); err == nil {
		return // done before; the owner's choice since then stands
	}
	text := islandsConfig
	if f, err := s.root.Open(name); err == nil {
		b, err := io.ReadAll(io.LimitReader(f, 1<<20))
		f.Close()
		if err != nil {
			log.Printf("island settings %s: %v", id, err)
			return
		}
		text = firstLoginOff.ReplaceAllString(string(b), "${1}true")
	}
	if _, err := s.writeFile(name, strings.NewReader(text)); err != nil {
		log.Printf("island settings %s: %v", id, err)
		return
	}
	if _, err := s.writeFile(marker, strings.NewReader("")); err != nil {
		log.Printf("island settings %s: %v", id, err)
	}
}

// BentoBox loads its game modes (AOneBlock, BSkyBlock) and its other add-ons
// only from plugins/BentoBox/addons, but the image puts everything it gets
// from Modrinth in plugins/, where an add-on loads as an empty plugin: the game
// mode never starts, so there's no island world and no /ob or /island, and
// players stay in the ordinary world. The image runs a script of ours
// (PRE_START_SCRIPT) after its downloads and just before the server starts;
// addonsScript moves the add-ons to BentoBox's folder there. The image
// downloads them into plugins/ again on every start, so the script replaces
// the ones it moved the time before, which also brings in newer versions. It
// never keeps the server from starting.
const addonsScript = `#!/bin/bash
addons=plugins/BentoBox/addons
moved=$addons/.mchost-moved
mkdir -p "$addons" || exit 0
has() {
  if command -v unzip >/dev/null; then unzip -Z1 "$1" 2>/dev/null | grep -qxF "$2"; else grep -qaF "$2" "$1"; fi
}
new=()
for jar in plugins/*.jar; do
  [ -f "$jar" ] || continue
  # An add-on has an addon.yml; BentoBox itself, which loads them, stays put.
  if has "$jar" addon.yml && ! has "$jar" world/bentobox/bentobox/BentoBox.class; then
    name=${jar##*/}
    if mv -f "$jar" "$addons/$name"; then
      new+=("$name")
      echo "[mchost] $name moved to $addons, where BentoBox loads it"
    fi
  fi
done
if [ ${#new[@]} -gt 0 ]; then
  if [ -f "$moved" ]; then
    while IFS= read -r old; do
      [ -n "$old" ] || continue
      for n in "${new[@]}"; do [ "$n" = "$old" ] && continue 2; done
      rm -f "$addons/$old"
    done <"$moved"
  fi
  printf '%s\n' "${new[@]}" >"$moved"
fi
exit 0
`

const addonsScriptPath = "/tmp/mchost-addons"

// islandsEntrypoint puts addonsScript where PRE_START_SCRIPT points, then starts the image as usual.
var islandsEntrypoint = []string{"/bin/bash", "-c", "cat >" + addonsScriptPath + " <<'MCHOST'\n" + addonsScript +
	"MCHOST\nchmod 755 " + addonsScriptPath + "\nexec /image/scripts/start\n"}

// packRemoveScript takes out the mods that stop a pack's server: the
// player-side ones in packExcludes, and those Forge's last crash report named
// (see packScript). Modrinth and CurseForge packs both run it; the pack's
// version is MODRINTH_VERSION, CF_FILE_ID or the uploaded zip.
var packRemoveScript = `shopt -s nocaseglob # jars are named any which way (Barsita-1.19.2-1.1.2.jar)
for jar in mods/{` + strings.Join(packExcludes, ",") + `}*.jar; do
  [ -f "$jar" ] && rm -f "$jar" && echo "[mchost] removed $jar (a player-side mod that stops servers)"
done
pack_version=${MODRINTH_VERSION:-${CF_FILE_ID:-$CF_MODPACK_ZIP}}
list=.mchost-pack-removed
if [ ! -f $list ]; then
  echo "version $pack_version" >$list && touch -d @0 $list # crash reports from before count too
elif [ "$(head -1 $list)" != "version $pack_version" ]; then
  echo "version $pack_version" >$list
fi
if [ -d crash-reports ]; then
  found=$(find crash-reports -name 'crash-*-fml.txt' -newer $list -exec awk '
    /^-- / { f = "" }
    /Mod File:/ { f = $0; sub(/.*Mod File:[ \t]*/, "", f); sub(/#.*/, "", f); sub(/.*\//, "", f) }
    /Failure message:.* requires / { getline n; if (n ~ /is not installed/ && f != "") print f }
    /invalid dist DEDICATED_SERVER/ { if (f != "") print f }' {} +)
  [ -n "$found" ] && sort -u <(tail -n +2 $list) <(echo "$found") | { read -r v <$list; echo "$v"; cat; } >$list.new && mv $list.new $list
fi
# A listed mod that another mod staying in the pack requires is kept: taking it out
# only moves the crash onto those mods (RAD3 on PinkPanthersSMP, 2026-12-18: L2
# Hostility went, then Apotheotic Hostility and KubeJS scripts failed without it).
# Forge's own message then says what that mod is missing. Forge jars only (mods.toml).
if [ "$(tail -n +2 $list | head -1)" ] && command -v unzip >/dev/null; then
  for j in mods/*.jar; do
    [ -f "$j" ] || continue
    unzip -p "$j" META-INF/mods.toml 2>/dev/null | awk -v jar="${j#mods/}" '
      function flush() { if (sec == "dep" && id != "" && !opt) print "dep " jar " " id; id = ""; opt = 0 }
      function value(line) { sub(/^[^"]*"/, "", line); sub(/".*/, "", line); return line }
      /^[ \t]*\[\[mods\]\]/ { flush(); sec = "mods"; next }
      /^[ \t]*\[\[dependencies/ { flush(); sec = "dep"; next }
      /^[ \t]*\[/ { flush(); sec = ""; next }
      sec == "mods" && /^[ \t]*modId[ \t]*=/ { print "own " jar " " value($0) }
      sec == "dep" && /^[ \t]*modId[ \t]*=/ { id = value($0) }
      sec == "dep" && /mandatory[ \t]*=[ \t]*false|type[ \t]*=[ \t]*"(optional|incompatible|discouraged)"/ { opt = 1 }
      END { flush() }'
  done >.mchost-mod-index
fi
tail -n +2 $list | while read -r jar; do
  [ -f "mods/$jar" ] || continue
  if [ -f .mchost-mod-index ]; then
    by=$(awk -v jar="$jar" 'FNR == NR { gone[$0] = 1; next }
      $1 == "own" && $2 == jar { own[$3] = 1 }
      $1 == "dep" && $2 != jar && !($2 in gone) { need[$3] = need[$3] " " $2 }
      END { for (m in own) if (m in need) { print m ":" need[m]; exit } }' $list .mchost-mod-index)
    if [ -n "$by" ]; then
      echo "[mchost] kept mods/$jar: ${by#*: } need it (${by%%:*}); see what it is missing below"
      continue
    fi
  fi
  rm -f "mods/$jar" && echo "[mchost] removed mods/$jar (it stopped the server from starting)"
done
rm -f .mchost-mod-index
` + ownerFilesScript

// packScript takes packExcludes out of a Modrinth pack's mods just before the
// server starts. MODRINTH_EXCLUDE_FILES only covers the files the pack has the
// image download; a pack can also carry a mod inside its own zip ("overrides"),
// which the image copies in again on every start (Better MC does this with
// Missing Mods Checker).
//
// It then downloads the packLibs a Fabric mod in the pack requires but no jar
// provides. Some packs don't list them for servers at all, so
// MODRINTH_FORCE_INCLUDE_FILES can't bring them in (Better MC: TerraBlender,
// Balm and FTB Library, the last of which isn't on Modrinth).
//
// On Forge it also takes out the mods Forge last refused to load because a mod
// they require isn't installed: a pack can leave the required mod out
// altogether (Better MC Forge has Twilight Cave Fix but no Twilight Forest).
// Same for a player-only mod the pack marks for servers, which Forge stops on
// with "invalid dist DEDICATED_SERVER" (Create+ 1.19.2: Barista).
// The names come from Forge's own crash report, so only mods that really
// can't load go. The image puts them back on every start, so the list in
// .mchost-pack-removed is kept until the pack's version changes.
//
// It then gives the server the FTB mods (Quests, Teams...) the pack lists for
// players only, in the players' exact builds, and adds Chunky, which the agent uses to generate the map ahead
// (pregen.go): big packs build new chunks slowly while people play.
//
// Last, loginScript adds the password login mod on a non-premium pack.
var packScript = "#!/bin/bash\n" + packRemoveScript + `# Which loader the pack runs on. The image says so itself once it has
# installed the pack (TYPE), and so does the pack's list of what it needs. The
# folders in libraries/ only decide when neither does, and then only a
# loader's own folder counts: a server that was on Paper before keeps Paper's
# libraries/net/neoforged (its plugin remapper), which made a Fabric pack look
# like NeoForge, so it got no Chunky and none of its missing libraries
# (Better MC after Paper 1.21.4, 2026-12-30).
loader=
case "${TYPE^^}" in
  NEOFORGE) loader=neoforge ;;
  FORGE) loader=forge ;;
  FABRIC|QUILT) loader=fabric ;;
esac
if [ -z "$loader" ] && [ -f .modrinth-modpack-manifest.json ] && command -v jq >/dev/null; then
  case " $(jq -r '(.dependencies // {}) | keys | join(" ")' .modrinth-modpack-manifest.json 2>/dev/null) " in
    *" neoforge "*) loader=neoforge ;;
    *" forge "*) loader=forge ;;
    *" fabric-loader "*|*" quilt-loader "*) loader=fabric ;;
  esac
fi
if [ -z "$loader" ]; then
  if [ -d libraries/net/neoforged/neoforge ] || [ -d libraries/net/neoforged/forge ]; then loader=neoforge
  elif [ -d libraries/net/minecraftforge/forge ]; then loader=forge
  else loader=fabric; fi
fi
if [ -d mods ] && ! ls mods | grep -qi '^chunky' && command -v jq >/dev/null && command -v curl >/dev/null; then
  read -r url file < <(curl -fsS "https://api.modrinth.com/v2/project/chunky/version?loaders=%5B%22$loader%22%5D&game_versions=%5B%22$VERSION%22%5D" |
    jq -r '[.[0].files[] | select(.primary)][0] | .url + " " + .filename' 2>/dev/null)
  if [ -n "$url" ] && curl -fsSL -o "mods/$file" "$url"; then
    echo "[mchost] added mods/$file (generates the map ahead while nobody plays)"
  else
    [ -n "$file" ] && rm -f "mods/$file"
  fi
fi
# FTB's mods aren't on Modrinth, so a pack gives them to players only and the
# server goes without them (Better MC: FTB Quests, Teams, XMod Compat, Filter
# System and Item Filters; the quest book stays empty or "Quest locked"). A
# pack either lists them for players in its index or carries them in its
# client-overrides folder. Once per pack version the server reads the pack and
# keeps those jars in .mchost-pack-ftb.d; every start puts the same builds in
# mods/, replacing other builds of them.
if [ -d mods ] && [ -n "$MODRINTH_VERSION" ] && command -v unzip >/dev/null && command -v jq >/dev/null && command -v curl >/dev/null; then
  rm -f .mchost-pack-ftb # an older list of download links
  cache=.mchost-pack-ftb.d
  if [ "$(cat $cache/version 2>/dev/null)" != "$MODRINTH_VERSION" ]; then
    rm -rf $cache.new && mkdir -p $cache.new
    tmp=$(mktemp)
    mrpack=$(curl -fsS "https://api.modrinth.com/v2/version/$MODRINTH_VERSION" | jq -r '([.files[] | select(.primary)] + .files)[0].url' 2>/dev/null)
    if [ -n "$mrpack" ] && [ "$mrpack" != null ] && curl -fsSL -o "$tmp" "$mrpack" && unzip -tqq "$tmp" >/dev/null 2>&1; then
      ok=1
      while read -r file url; do
        case "$file" in */*|"") continue ;; esac
        curl -fsSL -o "$cache.new/$file" "$url" || { rm -f "$cache.new/$file"; ok=; echo "[mchost] could not download $file"; }
      done < <(unzip -p "$tmp" modrinth.index.json | jq -r '.files[] | select(.path | test("^mods/(ftb-|item-filters)[^/]*\\.jar$")) | (.path | ltrimstr("mods/")) + " " + .downloads[0]' 2>/dev/null)
      unzip -Z1 "$tmp" | grep -iE '^(client-)?overrides/mods/(ftb-|item-filters)[^/]*\.jar$' | while read -r entry; do
        unzip -p "$tmp" "$entry" >"$cache.new/${entry##*/}" || rm -f "$cache.new/${entry##*/}"
      done
      if [ -n "$ok" ]; then
        echo "$MODRINTH_VERSION" >$cache.new/version && rm -rf $cache && mv $cache.new $cache
      fi
    else
      echo "[mchost] could not read the pack to find its FTB mods; trying again next start"
    fi
    rm -rf "$tmp" $cache.new
  fi
  for jar in $cache/*.jar; do
    [ -f "$jar" ] || continue
    file=${jar##*/}
    [ -f "mods/$file" ] && continue
    cp "$jar" "mods/$file.part" && mv "mods/$file.part" "mods/$file" || { rm -f "mods/$file.part"; continue; }
    echo "[mchost] added mods/$file (players have it from the pack; the server needs it too)"
    base=${file%%-[0-9]*}
    for old in mods/"$base"-[0-9]*.jar; do
      [ "$old" != "mods/$file" ] && [ -f "$old" ] && rm -f "$old" && echo "[mchost] removed $old (players have mods/$file)"
    done
  done
fi
# older A B: version A is below B (build tags after + or - ignored).
older() { local a=${1%%[+-]*} b=${2%%[+-]*}; [ "$a" != "$b" ] && [ "$(printf '%s\n%s\n' "$a" "$b" | sort -V | head -1)" = "$a" ]; }
if [ -d mods ] && [ "$loader" = fabric ] && command -v unzip >/dev/null && command -v jq >/dev/null && command -v curl >/dev/null; then
  have=" " need=" "
  declare -A ver=() at=() least=()
  for jar in mods/*.jar; do
    meta=$(unzip -p "$jar" fabric.mod.json 2>/dev/null) || continue
    have+="$(jq -r '([.id] + (.provides // [])) | join(" ")' <<<"$meta" 2>/dev/null) "
    need+="$(jq -r '(.depends // {}) | keys | join(" ")' <<<"$meta" 2>/dev/null) "
    read -r id v < <(jq -r '.id + " " + (.version // "")' <<<"$meta" 2>/dev/null)
    [ -n "$id" ] && ver[$id]=$v at[$id]=$jar
    # The lowest version another mod accepts (">=3.1.1"): Prominence II ships Athena 3.0.0 with a Chipped that wants 3.1.1.
    while read -r dep min; do
      [ -n "$min" ] && { [ -z "${least[$dep]}" ] || older "${least[$dep]}" "$min"; } && least[$dep]=$min
    done < <(jq -r '(.depends // {}) | to_entries[] | select(.value | type == "string" and startswith(">=")) | .key + " " + (.value | ltrimstr(">=") | ltrimstr(" "))' <<<"$meta" 2>/dev/null)
  done
  # FTB's own jars have fabric.mod.json files jq can't read, so they're known by name too.
  for jar in mods/*.jar; do
    case "${jar,,}" in
      mods/ftb-library*|mods/ftblibrary*) have+="ftblibrary " ;;
      mods/ftb-quests*|mods/ftbquests*) have+="ftbquests " ;;
      mods/ftb-teams*|mods/ftbteams*) have+="ftbteams " ;;
    esac
  done
  # FTB Quests runs on FTB Teams, and FTB's mods need FTB Library, but their
  # unreadable fabric.mod.json hides that (Better MC: certain_questing_additions
  # only names ftbquests). Better MC from Modrinth leaves FTB Quests and Teams
  # off the server, so the quest book stays empty ("no quest book data
  # received from server").
  [[ "$have$need" =~ " "ftbquests" " ]] && need+="ftbquests ftbteams "
  [[ "$have$need" =~ " "ftb(quests|teams|chunks|essentials)" " ]] && need+="ftblibrary "
  # What Fabric said the last start lacked, which the agent wrote down
  # (packNeedsFile): any mod, not only the libraries above, and the version it
  # wanted ("Immersive Aircraft" without Balm, Chipped with too old an Athena).
  extra=
  if [ -f ` + packNeedsFile + ` ]; then
    while read -r dep min; do
      [ -n "$dep" ] || continue
      need+="$dep "
      [[ " ` + strings.Join(packLibs, " ") + ` $extra" == *" $dep "* ]] || extra+="$dep "
      [ -n "$min" ] && { [ -z "${least[$dep]}" ] || older "${least[$dep]}" "$min"; } && least[$dep]=$min
    done < ` + packNeedsFile + `
  fi
  for lib in ` + strings.Join(packLibs, " ") + ` $extra; do
    stale=
    if [[ "$have" == *" $lib "* ]]; then
      # There, but older than a mod needs: fetch the newest and drop the old jar.
      [ -n "${least[$lib]}" ] && [ -n "${ver[$lib]}" ] && [ -n "${at[$lib]}" ] && older "${ver[$lib]}" "${least[$lib]}" || continue
      stale=${at[$lib]}
      echo "[mchost] $lib ${ver[$lib]} is older than the ${least[$lib]} a mod needs"
    else
      [[ "$need" == *" $lib "* ]] || continue
    fi
    case $lib in
      ftblibrary|ftbquests|ftbteams)
        # Not on Modrinth; from FTB's own Maven, which numbers versions after Minecraft's: 2001.x is for 1.20.1.
        a=ftb-${lib#ftb}-fabric
        p=$(awk -F. '{printf "%d%02d", $2, $3}' <<<"$VERSION")
        v=$(curl -fsS https://maven.ftb.dev/releases/dev/ftb/mods/$a/maven-metadata.xml | grep -o "<version>$p\.[^<]*" | sed 's/<version>//' | sort -V | tail -1)
        url= file=
        [ -n "$v" ] && url=https://maven.ftb.dev/releases/dev/ftb/mods/$a/$v/$a-$v.jar file=$a-$v.jar ;;
      *)
        slug=${lib%-fabric}
        [ "$lib" = athena ] && slug=athena-ctm
        # A mod ID is nearly always its Modrinth slug, with - for _ (immersive_aircraft).
        url= file=
        for s in $slug ${slug//_/-}; do
          read -r url file < <(curl -fsS "https://api.modrinth.com/v2/project/$s/version?loaders=%5B%22fabric%22%5D&game_versions=%5B%22$VERSION%22%5D" 2>/dev/null |
            jq -r '[.[0].files[] | select(.primary)][0] | .url + " " + .filename' 2>/dev/null)
          [ -n "$url" ] && break
        done ;;
    esac
    if [ -n "$url" ] && curl -fsSL -o "mods/$file" "$url"; then
      echo "[mchost] added mods/$file (needed by the pack's mods)"
      [ -n "$stale" ] && [ "$stale" != "mods/$file" ] && rm -f "$stale" && echo "[mchost] removed $stale"
      have+="$lib ${lib%-fabric} $lib-fabric "
    else
      [ -n "$file" ] && rm -f "mods/$file"
      echo "[mchost] could not download $lib for $VERSION"
    fi
  done
fi
` + loginScript + `exit 0
`

const packScriptPath = "/tmp/mchost-pack"

// unfinishedWorldScript runs before every Java start. Minecraft 26.1+ writes a
// new world's dimensions/ before its level.dat, so a first start cut short (a
// plugin added or a setting saved while the world is being made) leaves a
// folder Paper then always stops on ("Unable to read or access the world gen
// settings file"). Nobody has played in it, so it's moved aside and the server
// makes the world again; a folder with players in it is left alone.
const unfinishedWorldScript = `(
  cd /data 2>/dev/null || exit 0
  w=${LEVEL:-world}
  if [ -d "$w/dimensions" ] && [ ! -e "$w/level.dat" ] && [ ! -e "$w/players" ] && [ ! -e "$w/playerdata" ]; then
    to="$w-przerwany-$(date +%Y%m%d-%H%M%S)"
    mv "$w" "$to" && echo "[mchost] $w was never finished; moved it to $to so a new one is made"
  fi
  # Paper keeps a world's world-wide files in each dimension's folder; vanilla,
  # Fabric, Forge and NeoForge read them from data/minecraft and stop without
  # them ("Overworld settings missing"). A world made on Paper gets a copy.
  o="$w/dimensions/minecraft/overworld/data"
  if [ "$TYPE" != PAPER ] && [ -d "$o/paper" ] && [ -e "$o/minecraft/world_gen_settings.dat" ] && [ ! -e "$w/data/minecraft/world_gen_settings.dat" ]; then
    mkdir -p "$w/data/minecraft" && chown "$(stat -c %u:%g .)" "$w/data" "$w/data/minecraft"
    for f in world_gen_settings game_rules weather wandering_trader scheduled_events; do
      [ -e "$o/minecraft/$f.dat" ] && [ ! -e "$w/data/minecraft/$f.dat" ] && cp -p "$o/minecraft/$f.dat" "$w/data/minecraft/"
    done
    echo "[mchost] $w was made on Paper; copied its world settings to $w/data/minecraft"
  fi
  # Java players come in through our router, so the server sees one private
  # address for all of them, and an IP ban on it (ban-ip) shuts everyone out.
  # Such bans are lifted at every start; bans by name stay.
  f=banned-ips.json
  if [ -s "$f" ] && command -v jq >/dev/null; then
    keep='[.[] | select((.ip // "") | test("^(10\\.|127\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.|192\\.168\\.)") | not)]'
    if jq -e "length != ($keep | length)" "$f" >/dev/null 2>&1 && jq "$keep" "$f" >"$f.tmp" 2>/dev/null; then
      cat "$f.tmp" >"$f" && echo "[mchost] lifted IP bans on our router's address (every player shares it); ban players by name instead"
    fi
    rm -f "$f.tmp"
  fi
)
`

// withUnfinishedWorldCheck runs unfinishedWorldScript first in a Java entrypoint (the image's own if none).
func withUnfinishedWorldCheck(entrypoint []string) []string {
	if entrypoint == nil {
		return []string{"/bin/bash", "-c", unfinishedWorldScript + "exec /image/scripts/start\n"}
	}
	return []string{entrypoint[0], entrypoint[1], unfinishedWorldScript + entrypoint[2]}
}

// packEntrypoint puts packScript where PRE_START_SCRIPT points, then starts the image as usual.
var packEntrypoint = []string{"/bin/bash", "-c", "cat >" + packScriptPath + " <<'MCHOST'\n" + packScript +
	"MCHOST\nchmod 755 " + packScriptPath + "\nexec /image/scripts/start\n"}
