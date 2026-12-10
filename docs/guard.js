// guard.js — the added layer between the solver and the screen.
// Every result of SSSearch.search() is re-totalled by SSEngine.verify(); one
// that does not do what was asked is dropped, counted and reported, never
// shown. A dropped set means a bug in search.js — it should not happen.
// A set with the points for a wanted skill that the game's six-skill limit
// keeps from activating is passed on with that skill named in r.limited.
(function (g) {
  "use strict";
  function* checked(results, query, data, stats) {
    stats.dropped = 0;
    stats.limited = 0;
    stats.droppedSets = [];
    for (const r of results) {
      if (!r) { yield null; continue; }
      const v = g.SSEngine.verify(r.build, query, data);
      if (!v.ok) {
        stats.dropped++;
        if (stats.droppedSets.length < 20) stats.droppedSets.push({ build: r.build, fails: v.fails });
        if (typeof console !== "undefined") console.error("Set search: dropped a set that failed its check", r.build, v.fails);
        continue;
      }
      r.check = v.result;
      r.limited = v.limited; // wanted trees past the six-skill limit (flagged, not dropped)
      if (v.limited.length) stats.limited = (stats.limited || 0) + 1;
      yield r;
    }
  }
  // One set's identity: its pieces and where each decoration sits.
  const SLOTS = ["head", "chest", "arms", "waist", "legs"];
  const keyOf = build => SLOTS.map(s => (build.pieces[s] ? build.pieces[s].id + ":" + build.pieces[s].decos.slice().sort() : "")).join("/") + "/" + build.weapon.decos.slice().sort();
  g.SSGuard = { checked, keyOf };
})(typeof window !== "undefined" ? window : globalThis);
