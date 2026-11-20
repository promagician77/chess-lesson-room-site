// A piece set drawn for this project (no third-party artwork). Each piece is a few
// simple shapes drawn twice: once fat in the outline colour, once in the fill colour
// on top, so only the outer edge of the combined shape shows as an outline.

const PLINTH = '<rect x="22" y="81" width="56" height="9" rx="3"/>';

const SHAPES = {
  p: `<circle cx="50" cy="31" r="13"/><rect x="37" y="45" width="26" height="7" rx="3.5"/>
      <path d="M38 82 C40 67 44 57 46 51 L54 51 C56 57 60 67 62 82 Z"/>${PLINTH}`,
  r: `<path d="M28 19 H38 V26 H45 V19 H55 V26 H62 V19 H72 V36 H28 Z"/><rect x="31" y="35" width="38" height="8"/>
      <path d="M35 42 H65 L63 75 H37 Z"/><rect x="29" y="73" width="42" height="9" rx="2"/>${PLINTH}`,
  b: `<circle cx="50" cy="13" r="5"/><path d="M50 18 C63 28 67 41 60 53 H40 C33 41 37 28 50 18 Z"/>
      <rect x="38" y="52" width="24" height="6" rx="3"/><path d="M41 57 H59 C59 66 62 72 66 76 H34 C38 72 41 66 41 57 Z"/>
      <rect x="29" y="74" width="42" height="8" rx="2"/>${PLINTH}`,
  n: `<path d="M65 82 V62 C65 48 63 36 57 28 C52 21 46 18 40 17 L37 10 L32 19 C27 23 25 29 24 35 L18 46 C16 52 20 57 26 55 L33 51 C37 49 41 49 44 52 C40 57 36 63 35 71 L34 82 Z"/>
      <rect x="29" y="74" width="43" height="8" rx="2"/>${PLINTH}`,
  q: `<circle cx="25" cy="30" r="4.5"/><circle cx="37.5" cy="22" r="4.5"/><circle cx="50" cy="16" r="4.5"/><circle cx="62.5" cy="22" r="4.5"/><circle cx="75" cy="30" r="4.5"/>
      <path d="M33 62 L25 31 L38 46 L37.5 23 L46 44 L50 17 L54 44 L62.5 23 L62 46 L75 31 L67 62 Z"/>
      <rect x="33" y="60" width="34" height="6" rx="3"/><path d="M36 65 H64 C63 70 65 73 68 75 H32 C35 73 37 70 36 65 Z"/>
      <rect x="29" y="74" width="42" height="8" rx="2"/>${PLINTH}`,
  k: `<rect x="46.5" y="6" width="7" height="21" rx="1"/><rect x="40.5" y="11.5" width="19" height="7" rx="1"/>
      <path d="M50 31 C44 24 32 25 30 34 C28 44 35 54 37 62 H63 C65 54 72 44 70 34 C68 25 56 24 50 31 Z"/>
      <rect x="34" y="60" width="32" height="6" rx="3"/><path d="M36 65 H64 C63 70 65 73 68 75 H32 C35 73 37 70 36 65 Z"/>
      <rect x="29" y="74" width="42" height="8" rx="2"/>${PLINTH}`,
};

// Small inner lines that make each piece read at a glance.
const DETAIL = {
  p: '',
  r: '<path d="M37 49 H63"/>',
  b: '<path d="M55 29 L46 41"/>',
  n: '<path d="M57 31 C61 41 62 52 61 66"/><circle cx="36" cy="30" r="2.6" class="dot"/>',
  q: '<path d="M38 69 H62"/>',
  k: '<path d="M50 32 V59"/><path d="M38 69 H62"/>',
};

const COLORS = {
  w: { fill: '#FBFBF6', edge: '#1C2421', detail: '#1C2421' },
  b: { fill: '#2B322F', edge: '#0F1412', detail: '#C7D0CB' },
};

export const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export function pieceSymbol(color, type) {
  const c = COLORS[color];
  const s = SHAPES[type];
  return `<symbol id="pc-${color}${type}" viewBox="0 0 100 100">
    <g fill="${c.edge}" stroke="${c.edge}" stroke-width="6" stroke-linejoin="round">${s}</g>
    <g fill="${c.fill}">${s}</g>
    <g fill="none" stroke="${c.detail}" stroke-width="2.6" stroke-linecap="round">${DETAIL[type].replace('class="dot"', `fill="${c.detail}" stroke="none"`)}</g>
  </symbol>`;
}

export function pieceSprite() {
  let out = '';
  for (const c of ['w', 'b']) for (const t of 'pnbrqk') out += pieceSymbol(c, t);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${out}</defs></svg>`;
}

// Standalone SVG for one piece (used by palette buttons and images).
export function pieceSVG(color, type, size = 40) {
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><use href="#pc-${color}${type}"/></svg>`;
}
