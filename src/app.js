import {
  createGame, legalMoves, applyMove, toSAN, toFEN, parseFEN, status,
  positionKey, material, findKing, squareName, rowOf, fileOf, other, squareFromPoint,
} from "./engine.js?v=20261223-chess04";
import { pieceSVG, PIECE_NAMES } from "./pieces.js?v=20261223-chess04";

const $ = (id) => document.getElementById(id);
const SAVE_KEY = "chess-save-v1";
const STATS_KEY = "chess-stats-v1";
const PREFS_KEY = "chess-prefs-v1";

let state = createGame();
let history = [];        // { san, fenBefore, move }
let positionCounts = new Map([[positionKey(state), 1]]);
let selected = null;
let legalCache = legalMoves(state);
let flipped = false;
let gameOver = null;     // { result, reason, winner: 'w'|'b'|null }
let pendingPromo = null; // moves awaiting promotion choice
let names = { w: "White", b: "Black" };
let prefs = loadJSON(PREFS_KEY, { theme: "dark", sound: true });
let stats = loadJSON(STATS_KEY, { games: 0, whiteWins: 0, blackWins: 0, draws: 0 });

function loadJSON(key, fallback) {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || "{}") }; }
  catch { return fallback; }
}
function saveJSON(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }

// ---------- sound ----------
let audioCtx = null;
function beep(freq, dur = 0.09, type = "sine", gain = 0.06) {
  if (!prefs.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(); osc.stop(audioCtx.currentTime + dur);
  } catch {}
}
const sounds = {
  move: () => beep(320, 0.07, "triangle"),
  capture: () => { beep(180, 0.1, "square", 0.04); beep(520, 0.08, "triangle"); },
  check: () => { beep(740, 0.12, "sine"); setTimeout(() => beep(740, 0.12, "sine"), 130); },
  castle: () => { beep(300, 0.07, "triangle"); setTimeout(() => beep(420, 0.09, "triangle"), 90); },
  end: () => [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.16, "sine"), i * 140)),
  select: () => beep(560, 0.04, "sine", 0.03),
};

// ---------- game flow ----------
function repetitionCount() { return positionCounts.get(positionKey(state)) || 1; }

function refreshLegal() { legalCache = gameOver ? [] : legalMoves(state); }

function makeMove(move) {
  const san = toSAN(state, move);
  history.push({ san, fenBefore: toFEN(state), move });
  state = applyMove(state, move);
  const key = positionKey(state);
  positionCounts.set(key, (positionCounts.get(key) || 0) + 1);
  selected = null;
  pendingPromo = null;

  const st = status(state, repetitionCount());
  if (st.over) {
    const winner = st.result === "1-0" ? "w" : st.result === "0-1" ? "b" : null;
    finishGame(winner, st.reason);
  } else if (st.inCheck) sounds.check();
  else if (move.castle) sounds.castle();
  else if (move.capture) sounds.capture();
  else sounds.move();

  refreshLegal();
  persist();
  render();
}

function finishGame(winner, reason) {
  gameOver = { winner, reason };
  stats.games++;
  if (winner === "w") stats.whiteWins++;
  else if (winner === "b") stats.blackWins++;
  else stats.draws++;
  saveJSON(STATS_KEY, stats);
  sounds.end();
}

function undo() {
  if (!history.length) return;
  if (gameOver) { // un-count the finished game
    stats.games--;
    if (gameOver.winner === "w") stats.whiteWins--;
    else if (gameOver.winner === "b") stats.blackWins--;
    else stats.draws--;
    saveJSON(STATS_KEY, stats);
    gameOver = null;
  }
  const key = positionKey(state);
  positionCounts.set(key, Math.max(0, (positionCounts.get(key) || 1) - 1));
  const last = history.pop();
  state = parseFEN(last.fenBefore);
  selected = null;
  pendingPromo = null;
  refreshLegal();
  persist();
  render();
}

function newGame() {
  state = createGame();
  history = [];
  positionCounts = new Map([[positionKey(state), 1]]);
  selected = null;
  pendingPromo = null;
  gameOver = null;
  refreshLegal();
  persist();
  render();
}

function persist() {
  saveJSON(SAVE_KEY, {
    fen: toFEN(state),
    history: history.map(({ san, fenBefore }) => ({ san, fenBefore })),
    names, flipped,
    gameOver,
  });
}

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    if (!saved || !saved.fen) return;
    state = parseFEN(saved.fen);
    history = (saved.history || []).map((h) => ({ ...h, move: null }));
    names = { ...names, ...saved.names };
    flipped = !!saved.flipped;
    gameOver = saved.gameOver || null;
    // Rebuild repetition counts from the position trail.
    positionCounts = new Map();
    for (const h of history) {
      const k = positionKey(parseFEN(h.fenBefore));
      positionCounts.set(k, (positionCounts.get(k) || 0) + 1);
    }
    const k = positionKey(state);
    positionCounts.set(k, (positionCounts.get(k) || 0) + 1);
  } catch { /* start fresh */ }
}

// ---------- input: drag is primary, tap-tap secondary ----------
// Unified Pointer Events (mouse/trackpad/touch/pen). Press your piece and
// drag: a ghost piece follows the pointer, legal destinations highlight on
// pickup, the square under the pointer rings green (legal) or red (illegal),
// release on a legal square moves, release elsewhere snaps back. A plain
// tap still selects for tap-tap play. Pointer capture on the board keeps
// move/up flowing even though render() replaces square buttons.
let drag = null; // { from, pointerId, startX, startY, active, wasSelected, ghost, overSq }
const DRAG_THRESHOLD = 6;

function onSquare(sqIndex) {
  if (gameOver || pendingPromo) return;
  const piece = state.board[sqIndex];
  if (selected !== null) {
    const targets = legalCache.filter((m) => m.from === selected && m.to === sqIndex);
    if (targets.length) {
      if (targets[0].promotion) { pendingPromo = targets; render(); return; }
      makeMove(targets[0]);
      return;
    }
  }
  if (piece && piece.c === state.turn) {
    selected = selected === sqIndex ? null : sqIndex;
    if (selected !== null) sounds.select();
    render();
  } else if (selected !== null) {
    selected = null;
    render();
  }
}

function boardSquareFromEvent(e) {
  const rect = $("board").getBoundingClientRect();
  const byPoint = squareFromPoint(e.clientX, e.clientY, rect, flipped);
  if (byPoint !== -1) return byPoint;
  const el = e.target && e.target.closest ? e.target.closest(".square") : null;
  return el && $("board").contains(el) ? Number(el.dataset.sq) : -1;
}

function clearDragVisuals() {
  if (drag && drag.ghost) drag.ghost.remove();
  document.querySelectorAll(".square.drag-origin, .square.drag-over-legal, .square.drag-over-illegal")
    .forEach((el) => el.classList.remove("drag-origin", "drag-over-legal", "drag-over-illegal"));
  document.body.classList.remove("dragging-piece");
}

function endDrag() {
  clearDragVisuals();
  drag = null;
}

function moveGhost(e) {
  if (!drag || !drag.ghost) return;
  drag.ghost.style.transform =
    `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%) scale(1.08)`;
  const over = boardSquareFromEvent(e);
  if (over !== drag.overSq) {
    document.querySelectorAll(".square.drag-over-legal, .square.drag-over-illegal")
      .forEach((el) => el.classList.remove("drag-over-legal", "drag-over-illegal"));
    drag.overSq = over;
    if (over !== -1 && over !== drag.from) {
      const legal = legalCache.some((m) => m.from === drag.from && m.to === over);
      const el = $("board").querySelector(`[data-sq="${over}"]`);
      if (el) el.classList.add(legal ? "drag-over-legal" : "drag-over-illegal");
    }
  }
}

let lastPointerSquare = -1, lastPointerTime = 0;
const boardEl = $("board");

boardEl.addEventListener("pointerdown", (e) => {
  if (e.button !== undefined && e.button !== 0) return; // primary button / touch / pen only
  const s = boardSquareFromEvent(e);
  if (s === -1 || gameOver || pendingPromo) return;
  e.preventDefault();
  lastPointerSquare = s;
  lastPointerTime = performance.now();
  // Tap-tap destination: a piece is selected and this square is its target.
  if (selected !== null && s !== selected &&
      legalCache.some((m) => m.from === selected && m.to === s)) {
    onSquare(s);
    return;
  }
  const piece = state.board[s];
  if (!piece || piece.c !== state.turn) { onSquare(s); return; }
  // Capture first, before any DOM mutation, on the persistent board.
  try { boardEl.setPointerCapture(e.pointerId); } catch {}
  // Pickup: select now so legal destinations highlight immediately.
  const wasSelected = selected === s;
  selected = s;
  sounds.select();
  render();
  const rect = boardEl.getBoundingClientRect();
  const size = rect.width / 8;
  const ghost = document.createElement("div");
  ghost.className = "drag-ghost";
  ghost.style.width = size + "px";
  ghost.style.height = size + "px";
  ghost.innerHTML = pieceSVG(piece.t, piece.c);
  ghost.hidden = true;
  ghost.style.transform =
    `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%) scale(1.08)`;
  document.body.appendChild(ghost);
  drag = { from: s, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
           active: false, wasSelected, ghost, overSq: s };
});

// Move/up/cancel live on window, never on board squares: render() used to
// replace the pressed square button on pickup, disconnecting the active
// pointer's target, so move/up never bubbled to the board (drag dead,
// click-click fine). Squares are now persistent AND these listeners are
// window-level, so no DOM mutation can strand an active pointer.
window.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
    drag.active = true;
    drag.ghost.hidden = false;
    document.body.classList.add("dragging-piece");
    const origin = boardEl.querySelector(`[data-sq="${drag.from}"]`);
    if (origin) origin.classList.add("drag-origin");
  }
  e.preventDefault();
  moveGhost(e);
});

function finishDrag(e, cancelled) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const { from, active, wasSelected } = drag;
  const to = cancelled ? -1 : boardSquareFromEvent(e);
  endDrag();
  lastPointerSquare = to === -1 ? from : to;
  lastPointerTime = performance.now();
  if (!active) {
    // Plain tap: tapping the already-selected piece deselects; otherwise
    // selection (set on pickup) stands for tap-tap.
    if (wasSelected && to === from) { selected = null; render(); }
    return;
  }
  if (to === -1 || to === from) return; // snap back, keep selection/highlights
  const targets = legalCache.filter((m) => m.from === from && m.to === to);
  if (!targets.length) { sounds.select(); return; } // illegal: snap back
  selected = from;
  if (targets[0].promotion) { pendingPromo = targets; render(); return; }
  makeMove(targets[0]);
}
window.addEventListener("pointerup", (e) => finishDrag(e, false));
window.addEventListener("pointercancel", (e) => finishDrag(e, true));

// Click fallback for environments without pointer events; deduped against
// the pointer sequence so a mouse click never select-then-deselects.
boardEl.addEventListener("click", (e) => {
  const s = boardSquareFromEvent(e);
  if (s === -1) return;
  if (performance.now() - lastPointerTime < 700) return;
  onSquare(s);
});

// ---------- rendering ----------
function displaySquares() {
  const squares = [];
  for (let i = 0; i < 64; i++) squares.push(flipped ? 63 - i : i);
  return squares;
}

function render() {
  const top = flipped ? "w" : "b";
  const bottom = other(top);
  const st = gameOver ? { inCheck: false } : status(state, repetitionCount());
  const checkKing = st.inCheck ? findKing(state.board, state.turn) : -1;
  const lastMove = history.length ? history[history.length - 1].move : null;
  const targets = selected === null ? [] : legalCache.filter((m) => m.from === selected);
  const targetSet = new Map(targets.map((m) => [m.to, m]));

  const board = $("board");
  // Squares are built ONCE and updated in place, never replaced: replacing
  // the pressed square during pointerdown disconnects the active pointer
  // target and kills drag (move/up stop bubbling). Re-appending an existing
  // node just reorders it for board flips.
  if (!board.children.length) {
    for (let i = 0; i < 64; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.sq = i;
      btn.setAttribute("role", "gridcell");
      btn.addEventListener("keydown", (e) => {
        const s = Number(btn.dataset.sq);
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSquare(s); }
        const step = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (step !== undefined) {
          e.preventDefault();
          const next = board.querySelector(`[data-sq="${s + (flipped ? -step : step)}"]`);
          if (next) next.focus();
        }
      });
      board.appendChild(btn);
    }
  }
  for (const s of displaySquares()) {
    const r = rowOf(s), f = fileOf(s);
    const btn = board.querySelector(`[data-sq="${s}"]`);
    btn.className = "square " + ((r + f) % 2 === 0 ? "light" : "dark");
    btn.innerHTML = "";
    const piece = state.board[s];
    btn.setAttribute("aria-label",
      squareName(s) + (piece ? `, ${piece.c === "w" ? "white" : "black"} ${PIECE_NAMES[piece.t]}` : ", empty"));
    if (lastMove && (lastMove.from === s || lastMove.to === s)) btn.classList.add("last");
    if (selected === s) btn.classList.add("selected");
    if (checkKing === s) btn.classList.add("check");
    // Coordinates on the display edges.
    const displayRow = flipped ? 7 - r : r;
    const displayFile = flipped ? 7 - f : f;
    if (displayFile === 0) btn.innerHTML += `<span class="coord rank">${8 - r}</span>`;
    if (displayRow === 7) btn.innerHTML += `<span class="coord file">${"abcdefgh"[f]}</span>`;
    if (targetSet.has(s)) {
      btn.innerHTML += targetSet.get(s).capture ? `<span class="ring"></span>` : `<span class="dot"></span>`;
    }
    if (piece) btn.innerHTML += pieceSVG(piece.t, piece.c);
    board.appendChild(btn); // reorder only; node identity preserved
  }

  // Player cards
  const mat = material(state.board);
  for (const [slot, color] of [["top", top], ["bottom", bottom]]) {
    $("chip-" + slot).className = "color-chip " + (color === "w" ? "white" : "black");
    const nameInput = $("name-" + slot);
    if (document.activeElement !== nameInput) nameInput.value = names[color];
    nameInput.dataset.color = color;
    $("card-" + slot).classList.toggle("active", !gameOver && state.turn === color);
    const capturedColor = other(color);
    $("captured-" + slot).innerHTML =
      mat.capturedBy[color].map((t) => pieceSVG(t, capturedColor)).join("");
    const diff = color === "w" ? mat.diff : -mat.diff;
    $("material-" + slot).textContent = diff > 0 ? "+" + diff : "";
  }

  // Turn label / game over
  const label = $("turn-label");
  if (gameOver) {
    label.textContent = gameOver.winner
      ? `${names[gameOver.winner]} wins by ${gameOver.reason}`
      : `Draw — ${gameOver.reason}`;
    label.classList.remove("check");
    $("over-title").textContent = gameOver.winner ? `${names[gameOver.winner]} wins!` : "Draw";
    $("over-detail").textContent = `By ${gameOver.reason} · ${history.length} moves played`;
    $("over-overlay").hidden = false;
  } else {
    label.textContent = `${names[state.turn]} to move` + (st.inCheck ? " — check!" : "");
    label.classList.toggle("check", st.inCheck);
    $("over-overlay").hidden = true;
  }

  // Promotion picker
  const promo = $("promo-overlay");
  if (pendingPromo) {
    promo.hidden = false;
    $("promo-row").innerHTML = "";
    for (const m of pendingPromo) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "promo-btn";
      btn.setAttribute("aria-label", "Promote to " + PIECE_NAMES[m.promotion]);
      btn.innerHTML = pieceSVG(m.promotion, state.turn);
      btn.addEventListener("click", () => makeMove(m));
      $("promo-row").appendChild(btn);
    }
  } else {
    promo.hidden = true;
  }

  // History
  const list = $("history");
  list.innerHTML = "";
  for (let i = 0; i < history.length; i += 2) {
    const li = document.createElement("li");
    const white = `<span class="san${i === history.length - 1 ? " latest" : ""}">${history[i].san}</span>`;
    const black = history[i + 1]
      ? `<span class="san${i + 1 === history.length - 1 ? " latest" : ""}">${history[i + 1].san}</span>` : "";
    li.innerHTML = white + black;
    list.appendChild(li);
  }
  $("history-empty").hidden = history.length > 0;
  list.scrollTop = list.scrollHeight;

  $("undo-btn").disabled = history.length === 0;
  $("draw-btn").disabled = !!gameOver;
  $("resign-btn").disabled = !!gameOver;
}

// ---------- confirm dialog ----------
let confirmAction = null;
function askConfirm(title, text, action) {
  $("confirm-title").textContent = title;
  $("confirm-text").textContent = text;
  confirmAction = action;
  $("confirm-dialog").showModal();
}
$("confirm-yes").addEventListener("click", () => {
  $("confirm-dialog").close();
  if (confirmAction) confirmAction();
  confirmAction = null;
});
$("confirm-no").addEventListener("click", () => { $("confirm-dialog").close(); confirmAction = null; });

// ---------- controls ----------
$("new-btn").addEventListener("click", () => {
  if (history.length && !gameOver) askConfirm("Start a new game?", "The current game will be discarded.", newGame);
  else newGame();
});
$("rematch-btn").addEventListener("click", newGame);
$("review-btn").addEventListener("click", () => { $("over-overlay").hidden = true; });
$("undo-btn").addEventListener("click", undo);
$("flip-btn").addEventListener("click", () => { flipped = !flipped; selected = null; persist(); render(); });
$("draw-btn").addEventListener("click", () => {
  if (gameOver) return;
  const offerer = names[state.turn], opponent = names[other(state.turn)];
  askConfirm("Draw offer", `${offerer} offers a draw. ${opponent}, do you accept?`, () => {
    finishGame(null, "agreement");
    refreshLegal(); persist(); render();
  });
});
$("resign-btn").addEventListener("click", () => {
  if (gameOver) return;
  const loser = state.turn;
  askConfirm("Resign?", `${names[loser]} resigns. ${names[other(loser)]} wins.`, () => {
    finishGame(other(loser), "resignation");
    refreshLegal(); persist(); render();
  });
});
for (const slot of ["top", "bottom"]) {
  $("name-" + slot).addEventListener("input", (e) => {
    names[e.target.dataset.color] = e.target.value.trim() || (e.target.dataset.color === "w" ? "White" : "Black");
    persist();
  });
  $("name-" + slot).addEventListener("change", render);
}

// ---------- header: stats, rules, theme, sound ----------
$("rules-btn").addEventListener("click", () => $("rules-dialog").showModal());
$("stats-btn").addEventListener("click", () => {
  $("stats-body").innerHTML = [
    ["Games finished", stats.games],
    ["White wins", stats.whiteWins],
    ["Black wins", stats.blackWins],
    ["Draws", stats.draws],
  ].map(([k, v]) => `<div class="stat-row"><span>${k}</span><strong>${v}</strong></div>`).join("");
  $("stats-dialog").showModal();
});
document.querySelectorAll("[data-close]").forEach((btn) =>
  btn.addEventListener("click", () => btn.closest("dialog").close()));

const THEMES = ["dark", "felt", "light"];
function applyPrefs() {
  document.documentElement.dataset.theme = prefs.theme;
  $("sound-btn").setAttribute("aria-pressed", String(prefs.sound));
}
$("theme-btn").addEventListener("click", () => {
  prefs.theme = THEMES[(THEMES.indexOf(prefs.theme) + 1) % THEMES.length];
  saveJSON(PREFS_KEY, prefs); applyPrefs();
});
$("sound-btn").addEventListener("click", () => {
  prefs.sound = !prefs.sound;
  saveJSON(PREFS_KEY, prefs); applyPrefs();
  if (prefs.sound) sounds.select();
});

// ---------- boot ----------
restore();
applyPrefs();
refreshLegal();
render();
