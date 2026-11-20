// Lesson room rules. The same file runs in the room server and in the browser,
// so both sides agree on what a legal change is.
import { Chess, validateFen } from './vendor/chess.js';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const MAX_HISTORY = 600;
const COACH_ONLY = new Set(['setup', 'reset', 'undo', 'lock', 'video']);

export function newRoomState({ title = 'Chess lesson', student = 'Student', coach = 'Coach', video = '' } = {}) {
  return {
    fen: START,
    v: 0,
    history: [], // { san, from, to, before, by }
    start: { turn: 'w', n: 1 }, // who moves first in the current line, for numbering
    lock: false, // true: only the coach can move pieces
    video: cleanVideo(video) || '',
    title: String(title).slice(0, 80),
    names: { student: String(student).slice(0, 40), coach: String(coach).slice(0, 40) },
    last: null, // { by, kind, from, to, san }
  };
}

export function cleanVideo(url) {
  if (!url) return '';
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' ? u.toString().slice(0, 300) : null;
  } catch {
    return null;
  }
}

// Checks a position a coach wants to set up. chess.js covers the board and kings;
// it does not reject a position where the side that is NOT to move is in check.
export function checkSetup(fen) {
  const r = validateFen(fen);
  if (!r.ok) return { ok: false, error: r.error.replace(/^Invalid FEN: /, '') };
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  try {
    if (new Chess(parts.join(' ')).inCheck()) return { ok: false, error: 'the side not to move is in check' };
  } catch {
    return { ok: false, error: 'position cannot be played' };
  }
  return { ok: true };
}

// Every accepted change bumps the version. A move must name the version it was
// made on, so when two people move at the same moment only the first counts.
export function applyCommand(state, cmd, role) {
  const fail = (error) => ({ ok: false, error, state });
  if (!cmd || typeof cmd !== 'object') return fail('bad command');
  if (role !== 'coach' && role !== 'student') return fail('not in this room');
  if (COACH_ONLY.has(cmd.t) && role !== 'coach') return fail('coach only');
  const bump = (patch, last) => ({ ok: true, state: { ...state, ...patch, v: state.v + 1, last: { by: role, ...last } } });

  switch (cmd.t) {
    case 'move': {
      if (cmd.v !== state.v) return fail('stale');
      if (state.lock && role !== 'coach') return fail('locked');
      if (state.history.length >= MAX_HISTORY) return fail('too many moves');
      const game = new Chess(state.fen);
      let m;
      try {
        m = game.move({ from: String(cmd.from), to: String(cmd.to), promotion: cmd.promo ? String(cmd.promo) : undefined });
      } catch {
        return fail('illegal');
      }
      const entry = { san: m.san, from: m.from, to: m.to, before: state.fen, by: role };
      return bump({ fen: game.fen(), history: [...state.history, entry] }, { kind: 'move', from: m.from, to: m.to, san: m.san });
    }
    case 'setup': {
      if (cmd.v !== state.v) return fail('stale');
      const fen = String(cmd.fen || '').trim();
      const ok = checkSetup(fen);
      if (!ok.ok) return fail('bad position: ' + ok.error);
      const norm = new Chess(fen).fen();
      const [, turn, , , , n] = norm.split(' ');
      return bump({ fen: norm, history: [], start: { turn, n: Number(n) || 1 } }, { kind: 'setup' });
    }
    case 'reset':
      return bump({ fen: START, history: [], start: { turn: 'w', n: 1 } }, { kind: 'reset' });
    case 'undo': {
      if (!state.history.length) return fail('nothing to take back');
      const prev = state.history[state.history.length - 1];
      return bump({ fen: prev.before, history: state.history.slice(0, -1) }, { kind: 'undo', from: prev.from, to: prev.to, san: prev.san });
    }
    case 'lock':
      return bump({ lock: !!cmd.on }, { kind: 'lock' });
    case 'video': {
      const url = cleanVideo(cmd.url);
      if (url === null) return fail('video link must start with https://');
      return bump({ video: url }, { kind: 'video' });
    }
    default:
      return fail('unknown command');
  }
}

// What the board needs to draw a position: pieces, whose turn, check, game end.
export function describe(fen) {
  const g = new Chess(fen);
  let king = null;
  if (g.inCheck()) {
    const t = g.turn();
    for (const row of g.board()) for (const sq of row) if (sq && sq.type === 'k' && sq.color === t) king = sq.square;
  }
  return {
    turn: g.turn(),
    check: king,
    over: g.isCheckmate() ? 'checkmate' : g.isStalemate() ? 'stalemate' : g.isDraw() ? 'draw' : null,
  };
}

export function legalTargets(fen, from) {
  try {
    const seen = new Map(); // a promotion appears once per piece choice; keep one per square
    for (const m of new Chess(fen).moves({ square: from, verbose: true })) {
      if (!seen.has(m.to)) seen.set(m.to, { to: m.to, promo: !!m.promotion, capture: m.flags.includes('c') || m.flags.includes('e') });
    }
    return [...seen.values()];
  } catch {
    return [];
  }
}

// Turns a position editor's board into a playable FEN, giving castling rights only
// where king and rook still stand on their starting squares.
export function boardToFen(grid, turn) {
  const rows = [];
  for (let r = 0; r < 8; r++) {
    let s = '', e = 0;
    for (let f = 0; f < 8; f++) {
      const p = grid[r][f];
      if (!p) e++;
      else { if (e) { s += e; e = 0; } s += p; }
    }
    if (e) s += e;
    rows.push(s);
  }
  const at = (sq) => grid[8 - Number(sq[1])][sq.charCodeAt(0) - 97];
  let c = '';
  if (at('e1') === 'K') { if (at('h1') === 'R') c += 'K'; if (at('a1') === 'R') c += 'Q'; }
  if (at('e8') === 'k') { if (at('h8') === 'r') c += 'k'; if (at('a8') === 'r') c += 'q'; }
  return `${rows.join('/')} ${turn} ${c || '-'} - 0 1`;
}

export function fenToGrid(fen) {
  const grid = [];
  for (const row of fen.split(' ')[0].split('/')) {
    const r = [];
    for (const ch of row) {
      if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) r.push(null);
      else r.push(ch);
    }
    grid.push(r);
  }
  return grid;
}
