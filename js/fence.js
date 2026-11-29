// Fence (울타리 치기) puzzle engine: grid model, unique-solution solver and puzzle generator.
// Pure logic, no DOM. Loaded in the browser (window.YachtGame.Fence) and in Node (tools/fence_test.js).
//
// Grid: R x C cells, (R+1) x (C+1) dots. Edges are numbered horizontals first:
//   H(r,c) = r*C + c            dot (r,c) -- dot (r,c+1),  r in 0..R, c in 0..C-1
//   V(r,c) = (R+1)*C + r*(C+1) + c   dot (r,c) -- dot (r+1,c), r in 0..R-1, c in 0..C
// A clue on cell (r,c) is the number of its 4 edges that are part of the fence.
// A solution is one closed loop (every dot has 0 or 2 fence edges, all fence edges connected) matching every clue.
(function (root) {
  'use strict';

  var UNKNOWN = 0, ON = 1, OFF = 2;

  function makeGrid(R, C) {
    var nH = (R + 1) * C, nE = nH + R * (C + 1), nD = (R + 1) * (C + 1);
    var ea = new Int16Array(nE), eb = new Int16Array(nE);
    var dotEdges = [], cellEdges = [], edgeCells = [];
    var d, e, r, c;
    for (d = 0; d < nD; d++) dotEdges.push([]);
    for (e = 0; e < nE; e++) edgeCells.push([]);
    for (r = 0; r <= R; r++) for (c = 0; c < C; c++) {
      e = r * C + c; ea[e] = r * (C + 1) + c; eb[e] = ea[e] + 1;
    }
    for (r = 0; r < R; r++) for (c = 0; c <= C; c++) {
      e = nH + r * (C + 1) + c; ea[e] = r * (C + 1) + c; eb[e] = ea[e] + (C + 1);
    }
    for (e = 0; e < nE; e++) { dotEdges[ea[e]].push(e); dotEdges[eb[e]].push(e); }
    for (r = 0; r < R; r++) for (c = 0; c < C; c++) {
      var es = [r * C + c, (r + 1) * C + c, nH + r * (C + 1) + c, nH + r * (C + 1) + c + 1];
      cellEdges.push(es);
      for (var k = 0; k < 4; k++) edgeCells[es[k]].push(r * C + c);
    }
    return {
      R: R, C: C, nH: nH, nE: nE, nD: nD, ea: ea, eb: eb,
      dotEdges: dotEdges, cellEdges: cellEdges, edgeCells: edgeCells,
      hEdge: function (r, c) { return r * C + c; },
      vEdge: function (r, c) { return nH + r * (C + 1) + c; },
      dot: function (r, c) { return r * (C + 1) + c; },
      // Edge between two dots, or -1 if they are not neighbours.
      edgeBetween: function (d1, d2) {
        var list = dotEdges[d1];
        for (var i = 0; i < list.length; i++) {
          var x = list[i];
          if ((ea[x] === d1 && eb[x] === d2) || (ea[x] === d2 && eb[x] === d1)) return x;
        }
        return -1;
      }
    };
  }

  // ---- Checking a drawn fence -------------------------------------------------------------

  // lines: array/typed array, truthy = fence edge. clues: array of -1 (hidden) or 0..3.
  // Returns { ok, reason } where reason is one of: empty, branch, open, split, clue.
  function check(g, lines, clues) {
    var deg = new Int8Array(g.nD), count = 0, e, d, i;
    for (e = 0; e < g.nE; e++) if (lines[e]) { deg[g.ea[e]]++; deg[g.eb[e]]++; count++; }
    if (!count) return { ok: false, reason: 'empty' };
    for (d = 0; d < g.nD; d++) {
      if (deg[d] > 2) return { ok: false, reason: 'branch' };
      if (deg[d] === 1) return { ok: false, reason: 'open' };
    }
    // Every dot now has 0 or 2 lines, so the lines form disjoint loops: count the edges reachable from one.
    var start = -1;
    for (e = 0; e < g.nE; e++) if (lines[e]) { start = e; break; }
    var seen = new Uint8Array(g.nE), stack = [start], reached = 0;
    seen[start] = 1;
    while (stack.length) {
      var x = stack.pop(); reached++;
      var ends = [g.ea[x], g.eb[x]];
      for (i = 0; i < 2; i++) {
        var list = g.dotEdges[ends[i]];
        for (var j = 0; j < list.length; j++) {
          var y = list[j];
          if (lines[y] && !seen[y]) { seen[y] = 1; stack.push(y); }
        }
      }
    }
    if (reached !== count) return { ok: false, reason: 'split' };
    for (var cell = 0; cell < clues.length; cell++) {
      if (clues[cell] < 0) continue;
      var n = 0, es = g.cellEdges[cell];
      for (i = 0; i < 4; i++) if (lines[es[i]]) n++;
      if (n !== clues[cell]) return { ok: false, reason: 'clue' };
    }
    return { ok: true };
  }

  // ---- Solver ----------------------------------------------------------------------------

  // Fills forced edges. Returns false on contradiction, 'done' when a complete single loop is found.
  function propagate(g, st, clues) {
    var changed = true, i, d, cell, list, on, unk;
    while (changed) {
      changed = false;
      for (d = 0; d < g.nD; d++) {
        list = g.dotEdges[d]; on = 0; unk = 0;
        for (i = 0; i < list.length; i++) { if (st[list[i]] === ON) on++; else if (st[list[i]] === UNKNOWN) unk++; }
        if (on > 2) return false;
        if (!unk) { if (on === 1) return false; continue; }
        if (on === 2 || (on === 0 && unk === 1)) {
          for (i = 0; i < list.length; i++) if (st[list[i]] === UNKNOWN) st[list[i]] = OFF;
          changed = true;
        } else if (on === 1 && unk === 1) {
          for (i = 0; i < list.length; i++) if (st[list[i]] === UNKNOWN) st[list[i]] = ON;
          changed = true;
        }
      }
      for (cell = 0; cell < clues.length; cell++) {
        var k = clues[cell];
        if (k < 0) continue;
        list = g.cellEdges[cell]; on = 0; unk = 0;
        for (i = 0; i < 4; i++) { if (st[list[i]] === ON) on++; else if (st[list[i]] === UNKNOWN) unk++; }
        if (on > k || on + unk < k) return false;
        if (!unk) continue;
        if (on === k) { for (i = 0; i < 4; i++) if (st[list[i]] === UNKNOWN) st[list[i]] = OFF; changed = true; }
        else if (on + unk === k) { for (i = 0; i < 4; i++) if (st[list[i]] === UNKNOWN) st[list[i]] = ON; changed = true; }
      }
    }
    return loopCheck(g, st, clues);
  }

  // A closed loop must be the whole fence: if one exists, everything else is off and the clues must hold.
  function loopCheck(g, st, clues) {
    var parent = new Int16Array(g.nD), e, d, i;
    for (d = 0; d < g.nD; d++) parent[d] = d;
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    var onCount = 0;
    for (e = 0; e < g.nE; e++) if (st[e] === ON) { onCount++; parent[find(g.ea[e])] = find(g.eb[e]); }
    if (!onCount) return true;
    // A component is closed when none of its dots has exactly one ON edge.
    var open = new Uint8Array(g.nD), size = new Int16Array(g.nD);
    for (d = 0; d < g.nD; d++) {
      var list = g.dotEdges[d], on = 0;
      for (i = 0; i < list.length; i++) if (st[list[i]] === ON) on++;
      if (on === 1) open[find(d)] = 1;
    }
    for (e = 0; e < g.nE; e++) if (st[e] === ON) size[find(g.ea[e])]++;
    for (d = 0; d < g.nD; d++) {
      if (find(d) !== d || !size[d] || open[d]) continue;
      if (size[d] !== onCount) return false;          // a finished loop plus other lines: two fences
      for (e = 0; e < g.nE; e++) if (st[e] === UNKNOWN) st[e] = OFF;
      for (var cell = 0; cell < clues.length; cell++) {
        if (clues[cell] < 0) continue;
        var n = 0, es = g.cellEdges[cell];
        for (i = 0; i < 4; i++) if (st[es[i]] === ON) n++;
        if (n !== clues[cell]) return false;
      }
      return 'done';
    }
    return true;
  }

  function pickEdge(g, st, clues) {
    var d, i, list, e;
    // Extend a loose end first: it keeps the search on one growing path.
    for (d = 0; d < g.nD; d++) {
      list = g.dotEdges[d];
      var on = 0, cand = -1;
      for (i = 0; i < list.length; i++) { if (st[list[i]] === ON) on++; else if (st[list[i]] === UNKNOWN) cand = list[i]; }
      if (on === 1 && cand >= 0) return cand;
    }
    for (var cell = 0; cell < clues.length; cell++) {
      if (clues[cell] < 0) continue;
      list = g.cellEdges[cell];
      for (i = 0; i < 4; i++) if (st[list[i]] === UNKNOWN) return list[i];
    }
    for (e = 0; e < g.nE; e++) if (st[e] === UNKNOWN) return e;
    return -1;
  }

  // Counts solutions up to `limit`. Returns { count, solution (first found, Int8Array of 0/1), nodes }.
  function solve(g, clues, limit, maxNodes) {
    limit = limit || 2;
    maxNodes = maxNodes || 200000;
    var out = { count: 0, solution: null, nodes: 0, aborted: false };
    function rec(st) {
      if (out.count >= limit || out.aborted) return;
      if (++out.nodes > maxNodes) { out.aborted = true; return; }
      var p = propagate(g, st, clues);
      if (!p) return;
      if (p === 'done') {
        out.count++;
        if (!out.solution) { out.solution = new Int8Array(g.nE); for (var i = 0; i < g.nE; i++) out.solution[i] = st[i] === ON ? 1 : 0; }
        return;
      }
      var e = pickEdge(g, st, clues);
      if (e < 0) return;   // everything decided but no loop closed (all OFF)
      var a = new Int8Array(st); a[e] = ON; rec(a);
      var b = new Int8Array(st); b[e] = OFF; rec(b);
    }
    rec(new Int8Array(g.nE));
    return out;
  }

  // ---- Generator -------------------------------------------------------------------------

  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () {   // mulberry32
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Fence = boundary of a cell region. Valid when it is a single loop (region connected, no holes, no pinch points).
  function boundary(g, inside) {
    var lines = new Uint8Array(g.nE);
    for (var e = 0; e < g.nE; e++) {
      var cs = g.edgeCells[e], n = 0;
      for (var i = 0; i < cs.length; i++) if (inside[cs[i]]) n++;
      lines[e] = n === 1 ? 1 : 0;
    }
    return lines;
  }

  function randomLoop(g, rand, fill) {
    var nC = g.R * g.C, inside = new Uint8Array(nC);
    inside[Math.floor(rand() * nC)] = 1;
    var size = 1, target = Math.round(nC * fill), tries = 0;
    var none = [];
    for (var z = 0; z < nC; z++) none.push(-1);
    while (size < target && tries < nC * 30) {
      tries++;
      var cell = Math.floor(rand() * nC);
      if (inside[cell]) continue;
      var r = Math.floor(cell / g.C), c = cell % g.C;
      var touches = (r > 0 && inside[cell - g.C]) || (r < g.R - 1 && inside[cell + g.C]) ||
                    (c > 0 && inside[cell - 1]) || (c < g.C - 1 && inside[cell + 1]);
      if (!touches) continue;
      inside[cell] = 1;
      if (check(g, boundary(g, inside), none).ok) size++;
      else inside[cell] = 0;
    }
    return boundary(g, inside);
  }

  function cluesFor(g, lines) {
    var clues = [];
    for (var cell = 0; cell < g.R * g.C; cell++) {
      var n = 0, es = g.cellEdges[cell];
      for (var i = 0; i < 4; i++) if (lines[es[i]]) n++;
      clues.push(n);
    }
    return clues;
  }

  var LEVELS = {
    easy:   { R: 5, C: 5, fill: 0.55, keep: 0.62 },
    normal: { R: 6, C: 6, fill: 0.55, keep: 0.48 },
    hard:   { R: 7, C: 7, fill: 0.55, keep: 0.0 },
    expert: { R: 8, C: 8, fill: 0.55, keep: 0.0 }
  };

  // Returns { R, C, clues, solution, seed }: clues hidden as -1, exactly one solution.
  function generate(level, seed) {
    var L = LEVELS[level] || LEVELS.normal;
    if (seed === undefined) seed = Math.floor(Math.random() * 4294967296);
    var rand = rng(seed), g = makeGrid(L.R, L.C);
    var lines = randomLoop(g, rand, L.fill + (rand() - 0.5) * 0.15);
    var clues = cluesFor(g, lines);
    var order = [];
    for (var i = 0; i < clues.length; i++) order.push(i);
    for (i = order.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = order[i]; order[i] = order[j]; order[j] = t; }
    var shown = clues.length, floor = Math.ceil(clues.length * L.keep);
    for (i = 0; i < order.length && shown > floor; i++) {
      var cell = order[i], was = clues[cell];
      clues[cell] = -1;
      var res = solve(g, clues, 2);
      if (res.count !== 1 || res.aborted) clues[cell] = was;
      else shown--;
    }
    var sol = new Uint8Array(g.nE);
    for (i = 0; i < g.nE; i++) sol[i] = lines[i];
    return { R: L.R, C: L.C, level: level, clues: clues, solution: sol, seed: seed };
  }

  var api = { makeGrid: makeGrid, check: check, solve: solve, generate: generate, LEVELS: LEVELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.YachtGame = root.YachtGame || {}; root.YachtGame.Fence = api; }
})(typeof window !== 'undefined' ? window : this);
