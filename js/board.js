// Chess board drawn in SVG. Tap a piece then a square, or drag. Works with touch,
// mouse and keyboard (arrow keys + Enter).
import { fenToGrid, legalTargets } from './engine.js';
import { pieceSVG, PIECE_NAMES } from './pieces.js';

const FILES = 'abcdefgh';
const NS = 'http://www.w3.org/2000/svg';

export class Board {
  constructor(host, { onMove, onSquare, canMove } = {}) {
    this.host = host;
    this.onMove = onMove || (() => {});
    this.onSquare = onSquare || null;
    this.canMove = canMove || (() => true);
    this.view = { fen: '8/8/8/8/8/8/8/8 w - - 0 1', orientation: 'w', last: null, check: null, interactive: false, mode: 'play' };
    this.sel = null;
    this.targets = [];
    this.cursor = 'e2';
    this.drag = null;

    host.classList.add('board-wrap');
    host.innerHTML = `
      <svg class="board" viewBox="0 0 800 800" tabindex="0" role="application"
           aria-roledescription="chess board" aria-label="Chess board. Arrow keys choose a square, Enter picks up or places a piece.">
        <g class="sq"></g><g class="marks"></g><g class="pcs"></g><g class="hints"></g><g class="cursor"></g><g class="ghost"></g>
      </svg>
      <div class="promo" hidden></div>`;
    this.svg = host.querySelector('svg');
    this.g = Object.fromEntries(['sq', 'marks', 'pcs', 'hints', 'cursor', 'ghost'].map((k) => [k, this.svg.querySelector('.' + k)]));
    this.promo = host.querySelector('.promo');

    this.svg.addEventListener('pointerdown', (e) => this.down(e));
    this.svg.addEventListener('pointermove', (e) => this.move(e));
    this.svg.addEventListener('pointerup', (e) => this.up(e));
    this.svg.addEventListener('pointercancel', () => this.cancelDrag());
    this.svg.addEventListener('keydown', (e) => this.key(e));
    this.svg.addEventListener('focus', () => this.drawCursor());
    this.svg.addEventListener('blur', () => this.drawCursor());
  }

  set(patch) {
    const prevFen = this.view.fen;
    this.view = { ...this.view, ...patch };
    if (patch.fen && patch.fen !== prevFen) this.clearSel();
    this.render(patch.animate);
  }

  clearSel() {
    this.sel = null;
    this.targets = [];
    this.promo.hidden = true;
  }

  xy(sq) {
    const f = sq.charCodeAt(0) - 97;
    const r = Number(sq[1]) - 1;
    return this.view.orientation === 'w' ? [f * 100, (7 - r) * 100] : [(7 - f) * 100, r * 100];
  }

  sqAt(clientX, clientY) {
    const b = this.svg.getBoundingClientRect();
    const x = Math.floor(((clientX - b.left) / b.width) * 8);
    const y = Math.floor(((clientY - b.top) / b.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return this.view.orientation === 'w' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1);
  }

  pieceAt(sq) {
    const grid = fenToGrid(this.view.fen);
    return grid[8 - Number(sq[1])][sq.charCodeAt(0) - 97];
  }

  turn() {
    return this.view.fen.split(' ')[1];
  }

  movable(sq) {
    if (!this.view.interactive || this.view.mode !== 'play') return false;
    const p = this.pieceAt(sq);
    if (!p) return false;
    const color = p === p.toUpperCase() ? 'w' : 'b';
    return color === this.turn() && this.canMove(color);
  }

  render(animate) {
    const { fen, last, check } = this.view;
    let sq = '';
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const name = FILES[f] + (r + 1);
        const [x, y] = this.xy(name);
        const dark = (f + r) % 2 === 0;
        sq += `<rect x="${x}" y="${y}" width="100" height="100" class="${dark ? 'd' : 'l'}"/>`;
      }
    }
    // coordinates on the edge squares
    for (let i = 0; i < 8; i++) {
      const file = FILES[i];
      const [fx] = this.xy(file + '1');
      const bottomRank = this.view.orientation === 'w' ? '1' : '8';
      const dk = (i + Number(bottomRank) - 1) % 2 === 0;
      sq += `<text x="${fx + 92}" y="793" class="coord ${dk ? 'on-d' : 'on-l'}" text-anchor="end">${file}</text>`;
      const rank = String(i + 1);
      const leftFile = this.view.orientation === 'w' ? 'a' : 'h';
      const [, ry] = this.xy(leftFile + rank);
      const dk2 = ((leftFile === 'a' ? 0 : 7) + i) % 2 === 0;
      sq += `<text x="6" y="${ry + 24}" class="coord ${dk2 ? 'on-d' : 'on-l'}">${rank}</text>`;
    }
    this.g.sq.innerHTML = sq;

    let marks = '';
    const shade = (s) => ((s.charCodeAt(0) - 97 + Number(s[1]) - 1) % 2 === 0 ? 'd' : 'l');
    if (last && last.from) for (const s of [last.from, last.to]) { const [x, y] = this.xy(s); marks += `<rect x="${x}" y="${y}" width="100" height="100" class="last-${shade(s)}"/>`; }
    if (this.sel) { const [x, y] = this.xy(this.sel); marks += `<rect x="${x}" y="${y}" width="100" height="100" class="sel-${shade(this.sel)}"/>`; }
    if (check) { const [x, y] = this.xy(check); marks += `<circle cx="${x + 50}" cy="${y + 50}" r="48" class="check"/>`; }
    this.g.marks.innerHTML = marks;

    const grid = fenToGrid(fen);
    let pcs = '';
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = grid[r][f];
        if (!p) continue;
        const name = FILES[f] + (8 - r);
        const color = p === p.toUpperCase() ? 'w' : 'b';
        const [x, y] = this.xy(name);
        const hidden = this.drag && this.drag.active && this.drag.from === name ? ' style="opacity:.25"' : '';
        pcs += `<g class="pc" data-sq="${name}" transform="translate(${x} ${y})"${hidden}><use href="#pc-${color}${p.toLowerCase()}" width="100" height="100"/></g>`;
      }
    }
    this.g.pcs.innerHTML = pcs;

    let hints = '';
    for (const t of this.targets) {
      const [x, y] = this.xy(t.to);
      hints += t.capture ? `<circle cx="${x + 50}" cy="${y + 50}" r="44" class="hint-cap"/>` : `<circle cx="${x + 50}" cy="${y + 50}" r="14" class="hint"/>`;
    }
    this.g.hints.innerHTML = hints;
    this.drawCursor();

    if (animate && last && last.from && last.to) this.slide(last.from, last.to);
  }

  // Slides the piece that just moved from its old square, so a move made on the
  // other device is easy to notice.
  slide(from, to) {
    const g = this.g.pcs.querySelector(`[data-sq="${to}"]`);
    if (!g) return;
    const [fx, fy] = this.xy(from);
    const [tx, ty] = this.xy(to);
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const start = performance.now();
    const dur = 180;
    const step = (now) => {
      const k = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      g.setAttribute('transform', `translate(${fx + (tx - fx) * e} ${fy + (ty - fy) * e})`);
      if (k < 1) requestAnimationFrame(step);
    };
    g.setAttribute('transform', `translate(${fx} ${fy})`);
    requestAnimationFrame(step);
  }

  drawCursor() {
    const focused = document.activeElement === this.svg && this.svg.matches(':focus-visible');
    if (!focused) { this.g.cursor.innerHTML = ''; return; }
    const [x, y] = this.xy(this.cursor);
    this.g.cursor.innerHTML = `<rect x="${x + 3}" y="${y + 3}" width="94" height="94" class="cur-o"/><rect x="${x + 7}" y="${y + 7}" width="86" height="86" class="cur-i"/>`;
  }

  select(sq) {
    this.sel = sq;
    this.targets = legalTargets(this.view.fen, sq);
    this.render();
  }

  tap(sq) {
    if (!sq) return;
    if (this.view.mode === 'setup') { if (this.onSquare) this.onSquare(sq); return; }
    if (!this.view.interactive) return;
    if (this.sel) {
      const t = this.targets.find((m) => m.to === sq);
      if (t) return this.tryMove(this.sel, sq, t.promo);
      if (sq === this.sel) { this.clearSel(); return this.render(); }
    }
    if (this.movable(sq)) this.select(sq);
    else { this.clearSel(); this.render(); }
  }

  tryMove(from, to, needsPromo) {
    if (needsPromo) return this.askPromo(from, to);
    this.clearSel();
    this.onMove(from, to, undefined);
  }

  askPromo(from, to) {
    const color = this.turn();
    const [x] = this.xy(to);
    this.promo.innerHTML = `<div class="promo-box" style="left:${x / 8}%" role="dialog" aria-label="Promote pawn to">
      ${['q', 'r', 'b', 'n'].map((t) => `<button type="button" data-p="${t}" aria-label="${PIECE_NAMES[t]}">${pieceSVG(color, t, 44)}</button>`).join('')}
      <button type="button" data-p="" class="promo-x" aria-label="Cancel">×</button></div>`;
    this.promo.hidden = false;
    this.promo.querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => {
        const p = b.dataset.p;
        this.clearSel();
        this.render();
        if (p) this.onMove(from, to, p);
      }),
    );
    this.promo.querySelector('button').focus();
  }

  down(e) {
    if (e.button !== undefined && e.button !== 0) return;
    const sq = this.sqAt(e.clientX, e.clientY);
    if (!sq) return;
    if (this.view.mode === 'play' && this.view.interactive && this.movable(sq) && !(this.sel && this.targets.some((t) => t.to === sq))) {
      e.preventDefault();
      this.svg.setPointerCapture(e.pointerId);
      const wasSel = this.sel === sq;
      if (!wasSel) this.select(sq);
      this.drag = { from: sq, x: e.clientX, y: e.clientY, active: false, wasSel };
      return;
    }
    this.drag = { from: null, sq };
  }

  move(e) {
    const d = this.drag;
    if (!d || !d.from) return;
    if (!d.active && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    if (!d.active) { d.active = true; this.render(); }
    const b = this.svg.getBoundingClientRect();
    const x = ((e.clientX - b.left) / b.width) * 800 - 50;
    const y = ((e.clientY - b.top) / b.height) * 800 - 62;
    const p = this.pieceAt(d.from);
    const color = p === p.toUpperCase() ? 'w' : 'b';
    this.g.ghost.innerHTML = `<use href="#pc-${color}${p.toLowerCase()}" x="${x}" y="${y}" width="100" height="100" class="dragging"/>`;
  }

  up(e) {
    const d = this.drag;
    this.drag = null;
    this.g.ghost.innerHTML = '';
    if (!d) return;
    const sq = this.sqAt(e.clientX, e.clientY);
    if (!d.from) return this.tap(sq);
    if (d.active) {
      const t = this.targets.find((m) => m.to === sq);
      if (t) return this.tryMove(d.from, sq, t.promo);
      this.render();
      return;
    }
    if (d.wasSel) { this.clearSel(); this.render(); }
  }

  cancelDrag() {
    this.drag = null;
    this.g.ghost.innerHTML = '';
    this.render();
  }

  key(e) {
    const k = e.key;
    let f = this.cursor.charCodeAt(0) - 97;
    let r = Number(this.cursor[1]) - 1;
    const flip = this.view.orientation === 'b' ? -1 : 1;
    const moves = { ArrowLeft: [-flip, 0], ArrowRight: [flip, 0], ArrowUp: [0, flip], ArrowDown: [0, -flip] };
    if (moves[k]) {
      e.preventDefault();
      f = Math.max(0, Math.min(7, f + moves[k][0]));
      r = Math.max(0, Math.min(7, r + moves[k][1]));
      this.cursor = FILES[f] + (r + 1);
      this.drawCursor();
      const p = this.pieceAt(this.cursor);
      this.svg.setAttribute('aria-label', `${this.cursor}${p ? ', ' + (p === p.toUpperCase() ? 'white ' : 'black ') + PIECE_NAMES[p.toLowerCase()] : ', empty'}`);
    } else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      this.tap(this.cursor);
    } else if (k === 'Escape') {
      this.clearSel();
      this.render();
    }
  }
}
