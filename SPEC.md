# Chess — SPEC

718labs client-only game. Zero-build vanilla HTML/CSS/ES modules, no server.
Live target: https://718labs.github.io/chess/ (repo `718labs/chess`, Pages main/root).

## Rules implemented (full FIDE move legality)
- Legal move generation: pins, check evasion, king adjacency.
- Castling (rights tracking, no castling out of/through/into check, rook capture strips rights).
- En passant (including the rank-pin illegality), promotion picker (Q/R/B/N).
- Check, checkmate, stalemate; draws by agreement (offer/accept), resignation,
  threefold repetition, fifty-move rule, insufficient material.
- SAN move history with disambiguation and +/# suffixes; FEN parse/serialize.

## Modes
- Two-player pass-and-play only (Akito ruling, Dec 23, 2026): editable names,
  flip board, undo (un-counts finished-game stats), draw offer, resign.
- Engine is AI-ready for a later computer opponent: `legalMoves`, `applyMove`,
  `evaluate` (material + piece-square tables), `findBestMove` (minimax
  alpha-beta, MVV-LVA ordering, depth + randomness parameters for levels).
  No AI mode in the shipped UI yet.

## UX standard (718labs games)
- Mobile-first responsive, no horizontal scroll, board fits viewport.
- Drag is primary (Akito, Dec 23, 2026): mouse/finger drag with ghost piece
  following the pointer, legal highlights on pickup, legal/illegal drop ring,
  snap-back on illegal drop, pointer capture; tap-tap secondary.
- Unified Pointer Events: mouse/trackpad/touch/pen one path; hover gated
  `@media (hover:hover) and (pointer:fine)`; keyboard arrows + Enter/Space.
- Legal-move dots / capture rings, last-move and check highlighting,
  coordinates on board edges, captured-piece trays + material difference.
- Original SVG pieces drawn in code (`src/pieces.js`) — no copied art, no chess fonts.
- Save/resume (localStorage), win/draw stats, Web Audio sounds with mute,
  dark/felt/light themes, teaching rules dialog.

## PWA
- `manifest.webmanifest` standalone, 192/512/maskable icons (knight on
  checkerboard, drawn in code), `sw.js` offline precache, install button /
  iOS hint, permanent "Install on your phone" section in rules dialog.
- Favicons: `favicon.ico`, `favicon-32.png`, `apple-touch-icon.png` (binary,
  web-upload route to repo root).

## Asset versioning
- Current version: `?v=20261223-chess04` in index.html; service-worker cache
  name `chess-20261223-chess04` tied to it.
- Bump both together on any CSS/JS change.

## Tests
- `npm test` — 18 tests: perft (start 20/400/8902, kiwipete 48/2039), FEN
  round-trip, castling legality/rights, en passant + pin, promotion,
  mate/stalemate, draw rules, SAN, pins, material, AI search legality +
  mate-in-one, random playouts, PWA wiring, pointer/hover rules.
- `npm run check` — syntax check all JS.

## Later candidates
- Computer opponent levels (engine ready), clocks, PGN export, puzzles.
