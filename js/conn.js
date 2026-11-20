// Keeps one device connected to its lesson room.
//
// Phones drop live connections when the screen locks or the browser goes to the
// background, and Safari can leave a new WebSocket stuck "connecting" after resume
// (WebKit bug 308073). So this never trusts that it saw every change: each time it
// (re)connects, the room sends the whole position, and if the WebSocket will not
// open it keeps the board working over plain HTTP until it can.

const PING_EVERY = 5000;
const PONG_WAIT = 3000;
const OPEN_WAIT = 4000;
const POLL_EVERY = 1500;
const HTTP_WAIT = 5000;
const BACKOFF = [250, 500, 1000, 2000, 4000, 5000];

export class RoomConnection extends EventTarget {
  constructor({ server = '', room, key, socketFactory = null, http = null }) {
    super();
    this.room = room;
    this.key = key;
    const base = server || location.origin;
    this.wsUrl = base.replace(/^http/, 'ws') + `/api/rooms/${room}/ws?k=${encodeURIComponent(key)}`;
    this.httpBase = base + `/api/rooms/${room}`;
    this.socketFactory = socketFactory || ((url) => new WebSocket(url));
    this.http = http || ((path, opts) => {
      // A request on a dead network can hang; give up after a few seconds.
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), HTTP_WAIT);
      return fetch(this.httpBase + path + (path.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(this.key), { cache: 'no-store', signal: ctl.signal, ...opts })
        .then(async (r) => ({ status: r.status, body: await r.json() }))
        .finally(() => clearTimeout(timer));
    });
    this.ws = null;
    this.status = 'connecting';
    this.v = -1;
    this.histLen = 0;
    this.attempt = 0;
    this.paused = false;
    this.lastPong = 0;
    this.lastTick = Date.now();
    this.awayFrom = null; // version before a drop, to report what was missed
    this.refs = 0;
    this.stats = { opens: 0, fallbackPolls: 0, httpCmds: 0, resumes: 0 };
  }

  start() {
    this.connect();
    this.onVisible = () => { if (document.visibilityState === 'visible') this.wake('visible'); };
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('pageshow', () => this.wake('pageshow'));
    window.addEventListener('online', () => this.wake('online'));
    window.addEventListener('offline', () => this.lost('offline'));
    // A frozen tab stops timers; a big gap between ticks means the phone just woke up.
    this.tick = setInterval(() => {
      const now = Date.now();
      if (now - this.lastTick > 4000) this.wake('timer gap');
      this.lastTick = now;
    }, 1000);
  }

  setStatus(s, detail) {
    if (this.status === s) return;
    this.status = s;
    this.dispatchEvent(new CustomEvent('status', { detail: { status: s, detail } }));
  }

  connect() {
    if (this.paused) return;
    this.dropSocket();
    let ws;
    try {
      ws = this.socketFactory(this.wsUrl);
    } catch {
      return this.lost('socket error');
    }
    this.ws = ws;
    const openTimer = setTimeout(() => {
      if (this.ws === ws && ws.readyState !== 1) {
        // Stuck connecting: give up on this socket and keep the board working over HTTP.
        this.dropSocket();
        this.lost('socket stuck');
      }
    }, OPEN_WAIT);
    ws.onopen = () => {
      clearTimeout(openTimer);
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.stats.opens++;
      this.lastPong = Date.now();
      this.stopPolling();
      this.setStatus('live');
      this.startPing();
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      if (e.data === 'pong') { this.lastPong = Date.now(); return; }
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      this.receive(m);
    };
    ws.onclose = (e) => {
      clearTimeout(openTimer);
      if (this.ws !== ws) return;
      this.ws = null;
      if (e && (e.code === 4410)) return this.setStatus('expired');
      this.lost('closed');
    };
    ws.onerror = () => {};
  }

  dropSocket() {
    const ws = this.ws;
    this.ws = null;
    clearInterval(this.pingTimer);
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try { ws.close(); } catch {}
    }
  }

  lost(why) {
    if (this.paused) return;
    if (this.awayFrom === null) this.awayFrom = { v: this.v, len: this.histLen };
    if (this.status !== 'fallback') this.setStatus('reconnecting', why);
    this.startPolling();
    clearTimeout(this.retryTimer);
    const wait = BACKOFF[Math.min(this.attempt, BACKOFF.length - 1)] * (0.8 + Math.random() * 0.4);
    this.attempt++;
    this.retryTimer = setTimeout(() => this.connect(), wait);
  }

  // Called when the phone wakes or the network returns: check right away instead of
  // waiting for the next ping, and fetch the position over HTTP in parallel.
  wake(why) {
    if (this.paused) return;
    this.stats.resumes++;
    const ok = this.ws && this.ws.readyState === 1 && Date.now() - this.lastPong < PING_EVERY + PONG_WAIT;
    this.pollOnce();
    if (!ok) {
      if (this.awayFrom === null) this.awayFrom = { v: this.v, len: this.histLen };
      this.attempt = 0;
      this.setStatus('reconnecting', why);
      clearTimeout(this.retryTimer);
      this.connect();
    } else {
      try { this.ws.send('ping'); } catch {}
    }
  }

  startPing() {
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== 1) return;
      try { ws.send('ping'); } catch {}
      const sent = Date.now();
      setTimeout(() => {
        if (this.ws === ws && this.lastPong < sent) { this.dropSocket(); this.lost('no pong'); }
      }, PONG_WAIT);
    }, PING_EVERY);
  }

  startPolling() {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => this.pollOnce(), POLL_EVERY);
    this.pollOnce();
  }

  stopPolling() {
    clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  async pollOnce() {
    if (this.paused) return;
    try {
      const r = await this.http('/state');
      if (this.paused) return;
      if (r.status === 410) return this.setStatus('expired');
      if (r.status === 403 || r.status === 404) {
        // Wrong or old link: stop retrying and say so.
        this.paused = true;
        clearTimeout(this.retryTimer);
        this.stopPolling();
        this.dropSocket();
        return this.setStatus('denied');
      }
      if (r.status !== 200) return;
      this.stats.fallbackPolls++;
      if (!(this.ws && this.ws.readyState === 1)) this.setStatus('fallback');
      this.receive(r.body);
    } catch {
      // Still offline: say so, so nobody moves on a board that cannot send.
      if (!(this.ws && this.ws.readyState === 1)) {
        if (this.awayFrom === null) this.awayFrom = { v: this.v, len: this.histLen };
        this.setStatus('reconnecting', 'offline');
      }
    }
  }

  receive(m) {
    if (m.t === 'state' || m.t === 'reject') {
      if (m.s && m.s.v >= this.v) {
        const fresh = m.s.v !== this.v;
        if (this.awayFrom !== null && this.awayFrom.v >= 0 && m.s.v > this.awayFrom.v) {
          const missed = m.s.v - this.awayFrom.v;
          this.dispatchEvent(new CustomEvent('caughtup', { detail: { missed, moves: Math.max(0, m.s.history.length - this.awayFrom.len) } }));
        }
        if (this.status === 'live' || this.status === 'fallback') this.awayFrom = null;
        this.v = m.s.v;
        this.histLen = m.s.history.length;
        if (m.role) this.role = m.role;
        if (fresh || m.cause === 'join' || m.t === 'reject') this.dispatchEvent(new CustomEvent('state', { detail: m }));
      }
      if (m.who) this.dispatchEvent(new CustomEvent('presence', { detail: m.who }));
      if (m.t === 'reject') this.dispatchEvent(new CustomEvent('reject', { detail: m }));
      return;
    }
    if (m.t === 'presence') return this.dispatchEvent(new CustomEvent('presence', { detail: m.who }));
    if (m.t === 'editing') return this.dispatchEvent(new CustomEvent('editing', { detail: m }));
  }

  ready() {
    return !this.paused && (this.status === 'live' || this.status === 'fallback');
  }

  // Sends a change. Over the WebSocket when it is open, otherwise over HTTP.
  send(cmd) {
    if (!this.ready()) return false;
    const msg = { ...cmd, ref: 'r' + ++this.refs };
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(msg));
    } else {
      this.stats.httpCmds++;
      this.http('/cmd', { method: 'POST', body: JSON.stringify(msg), headers: { 'content-type': 'application/json' } })
        .then((r) => this.receive(r.body))
        .catch(() => this.lost('send failed'));
    }
    return msg.ref;
  }

  // Demo only: behave like a phone whose screen is locked, then woken.
  pause() {
    this.paused = true;
    this.awayFrom = { v: this.v, len: this.histLen };
    clearTimeout(this.retryTimer);
    this.stopPolling();
    this.dropSocket();
    this.setStatus('paused');
  }

  resume() {
    this.paused = false;
    this.attempt = 0;
    this.setStatus('reconnecting', 'woke up');
    this.connect();
    this.pollOnce();
  }
}

// In-page stand-in for the room server, used only when the demo page cannot reach
// one. It runs the same rules (engine.js) and talks to the two framed devices.
export class LocalHub {
  constructor(engine, opts) {
    this.engine = engine;
    this.state = engine.newRoomState(opts);
    this.sockets = new Set();
    this.latency = 40;
  }

  open(role) {
    const hub = this;
    const sock = {
      readyState: 0,
      role,
      send(text) {
        if (sock.readyState !== 1) return;
        if (text === 'ping') return setTimeout(() => sock.onmessage && sock.onmessage({ data: 'pong' }), hub.latency);
        const cmd = JSON.parse(text);
        setTimeout(() => hub.handle(cmd, sock), hub.latency);
      },
      close() {
        if (sock.readyState === 3) return;
        sock.readyState = 3;
        hub.sockets.delete(sock);
        hub.broadcast({ t: 'presence', who: hub.who() });
      },
    };
    setTimeout(() => {
      sock.readyState = 1;
      hub.sockets.add(sock);
      sock.onopen && sock.onopen();
      hub.deliver(sock, { t: 'state', s: hub.state, who: hub.who(), role, cause: 'join' });
      hub.broadcast({ t: 'presence', who: hub.who() }, sock);
    }, this.latency);
    return sock;
  }

  who() {
    const roles = [...this.sockets].map((s) => s.role);
    return { coach: roles.includes('coach'), student: roles.includes('student') };
  }

  deliver(sock, msg) {
    if (sock.readyState === 1 && sock.onmessage) sock.onmessage({ data: JSON.stringify(msg) });
  }

  broadcast(msg, except) {
    for (const s of this.sockets) if (s !== except) setTimeout(() => this.deliver(s, msg), this.latency);
  }

  handle(cmd, sock) {
    if (cmd.t === 'editing') return this.broadcast({ t: 'editing', on: !!cmd.on, by: sock.role }, sock);
    const r = this.engine.applyCommand(this.state, cmd, sock.role);
    if (!r.ok) return this.deliver(sock, { t: 'reject', error: r.error, s: this.state, ref: cmd.ref, who: this.who() });
    this.state = r.state;
    const msg = { t: 'state', s: this.state, who: this.who(), cause: r.state.last.kind, ref: cmd.ref };
    for (const s of this.sockets) this.deliver(s, msg);
  }

  httpState(role) {
    return Promise.resolve({ status: 200, body: { t: 'state', s: this.state, who: this.who(), role, cause: 'poll' } });
  }
}
