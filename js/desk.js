import qrcode from './vendor/qrcode.mjs';

const $ = (s, el = document) => el.querySelector(s);
const server = ((window.CHESS_CONFIG && window.CHESS_CONFIG.server) || '').replace(/\/$/, '');
const base = server || location.origin;
const here = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
let creds = null;
try { creds = JSON.parse(localStorage.getItem('desk-creds') || 'null'); } catch {}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const roomLink = (room, key) => `${here}room.html#room=${room}&key=${encodeURIComponent(key)}`;
const when = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

async function api(path, opts = {}) {
  const r = await fetch(base + path, {
    ...opts,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + creds.key, 'x-desk': creds.desk, ...(opts.headers || {}) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'request failed'), { status: r.status });
  return j;
}

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Link copied'); } catch { toast('Copy failed: select the link and copy it'); }
}

function qrSvg(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true, alt: 'QR code for the student link' });
}

async function load() {
  let data;
  try {
    data = await api('/api/desk');
  } catch (e) {
    if (e.status === 403 || e.status === 404) { signOut(); $('#siErr').textContent = 'That team key did not work.'; return; }
    toast('Could not load the desk: ' + e.message);
    return;
  }
  $('#signin').hidden = true;
  $('#app').hidden = false;
  $('#bar-actions').hidden = false;
  const form = `${here}request.html${creds.desk === 'main' ? '' : '?desk=' + creds.desk}`;
  $('#formLink').value = form;
  $('#formOpen').href = form;

  const open = data.requests.filter((r) => r.status === 'new').length;
  $('#rqCount').textContent = open ? `${open} new` : '';
  $('#requests').innerHTML = data.requests.length
    ? data.requests.map((r) => `
      <article class="card req" data-id="${r.id}">
        <div class="row" style="justify-content:space-between;align-items:baseline"><h3>${esc(r.name)}</h3><span class="pill ${r.status === 'new' ? 'new' : ''}">${esc(r.status)}</span></div>
        <p class="meta">${esc(r.level)}${r.timezone ? ', ' + esc(r.timezone) : ''}. Received ${when(r.at)}</p>
        <p class="meta"><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></p>
        ${r.times ? `<p><b>Times:</b> ${esc(r.times)}</p>` : ''}
        ${r.goals ? `<p><b>Goals:</b> ${esc(r.goals)}</p>` : ''}
        ${r.status === 'new' ? `<button class="btn small" type="button" data-make="${r.id}" data-name="${esc(r.name)}">Create room</button>` : ''}
      </article>`).join('')
    : '<p class="note">No requests yet. Share the form link above, or open it yourself to try it.</p>';

  $('#rooms').innerHTML = data.rooms.length
    ? data.rooms.map((m) => {
        const s = roomLink(m.room, m.student);
        const c = roomLink(m.room, m.coach);
        return `
      <article class="card room-card">
        <div class="room-head">
          <div><h3>${esc(m.title)}</h3><p class="meta">${esc(m.coachName)} (coach) with ${esc(m.studentName)}. Created ${when(m.at)}</p>
          ${m.video ? `<p class="meta">Video: <a href="${esc(m.video)}" target="_blank" rel="noopener">${esc(m.video)}</a></p>` : '<p class="meta">No video link yet. The coach can add one in the room.</p>'}</div>
          <div class="qr" aria-hidden="true">${qrSvg(s)}</div>
        </div>
        <div class="row">
          <button class="btn small" type="button" data-copytext="${esc(s)}">Copy student link</button>
          <button class="btn small" type="button" data-copytext="${esc(c)}">Copy coach link</button>
          <a class="btn small quiet" href="${esc(c)}" target="_blank" rel="noopener">Open as coach</a>
        </div>
      </article>`;
      }).join('')
    : '<p class="note">No rooms yet. Create one from a request, or with New room.</p>';
}

function signOut() {
  localStorage.removeItem('desk-creds');
  creds = null;
  $('#app').hidden = true;
  $('#bar-actions').hidden = true;
  $('#signin').hidden = false;
}

function showRoomForm(prefill = {}) {
  const f = $('#roomForm');
  f.hidden = false;
  f.student.value = prefill.student || '';
  f.requestId.value = prefill.requestId || '';
  (prefill.student ? f.coach : f.student).focus();
}

$('#keyForm').addEventListener('submit', (e) => {
  e.preventDefault();
  creds = { desk: 'main', key: $('#key').value.trim() };
  localStorage.setItem('desk-creds', JSON.stringify(creds));
  $('#siErr').textContent = '';
  load();
});
$('#demoDesk').addEventListener('click', async () => {
  try {
    const r = await fetch(base + '/api/demo/desk', { method: 'POST' });
    if (!r.ok) throw new Error('demo desks are off');
    creds = await r.json();
    localStorage.setItem('desk-creds', JSON.stringify(creds));
    load();
  } catch (e) {
    $('#siErr').textContent = 'Could not open a demo desk: ' + e.message;
  }
});
$('#signout').addEventListener('click', signOut);
$('#refresh').addEventListener('click', load);
$('#newRoom').addEventListener('click', () => showRoomForm());
$('#rfCancel').addEventListener('click', () => ($('#roomForm').hidden = true));
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.copy) copy($(b.dataset.copy).value);
  if (b.dataset.copytext) copy(b.dataset.copytext);
  if (b.dataset.make) showRoomForm({ student: b.dataset.name, requestId: b.dataset.make });
});
$('#roomForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const d = Object.fromEntries(new FormData(f));
  if (!d.student.trim() || !d.coach.trim()) return ($('#rfErr').textContent = 'Add the student and coach names.');
  if (d.video && !/^https:\/\//.test(d.video)) return ($('#rfErr').textContent = 'The video link must start with https://');
  $('#rfErr').textContent = '';
  try {
    await api('/api/desk/rooms', { method: 'POST', body: JSON.stringify(d) });
    f.hidden = true;
    f.reset();
    toast('Room created. Copy the links to share them.');
    load();
  } catch (x) {
    $('#rfErr').textContent = 'Room not created: ' + x.message;
  }
});

(async () => {
  try {
    const h = await (await fetch(base + '/api/health', { cache: 'no-store' })).json();
    $('#demoBox').hidden = !h.demo;
  } catch {
    $('#siErr').textContent = 'The room server is not reachable from this page.';
  }
  if (creds) load();
})();
setInterval(() => { if (creds && !document.hidden) load(); }, 20000);
