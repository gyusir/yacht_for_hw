// Fence (울타리 치기) engine checks: node tools/fence_test.js [puzzlesPerLevel]
'use strict';
const assert = require('assert');
const F = require('../js/fence.js');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok  ' + name); }

// Rules example board (5x5) from the design mockup. Dot path of the drawn fence, as [row, col].
const EXAMPLE_CLUES = [
  0, 2, -1, -1, -1,
  -1, -1, -1, 1, 2,
  -1, -1, 2, -1, 3,
  1, -1, 2, 1, 3,
  -1, -1, -1, -1, -1
];
const EXAMPLE_PATH = [[0,2],[0,3],[1,3],[1,4],[0,4],[0,5],[1,5],[2,5],[2,4],[3,4],[3,5],[4,5],[4,4],[5,4],[5,3],[5,2],[5,1],[5,0],
  [4,0],[4,1],[4,2],[4,3],[3,3],[2,3],[2,2],[2,1],[1,1],[1,2],[0,2]];

function pathLines(g, path) {
  const lines = new Uint8Array(g.nE);
  for (let i = 1; i < path.length; i++) {
    const e = g.edgeBetween(g.dot(path[i - 1][0], path[i - 1][1]), g.dot(path[i][0], path[i][1]));
    assert(e >= 0, 'path step ' + i + ' is not between neighbouring dots');
    lines[e] = 1;
  }
  return lines;
}

test('mockup example fence satisfies its clues', () => {
  const g = F.makeGrid(5, 5);
  assert.deepStrictEqual(F.check(g, pathLines(g, EXAMPLE_PATH), EXAMPLE_CLUES), { ok: true });
});

test('check() names what is wrong', () => {
  const g = F.makeGrid(5, 5);
  const lines = pathLines(g, EXAMPLE_PATH);
  assert.strictEqual(F.check(g, new Uint8Array(g.nE), EXAMPLE_CLUES).reason, 'empty');
  const open = lines.slice(); open[g.hEdge(0, 2)] = 0;
  assert.strictEqual(F.check(g, open, EXAMPLE_CLUES).reason, 'open');
  // Two separate unit squares on an empty board.
  const two = new Uint8Array(g.nE);
  [g.hEdge(0, 0), g.hEdge(1, 0), g.vEdge(0, 0), g.vEdge(0, 1), g.hEdge(3, 3), g.hEdge(4, 3), g.vEdge(3, 3), g.vEdge(3, 4)].forEach((e) => { two[e] = 1; });
  assert.strictEqual(F.check(g, two, EXAMPLE_CLUES.map(() => -1)).reason, 'split');
  const branch = lines.slice(); branch[g.vEdge(0, 2)] = 1; branch[g.vEdge(1, 2)] = 1;
  assert.strictEqual(F.check(g, branch, EXAMPLE_CLUES).reason, 'branch');
  // Same loop, wrong clue.
  const clues = EXAMPLE_CLUES.slice(); clues[0] = 1;
  assert.strictEqual(F.check(g, lines, clues).reason, 'clue');
});

test('solver finds the example fence', () => {
  const g = F.makeGrid(5, 5);
  const res = F.solve(g, EXAMPLE_CLUES, 2);
  assert(res.count >= 1, 'no solution');
  assert.strictEqual(F.check(g, res.solution, EXAMPLE_CLUES).ok, true);
});

test('same seed, same puzzle', () => {
  const a = F.generate('easy', 12345), b = F.generate('easy', 12345);
  assert.deepStrictEqual(a.clues, b.clues);
});

const N = Number(process.argv[2] || 15);
['easy', 'normal', 'hard', 'expert'].forEach((level) => {
  test(level + ': ' + N + ' generated puzzles have exactly one answer', () => {
    let worst = 0, total = 0, shown = 0;
    for (let i = 0; i < N; i++) {
      const t0 = Date.now();
      const p = F.generate(level, 1000 + i * 7919);
      const ms = Date.now() - t0;
      worst = Math.max(worst, ms); total += ms;
      const g = F.makeGrid(p.R, p.C);
      assert.strictEqual(F.check(g, p.solution, p.clues).ok, true, 'solution does not fit clues');
      const res = F.solve(g, p.clues, 2, 2000000);
      assert(!res.aborted, 'solver gave up');
      assert.strictEqual(res.count, 1, 'not unique');
      shown += p.clues.filter((c) => c >= 0).length / p.clues.length;
    }
    console.log('    avg ' + Math.round(total / N) + 'ms, worst ' + worst + 'ms, clues shown ' + Math.round(shown / N * 100) + '%');
  });
});

console.log(passed + ' passed');
