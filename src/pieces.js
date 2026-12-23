// Original chess piece artwork drawn in code — simple geometric silhouettes
// designed for this game (no copied art, no chess fonts). viewBox 0 0 45 45.
// Each piece is a set of shapes; fill/stroke come from the color class so
// white pieces render ivory with a dark outline and black pieces render
// slate with a light outline. Detail lines use class "detail".

const SHAPES = {
  p: `
    <circle cx="22.5" cy="13" r="6.5"/>
    <path d="M16 31c1.2-4.5 3.4-7.4 6.5-7.4S28.8 26.5 30 31z"/>
    <path d="M13.5 37.5h18l-1.6-5H15.1z"/>`,
  r: `
    <path d="M13 10h6v4h3.5v-4h3v4H29v-4h3v10H13z"/>
    <path d="M16 20h13l-1.4 11H17.4z"/>
    <path d="M13.5 37.5h18l-1.6-5H15.1z"/>
    <path class="detail" d="M15.5 24.5h14"/>`,
  n: `
    <path d="M14 37.5l.5-6.5c.3-2.2 1.2-3.9 2.5-5l-3.5-1.5c-.8-.4-1-1.4-.4-2.1
             L20 12c.6-2.7 2-4.9 4-6.5l2.5 3.5c3 1.2 5.2 3.6 6.3 6.8
             l1.2 10.2c.1 1.3-.8 2.4-2.1 2.5l-5.9-1.5-1.5-3.5c-1.7 1.8-2.7 4-3 6.5l-.2 7.5z"/>
    <circle class="detail-fill" cx="23.4" cy="14.6" r="1.5"/>
    <path d="M12.5 37.5h20l-1.4-4.2H13.9z"/>`,
  b: `
    <circle cx="22.5" cy="8.6" r="2.6"/>
    <path d="M22.5 11.5c5 3.4 8 7.6 8 12.2 0 4.9-3.6 8.3-8 8.3s-8-3.4-8-8.3c0-4.6 3-8.8 8-12.2z"/>
    <path class="detail" d="M19.5 19.5l6 6M25.5 19.5l-6 6"/>
    <path d="M13.5 37.5h18l-1.6-5H15.1z"/>`,
  q: `
    <circle cx="11.5" cy="12" r="2.7"/><circle cx="22.5" cy="9.5" r="2.9"/><circle cx="33.5" cy="12" r="2.7"/>
    <path d="M11.5 15.5l4.6 6.2L22.5 13l6.4 8.7 4.6-6.2-2.2 15.3H13.7z"/>
    <path d="M13.5 37.5h18l-1.6-5H15.1z"/>
    <path class="detail" d="M15.8 26.5h13.4"/>`,
  k: `
    <path d="M21 5.5h3v3.2h3.2v3H24v3.1h-3v-3.1h-3.2v-3H21z"/>
    <path d="M13.2 19.5c2.8-2.4 6-3.6 9.3-3.6s6.5 1.2 9.3 3.6l-1.7 11.3H14.9z"/>
    <path class="detail" d="M16.5 23.5c2-1.4 4-2.1 6-2.1s4 .7 6 2.1"/>
    <path d="M13.5 37.5h18l-1.6-5H15.1z"/>`,
};

export function pieceSVG(type, color) {
  return `<svg class="piece piece-${color}" viewBox="0 0 45 45" aria-hidden="true" focusable="false">${SHAPES[type]}</svg>`;
}

export const PIECE_NAMES = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
