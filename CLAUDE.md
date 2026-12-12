# MHFU Equipment Set Finder

Plain JS, no build step, served from `docs/`. Format follows `C:\Coding Repos\mhgu-set-builder`.

- `docs/engine.js` is the checker: totals one set the way the game does (read sites in its comments). It must stay
  independent of `docs/search.js`; nothing is shown that `SSEngine.verify` has not passed (`docs/guard.js`).
- `docs/search.js` is the solver. Pieces are grouped, never dropped as "worse". After any change run
  `node scripts/test-search.mjs` (brute-force equality) and `node scripts/test-engine.mjs`.
- `docs/data/*.js` are generated: `scripts/read_ladder.py` then `scripts/build-data.mjs`. Never edit by hand.
- Armor with no smithy recipe is marked `u: 1` by the build. `query.uncraftable === false` leaves it out: filtered in
  `candidates()` (search.js) and failed independently in `SSEngine.verify`; pins are exempt in both. Missing = allowed.
- UI text is the game's own names. No CDN or external runtime dependency.
- The MHFU font clips descenders: selects and inputs keep line-height 1.4 and a min-height, never a fixed height.
- To-dos go in `C:\Coding Repos\MHGU-TASKS.md`, not in this repo.
