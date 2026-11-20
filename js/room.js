import * as engine from './engine.js';
import { Chess } from './vendor/chess.js';
import { Board } from './board.js';
import { pieceSprite, pieceSVG, PIECE_NAMES } from './pieces.js';
import { RoomConnection } from './conn.js';

const $ = (s) => document.querySelector(s);
document.body.insertAdjacentHTML('afterbegin', pieceSprite());

const q = new URLSearchParams(location.hash.slice(1));
const local = q.get('local') === '1';
if (local || q.get('frame') === '1') document.body.classList.add('framed');
const server = ((window.CHESS_CONFIG && window.CHESS_CONFIG.server) || '').replace(/\/$/, '');

let S = null; // latest room state from the server
let role = local ? q.get('role') : null;
let orientation = sessionStorage.getItem('flip:' + (q.get('room') || 'local') + role) || 'w';
let pendingRef = null;
let editingBy = null; // the coach is setting up a position
let ed = null; // position editor state, coach only

let conn;
if (local) {
  const hub = window.parent.__localHub;
  conn = new RoomConnection({
    room: 'local',
    key: 'local',
    socketFactory: () => hub.open(role),
    http: (path) => hub.httpState(role),
  });
} else if (q.get('room') && q.get('key')) {
  conn = new RoomConnection({ server, room: q.get('room'), key: q.get('key') });
}

const board = new Board($('#board'), {
  onMove,
  onSquare: (sq) => editorTap(sq),
  canMove: () => role === 'coach' || !(S && S.lock),
});

// ---------- talking to the room ----------
function onMove(from, to, promo) {
  if (!conn || !conn.ready() || !S) return;
  const g = new Chess(S.fen);
  try {
    g.move({ from, to, promotion: promo });
  } catch {
    return;
  }
  pendingRef = conn.send({ t: 'move', from, to, promo, v: S.v });
  // Show the move at once; the room confirms or corrects it a moment later.
  board.set({ fen: g.fen(), last: { from, to }, check: engine.describe(g.fen()).check, interactive: false });
}

function announce(prev) {
  const l = S.last;
  const who = l.by === 'coach' ? 'Coach' : 'Student';
  const text = {
    move: `${who} played ${l.san}.`,
    setup: 'Coach set up a new position.',
    reset: 'Coach put the pieces back to the start.',
    undo: `Coach took back ${l.san}.`,
    lock: S.lock ? 'Coach is moving the pieces for now.' : 'You can move the pieces again.',
    video: S.video ? 'Coach added the video call link.' : 'Coach removed the video call link.',
  }[l.kind];
  if (!text) return;
  $('#sr').textContent = text;
  if (l.kind !== 'move') toast(text);
}

// ---------- drawing ----------
function render(animate) {
  if (!S) return;
  const d = engine.describe(S.fen);
  const ready = conn.ready();
  const studentBlocked = role === 'student' && (S.lock || editingBy === 'coach');
  if (!ed) {
    board.set({
      fen: S.fen,
      last: S.last && S.last.kind === 'move' ? S.last : null,
      check: d.check,
      interactive: ready && !studentBlocked && !d.over,
      orientation,
      mode: 'play',
      animate,
    });
  }
  board.svg.classList.toggle('dim', !ready);

  const side = d.turn === 'w' ? 'White' : 'Black';
  const other = d.turn === 'w' ? 'Black' : 'White';
  $('#turn').textContent = d.over === 'checkmate' ? `Checkmate. ${other} wins.` : d.over === 'stalemate' ? 'Stalemate.' : d.over === 'draw' ? 'Drawn position.' : `${side} to move${d.check ? ', in check' : ''}.`;

  $('#title').textContent = S.title;
  document.title = S.title + ' | Lesson room';
  $('#names').textContent = role === 'coach' ? `Your student: ${S.names.student}` : `Your coach: ${S.names.coach}`;
  for (const el of document.querySelectorAll('.pp')) el.querySelector('.nm').textContent = S.names[el.dataset.role];
  $('#you').textContent = role === 'coach' ? 'coach' : 'student';

  const banner = $('#banner');
  if (role === 'student' && editingBy === 'coach') banner.textContent = 'The coach is setting up a position…';
  else if (role === 'student' && S.lock) banner.textContent = 'The coach is moving the pieces. Watch the board.';
  else if (role === 'coach' && S.lock && !ed) banner.textContent = 'Only you can move pieces. The student is watching.';
  else banner.textContent = '';
  banner.hidden = !banner.textContent;

  const v = $('#video');
  v.hidden = !S.video;
  if (S.video) v.href = S.video;

  $('#coach').hidden = role !== 'coach' || !!ed;
  $('#lock').checked = !!S.lock;
  if (role === 'coach' && document.activeElement !== $('#videoUrl')) $('#videoUrl').value = S.video || '';
  for (const b of document.querySelectorAll('#coach button')) b.disabled = !ready;
  $('#lock').disabled = !ready;
  $('#undo').disabled = !ready || !S.history.length;
  if (ed) $('#edApply').disabled = !ready || !engine.checkSetup(engine.boardToFen(ed.grid, ed.turn)).ok;
  drawMoves();
}

function drawMoves() {
  const ol = $('#moves');
  const h = S.history;
  if (!h.length) {
    ol.innerHTML = '<li class="empty">No moves yet.</li>';
    return;
  }
  let n = S.start.n;
  let i = 0;
  let html = '';
  if (S.start.turn === 'b') {
    html += `<li><span class="n">${n}.</span><span>…</span><span>${h[0].san}</span></li>`;
    i = 1;
    n++;
  }
  for (; i < h.length; i += 2, n++) html += `<li><span class="n">${n}.</span><span>${h[i].san}</span><span>${h[i + 1] ? h[i + 1].san : ''}</span></li>`;
  ol.innerHTML = html;
  ol.scrollTop = ol.scrollHeight;
}

function drawPresence(who) {
  for (const el of document.querySelectorAll('.pp')) {
    const r = el.dataset.role;
    const on = !!who[r];
    el.classList.toggle('on', on);
    el.querySelector('.st').textContent = r === role ? '(you)' : on ? 'here' : 'away';
  }
}

const ICON = {
  warn: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 21h20L12 3z" fill="currentColor"/><path d="M12 10v5M12 17.5v.5" stroke="#fff4e0" stroke-width="2.4" stroke-linecap="round"/></svg>',
  ok: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7 12 3.5 3.5L17 9" stroke="#e8f4ec" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>',
  bad: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m8 8 8 8M16 8l-8 8" stroke="#fbe9e7" stroke-width="2.4" stroke-linecap="round"/></svg>',
};
function showStatus(s) {
  const el = $('#status');
  const map = {
    connecting: ['warn', 'Connecting to the room…'],
    reconnecting: ['warn', 'Connection lost. Reconnecting… The board will catch up by itself.'],
    fallback: ['ok', 'Connected over a backup line. Moves still go through.'],
    paused: ['warn', 'Screen locked. This device is not connected.'],
    expired: ['bad', 'This room has expired. Ask the team for a new link.'],
    denied: ['bad', "This link doesn't open a room. Check you have the whole link, or ask the team for a new one."],
  };
  el.className = 'status';
  el.dataset.status = s;
  if (!map[s]) { el.innerHTML = ''; return; }
  el.classList.add('show', map[s][0]);
  el.innerHTML = ICON[map[s][0]] + `<span>${map[s][1]}</span>`;
}

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------- controls ----------
$('#flip').addEventListener('click', () => {
  orientation = orientation === 'w' ? 'b' : 'w';
  sessionStorage.setItem('flip:' + (q.get('room') || 'local') + role, orientation);
  board.set({ orientation });
});
$('#undo').addEventListener('click', () => conn.send({ t: 'undo' }));
let resetArm = null;
$('#reset').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!resetArm) {
    b.textContent = 'Tap again to reset';
    resetArm = setTimeout(() => { resetArm = null; b.textContent = 'Start position'; }, 3000);
    return;
  }
  clearTimeout(resetArm);
  resetArm = null;
  b.textContent = 'Start position';
  conn.send({ t: 'reset' });
});
$('#lock').addEventListener('change', (e) => conn.send({ t: 'lock', on: e.target.checked }));
$('#videoForm').addEventListener('submit', (e) => {
  e.preventDefault();
  conn.send({ t: 'video', url: $('#videoUrl').value.trim() });
});

// ---------- position editor (coach) ----------
const PAL = ['K', 'Q', 'R', 'B', 'N', 'P', 'x', 'k', 'q', 'r', 'b', 'n', 'p'];
$('#palette').innerHTML = PAL.map((p) =>
  p === 'x'
    ? '<button type="button" class="erase" data-p="x" aria-pressed="false" aria-label="Eraser">Clear</button>'
    : `<button type="button" data-p="${p}" aria-pressed="false" aria-label="${p === p.toUpperCase() ? 'White' : 'Black'} ${PIECE_NAMES[p.toLowerCase()]}">${pieceSVG(p === p.toUpperCase() ? 'w' : 'b', p.toLowerCase(), 40)}</button>`,
).join('');
$('#palette').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !ed) return;
  ed.pick = b.dataset.p;
  drawEditor();
});
document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { if (ed) { ed.turn = b.dataset.turn; drawEditor(); } }));
$('#setup').addEventListener('click', openEditor);
$('#edCancel').addEventListener('click', () => closeEditor(true));
$('#edStart').addEventListener('click', () => { ed.grid = engine.fenToGrid(engine.START); ed.turn = 'w'; drawEditor(); });
$('#edClear').addEventListener('click', () => { ed.grid = engine.fenToGrid('8/8/8/8/8/8/8/8 w - - 0 1'); drawEditor(); });
$('#fenForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const fen = $('#fen').value.trim();
  const ok = engine.checkSetup(fen);
  if (!ok.ok) return editorMsg('That FEN is not a playable position: ' + ok.error + '.', 'bad');
  ed.grid = engine.fenToGrid(fen);
  ed.turn = fen.split(' ')[1];
  drawEditor();
});
$('#edApply').addEventListener('click', () => {
  const fen = engine.boardToFen(ed.grid, ed.turn);
  ed.ref = conn.send({ t: 'setup', fen, v: S.v });
});

function openEditor() {
  if (!S || role !== 'coach') return;
  ed = { grid: engine.fenToGrid(S.fen), turn: S.fen.split(' ')[1], pick: 'P', ref: null };
  $('#editor').hidden = false;
  $('#coach').hidden = true;
  conn.send({ t: 'editing', on: true });
  drawEditor();
  $('#editor').scrollIntoView({ block: 'nearest' });
}

function closeEditor(cancelled) {
  ed = null;
  $('#editor').hidden = true;
  conn.send({ t: 'editing', on: false });
  render(false);
  if (!cancelled) toast('New position is on both boards.');
}

function drawEditor() {
  const fen = engine.boardToFen(ed.grid, ed.turn);
  board.set({ fen, last: null, check: null, mode: 'setup', interactive: true, orientation });
  for (const b of document.querySelectorAll('#palette button')) b.setAttribute('aria-pressed', String(b.dataset.p === ed.pick));
  for (const b of document.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.turn === ed.turn));
  if (document.activeElement !== $('#fen')) $('#fen').value = fen;
  const ok = engine.checkSetup(fen);
  editorMsg(ok.ok ? 'Ready to show on both boards.' : 'Not playable yet: ' + ok.error + '.', ok.ok ? 'good' : 'bad');
  $('#edApply').disabled = !ok.ok || !conn.ready();
}

function editorMsg(text, kind) {
  const m = $('#edMsg');
  m.textContent = text;
  m.className = 'note ' + (kind || '');
}

function editorTap(sq) {
  if (!ed) return;
  const r = 8 - Number(sq[1]);
  const f = sq.charCodeAt(0) - 97;
  const cur = ed.grid[r][f];
  ed.grid[r][f] = ed.pick === 'x' || cur === ed.pick ? null : ed.pick;
  drawEditor();
}

function wire() {
if (!conn) {
  showStatus('denied');
  $('#names').textContent = 'No room in this link';
} else {
  conn.addEventListener('state', (e) => {
    const m = e.detail;
    const prev = S;
    S = m.s;
    if (m.role) role = m.role;
    const mine = m.ref && m.ref === pendingRef;
    if (mine) pendingRef = null;
    const fromOther = !mine && m.cause && m.cause !== 'join' && m.cause !== 'poll' && S.last && S.last.by !== role;
    if (m.t === 'state' && ed && m.ref && m.ref === ed.ref) closeEditor(false);
    render(fromOther && S.last.kind === 'move');
    if (fromOther) announce(prev);
  });
  conn.addEventListener('reject', (e) => {
    const err = e.detail.error;
    if (e.detail.ref && e.detail.ref === pendingRef) pendingRef = null;
    const msgs = {
      stale: ed ? 'The board changed while you were editing. Check it and press the button again.' : "The other side moved first, so your move wasn't sent.",
      locked: 'The coach is moving the pieces right now.',
      illegal: "That move isn't legal in this position.",
      'coach only': 'Only the coach can do that.',
    };
    if (ed && err.startsWith('bad position')) return editorMsg(err.replace('bad position: ', 'Not a playable position: '), 'bad');
    toast(msgs[err] || err);
  });
  conn.addEventListener('presence', (e) => drawPresence(e.detail));
  conn.addEventListener('status', (e) => {
    showStatus(e.detail.status);
    if (S) render(false);
  });
  conn.addEventListener('caughtup', (e) => {
    const { moves, missed } = e.detail;
    if (missed > 0) toast(moves > 0 ? `Back in the room. Caught up on ${moves} move${moves === 1 ? '' : 's'}.` : 'Back in the room. The board was updated.');
  });
  conn.addEventListener('editing', (e) => {
    editingBy = e.detail.on ? e.detail.by : null;
    render(false);
  });
  showStatus('connecting');
  conn.start();
}
}

wire();

// For automated checks and the demo page.
window.__room = {
  get conn() { return conn; },
  get state() { return S; },
  get role() { return role; },
  get shownFen() { return board.view.fen; },
  board,
};
