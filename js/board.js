// 그림판: 모든 기기에서 같은 4:3 좌표(4000×3000)를 쓴다
import * as net from './net.js';

export const COLORS = [['#232326', '검정'], ['#E5352B', '빨강'], ['#FF7A1A', '주황'], ['#FFD21A', '노랑'], ['#1FA64A', '초록'], ['#4F25E0', '보라'], ['#6FC3FF', '하늘'], ['#FF4FA0', '분홍'], ['#8B4A1F', '갈색'], ['#8D8A99', '회색']];
export const WIDTHS = [3, 5, 9, 16];
const W = 1600, H = 1200, K = W / 4000;

const parse = s => { const n = String(s).split(' ').map(Number), out = []; for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]]); return out; };
const chunks = s => (Array.isArray(s) ? s : Object.keys(s || {}).sort((a, b) => a - b).map(k => s[k])).filter(x => x != null);

function line(g, c, w, pts, from) {
  g.strokeStyle = c; g.lineWidth = w * 4; g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  const a = from || pts[0];
  g.moveTo(a[0] * K, a[1] * K);
  for (const p of pts) g.lineTo(p[0] * K, p[1] * K);
  g.stroke();
}
function blank(g) { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }

export function paint(canvas, strokes) {
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d'); blank(g);
  for (const k of Object.keys(strokes || {}).sort()) { const s = strokes[k], pts = chunks(s.s).flatMap(parse); if (pts.length) line(g, s.c, s.w, pts); }
}

export class Board {
  constructor(canvas) {
    Object.assign(this, { canvas, strokes: new Map(), mine: [], color: COLORS[0][0], width: 5, eraser: false, active: false });
    canvas.width = W; canvas.height = H;
    this.g = canvas.getContext('2d'); blank(this.g);
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, e => this.up(e));
  }
  follow(code, n) {
    this.stop();
    Object.assign(this, { code, path: 'drawings/t' + n });
    this.off = net.watchChildren(code, this.path, {
      added: (k, s) => { if (!this.strokes.has(k)) { this.strokes.set(k, { c: s.c, w: s.w, n: 0, pts: [] }); this.extend(k, s); } if (this.active && !this.mine.includes(k)) this.mine.push(k); },
      changed: (k, s) => this.extend(k, s),
      removed: k => { if (this.strokes.delete(k)) { this.mine = this.mine.filter(x => x !== k); this.redraw(); } },
    });
  }
  stop() { this.off?.(); this.off = null; this.finish(); this.strokes.clear(); this.mine = []; blank(this.g); }
  extend(k, s) {
    const o = this.strokes.get(k);
    if (!o || o.local) return;
    const all = chunks(s.s), pts = all.slice(o.n).flatMap(parse);
    if (!pts.length) return;
    line(this.g, o.c, o.w, pts, o.pts.at(-1));
    o.pts.push(...pts); o.n = all.length;
  }
  redraw() { blank(this.g); for (const s of this.strokes.values()) if (s.pts.length) line(this.g, s.c, s.w, s.pts); }

  setActive(on) { if (this.active && !on) this.finish(); this.active = on; this.canvas.classList.toggle('can-draw', on); }
  at(e) {
    const r = this.canvas.getBoundingClientRect(), f = (v, m) => Math.max(0, Math.min(m, Math.round(v)));
    return [f((e.clientX - r.left) / r.width * 4000, 4000), f((e.clientY - r.top) / r.height * 3000, 3000)];
  }
  down(e) {
    if (!this.active || this.cur || e.button > 0) return;
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
    const k = net.newKey(this.code, this.path), p = this.at(e);
    const o = { c: this.eraser ? '#FFFFFF' : this.color, w: this.eraser ? this.width * 3 : this.width, pts: [p], n: 0, local: true };
    this.strokes.set(k, o); this.mine.push(k);
    this.cur = { k, o, id: e.pointerId, buf: [p], i: 0 };
    line(this.g, o.c, o.w, [p]);
    this.flush();
    this.cur.timer = setInterval(() => this.flush(), 80);
  }
  move(e) {
    const c = this.cur;
    if (!c || e.pointerId !== c.id) return;
    const list = e.getCoalescedEvents?.() || [];
    for (const ev of list.length ? list : [e]) {
      const p = this.at(ev), last = c.o.pts.at(-1);
      if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 8) continue;
      line(this.g, c.o.c, c.o.w, [p], last);
      c.o.pts.push(p); c.buf.push(p);
    }
  }
  up(e) { if (this.cur && e.pointerId === this.cur.id) this.finish(); }
  finish() { if (this.cur) { clearInterval(this.cur.timer); this.flush(); this.cur = null; } }
  flush() {
    const c = this.cur;
    if (!c?.buf.length) return;
    const s = c.buf.map(p => p.join(' ')).join(' '); c.buf = [];
    const job = c.i === 0 ? net.set(this.code, `${this.path}/${c.k}`, { c: c.o.c, w: c.o.w, s: [s] }) : net.set(this.code, `${this.path}/${c.k}/s/${c.i}`, s);
    c.i++;
    job.catch(() => {});
  }
  undo() {
    this.finish();
    const k = this.mine.at(-1);
    if (this.active && k) net.remove(this.code, `${this.path}/${k}`).catch(() => {});
  }
  clear() { this.finish(); if (this.active) net.remove(this.code, this.path).catch(() => {}); }
}
