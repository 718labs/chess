import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createGame, parseFEN, toFEN, legalMoves, applyMove, status, toSAN,
  perft, material, findBestMove, squareName, squareFromPoint,
} from "../src/engine.js";

const find = (state, from, to, promotion = null) =>
  legalMoves(state).find((m) => squareName(m.from) === from && squareName(m.to) === to && m.promotion === promotion);
const play = (state, from, to, promotion = null) => {
  const m = find(state, from, to, promotion);
  assert.ok(m, `expected legal move ${from}-${to}`);
  return applyMove(state, m);
};

test("perft from start position matches known node counts", () => {
  const s = createGame();
  assert.equal(perft(s, 1), 20);
  assert.equal(perft(s, 2), 400);
  assert.equal(perft(s, 3), 8902);
});

test("perft kiwipete (castling/en passant/pins rich)", () => {
  const s = parseFEN("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1");
  assert.equal(perft(s, 1), 48);
  assert.equal(perft(s, 2), 2039);
});

test("FEN round-trips", () => {
  for (const fen of [
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
    "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
  ]) assert.equal(toFEN(parseFEN(fen)), fen);
});

test("castling both sides, rights lost after king/rook moves and rook capture", () => {
  let s = parseFEN("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  assert.ok(find(s, "e1", "g1"), "white O-O legal");
  assert.ok(find(s, "e1", "c1"), "white O-O-O legal");
  s = play(s, "e1", "g1");
  assert.equal(toFEN(s).split(" ")[0], "r3k2r/8/8/8/8/8/8/R4RK1");
  assert.equal(s.castling.K, false);
  assert.equal(s.castling.Q, false);

  // Rook capture strips the matching right.
  let t = parseFEN("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  t = play(t, "a1", "a8");
  assert.equal(t.castling.Q, false);
  assert.equal(t.castling.q, false);
  assert.equal(t.castling.k, true);
});

test("cannot castle through check or out of check", () => {
  // Black rook on f8 attacks f1: O-O passes through f1, illegal; O-O-O fine.
  const s = parseFEN("5rk1/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  assert.equal(find(s, "e1", "g1"), undefined);
  assert.ok(find(s, "e1", "c1"));
  // In check from e-file rook: no castling at all.
  const t = parseFEN("4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  assert.equal(find(t, "e1", "g1"), undefined);
  assert.equal(find(t, "e1", "c1"), undefined);
});

test("en passant capture, expiry, and pin illegality", () => {
  let s = createGame();
  s = play(s, "e2", "e4"); s = play(s, "a7", "a6");
  s = play(s, "e4", "e5"); s = play(s, "d7", "d5");
  const ep = find(s, "e5", "d6");
  assert.ok(ep && ep.epCapture, "en passant available");
  s = applyMove(s, ep);
  assert.equal(toFEN(s).split(" ")[0], "rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR");

  // Expires if not taken immediately.
  let t = createGame();
  t = play(t, "e2", "e4"); t = play(t, "a7", "a6");
  t = play(t, "e4", "e5"); t = play(t, "d7", "d5");
  t = play(t, "g1", "f3"); t = play(t, "a6", "a5");
  assert.equal(find(t, "e5", "d6"), undefined);

  // En passant that exposes the king along the rank is illegal.
  const pinned = parseFEN("8/8/8/KPp4r/8/8/8/7k w - c6 0 1");
  assert.equal(find(pinned, "b5", "c6"), undefined);
});

test("promotion offers four pieces, capture promotion works", () => {
  const s = parseFEN("1r6/P7/8/8/8/8/k6K/8 w - - 0 1");
  const promos = legalMoves(s).filter((m) => m.promotion);
  assert.equal(promos.length, 8); // a8=Q/R/B/N and axb8=Q/R/B/N
  const after = play(s, "a7", "b8", "n");
  assert.equal(toFEN(after).split(" ")[0], "1N6/8/8/8/8/8/k6K/8");
});

test("checkmate and stalemate detection (fool's mate, classic stalemate)", () => {
  let s = createGame();
  s = play(s, "f2", "f3"); s = play(s, "e7", "e5");
  s = play(s, "g2", "g4");
  const mate = find(s, "d8", "h4");
  assert.equal(toSAN(s, mate), "Qh4#");
  s = applyMove(s, mate);
  const st = status(s);
  assert.deepEqual([st.over, st.result, st.reason], [true, "0-1", "checkmate"]);

  const stale = parseFEN("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  const st2 = status(stale);
  assert.deepEqual([st2.over, st2.result, st2.reason], [true, "1/2-1/2", "stalemate"]);
});

test("draw rules: insufficient material, fifty-move, repetition count", () => {
  assert.equal(status(parseFEN("8/8/4k3/8/8/3NK3/8/8 w - - 0 1")).reason, "insufficient material");
  assert.equal(status(parseFEN("8/8/4k3/8/8/3BK3/8/8 w - - 0 1")).reason, "insufficient material");
  assert.equal(status(parseFEN("8/8/4k3/8/8/3RK3/8/8 w - - 100 60")).reason, "fifty-move rule");
  assert.equal(status(createGame(), 3).reason, "threefold repetition");
  assert.equal(status(createGame(), 2).over, false);
});

test("SAN: disambiguation, captures, castling, check suffix", () => {
  const s = parseFEN("4k3/8/8/8/8/8/3N1N2/4K3 w - - 0 1"); // knights d2/f2 both reach e4
  assert.equal(toSAN(s, find(s, "d2", "e4")), "Nde4");
  assert.equal(toSAN(s, find(s, "f2", "e4")), "Nfe4");
  assert.equal(toSAN(s, find(s, "f2", "g4")), "Ng4");

  let g = createGame();
  assert.equal(toSAN(g, find(g, "e2", "e4")), "e4");
  g = play(g, "e2", "e4"); g = play(g, "d7", "d5");
  assert.equal(toSAN(g, find(g, "e4", "d5")), "exd5");

  const c = parseFEN("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  assert.equal(toSAN(c, find(c, "e1", "g1")), "O-O");
  assert.equal(toSAN(c, find(c, "e1", "c1")), "O-O-O");
});

test("pinned piece cannot expose king; king cannot move into check", () => {
  // Knight e2 pinned by rook e8 against king e1.
  const s = parseFEN("4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1");
  assert.equal(legalMoves(s).filter((m) => squareName(m.from) === "e2").length, 0);
  // Kings adjacency.
  const t = parseFEN("8/8/8/8/8/4k3/8/4K3 w - - 0 1");
  assert.equal(find(t, "e1", "e2"), undefined);
  assert.ok(find(t, "e1", "d1"));
});

test("material and captured lists", () => {
  let s = createGame();
  s = play(s, "e2", "e4"); s = play(s, "d7", "d5"); s = play(s, "e4", "d5");
  const m = material(s.board);
  assert.deepEqual(m.capturedBy.w, ["p"]);
  assert.deepEqual(m.capturedBy.b, []);
  assert.equal(m.diff, 1);
});

test("AI-ready search returns legal moves and finds mate in one", () => {
  const start = createGame();
  const m = findBestMove(start, 2);
  assert.ok(legalMoves(start).some((x) => x.from === m.from && x.to === m.to));

  // Back-rank mate available: Ra8#.
  const s = parseFEN("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
  const best = findBestMove(s, 2);
  assert.equal(toSAN(s, best), "Ra8#");

  // Wins a free queen.
  const t = parseFEN("4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1");
  assert.equal(squareName(findBestMove(t, 2).to), "d5");
});

test("random playouts terminate with valid status", () => {
  let seed = 42;
  const rng = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let game = 0; game < 10; game++) {
    let s = createGame();
    for (let ply = 0; ply < 400; ply++) {
      const moves = legalMoves(s);
      if (!moves.length || status(s).over) break;
      s = applyMove(s, moves[Math.floor(rng() * moves.length)]);
    }
    assert.ok(s.board.filter((p) => p && p.t === "k").length === 2, "both kings survive");
  }
});

test("squareFromPoint maps drag release coordinates, flipped and outside", () => {
  const rect = { left: 0, top: 0, width: 800, height: 800 };
  assert.equal(squareName(squareFromPoint(450, 650, rect)), "e2");
  assert.equal(squareName(squareFromPoint(450, 450, rect)), "e4");
  assert.equal(squareName(squareFromPoint(450, 650, rect, true)), "d7");
  assert.equal(squareFromPoint(-1, 100, rect), -1);
  assert.equal(squareFromPoint(100, 800, rect), -1);
});
