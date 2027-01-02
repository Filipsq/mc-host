package main

import (
	"context"
	"log"
	"slices"
	"strconv"
	"strings"
)

// How far from each player the world is alive (mobs, farms, redstone):
// simulation-distance in server.properties. The panel has no setting for it, so
// the owner changes it in Files. Until 2.1.2027 every start wrote our own 6 over
// it, so a mod pack that lagged with 6 couldn't go down to 4 ("Śmrodowo").
// Now ours only stands until the owner picks another.
const (
	viewDistanceEnv = "VIEW_DISTANCE="
	simulationEnv   = "SIMULATION_DISTANCE="
	simulationProp  = "simulation-distance"

	simulationMin = 3 // the least Minecraft takes
	// Ours, below Minecraft's 10, as it costs the most processor time. Free
	// servers share the machine, so they can only go below it.
	simulationOurs = 6
)

// viewDistance is how many chunks around each player the server sends. Fewer
// (Minecraft's default is 10) means new ground appears faster when someone runs
// or flies; free servers share less CPU, so they see a little less far.
func (req *createRequest) viewDistance() int {
	switch {
	case req.ViewDistance != nil:
		return max(3, min(*req.ViewDistance, 32))
	case req.Autostop:
		return 8
	}
	return 10
}

// ourSimulation is the distance a server gets until its owner picks one.
func ourSimulation(view int) int { return min(simulationOurs, view) }

// keepSimulation is env with the owner's distance from server.properties, which
// the image then writes back as it was. It goes no further than the view
// distance (the plan limits that one, and there is no world to run beyond it).
// A file without a distance leaves env as it is.
func keepSimulation(env []string, owner int) ([]string, string) {
	i := slices.IndexFunc(env, func(e string) bool { return strings.HasPrefix(e, simulationEnv) })
	view, err := strconv.Atoi(envValue(env, strings.TrimSuffix(viewDistanceEnv, "=")))
	if i < 0 || err != nil || owner < 1 {
		return env, ""
	}
	most := view
	if slices.Contains(env, "ENABLE_AUTOSTOP=TRUE") { // the free plan
		most = ourSimulation(view)
	}
	want := simulationEnv + strconv.Itoa(max(simulationMin, min(owner, most)))
	if env[i] == want {
		return env, ""
	}
	out := slices.Clone(env)
	out[i] = want
	return out, "with the owner's " + simulationProp
}

// renewSimulation runs before a new container replaces the server's old one: a
// distance in the file that was ours for the old view distance becomes ours for
// the new one. Otherwise lowering the view distance to 4 and raising it again
// would leave 4 in the file, looking like the owner's pick.
func (a *agent) renewSimulation(ctx context.Context, req createRequest) {
	if req.Edition != "JAVA" || a.volumesDir == "" {
		return
	}
	old, err := a.docker.InspectContainer(ctx, containerName(req.ID))
	if err != nil {
		return
	}
	view, err := strconv.Atoi(envValue(old.Config.Env, strings.TrimSuffix(viewDistanceEnv, "=")))
	if err != nil {
		return
	}
	was, now := ourSimulation(view), ourSimulation(req.viewDistance())
	if was == now || envValue(old.Config.Env, strings.TrimSuffix(simulationEnv, "=")) != strconv.Itoa(was) {
		return
	}
	s, err := a.openFiles(ctx, req.ID)
	if err != nil {
		return
	}
	defer s.Close()
	props, err := s.readProperties()
	if err != nil || numberProp(props, simulationProp) != was {
		return
	}
	if err := s.writeNumberProp(props, simulationProp, now); err != nil {
		log.Printf("simulation distance %s: %v", req.ID, err)
	}
}
