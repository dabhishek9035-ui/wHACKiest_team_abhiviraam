// owner: M2
// purpose: Runs the walk state machine (walk.ts) against live peer state with timers.
import { useEffect, useReducer } from "react";
import { openCards, type PeerView } from "./peers";
import { AWAY_MAX_MS, HOME, WALK_MS, walkReduce } from "./walk";

export function usePeerWalk(peers: PeerView) {
  const [walk, dispatch] = useReducer(walkReduce, HOME);

  // Each moment object is new only when a real peer event produced it.
  useEffect(() => {
    if (peers.moment) dispatch({ type: "moment", moment: peers.moment });
  }, [peers.moment]);

  const openIds = openCards(peers).map((c) => c.requestId).join(",");
  useEffect(() => {
    dispatch({ type: "cards", open: openIds ? openIds.split(",") : [] });
  }, [openIds]);

  useEffect(() => {
    if (walk.pet !== "leaving" && walk.pet !== "returning") return;
    const t = window.setTimeout(() => dispatch({ type: "walked", who: "pet", now: Date.now() }), WALK_MS);
    return () => window.clearTimeout(t);
  }, [walk.pet]);

  useEffect(() => {
    if (walk.visitor !== "arriving" && walk.visitor !== "leaving") return;
    const t = window.setTimeout(() => dispatch({ type: "walked", who: "visitor" }), WALK_MS);
    return () => window.clearTimeout(t);
  }, [walk.visitor]);

  useEffect(() => {
    if (walk.pet !== "away" || !walk.errand) return;
    const remaining = Math.max(0, walk.errand.since + AWAY_MAX_MS - Date.now());
    const t = window.setTimeout(() => dispatch({ type: "tick", now: Date.now() }), remaining);
    return () => window.clearTimeout(t);
  }, [walk.pet, walk.errand?.since]);

  const needsTick = !!walk.news;
  useEffect(() => {
    if (!needsTick) return;
    const t = window.setInterval(() => dispatch({ type: "tick", now: Date.now() }), 1000);
    return () => window.clearInterval(t);
  }, [needsTick]);

  return walk;
}
