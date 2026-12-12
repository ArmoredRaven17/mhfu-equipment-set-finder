// search.js — the solver. Pure: no DOM, no engine.js. Loads in Node (tests)
// and in a worker (search-worker.js).
//
// HOW IT STAYS COMPLETE
//   1. Pieces of one body part that are identical for this query — the same
//      points on every wanted tree, the same slot count, the same Torso Inc
//      flag — are MERGED into a group. Nothing is ever dropped as "worse".
//   2. The four non-chest parts are walked depth-first, the chest last (its
//      points depend on how many Torso Inc pieces are worn). A branch is cut
//      only when a wanted tree cannot reach its threshold even if every
//      remaining part and every remaining slot gave its best on that tree
//      alone — an optimistic bound, so no valid set is behind a cut.
//   3. Decorations are fitted exactly by fitDecos(): while some tree is under
//      its bound, a jewel that raises that tree MUST still be placed, so the
//      search branches over exactly those jewels and where they can go.
//   scripts/test-search.mjs holds this to a brute force on small tables.
//
// Every set that leaves here is checked again by engine.js (see run()).
(function (g) {
  "use strict";

  const SLOTS = ["head", "chest", "arms", "waist", "legs"];
  const OTHER = ["head", "arms", "waist", "legs"]; // walk order; chest goes last
  const NT = 128; // tree ids are < 128

  // ---- which pieces may be used -------------------------------------
  // Can a piece or decoration be made at the query's quest levels? `a` is
  // its made-when string (build-data.mjs): per village level 0..9, the least
  // guild level (0..11) that unlocks it. query.village 0 none, 1-6 Elder,
  // 7-9 Nekoht; query.guild 0 none, 1-5 Low, 6-8 High, 9-11 G1-G3.
  const unlocked = (a, query) =>
    (query.guild == null ? 11 : query.guild) >= parseInt(a[query.village == null ? 9 : query.village], 13);

  function candidates(data, query, slot) {
    const table = data.armor[slot];
    const fits = a => (!a.c || a.c === query.cls) && (!a.g || a.g === query.gender);
    const pin = query.pins ? query.pins[slot] : null;
    if (pin != null) return table[pin] && fits(table[pin]) ? [Number(pin)] : [];
    const excluded = new Set(query.exclude || []);
    const owned = query.owned ? new Set(query.owned.armor[slot] || []) : null;
    // query.uncraftable === false leaves out the pieces with no smithy recipe
    // (u: 1 in the data); a pinned piece is returned above, whatever it is.
    const craftableOnly = query.uncraftable === false;
    const out = [];
    for (const key of Object.keys(table)) {
      const id = Number(key), a = table[key];
      if (!fits(a)) continue;
      if (excluded.has(`${slot}-${id}`)) continue;
      if (!unlocked(a.a, query)) continue;
      if (craftableOnly && a.u) continue;
      if (owned && !owned.has(id)) continue;
      out.push(id);
    }
    return out;
  }

  // ---- decorations ----------------------------------------------------
  // Per tree: the jewels that raise it, cleanest and smallest first; and the
  // most one container of 0-3 slots can add to that tree alone.
  function jewelIndex(data, query) {
    const limits = query.owned ? query.owned.decos : null;
    const byTree = [];
    const best = [];
    for (let t = 0; t < NT; t++) { byTree.push([]); best.push([0, 0, 0, 0]); }
    for (const key of Object.keys(data.decos)) {
      const id = Number(key), d = data.decos[key];
      if (limits && !(limits[id] > 0)) continue;
      if (!unlocked(d.a, query)) continue;
      const neg = d.sk.reduce((n, [, p]) => n + (p < 0 ? -p : 0), 0);
      for (const [t, p] of d.sk) if (p > 0) byTree[t].push({ id, s: d.s, sk: d.sk, pts: p, neg });
    }
    for (let t = 0; t < NT; t++) {
      byTree[t].sort((a, b) => (a.neg - b.neg) || (a.s - b.s) || (b.pts - a.pts) || (a.id - b.id));
      for (let c = 1; c <= 3; c++) {
        let m = best[t][c - 1];
        for (const j of byTree[t]) if (j.s <= c) m = Math.max(m, j.pts + best[t][c - j.s]);
        best[t][c] = m;
      }
    }
    return { byTree, best, limits };
  }

  // Exact decoration fit. sums[t] are the armor's points; low[t] is the least
  // each tree must end on (-Infinity where nothing is required). The chest
  // has chestCap free slots and counts `mult` times; caps[] are the free
  // slots of the other containers. Returns { chest: [ids], others: [[ids]] }
  // (others aligned with caps) or null when no placement exists.
  function fitDecos(jx, sums, low, chestCap, mult, caps, used0) {
    const s = Int32Array.from(sums);
    const free = caps.slice();
    let chestFree = chestCap;
    const placed = { chest: [], others: caps.map(() => []) };
    const used = Object.assign({}, used0); // jewels already in the set count against what is owned
    const dead = new Set();
    const watched = [];
    for (let t = 0; t < NT; t++) if (low[t] > -Infinity) watched.push(t);

    function rec() {
      let pick = -1;
      for (const t of watched) {
        if (s[t] >= low[t]) continue;
        let reach = mult * jx.best[t][chestFree];
        for (const c of free) reach += jx.best[t][c];
        if (s[t] + reach < low[t]) return false; // out of reach on this tree alone
        if (pick < 0 || jx.byTree[t].length < jx.byTree[pick].length) pick = t;
      }
      if (pick < 0) return true;
      let key = chestFree + "|" + free.slice().sort().join("") + "|";
      for (const t of watched) key += s[t] + ",";
      if (jx.limits) key += JSON.stringify(used);
      if (dead.has(key)) return false;

      for (const j of jx.byTree[pick]) {
        if (jx.limits && (used[j.id] || 0) >= jx.limits[j.id]) continue;
        // Chest, then one container per distinct free size (equal ones are
        // interchangeable).
        const seen = new Set();
        for (let k = -1; k < free.length; k++) {
          const cap = k < 0 ? chestFree : free[k];
          if (cap < j.s) continue;
          if (k >= 0) { if (seen.has(cap)) continue; seen.add(cap); }
          const m = k < 0 ? mult : 1;
          for (const [t, p] of j.sk) s[t] += p * m;
          if (k < 0) { chestFree -= j.s; placed.chest.push(j.id); } else { free[k] -= j.s; placed.others[k].push(j.id); }
          used[j.id] = (used[j.id] || 0) + 1;
          if (rec()) return true;
          used[j.id]--;
          if (!used[j.id]) delete used[j.id];
          if (k < 0) { chestFree += j.s; placed.chest.pop(); } else { free[k] += j.s; placed.others[k].pop(); }
          for (const [t, p] of j.sk) s[t] -= p * m;
        }
      }
      dead.add(key);
      return false;
    }
    return rec() ? placed : null;
  }

  // ---- shared set-up ----------------------------------------------------
  function prepare(data, query) {
    const jx = jewelIndex(data, query);
    const want = query.want.map(([t, thr]) => [Number(t), Number(thr)]);
    const lowWant = new Float64Array(NT).fill(-Infinity);
    for (const [t, thr] of want) lowWant[t] = Math.max(lowWant[t], thr);
    // With "no negative skills", every tree must also stay above its first
    // negative threshold.
    const lowAll = Float64Array.from(lowWant);
    const negThr = new Float64Array(NT).fill(-Infinity);
    for (const key of Object.keys(data.skills.active)) {
      let first = -Infinity;
      for (const [pts] of data.skills.active[key]) if (pts < 0 && pts > first) first = pts;
      negThr[key] = first;
      if (first > -Infinity) lowAll[key] = Math.max(lowAll[key], first + 1);
    }
    return { data, query, jx, want, lowWant, lowAll, negThr, cache: new Map() };
  }

  function armorSums(ctx, ids) {
    const sums = new Int32Array(NT);
    let torso = 0;
    for (const slot of SLOTS) {
      const a = ids[slot] != null ? ctx.data.armor[slot][ids[slot]] : null;
      if (a && a.t) torso++;
    }
    const mult = 1 + torso;
    for (const slot of SLOTS) {
      const a = ids[slot] != null ? ctx.data.armor[slot][ids[slot]] : null;
      if (!a) continue;
      for (const [t, p] of a.sk) sums[t] += p * (slot === "chest" ? mult : 1);
    }
    return { sums, mult };
  }

  // The containers of a concrete set, largest first: [slotName, slots].
  function containersOf(ctx, ids) {
    const list = [];
    for (const slot of OTHER) {
      const a = ids[slot] != null ? ctx.data.armor[slot][ids[slot]] : null;
      if (a && a.s > 0) list.push([slot, a.s]);
    }
    if (ctx.query.weaponSlots > 0) list.push(["weapon", ctx.query.weaponSlots]);
    list.sort((a, b) => b[1] - a[1]);
    return list;
  }

  function toBuild(ctx, ids, cont, sol) {
    const build = { weapon: { slots: ctx.query.weaponSlots, decos: [] }, pieces: {} };
    for (const slot of SLOTS) build.pieces[slot] = ids[slot] != null ? { id: ids[slot], decos: [] } : null;
    if (build.pieces.chest) build.pieces.chest.decos = sol.chest.slice();
    cont.forEach(([name], k) => {
      if (name === "weapon") build.weapon.decos = sol.others[k].slice();
      else build.pieces[name].decos = sol.others[k].slice();
    });
    return build;
  }

  // Exact answer for ONE concrete set of pieces: a build that meets the
  // query, or null when no decoration placement does.
  function fitTuple(ctx, ids) {
    const { sums, mult } = armorSums(ctx, ids);
    const chest = ids.chest != null ? ctx.data.armor.chest[ids.chest] : null;
    const cont = containersOf(ctx, ids);
    const caps = cont.map(c => c[1]);
    const chestCap = chest ? chest.s : 0;
    // Wanted trees only first; that answer is reused for every set that looks
    // the same on the wanted trees.
    let key = chestCap + "|" + mult + "|" + caps.join("") + "|";
    for (const [t] of ctx.want) key += sums[t] + ",";
    let sol = ctx.cache.get(key);
    if (sol === undefined) {
      sol = fitDecos(ctx.jx, sums, ctx.lowWant, chestCap, mult, caps);
      ctx.cache.set(key, sol);
    }
    if (!sol) return null;
    const a = judge(ctx, sums, mult, sol);
    if (a === 0) return toBuild(ctx, ids, cont, sol);
    // That placement leaves a negative skill that is not wanted, or pushes a
    // wanted skill past the six-skill limit. Fit again with every tree held
    // above its first negative step.
    const sol2 = fitDecos(ctx.jx, sums, ctx.lowAll, chestCap, mult, caps);
    const b = sol2 ? judge(ctx, sums, mult, sol2) : 2;
    if (b === 0) return toBuild(ctx, ids, cont, sol2);
    // A set that reaches the points but loses a wanted skill to the limit is
    // still returned: the checker names the skill and the page flags it.
    if (a === 1) return toBuild(ctx, ids, cont, sol);
    return b === 1 ? toBuild(ctx, ids, cont, sol2) : null;
  }

  // Counts the totals out in full and walks the trees the way the game does:
  // rising tree id, an entry for each tree at +10 / -10 or beyond, the first
  // six entries only. Returns 0 when every wanted skill activates (and, when
  // asked, no negative one does), 1 when the only fault is a wanted skill
  // past the six-skill limit, 2 when a negative skill rules the set out.
  // The set is kept in case 1; only the one retry above looks for a placement
  // that avoids the flag, so a flagged set may have an unflagged placement.
  // KNOWN LIMIT, with negative skills hidden only: a set whose negative skill
  // could be kept from activating solely by six other skills coming before
  // it in the game's table is not looked for, and is counted as rejected.
  function judge(ctx, sums, mult, sol) {
    const full = Int32Array.from(sums);
    const addAll = (list, m) => { for (const id of list) for (const [t, p] of ctx.data.decos[id].sk) full[t] += p * m; };
    addAll(sol.chest, mult);
    for (const l of sol.others) addAll(l, 1);
    return judgeTotals(ctx, full);
  }
  function judgeTotals(ctx, full) {
    const S = ctx.data.skills, AT = S.STEP_AT;
    let entries = 0, lost = 0;
    for (const key of Object.keys(S.steps)) {
      const t = Number(key), pts = full[t];
      if (pts > AT[2] && pts < AT[3]) continue;
      const counts = entries++ < S.MAX_ACTIVE;
      if (!counts && ctx.lowWant[t] > -Infinity) lost = 1; // a wanted skill past the limit
      if (counts && ctx.query.noNegative && pts < 0 && pts <= ctx.negThr[t]) return 2;
    }
    return lost;
  }

  // ---- extra skills ---------------------------------------------------
  // With query.extras on, the slots a finished set has left over are spent on
  // decorations that bring one more tree to its first positive skill, one
  // tree at a time, nearest first. An addition is kept only if, after it:
  //   - every wanted tree still has its points;
  //   - every skill the set already had keeps its step;
  //   - no tree drops to a negative step it was not already on;
  //   - judgeTotals() is no worse (no wanted skill pushed past the limit).
  // It changes the build in place. It is a best effort, not a search for the
  // most extra skills: guard.js checks the result like any other set.
  function extend(ctx, build) {
    const data = ctx.data, D = data.decos, S = data.skills, AT = S.STEP_AT;
    const ids = {};
    for (const slot of SLOTS) ids[slot] = build.pieces[slot] ? build.pieces[slot].id : null;
    const { sums, mult } = armorSums(ctx, ids);
    const s = Int32Array.from(sums);
    const used = {};
    const size = list => list.reduce((n, id) => n + D[id].s, 0);
    const count = (list, m) => { for (const id of list) { for (const [t, p] of D[id].sk) s[t] += p * m; used[id] = (used[id] || 0) + 1; } };
    const chest = build.pieces.chest;
    let chestFree = 0;
    if (chest) { count(chest.decos, mult); chestFree = data.armor.chest[chest.id].s - size(chest.decos); }
    const conts = []; // [the container's decoration list, free slots]
    for (const slot of OTHER) {
      const p = build.pieces[slot];
      if (!p) continue;
      count(p.decos, 1);
      conts.push([p.decos, data.armor[slot][p.id].s - size(p.decos)]);
    }
    if (ctx.query.weaponSlots > 0) { count(build.weapon.decos, 1); conts.push([build.weapon.decos, ctx.query.weaponSlots - size(build.weapon.decos)]); }
    const before = judgeTotals(ctx, s);
    const trees = Object.keys(S.steps).map(Number).filter(t => t !== S.TORSO && S.steps[t][3]);

    for (;;) {
      if (chestFree + conts.reduce((n, c) => n + c[1], 0) === 0) return build;
      // What must hold after an addition.
      const low = new Float64Array(NT).fill(-Infinity);
      for (const key of Object.keys(S.steps)) {
        const t = Number(key), v = s[t];
        if (v >= AT[5]) low[t] = AT[5]; else if (v >= AT[4]) low[t] = AT[4]; else if (v >= AT[3]) low[t] = AT[3];
        else if (v <= AT[2]) low[t] = v;          // already on a negative step: no lower
        else low[t] = AT[2] + 1;                   // stays off the negative steps
      }
      for (const [t, thr] of ctx.want) low[t] = Math.max(low[t], thr);
      const cands = [];
      for (const t of trees) {
        if (s[t] >= AT[3] || !ctx.jx.byTree[t].length) continue;
        let reach = mult * ctx.jx.best[t][chestFree];
        for (const c of conts) reach += ctx.jx.best[t][c[1]];
        if (s[t] + reach >= AT[3]) cands.push(t);
      }
      cands.sort((x, y) => (s[y] - s[x]) || (x - y));
      let added = false;
      for (const t of cands) {
        const keep = low[t];
        low[t] = AT[3];
        const sol = fitDecos(ctx.jx, s, low, chestFree, mult, conts.map(c => c[1]), used);
        low[t] = keep;
        if (!sol) continue;
        const next = Int32Array.from(s);
        const tally = (list, m) => { for (const id of list) for (const [tt, p] of D[id].sk) next[tt] += p * m; };
        tally(sol.chest, mult);
        sol.others.forEach(l => tally(l, 1));
        if (judgeTotals(ctx, next) > before) continue; // it would cost a wanted skill, or show a negative one
        for (const id of sol.chest) { chest.decos.push(id); chestFree -= D[id].s; used[id] = (used[id] || 0) + 1; }
        sol.others.forEach((l, k) => { for (const id of l) { conts[k][0].push(id); conts[k][1] -= D[id].s; used[id] = (used[id] || 0) + 1; } });
        s.set(next);
        added = true;
        break;
      }
      if (!added) return build;
    }
  }

  // ---- grouping -------------------------------------------------------
  function groupsFor(ctx, slot) {
    const table = ctx.data.armor[slot];
    const ids = candidates(ctx.data, ctx.query, slot);
    const map = new Map();
    for (const id of ids) {
      const a = table[id];
      const v = ctx.want.map(([t]) => { let n = 0; for (const [tt, p] of a.sk) if (tt === t) n += p; return n; });
      const key = v.join(",") + "|" + a.s + "|" + (a.t ? 1 : 0);
      let grp = map.get(key);
      if (!grp) map.set(key, grp = { v, slots: a.s, t: a.t ? 1 : 0, members: [] });
      grp.members.push(id);
    }
    const list = [...map.values()];
    for (const grp of list) grp.members.sort((x, y) => (table[y].d[1] - table[x].d[1]) || (x - y));
    list.sort((x, y) => (table[y.members[0]].d[1] - table[x.members[0]].d[1]) || (x.members[0] - y.members[0]));
    // A part with nothing to wear is left empty rather than ending the search.
    if (!list.length) list.push({ v: ctx.want.map(() => 0), slots: 0, t: 0, members: [null] });
    return list;
  }

  // ---- the walk -------------------------------------------------------
  // Yields { groups: {slot: group} } for every combination of groups that can
  // reach every wanted skill, and `null` now and then so a caller can pause.
  function* combos(ctx, stats) {
    const W = ctx.want.length;
    const T = ctx.want.map(w => w[1]);
    const gain = c => ctx.want.map(([t]) => ctx.jx.best[t][c]);
    const gains = [gain(0), gain(1), gain(2), gain(3)];
    const G = {};
    for (const slot of SLOTS) G[slot] = groupsFor(ctx, slot);

    const remBest = [], remTorso = [];
    for (let d = OTHER.length; d >= 0; d--) {
      remBest[d] = new Array(W).fill(0); remTorso[d] = 0;
      if (d === OTHER.length) continue;
      let torsoHere = 0;
      for (let i = 0; i < W; i++) {
        let m = -Infinity;
        for (const grp of G[OTHER[d]]) { m = Math.max(m, grp.v[i] + gains[grp.slots][i]); if (grp.t) torsoHere = 1; }
        remBest[d][i] = remBest[d + 1][i] + m;
      }
      remTorso[d] = remTorso[d + 1] + torsoHere;
    }
    const chestSelfTorso = G.chest.some(grp => grp.t) ? 1 : 0;
    const chestBest = []; // [mult][i]: the most the chest can give at up to that multiplier
    for (let m = 1; m <= 6; m++) {
      chestBest[m] = new Array(W).fill(-Infinity);
      for (let i = 0; i < W; i++)
        for (const grp of G.chest) for (let k = 1; k <= m; k++)
          chestBest[m][i] = Math.max(chestBest[m][i], k * (grp.v[i] + gains[grp.slots][i]));
    }
    const weaponGain = gains[ctx.query.weaponSlots];
    const chosen = {};

    // The shared-slot bound. The bound above lets every wanted tree use every
    // slot for itself; this one makes them share. Weight tree i by
    // y_i = 1 / (the most points per slot any jewel gives it). Then no jewel
    // adds more than its own size to the weighted total of ANY subset A of
    // the wanted trees (its minus points only lower it), so a set that works
    // must have, for every A:
    //     sum over A of y_i * (armor points on i)  +  slots  >=  sum over A of y_i * T_i
    // with the chest's points and slots counted `mult` times. It is a sum of
    // the conditions "points + jewels >= threshold", so it never cuts a set
    // that works, and each part adds to it on its own.
    let share = 1; // the most wanted trees one jewel raises at once
    const seen = new Map();
    ctx.want.forEach(([t]) => { for (const j of ctx.jx.byTree[t]) seen.set(j.id, (seen.get(j.id) || 0) + 1); });
    for (const n of seen.values()) share = Math.max(share, n);
    const y = ctx.want.map(([t]) => {
      let r = 0;
      for (const j of ctx.jx.byTree[t]) r = Math.max(r, j.pts / j.s);
      return r > 0 ? 1 / (r * share) : 1;
    });
    const masks = [];
    for (let m = 1; m < (1 << W); m++) {
      let bits = 0;
      for (let i = 0; i < W; i++) if (m >> i & 1) bits++;
      if (bits >= 2 && (W <= 6 || bits === 2 || bits === W)) masks.push(m);
    }
    const M = masks.length;
    const phiOf = grp => masks.map(m => { let f = grp.slots; for (let i = 0; i < W; i++) if (m >> i & 1) f += y[i] * grp.v[i]; return f; });
    for (const slot of SLOTS) for (const grp of G[slot]) grp.phi = phiOf(grp);
    const tau = masks.map(m => { let f = 0; for (let i = 0; i < W; i++) if (m >> i & 1) f += y[i] * T[i]; return f - 1e-9; });
    const remPhi = [];
    for (let d = OTHER.length; d >= 0; d--) {
      remPhi[d] = new Array(M).fill(0);
      if (d === OTHER.length) continue;
      for (let a = 0; a < M; a++) {
        let m = -Infinity;
        for (const grp of G[OTHER[d]]) m = Math.max(m, grp.phi[a]);
        remPhi[d][a] = remPhi[d + 1][a] + m;
      }
    }
    const chestPhi = [];
    for (let m = 1; m <= 6; m++) {
      chestPhi[m] = new Array(M).fill(-Infinity);
      for (let a = 0; a < M; a++)
        for (const grp of G.chest) for (let k = 1; k <= m; k++) chestPhi[m][a] = Math.max(chestPhi[m][a], k * grp.phi[a]);
    }
    const weaponPhi = ctx.query.weaponSlots;

    function* rec(d, cur, torso, curPhi) {
      if (d === OTHER.length) {
        for (const cg of G.chest) {
          stats.nodes++;
          const mult = 1 + torso + cg.t;
          let reach = true;
          for (let a = 0; a < M; a++) if (curPhi[a] + mult * cg.phi[a] + weaponPhi < tau[a]) { reach = false; break; }
          if (!reach) continue;
          const ids = {};
          for (const slot of OTHER) ids[slot] = chosen[slot].members[0];
          ids.chest = cg.members[0];
          // fitTuple on the first members decides the whole combination when
          // negatives are not in play (all members look alike on wanted trees).
          const { sums } = armorSums(ctx, ids);
          const caps = containersOf(ctx, ids).map(c => c[1]);
          let key = cg.slots + "|" + mult + "|" + caps.join("") + "|";
          for (const [t] of ctx.want) key += sums[t] + ",";
          let sol = ctx.cache.get(key);
          if (sol === undefined) {
            sol = fitDecos(ctx.jx, sums, ctx.lowWant, cg.slots, mult, caps);
            ctx.cache.set(key, sol);
          }
          if (sol) yield { groups: Object.assign({ chest: cg }, chosen) };
        }
        return;
      }
      const slot = OTHER[d];
      for (const grp of G[slot]) {
        stats.nodes++;
        if ((stats.nodes & 1023) === 0) yield null;
        const ntorso = torso + grp.t;
        const mMax = Math.min(6, 1 + ntorso + remTorso[d + 1] + chestSelfTorso);
        let ok = true;
        // cur[] is the best the chosen parts can still reach: their points
        // plus the most their own slots could add to that tree.
        const ncur = new Array(W);
        for (let i = 0; i < W; i++) {
          ncur[i] = cur[i] + grp.v[i] + gains[grp.slots][i];
          if (ncur[i] + remBest[d + 1][i] + chestBest[mMax][i] + weaponGain[i] < T[i]) ok = false;
        }
        if (!ok) continue;
        const nphi = new Array(M);
        for (let a = 0; a < M; a++) {
          nphi[a] = curPhi[a] + grp.phi[a];
          if (nphi[a] + remPhi[d + 1][a] + chestPhi[mMax][a] + weaponPhi < tau[a]) { ok = false; break; }
        }
        if (!ok) continue;
        chosen[slot] = grp;
        yield* rec(d + 1, ncur, ntorso, nphi);
      }
      chosen[slot] = undefined;
    }
    yield* rec(0, new Array(W).fill(0), 0, new Array(M).fill(0));
  }

  // Every concrete set of a combination, best max defence first per part.
  function* tuplesOf(combo) {
    const lists = SLOTS.map(s => combo.groups[s].members);
    const idx = lists.map(() => 0);
    for (;;) {
      const ids = {};
      SLOTS.forEach((s, i) => { ids[s] = lists[i][idx[i]]; });
      yield ids;
      let i = SLOTS.length - 1;
      while (i >= 0 && ++idx[i] === lists[i].length) idx[i--] = 0;
      if (i < 0) return;
    }
  }

  // ---- public ---------------------------------------------------------
  // One result per combination of groups: the best-defence set of it that
  // meets the query, plus the interchangeable pieces of each part. Yields
  // { build, alts } and `null` ticks.
  function* resultsOf(ctx, stats, budget) {
    for (const combo of combos(ctx, stats)) {
      if (!combo) { yield null; continue; }
      stats.combos++;
      let build = null, tried = 0, exhausted = true;
      for (const ids of tuplesOf(combo)) {
        if (tried++ >= budget) { exhausted = false; break; }
        build = fitTuple(ctx, ids);
        if (build) break;
      }
      if (!build) {
        // Reaches the wanted points, but every set of it tried leaves a
        // negative skill.
        if (exhausted) stats.rejected++; else stats.unresolved++;
        continue;
      }
      const alts = {};
      for (const slot of SLOTS) alts[slot] = combo.groups[slot].members.slice();
      yield { build, alts };
    }
  }

  // opts: { limit, memberBudget, perExtra, extraLimit }. Yields results and
  // `null` ticks; the stats object is filled in as it goes.
  //
  // With query.extras on, the search is thorough and slow. Before the plain
  // search, it looks for sets that give the wanted skills AND others, level by
  // level: first every other tree's first positive skill is added to the
  // wanted ones, one tree at a time, and the same exact search is run; then
  // every pair of trees whose single searches both found a set; then triples,
  // and so on up to the game's limit of active skills. (If a group of extra
  // skills fits a set, so does every smaller group of them, so a group is
  // tried only when all of those were found.) Each search that finds sets
  // keeps its first `perExtra` (fewer for larger groups). A set whose extra skill comes from the armor
  // is found this way; spare slots alone (extend) cannot find it, and it may
  // lie past the plain search's result limit. Every set of either pass still
  // has its spare slots spent by extend().
  function* search(data, query, opts, stats) {
    opts = opts || {};
    const limit = opts.limit || 300;
    const budget = opts.memberBudget || 200;
    const perExtra = opts.perExtra || 10;
    const extraLimit = opts.extraLimit || 3000;
    Object.assign(stats, { nodes: 0, combos: 0, shown: 0, rejected: 0, unresolved: 0, capped: false, extraLevel: 0 });
    if (!query.want.length) return;
    const ctx = prepare(data, query);
    const seen = new Set();
    const keyOf = build => SLOTS.map(s => (build.pieces[s] ? build.pieces[s].id : "")).join(",");
    // The same pieces with other decorations are another set in the first pass.
    const fullOf = build => keyOf(build) + "|" + SLOTS.map(s => (build.pieces[s] ? build.pieces[s].decos.slice().sort() : "")).join("/") + "/" + build.weapon.decos.slice().sort();
    const seenFull = new Set();
    let plainLimit = limit;
    if (query.extras) {
      const S = data.skills, AT = S.STEP_AT;
      const wanted = new Set(ctx.want.map(w => w[0]));
      const first = new Map(); // tree -> the points of its first positive skill
      for (const key of Object.keys(S.steps)) {
        const t = Number(key);
        if (t === S.TORSO || wanted.has(t)) continue;
        const k = [3, 4, 5].find(i => S.steps[t][i]);
        if (k != null) first.set(t, AT[k]);
      }
      const trees = [...first.keys()].sort((x, y) => x - y);
      let level = [[]], found = new Set([""]);
      const deepest = S.MAX_ACTIVE - wanted.size;
      outer:
      for (let depth = 1; depth <= deepest && level.length; depth++) {
        stats.extraLevel = depth;
        const next = [], nextFound = new Set();
        for (const group of level) {
          for (const t of trees) {
            if (group.length && t <= group[group.length - 1]) continue;
            const cand = group.concat([t]);
            // Every group one smaller must have been found.
            if (depth > 1 && cand.some((_, i) => !found.has(cand.filter((__, j) => j !== i).join(",")))) continue;
            const ctx2 = prepare(data, Object.assign({}, query, { want: query.want.concat(cand.map(x => [x, first.get(x)])) }));
            const side = { nodes: 0, combos: 0, rejected: 0, unresolved: 0 };
            let n = 0, any = false;
            for (const r of resultsOf(ctx2, side, budget)) {
              if (!r) { yield null; continue; }
              any = true;
              extend(ctx, r.build);
              const id = fullOf(r.build);
              if (!seenFull.has(id)) {
                seenFull.add(id);
                seen.add(keyOf(r.build));
                stats.shown++;
                yield r;
                if (stats.shown >= extraLimit) { stats.capped = true; stats.nodes += side.nodes; break outer; }
              }
              if (++n >= Math.max(2, Math.floor(perExtra / depth))) { stats.capped = true; break; }
            }
            stats.nodes += side.nodes;
            if (any) { next.push(cand); nextFound.add(cand.join(",")); }
          }
        }
        level = next; found = nextFound;
      }
      plainLimit = stats.shown + limit;
    }
    for (const r of resultsOf(ctx, stats, budget)) {
      if (!r) { yield null; continue; }
      const id = keyOf(r.build);
      if (seen.has(id)) continue;
      seen.add(id);
      if (query.extras) extend(ctx, r.build);
      stats.shown++;
      yield r;
      if (stats.shown >= plainLimit) { stats.capped = true; return; }
    }
  }

  // Every concrete set that meets the query (tests; small tables only).
  function* all(data, query) {
    if (!query.want.length) return;
    const ctx = prepare(data, query);
    const stats = { nodes: 0 };
    for (const combo of combos(ctx, stats)) {
      if (!combo) continue;
      for (const ids of tuplesOf(combo)) {
        const build = fitTuple(ctx, ids);
        if (build) yield query.extras ? extend(ctx, build) : build;
      }
    }
  }

  // One concrete set, as the UI needs when a piece is swapped by hand.
  function fitOne(data, query, ids) {
    const ctx = prepare(data, query);
    const build = fitTuple(ctx, ids);
    return build && query.extras ? extend(ctx, build) : build;
  }

  g.SSSearch = { search, all, fitOne, candidates, SLOTS };
})(typeof window !== "undefined" ? window : globalThis);
