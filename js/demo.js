// Demo page: puts a student and a coach device side by side in one fresh room.
import * as engine from './engine.js';
import { LocalHub } from './conn.js';
import qrcode from './vendor/qrcode.mjs';

const $ = (s) => document.querySelector(s);
const server = ((window.CHESS_CONFIG && window.CHESS_CONFIG.server) || '').replace(/\/$/, '');
const base = server || location.origin;
const here = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
const KEY = 'demo-room-v1';

async function serverUp() {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3500);
    const r = await fetch(base + '/api/health', { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t);
    const j = await r.json();
    return !!(j.ok && j.demo);
  } catch {
    return false;
  }
}

async function getRoom(fresh) {
  if (!fresh) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (saved && Date.now() - saved.at < 20 * 3600 * 1000) return saved;
    } catch {}
  }
  const r = await fetch(base + '/api/demo/room', { method: 'POST' });
  if (!r.ok) throw new Error('could not create a room');
  const room = { ...(await r.json()), at: Date.now() };
  sessionStorage.setItem(KEY, JSON.stringify(room));
  return room;
}

const link = (room, key, framed) => `${here}room.html#room=${room}&key=${encodeURIComponent(key)}${framed ? '&frame=1' : ''}`;

function drawQR(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true, alt: 'QR code for the student link' });
}

let mode = null;
async function start(fresh) {
  const up = await serverUp();
  const frames = { student: $('#f-student'), coach: $('#f-coach') };
  if (up) {
    mode = 'server';
    const room = await getRoom(fresh);
    frames.student.src = link(room.room, room.student, true);
    frames.coach.src = link(room.room, room.coach, true);
    $('#open-student').href = link(room.room, room.student);
    $('#open-coach').href = link(room.room, room.coach);
    drawQR(link(room.room, room.student));
    $('#server-line').textContent = 'Connected to the room server. This room is yours alone and closes after 24 hours.';
    $('#server-line').dataset.state = 'up';
    $('#phone-step').hidden = false;
  } else {
    mode = 'local';
    window.__localHub = new LocalHub(engine, { title: 'Demo lesson', student: 'Sam', coach: 'Mira' });
    frames.student.src = `room.html#local=1&role=student&r=${Date.now()}`;
    frames.coach.src = `room.html#local=1&role=coach&r=${Date.now()}`;
    $('#server-line').textContent = 'The room server is not connected to this copy of the page, so both phones run on a copy of the room inside this page. Opening the room on a second device needs the server.';
    $('#server-line').dataset.state = 'local';
    $('#phone-step').hidden = true;
  }
  document.body.dataset.mode = mode;
}

// "Lock screen" under each phone: the device disconnects as a locked phone would,
// and catches up when woken.
const LABEL = { live: 'Connected', fallback: 'Connected (backup line)', reconnecting: 'Reconnecting', connecting: 'Connecting', paused: 'Screen locked', expired: 'Room expired', denied: 'Link not valid' };
for (const role of ['student', 'coach']) {
  const btn = $(`#lock-${role}`);
  btn.addEventListener('click', () => {
    const room = $(`#f-${role}`).contentWindow.__room;
    if (!room || !room.conn) return;
    if (room.conn.paused) room.conn.resume();
    else room.conn.pause();
  });
}
setInterval(() => {
  for (const role of ['student', 'coach']) {
    const w = $(`#f-${role}`).contentWindow;
    const c = w && w.__room && w.__room.conn;
    const s = c ? c.status : 'connecting';
    const chip = $(`#st-${role}`);
    chip.textContent = LABEL[s] || s;
    chip.dataset.s = s;
    const btn = $(`#lock-${role}`);
    btn.textContent = c && c.paused ? 'Wake up' : 'Lock screen';
    btn.setAttribute('aria-pressed', String(!!(c && c.paused)));
  }
}, 300);

$('#new-room').addEventListener('click', () => start(true));
$('#copy-student').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  try {
    await navigator.clipboard.writeText($('#open-student').href);
    btn.textContent = 'Copied';
  } catch {
    btn.textContent = 'Copy failed';
  }
  setTimeout(() => (btn.textContent = 'Copy student link'), 1800);
});

start(false);
