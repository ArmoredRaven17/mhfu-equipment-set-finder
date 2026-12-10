// search-worker.js — runs the solver off the main thread and streams results.
// Messages in:  { type: "run", query, limit }  |  { type: "count", query, limit }  |  { type: "stop" }
// Messages out: { type: "results", items, stats }  |  { type: "done", stats }  |  { type: "count", keys }
// "count" runs a search and reports only which sets it found (SSGuard.keyOf);
// any later message ends it.
importScripts("data/skills.js?v=51", "data/armor.js?v=51", "data/decos.js?v=51", "engine.js?v=51", "search.js?v=51", "guard.js?v=51");
const DATA = { armor: self.SS_ARMOR, decos: self.SS_DECOS, skills: self.SS_SKILLS };
let run = 0;

self.onmessage = e => {
  const msg = e.data;
  if (msg.type === "stop") { run++; return; }
  if (msg.type !== "run" && msg.type !== "count") return;
  const mine = ++run;
  const counting = msg.type === "count";
  const keys = [];
  const stats = {};
  const gen = self.SSGuard.checked(self.SSSearch.search(DATA, msg.query, { limit: msg.limit }, stats), msg.query, DATA, stats);
  const t0 = Date.now();
  // Work in short slices so a "stop" (or a newer run) is seen between them.
  (function slice() {
    if (mine !== run) return;
    const until = Date.now() + 40;
    const items = [];
    let finished = false;
    while (Date.now() < until) {
      const step = gen.next();
      if (step.done) { finished = true; break; }
      if (step.value) { if (counting) keys.push(self.SSGuard.keyOf(step.value.build)); else items.push(step.value); }
    }
    if (counting) {
      if (finished) self.postMessage({ type: "count", keys });
      else setTimeout(slice, 0);
      return;
    }
    stats.ms = Date.now() - t0;
    const out = Object.assign({}, stats, { droppedSets: undefined });
    if (items.length || !finished) self.postMessage({ type: "results", items, stats: out });
    if (finished) self.postMessage({ type: "done", stats: out });
    else setTimeout(slice, 0);
  })();
};
