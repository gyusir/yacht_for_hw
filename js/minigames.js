// Secret game room: tap the version label 5 times (outside a game) to open it.
// Games run fully in the browser; records stay in localStorage on this device.
// Fence (울타리 치기): puzzle engine in js/fence.js, this file draws the board and handles input.
(function () {
  'use strict';

  var YG = window.YachtGame = window.YachtGame || {};
  var Fence = YG.Fence;
  var SVGNS = 'http://www.w3.org/2000/svg';
  var S = 100, PAD = 46;               // dot spacing and margin in SVG units
  var NONE = 0, LINE = 1, MARK = 2;
  var LEVELS = ['easy', 'normal', 'hard', 'expert'];
  var BEST_KEY = 'yacht-fence-best', SEEN_KEY = 'yacht-fence-seen', LEVEL_KEY = 'yacht-fence-level', RULES_KEY = 'yacht-fence-rules-seen';
  var SEEN_MAX = 400;

  function t(k) { return YG.I18n ? YG.I18n.t(k) : k; }
  function $(id) { return document.getElementById(id); }
  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ } }
  function fmt(ms) {
    var s = Math.floor(ms / 1000), m = Math.floor(s / 60);
    return (m < 10 ? '0' : '') + m + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
  }
  function randomSeed() {
    try { var a = new Uint32Array(1); crypto.getRandomValues(a); return a[0]; } catch (e) { return Math.floor(Math.random() * 4294967296); }
  }
  function el(name, attrs, parent) {
    var n = document.createElementNS(SVGNS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  // ---- Board drawing (shared by the game and the rules example) ----

  function dotXY(g, d) { return { x: PAD + (d % (g.C + 1)) * S, y: PAD + Math.floor(d / (g.C + 1)) * S }; }

  // Builds an SVG for a grid. Returns handles to repaint edges.
  function buildBoard(container, g, clues) {
    container.innerHTML = '';
    var w = g.C * S + PAD * 2, h = g.R * S + PAD * 2;
    var svg = el('svg', { viewBox: '0 0 ' + w + ' ' + h, class: 'fence-svg', role: 'img' });
    var answer = el('g', { class: 'fence-answer' }, svg);
    var marks = el('g', { class: 'fence-marks' }, svg);
    var lines = el('g', { class: 'fence-lines' }, svg);
    var dots = el('g', { class: 'fence-dots' }, svg);
    var nums = el('g', { class: 'fence-nums' }, svg);
    for (var d = 0; d < g.nD; d++) { var p = dotXY(g, d); el('circle', { cx: p.x, cy: p.y, r: 8.5 }, dots); }
    for (var cell = 0; cell < clues.length; cell++) {
      if (clues[cell] < 0) continue;
      var r = Math.floor(cell / g.C), c = cell % g.C;
      var tx = el('text', { x: PAD + c * S + S / 2, y: PAD + r * S + S / 2, 'dominant-baseline': 'central', 'text-anchor': 'middle' }, nums);
      tx.textContent = String(clues[cell]);
    }
    container.appendChild(svg);
    return { svg: svg, answer: answer, marks: marks, lines: lines, nums: nums };
  }

  function paintEdges(g, board, state) {
    board.lines.innerHTML = ''; board.marks.innerHTML = '';
    for (var e = 0; e < g.nE; e++) {
      if (!state[e]) continue;
      var a = dotXY(g, g.ea[e]), b = dotXY(g, g.eb[e]);
      if (state[e] === LINE) {
        el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, board.lines);
      } else {
        var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, k = 9;
        el('path', { d: 'M' + (mx - k) + ' ' + (my - k) + 'L' + (mx + k) + ' ' + (my + k) + 'M' + (mx + k) + ' ' + (my - k) + 'L' + (mx - k) + ' ' + (my + k) }, board.marks);
      }
    }
  }

  function paintAnswer(g, board, solution) {
    board.answer.innerHTML = '';
    for (var e = 0; e < g.nE; e++) {
      if (!solution[e]) continue;
      var a = dotXY(g, g.ea[e]), b = dotXY(g, g.eb[e]);
      el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, board.answer);
    }
  }

  // Rules example: the 5x5 board from the design mockup, fence already drawn.
  var EXAMPLE = {
    clues: [0, 2, -1, -1, -1, -1, -1, -1, 1, 2, -1, -1, 2, -1, 3, 1, -1, 2, 1, 3, -1, -1, -1, -1, -1],
    path: [[0,2],[0,3],[1,3],[1,4],[0,4],[0,5],[1,5],[2,5],[2,4],[3,4],[3,5],[4,5],[4,4],[5,4],[5,3],[5,2],[5,1],[5,0],
           [4,0],[4,1],[4,2],[4,3],[3,3],[2,3],[2,2],[2,1],[1,1],[1,2],[0,2]]
  };
  function drawExample() {
    var box = $('fence-rules-example');
    if (!box || box.firstChild) return;
    var g = Fence.makeGrid(5, 5), state = new Int8Array(g.nE);
    for (var i = 1; i < EXAMPLE.path.length; i++) {
      var p = EXAMPLE.path[i - 1], q = EXAMPLE.path[i];
      state[g.edgeBetween(g.dot(p[0], p[1]), g.dot(q[0], q[1]))] = LINE;
    }
    paintEdges(g, buildBoard(box, g, EXAMPLE.clues), state);
  }

  // ---- Game state ----

  var level = load(LEVEL_KEY, 'easy');
  if (LEVELS.indexOf(level) < 0) level = 'easy';
  var puzzle = null, grid = null, board = null, state = null;
  var history = [], gesture = null, mode = LINE, over = false;
  var startedAt = 0, timerId = null, buzzArmed = 0, clearArmed = 0, armTimer = null, clearTimer = null;
  var returnTo = 'screen-login';

  function puzzleKey(p) { return p.level + ':' + p.clues.map(function (c) { return c < 0 ? '.' : c; }).join(''); }

  // A fresh puzzle this device has not seen yet (random seed, so repeats are already very unlikely).
  function makePuzzle(lv) {
    var seen = load(SEEN_KEY, []), p = null;
    for (var i = 0; i < 12; i++) {
      p = Fence.generate(lv, randomSeed());
      if (seen.indexOf(puzzleKey(p)) < 0) break;
    }
    seen.push(puzzleKey(p));
    if (seen.length > SEEN_MAX) seen = seen.slice(seen.length - SEEN_MAX);
    save(SEEN_KEY, seen);
    return p;
  }

  function newPuzzle() {
    stopTimer();
    over = false;
    disarm();
    $('fence-result').hidden = true;
    $('fence-buzzer').hidden = false;
    setControlsEnabled(false);
    var box = $('fence-board');
    box.classList.remove('is-over', 'is-win', 'is-fail');
    box.innerHTML = '<div class="fence-making">' + t('fence_making') + '</div>';
    $('fence-timer').textContent = '00:00';
    renderBest();
    // Let the "building" message paint before the (up to ~1s) generation runs.
    setTimeout(function () {
      puzzle = makePuzzle(level);
      grid = Fence.makeGrid(puzzle.R, puzzle.C);
      state = new Int8Array(grid.nE);
      history = [];
      board = buildBoard(box, grid, puzzle.clues);
      bindBoard(board.svg);
      paintEdges(grid, board, state);
      setControlsEnabled(true);
      startTimer();
    }, 30);
  }

  function setControlsEnabled(on) {
    ['fence-undo', 'fence-clear', 'fence-buzzer', 'fence-mode-line', 'fence-mode-x'].forEach(function (id) { $(id).disabled = !on; });
  }

  function startTimer() {
    startedAt = Date.now();
    timerId = setInterval(function () { $('fence-timer').textContent = fmt(Date.now() - startedAt); }, 250);
  }
  function stopTimer() { if (timerId) clearInterval(timerId); timerId = null; }

  function renderBest() {
    var best = load(BEST_KEY, {});
    $('fence-best').textContent = best[level] ? t('fence_best') + ' ' + fmt(best[level]) : '';
    var tabs = $('fence-levels').querySelectorAll('button');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-level') === level;
      tabs[i].classList.toggle('active', on);
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }

  function renderLabBest() {
    var best = load(BEST_KEY, {}), parts = [];
    LEVELS.forEach(function (lv) { if (best[lv]) parts.push(t('fence_level_' + lv) + ' ' + fmt(best[lv])); });
    $('lab-fence-best').textContent = parts.length ? '🏆 ' + parts.join(' · ') : '';
  }

  // ---- Input ----

  function svgPoint(svg, ev) {
    var pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }
  function nearestDot(p, maxDist) {
    var c = Math.round((p.x - PAD) / S), r = Math.round((p.y - PAD) / S);
    if (r < 0 || c < 0 || r > grid.R || c > grid.C) return -1;
    var dx = p.x - (PAD + c * S), dy = p.y - (PAD + r * S);
    return dx * dx + dy * dy <= maxDist * maxDist ? grid.dot(r, c) : -1;
  }
  function nearestEdge(p) {
    var best = -1, bestD = S * 0.5;
    for (var e = 0; e < grid.nE; e++) {
      var a = dotXY(grid, grid.ea[e]), b = dotXY(grid, grid.eb[e]);
      var d = Math.hypot(p.x - (a.x + b.x) / 2, p.y - (a.y + b.y) / 2);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  function setEdge(e, v) {
    if (state[e] === v) return;
    gesture.push({ e: e, prev: state[e] });
    state[e] = v;
  }
  function endGesture() {
    if (gesture && gesture.length) history.push(gesture);
    gesture = null;
    paintEdges(grid, board, state);
  }

  function bindBoard(svg) {
    var drag = null;
    svg.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    svg.addEventListener('pointerdown', function (ev) {
      if (over || !grid) return;
      ev.preventDefault();
      disarm();
      var p = svgPoint(svg, ev);
      drag = { id: ev.pointerId, start: p, lastDot: nearestDot(p, S * 0.42), action: null, moved: false, useMark: mode === MARK || ev.button === 2 };
      gesture = [];
      try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    });
    svg.addEventListener('pointermove', function (ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      var p = svgPoint(svg, ev);
      if (drag.lastDot < 0) { drag.lastDot = nearestDot(p, S * 0.3); return; }
      var d = nearestDot(p, S * 0.32);
      if (d < 0 || d === drag.lastDot) return;
      var e = grid.edgeBetween(drag.lastDot, d);
      drag.lastDot = d;
      if (e < 0) return;
      var on = drag.useMark ? MARK : LINE;
      // The first edge decides the stroke: drawing over an existing line erases along the way.
      if (!drag.action) drag.action = state[e] === on ? 'erase' : 'draw';
      if (drag.action === 'draw') setEdge(e, on);
      else if (state[e] === on) setEdge(e, NONE);
      drag.moved = true;
      paintEdges(grid, board, state);
    });
    function finish(ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      if (!drag.moved) {
        var e = nearestEdge(svgPoint(svg, ev));
        if (e >= 0) {
          var on = drag.useMark ? MARK : LINE;
          setEdge(e, state[e] === on ? NONE : on);
        }
      }
      drag = null;
      endGesture();
    }
    svg.addEventListener('pointerup', finish);
    svg.addEventListener('pointercancel', finish);
  }

  function undo() {
    if (over) return;
    var g = history.pop();
    if (!g) return;
    for (var i = g.length - 1; i >= 0; i--) state[g[i].e] = g[i].prev;
    paintEdges(grid, board, state);
  }

  function clearAll() {
    if (over) return;
    if (!clearArmed) {
      clearArmed = 1;
      $('fence-clear').textContent = t('fence_clear_confirm');
      $('fence-clear').classList.add('armed');
      clearTimeout(clearTimer);
      clearTimer = setTimeout(disarm, 2500);
      return;
    }
    disarm();
    gesture = [];
    for (var e = 0; e < grid.nE; e++) if (state[e]) setEdge(e, NONE);
    endGesture();
  }

  function disarm() {
    buzzArmed = 0; clearArmed = 0;
    clearTimeout(armTimer); clearTimeout(clearTimer);
    var bz = $('fence-buzzer'), cl = $('fence-clear');
    if (bz) { bz.textContent = t('fence_buzzer'); bz.classList.remove('armed'); }
    if (cl) { cl.textContent = t('fence_clear'); cl.classList.remove('armed'); }
  }

  function setMode(m) {
    mode = m;
    $('fence-mode-line').classList.toggle('active', m === LINE);
    $('fence-mode-x').classList.toggle('active', m === MARK);
  }

  // One press only: the first tap arms the buzzer, the second submits.
  function buzz() {
    if (over || !grid) return;
    if (!buzzArmed) {
      buzzArmed = 1;
      var bz = $('fence-buzzer');
      bz.textContent = t('fence_buzzer_confirm');
      bz.classList.add('armed');
      clearTimeout(armTimer);
      armTimer = setTimeout(disarm, 3000);
      return;
    }
    disarm();
    over = true;
    stopTimer();
    var ms = Date.now() - startedAt;
    var lines = new Uint8Array(grid.nE);
    for (var e = 0; e < grid.nE; e++) lines[e] = state[e] === LINE ? 1 : 0;
    var res = Fence.check(grid, lines, puzzle.clues);
    var box = $('fence-board');
    box.classList.add('is-over', res.ok ? 'is-win' : 'is-fail');
    setControlsEnabled(false);
    $('fence-buzzer').hidden = true;
    var title = $('fence-result-title'), detail = $('fence-result-detail');
    if (res.ok) {
      var best = load(BEST_KEY, {}), isBest = !best[level] || ms < best[level];
      if (isBest) { best[level] = ms; save(BEST_KEY, best); }
      title.textContent = '🎉 ' + t('fence_win');
      detail.textContent = t('fence_win_time') + ' ' + fmt(ms) + (isBest ? ' · ' + t('fence_new_best') : '');
      renderBest();
    } else {
      paintAnswer(grid, board, puzzle.solution);
      title.textContent = '🔔 ' + t('fence_fail');
      detail.textContent = t('fence_fail_' + res.reason) + ' ' + t('fence_answer_shown');
    }
    $('fence-result').hidden = false;
    $('fence-timer').textContent = fmt(ms);
  }

  // ---- Screens ----

  function openLab() {
    var active = document.querySelector('.screen.active');
    if (active && active.id !== 'screen-lab') returnTo = active.id;
    showHome();
    YG.UI.showScreen('screen-lab');
  }
  function closeLab() {
    stopTimer();
    YG.UI.showScreen(returnTo);
  }
  function showHome() {
    stopTimer();
    $('fence-view').hidden = true;
    $('lab-home').hidden = false;
    renderLabBest();
  }
  function openFence() {
    $('lab-home').hidden = true;
    $('fence-view').hidden = false;
    setMode(LINE);
    renderBest();
    newPuzzle();
    if (!load(RULES_KEY, false)) { save(RULES_KEY, true); showRules(); }
  }
  function showRules() { drawExample(); $('overlay-fence-rules').classList.remove('hidden'); }
  function hideRules() { $('overlay-fence-rules').classList.add('hidden'); }

  // Hidden entry: 5 taps on the version label within 3 seconds, outside a game.
  function bindEntry() {
    var ver = document.querySelector('.app-version');
    if (!ver) return;
    var taps = [];
    ver.addEventListener('click', function () {
      if (document.body.classList.contains('in-game')) return;
      var now = Date.now();
      taps = taps.filter(function (x) { return now - x < 3000; });
      taps.push(now);
      if (taps.length >= 5) { taps = []; openLab(); }
    });
  }

  function init() {
    if (!Fence || !$('screen-lab')) return;
    bindEntry();
    $('btn-lab-back').addEventListener('click', closeLab);
    $('lab-open-fence').addEventListener('click', openFence);
    $('fence-back').addEventListener('click', showHome);
    $('fence-rules-btn').addEventListener('click', showRules);
    $('fence-rules-close').addEventListener('click', hideRules);
    $('overlay-fence-rules').addEventListener('click', function (ev) { if (ev.target === this) hideRules(); });
    $('fence-undo').addEventListener('click', undo);
    $('fence-clear').addEventListener('click', clearAll);
    $('fence-buzzer').addEventListener('click', buzz);
    $('fence-next').addEventListener('click', newPuzzle);
    $('fence-mode-line').addEventListener('click', function () { setMode(LINE); });
    $('fence-mode-x').addEventListener('click', function () { setMode(MARK); });
    var tabs = $('fence-levels').querySelectorAll('button');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function () {
        var lv = this.getAttribute('data-level');
        if (lv === level && !over && grid) return;
        level = lv; save(LEVEL_KEY, level);
        newPuzzle();
      });
    }
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && !$('overlay-fence-rules').classList.contains('hidden')) hideRules();
      if (!$('screen-lab').classList.contains('active') || $('fence-view').hidden) return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key === 'z') { ev.preventDefault(); undo(); }
    });
  }

  YG.MiniGames = { open: openLab, _debug: function () { return { puzzle: puzzle, state: state, grid: grid }; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
