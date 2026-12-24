import {
  createGame, legalMoves, applyMove, toSAN, toFEN, parseFEN, status,
  positionKey, material, findKing, squareName, rowOf, fileOf, other, squareFromPoint,
} from "./engine.js?v=20261223-chess02";
import { pieceSVG, PIECE_NAMES } from "./pieces.js?v=20261223-chess02";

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

// ---------- input (unified Pointer Events: mouse / trackpad / touch / pen) ----------
// Both gestures work: tap piece then tap destination, and drag piece to
// destination (pointerdown selects, pointerup on a legal target moves).
let dragFrom = null;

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

// Drag release: board re-renders on select, so listen on window and resolve
// the destination from coordinates. Release on the origin square is a tap
// (selection stays for tap-tap); release elsewhere attempts the move.
window.addEventListener("pointerup", (e) => {
  if (dragFrom === null) return;
  const from = dragFrom;
  dragFrom = null;
  if (gameOver || pendingPromo) return;
  const rect = $("board").getBoundingClientRect();
  const to = squareFromPoint(e.clientX, e.clientY, rect, flipped);
  if (to === -1 || to === from) return;
  const targets = legalCache.filter((m) => m.from === from && m.to === to);
  if (!targets.length) return;
  selected = from;
  if (targets[0].promotion) { pendingPromo = targets; render(); return; }
  makeMove(targets[0]);
});
window.addEventListener("pointercancel", () => { dragFrom = null; });

// Delegated board input: pointerdown primary, click fallback (deduped so a
// normal mouse click does not select then immediately deselect).
let lastPointerSquare = -1, lastPointerTime = 0;
function boardSquareFromEvent(e) {
  const el = e.target.closest ? e.target.closest(".square") : null;
  if (el && $("board").contains(el)) return Number(el.dataset.sq);
  const rect = $("board").getBoundingClientRect();
  return squareFromPoint(e.clientX, e.clientY, rect, flipped);
}
$("board").addEventListener("pointerdown", (e) => {
  const s = boardSquareFromEvent(e);
  if (s === -1) return;
  e.preventDefault();
  lastPointerSquare = s;
  lastPointerTime = performance.now();
  const piece = state.board[s];
  dragFrom = !gameOver && !pendingPromo && piece && piece.c === state.turn ? s : null;
  onSquare(s);
});
$("board").addEventListener("click", (e) => {
  const s = boardSquareFromEvent(e);
  if (s === -1) return;
  if (s === lastPointerSquare && performance.now() - lastPointerTime < 700) return;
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
  board.innerHTML = "";
  for (const s of displaySquares()) {
    const r = rowOf(s), f = fileOf(s);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "square " + ((r + f) % 2 === 0 ? "light" : "dark");
    btn.dataset.sq = s;
    btn.setAttribute("role", "gridcell");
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
    // Board-level delegated input is registered once below (bulletproof
    // against re-render replacing square buttons).
    btn.addEventListener("keydown", (e) => {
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
