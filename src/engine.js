// Chess engine — pure, immutable, DOM-free.
// Board: Array(64), index = row*8 + file. Row 0 is rank 8 (Black back rank),
// row 7 is rank 1. Piece: { t: 'p'|'n'|'b'|'r'|'q'|'k', c: 'w'|'b' } | null.
// State: { board, turn, castling: {K,Q,k,q}, ep: square|null, halfmove, fullmove }
// AI-ready: legalMoves + applyMove + evaluate + findBestMove (minimax alpha-beta
// with piece-square tables) are exported for a future computer opponent; the
// shipped UI is two-player pass-and-play only.

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

const KNIGHT_D = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
const KING_D = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
const ROOK_D = [[-1,0],[1,0],[0,-1],[0,1]];
const BISHOP_D = [[-1,-1],[-1,1],[1,-1],[1,1]];

export const sq = (row, file) => row * 8 + file;
export const rowOf = (s) => (s / 8) | 0;
export const fileOf = (s) => s % 8;
export const squareName = (s) => "abcdefgh"[fileOf(s)] + (8 - rowOf(s));
export const other = (c) => (c === "w" ? "b" : "w");

// Map a pointer position inside the board rect to a square index (drag input).
// Returns -1 outside the board. `flipped` mirrors both axes.
export function squareFromPoint(x, y, rect, flipped = false) {
  const file = Math.floor(((x - rect.left) / rect.width) * 8);
  const row = Math.floor(((y - rect.top) / rect.height) * 8);
  if (file < 0 || file > 7 || row < 0 || row > 7) return -1;
  return sq(flipped ? 7 - row : row, flipped ? 7 - file : file);
}
const onBoard = (r, f) => r >= 0 && r < 8 && f >= 0 && f < 8;

export function parseFEN(fen) {
  const [placement, turn = "w", castle = "-", ep = "-", half = "0", full = "1"] = fen.trim().split(/\s+/);
  const board = new Array(64).fill(null);
  placement.split("/").forEach((rankStr, row) => {
    let file = 0;
    for (const ch of rankStr) {
      if (/\d/.test(ch)) file += Number(ch);
      else {
        board[sq(row, file)] = { t: ch.toLowerCase(), c: ch === ch.toUpperCase() ? "w" : "b" };
        file += 1;
      }
    }
  });
  return {
    board,
    turn,
    castling: { K: castle.includes("K"), Q: castle.includes("Q"), k: castle.includes("k"), q: castle.includes("q") },
    ep: ep === "-" ? null : sq(8 - Number(ep[1]), "abcdefgh".indexOf(ep[0])),
    halfmove: Number(half) || 0,
    fullmove: Number(full) || 1,
  };
}

export function toFEN(state) {
  const rows = [];
  for (let r = 0; r < 8; r++) {
    let row = "", empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = state.board[sq(r, f)];
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p.c === "w" ? p.t.toUpperCase() : p.t;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  const castle = ["K", "Q", "k", "q"].filter((k) => state.castling[k]).join("") || "-";
  return `${rows.join("/")} ${state.turn} ${castle} ${state.ep === null ? "-" : squareName(state.ep)} ${state.halfmove} ${state.fullmove}`;
}

export function createGame() { return parseFEN(START_FEN); }

// Position identity for repetition detection (ignores move counters).
export function positionKey(state) {
  return toFEN(state).split(" ").slice(0, 4).join(" ");
}

export function findKing(board, color) {
  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (p && p.t === "k" && p.c === color) return s;
  }
  return -1;
}

export function isAttacked(board, target, by) {
  const tr = rowOf(target), tf = fileOf(target);
  // Pawns: a white pawn attacks upward (row-1), so attackers sit one row below.
  const pawnRow = by === "w" ? tr + 1 : tr - 1;
  for (const df of [-1, 1]) {
    if (onBoard(pawnRow, tf + df)) {
      const p = board[sq(pawnRow, tf + df)];
      if (p && p.t === "p" && p.c === by) return true;
    }
  }
  for (const [dr, df] of KNIGHT_D) {
    if (!onBoard(tr + dr, tf + df)) continue;
    const p = board[sq(tr + dr, tf + df)];
    if (p && p.t === "n" && p.c === by) return true;
  }
  for (const [dr, df] of KING_D) {
    if (!onBoard(tr + dr, tf + df)) continue;
    const p = board[sq(tr + dr, tf + df)];
    if (p && p.t === "k" && p.c === by) return true;
  }
  for (const [dirs, types] of [[ROOK_D, "rq"], [BISHOP_D, "bq"]]) {
    for (const [dr, df] of dirs) {
      let r = tr + dr, f = tf + df;
      while (onBoard(r, f)) {
        const p = board[sq(r, f)];
        if (p) {
          if (p.c === by && types.includes(p.t)) return true;
          break;
        }
        r += dr; f += df;
      }
    }
  }
  return false;
}

export function inCheck(state, color = state.turn) {
  return isAttacked(state.board, findKing(state.board, color), other(color));
}

function pseudoMoves(state, color) {
  const { board } = state;
  const moves = [];
  const dir = color === "w" ? -1 : 1;
  const startRow = color === "w" ? 6 : 1;
  const promoRow = color === "w" ? 0 : 7;

  const push = (from, to, extra = {}) => moves.push({
    from, to, piece: board[from].t, capture: board[to] ? board[to].t : null,
    promotion: null, castle: null, epCapture: false, doublePush: false, ...extra,
  });

  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (!p || p.c !== color) continue;
    const r = rowOf(s), f = fileOf(s);

    if (p.t === "p") {
      const one = sq(r + dir, f);
      if (onBoard(r + dir, f) && !board[one]) {
        if (r + dir === promoRow) for (const pr of ["q", "r", "b", "n"]) push(s, one, { promotion: pr });
        else push(s, one);
        const two = sq(r + 2 * dir, f);
        if (r === startRow && !board[two]) push(s, two, { doublePush: true });
      }
      for (const df of [-1, 1]) {
        if (!onBoard(r + dir, f + df)) continue;
        const to = sq(r + dir, f + df);
        const target = board[to];
        if (target && target.c !== color) {
          if (r + dir === promoRow) for (const pr of ["q", "r", "b", "n"]) push(s, to, { promotion: pr });
          else push(s, to);
        } else if (!target && state.ep === to) {
          push(s, to, { capture: "p", epCapture: true });
        }
      }
    } else if (p.t === "n" || p.t === "k") {
      for (const [dr, df] of p.t === "n" ? KNIGHT_D : KING_D) {
        if (!onBoard(r + dr, f + df)) continue;
        const to = sq(r + dr, f + df);
        if (!board[to] || board[to].c !== color) push(s, to);
      }
      if (p.t === "k") addCastling(state, color, s, moves);
    } else {
      const dirs = p.t === "r" ? ROOK_D : p.t === "b" ? BISHOP_D : KING_D;
      for (const [dr, df] of dirs) {
        let nr = r + dr, nf = f + df;
        while (onBoard(nr, nf)) {
          const to = sq(nr, nf);
          if (!board[to]) push(s, to);
          else { if (board[to].c !== color) push(s, to); break; }
          nr += dr; nf += df;
        }
      }
    }
  }
  return moves;
}

function addCastling(state, color, kingSq, moves) {
  const home = color === "w" ? 7 : 0;
  if (kingSq !== sq(home, 4) || inCheck(state, color)) return;
  const enemy = other(color);
  const rights = color === "w" ? ["K", "Q"] : ["k", "q"];
  // [right, rookFile, emptyFiles, kingPathFiles, destFile]
  const specs = [
    [rights[0], 7, [5, 6], [5, 6], 6],
    [rights[1], 0, [1, 2, 3], [3, 2], 2],
  ];
  for (const [right, rookFile, emptyFiles, pathFiles, destFile] of specs) {
    if (!state.castling[right]) continue;
    const rook = state.board[sq(home, rookFile)];
    if (!rook || rook.t !== "r" || rook.c !== color) continue;
    if (emptyFiles.some((f) => state.board[sq(home, f)])) continue;
    if (pathFiles.some((f) => isAttacked(state.board, sq(home, f), enemy))) continue;
    moves.push({
      from: kingSq, to: sq(home, destFile), piece: "k", capture: null,
      promotion: null, castle: right === "K" || right === "k" ? "K" : "Q",
      epCapture: false, doublePush: false,
    });
  }
}

export function applyMove(state, move) {
  const board = state.board.slice();
  const piece = board[move.from];
  const castling = { ...state.castling };

  board[move.from] = null;
  if (move.epCapture) board[sq(rowOf(move.from), fileOf(move.to))] = null;
  board[move.to] = move.promotion ? { t: move.promotion, c: piece.c } : piece;

  if (move.castle) {
    const home = piece.c === "w" ? 7 : 0;
    const [rookFrom, rookTo] = move.castle === "K" ? [sq(home, 7), sq(home, 5)] : [sq(home, 0), sq(home, 3)];
    board[rookTo] = board[rookFrom];
    board[rookFrom] = null;
  }

  if (piece.t === "k") {
    if (piece.c === "w") { castling.K = castling.Q = false; }
    else { castling.k = castling.q = false; }
  }
  // Rook moved from, or was captured on, its home square.
  const rookHomes = { [sq(7, 0)]: "Q", [sq(7, 7)]: "K", [sq(0, 0)]: "q", [sq(0, 7)]: "k" };
  if (rookHomes[move.from]) castling[rookHomes[move.from]] = false;
  if (rookHomes[move.to]) castling[rookHomes[move.to]] = false;

  return {
    board,
    turn: other(state.turn),
    castling,
    ep: move.doublePush ? sq((rowOf(move.from) + rowOf(move.to)) / 2, fileOf(move.from)) : null,
    halfmove: piece.t === "p" || move.capture ? 0 : state.halfmove + 1,
    fullmove: state.fullmove + (state.turn === "b" ? 1 : 0),
  };
}

export function legalMoves(state, color = state.turn) {
  return pseudoMoves(state, color).filter((m) => {
    const next = applyMove({ ...state, turn: color }, m);
    return !isAttacked(next.board, findKing(next.board, color), other(color));
  });
}

export function movesFrom(state, from) {
  return legalMoves(state).filter((m) => m.from === from);
}

export function insufficientMaterial(board) {
  const pieces = board.filter(Boolean).filter((p) => p.t !== "k");
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && (pieces[0].t === "b" || pieces[0].t === "n")) return true;
  // King+bishop vs king+bishop, bishops on same color: dead position.
  if (pieces.length === 2 && pieces.every((p) => p.t === "b") && pieces[0].c !== pieces[1].c) {
    const squares = board.map((p, s) => (p && p.t === "b" ? s : -1)).filter((s) => s >= 0);
    return (rowOf(squares[0]) + fileOf(squares[0])) % 2 === (rowOf(squares[1]) + fileOf(squares[1])) % 2;
  }
  return false;
}

// status(state, repetitionCount) — repetitionCount is how many times the
// current position has occurred including now (app tracks position keys).
export function status(state, repetitionCount = 1) {
  const moves = legalMoves(state);
  const check = inCheck(state);
  if (moves.length === 0) {
    if (check) return { over: true, result: state.turn === "w" ? "0-1" : "1-0", reason: "checkmate", inCheck: true };
    return { over: true, result: "1/2-1/2", reason: "stalemate", inCheck: false };
  }
  if (state.halfmove >= 100) return { over: true, result: "1/2-1/2", reason: "fifty-move rule", inCheck: check };
  if (repetitionCount >= 3) return { over: true, result: "1/2-1/2", reason: "threefold repetition", inCheck: check };
  if (insufficientMaterial(state.board)) return { over: true, result: "1/2-1/2", reason: "insufficient material", inCheck: check };
  return { over: false, result: null, reason: null, inCheck: check };
}

export function toSAN(state, move) {
  let san;
  if (move.castle) {
    san = move.castle === "K" ? "O-O" : "O-O-O";
  } else if (move.piece === "p") {
    san = move.capture ? "abcdefgh"[fileOf(move.from)] + "x" + squareName(move.to) : squareName(move.to);
    if (move.promotion) san += "=" + move.promotion.toUpperCase();
  } else {
    const rivals = legalMoves(state).filter(
      (m) => m.piece === move.piece && m.to === move.to && m.from !== move.from
    );
    let disambiguation = "";
    if (rivals.length) {
      const sameFile = rivals.some((m) => fileOf(m.from) === fileOf(move.from));
      const sameRow = rivals.some((m) => rowOf(m.from) === rowOf(move.from));
      if (!sameFile) disambiguation = "abcdefgh"[fileOf(move.from)];
      else if (!sameRow) disambiguation = String(8 - rowOf(move.from));
      else disambiguation = squareName(move.from);
    }
    san = move.piece.toUpperCase() + disambiguation + (move.capture ? "x" : "") + squareName(move.to);
  }
  const next = applyMove(state, move);
  if (inCheck(next)) san += legalMoves(next).length === 0 ? "#" : "+";
  return san;
}

export function perft(state, depth) {
  if (depth === 0) return 1;
  let nodes = 0;
  for (const m of legalMoves(state)) nodes += perft(applyMove(state, m), depth - 1);
  return nodes;
}

// Captured pieces and material balance, from White's perspective in pawns.
export function material(board) {
  const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const present = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const p of board) if (p && p.t !== "k") present[p.c][p.t]++;
  const capturedBy = { w: [], b: [] }; // pieces each side has captured
  for (const t of ["q", "r", "b", "n", "p"]) {
    for (let i = present.b[t]; i < start[t]; i++) capturedBy.w.push(t);
    for (let i = present.w[t]; i < start[t]; i++) capturedBy.b.push(t);
  }
  let diff = 0;
  for (const t of ["p", "n", "b", "r", "q"]) diff += (present.w[t] - present.b[t]) * VALUES[t];
  return { capturedBy, diff: diff / 100 };
}

// ---- AI-ready evaluation + search (not wired into the two-player UI) ----
// Piece-square tables from White's perspective, row 0 = rank 8.
const PST = {
  p: [
    0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10,
    5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5,
    5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [
    -50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40,
    -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30,
    -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30,
    -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [
    -20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10,
    -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10,
    -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10,
    -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [
    0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5,
    -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5,
    -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [
    -20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10,
    -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5,
    0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10,
    -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  k: [
    -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
    -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10,
    20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
};

export function evaluate(state) {
  let score = 0;
  for (let s = 0; s < 64; s++) {
    const p = state.board[s];
    if (!p) continue;
    const tableSq = p.c === "w" ? s : sq(7 - rowOf(s), fileOf(s));
    const v = VALUES[p.t] + PST[p.t][tableSq];
    score += p.c === "w" ? v : -v;
  }
  return state.turn === "w" ? score : -score;
}

function orderedMoves(state) {
  return legalMoves(state).sort((a, b) => {
    const score = (m) => (m.capture ? 10 * VALUES[m.capture] - VALUES[m.piece] / 10 : 0) + (m.promotion ? VALUES[m.promotion] : 0);
    return score(b) - score(a);
  });
}

function search(state, depth, alpha, beta) {
  if (depth === 0) return evaluate(state);
  const moves = orderedMoves(state);
  if (moves.length === 0) return inCheck(state) ? -100000 - depth : 0;
  if (state.halfmove >= 100 || insufficientMaterial(state.board)) return 0;
  let best = -Infinity;
  for (const m of moves) {
    best = Math.max(best, -search(applyMove(state, m), depth - 1, -beta, -alpha));
    alpha = Math.max(alpha, best);
    if (alpha >= beta) break;
  }
  return best;
}

// depth by level for a future AI mode: 1 easy (with randomness), 2 medium, 3 hard.
export function findBestMove(state, depth = 2, randomness = 0, rng = Math.random) {
  const moves = orderedMoves(state);
  if (!moves.length) return null;
  let bestScore = -Infinity;
  const scored = moves.map((m) => {
    const score = -search(applyMove(state, m), depth - 1, -Infinity, Infinity)
      + (randomness ? rng() * randomness : 0);
    if (score > bestScore) bestScore = score;
    return { m, score };
  });
  const best = scored.filter((x) => x.score === bestScore);
  return best[Math.floor(rng() * best.length)].m;
}
