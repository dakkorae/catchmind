// 방장 기기에서만 도는 진행 담당: 차례, 제한시간, 채점, 힌트, 퇴장
// 진행 상태는 모두 DB에 있어서 방장이 새로고침해도 이어진다.
import * as net from './net.js';
import * as L from './logic.js';

export class Host {
  // room: app이 갱신하는 { meta, players, scores, turn }
  constructor(code, room, onNote) {
    Object.assign(this, { code, room, onNote, state: null, words: [], secret: null, offs: [], dead: false });
    // 진행 상태를 다 읽기 전에는 답안을 채점하지 않는다 (새로고침 직후 대비)
    let open; this.queue = new Promise(r => { open = r; });
    const need = new Set(['host', 'secret', 'guesses']);
    const got = k => { need.delete(k); if (!need.size) open(); if (!need.size && !this.timer && !this.dead) this.timer = setInterval(() => this.tick(), 250); };
    this.offs.push(
      net.watch(code, 'host', v => { this.state = v || {}; got('host'); }),
      net.watch(code, 'secret', v => { this.secret = v; got('secret'); }),
      net.watch(code, 'pick', v => v && this.run(() => this.choose(v))),
      net.watchAdded(code, 'guesses', (id, g) => this.run(() => this.judge(id, g))),
      net.watch(code, 'guesses', () => got('guesses')),
    );
  }
  stop() { this.dead = true; clearInterval(this.timer); this.offs.forEach(f => f()); }
  // 모든 처리를 한 줄로 세워 점수가 서로 덮어쓰지 않게 한다
  run(fn) {
    this.queue = this.queue.then(() => (this.dead ? null : fn())).catch(e => console.warn('진행 처리 실패', e));
    return this.queue;
  }
  // 답이 한꺼번에 몰려도 밀리지 않게 응답을 기다리지 않고 보낸다 (순서는 SDK가 지킨다)
  send(v) { net.update(this.code, v).catch(e => console.warn('저장 실패', e)); }
  say(v, entry) { v['chat/' + net.newKey(this.code, 'chat')] = { at: net.now(), ...entry }; return v; }
  get custom() { return this.state?.words || []; }
  get players() { return this.room.players || {}; }
  guessers() {
    const t = this.room.turn;
    return Object.keys(this.players).filter(u => u !== t.drawerUid && this.players[u].connected !== false);
  }

  setSettings(patch) { return net.set(this.code, 'meta/settings', { ...this.room.meta.settings, ...patch }); }
  setWords(text) { return net.set(this.code, 'host/words', L.parseWords(text)); }
  lobbyOrder() {
    const by = Object.entries(this.players).sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0)).map(x => x[0]);
    const saved = (this.state?.order || []).filter(u => this.players[u]);
    return [...saved, ...by.filter(u => !saved.includes(u))];
  }
  shuffleOrder() { return net.set(this.code, 'host/order', L.shuffle(this.lobbyOrder())); }

  start() {
    return this.run(async () => {
      const order = this.lobbyOrder().filter(u => this.players[u].connected !== false);
      if (order.length < 2) throw new net.RoomError('두 명 이상 있어야 시작할 수 있어요.');
      const queue = L.buildQueue(order, this.room.meta.settings.rounds);
      await net.update(this.code, { 'host/queue': queue, 'host/pos': -1, 'host/used': null, 'host/correct': null, scores: null, turn: null, secret: null, pick: null, guesses: null, chat: null, history: null, drawings: null, reactions: null, 'meta/open': false });
      this.state = { ...this.state, queue, pos: -1, used: [], correct: {} };
      await this.goto(0);
      await net.set(this.code, 'meta/status', 'playing');
    });
  }

  async goto(from) {
    const { queue } = this.state;
    const pos = L.nextPos(queue, from, this.players);
    if (pos < 0) return this.finish();
    const uid = queue[pos];
    const t = { n: pos + 1, total: queue.length, drawerUid: uid, drawerName: this.players[uid].name, phase: 'choosing', endsAt: net.now() + L.CHOOSE_MS, len: L.CHOOSE_MS, hint: 0 };
    const v = { turn: t, secret: { choices: L.pickChoices(this.state.used || [], this.custom) }, pick: null, 'host/pos': pos, 'host/correct': null };
    this.say(v, { type: 'system', text: `${t.drawerName} 차례예요` });
    Object.assign(this.state, { pos, correct: {} });
    this.secret = v.secret; this.room.turn = t;
    await net.update(this.code, v);
  }

  async choose({ n, i }) {
    const t = this.room.turn;
    if (!t || t.phase !== 'choosing' || t.n !== n || t.paused) return;
    const word = this.secret?.choices?.[i];
    if (!word) return;
    const len = this.room.meta.settings.time * 1000;
    const turn = { ...t, phase: 'drawing', endsAt: net.now() + len, len, slots: L.slots(word, 0), category: L.categoryOf(word, this.custom) };
    const used = [...(this.state.used || []), word];
    this.state.used = used; this.secret = { word }; this.room.turn = turn;
    await net.update(this.code, { turn, secret: { word }, pick: null, 'host/used': used });
  }

  async judge(id, g) {
    const v = { ['guesses/' + id]: null };
    const t = this.room.turn, p = this.players[g.uid];
    if (!p) return net.update(this.code, v);
    const word = this.secret?.word, correct = this.state.correct || {};
    const drawing = t?.phase === 'drawing';
    // 출제자와 이미 맞힌 사람의 말은 정답이 샐 수 있어 싣지 않는다
    if (drawing && (g.uid === t.drawerUid || correct[g.uid])) return net.update(this.code, v);
    if (drawing && L.isCorrect(g.text, word)) {
      if (g.at > t.endsAt + 500) return net.update(this.code, v);
      const pts = L.guessScore(t.endsAt - g.at, t.len + (t.extra || 0)), s = this.room.scores ||= {};
      const sec = Math.max(1, Math.round((t.len + (t.extra || 0) - (t.endsAt - g.at)) / 1000));
      s[g.uid] = (s[g.uid] || 0) + pts;
      s[t.drawerUid] = (s[t.drawerUid] || 0) + L.DRAWER_SCORE;
      this.state.correct = { ...correct, [g.uid]: { pts, sec, name: p.name } };
      Object.assign(v, { ['scores/' + g.uid]: s[g.uid], ['scores/' + t.drawerUid]: s[t.drawerUid], ['host/correct/' + g.uid]: this.state.correct[g.uid], ['turn/correct/' + g.uid]: true });
      this.say(v, { type: 'correct', uid: g.uid, name: p.name, pts });
      this.send(v);
      if (this.guessers().every(u => this.state.correct[u])) await this.reveal('모두 맞혔어요!');
      return;
    }
    const st = this.room.meta.settings;
    // 정답이 들어 있거나 한 글자만 틀린 말은 다른 친구에게 힌트가 되므로 본인에게만 알린다
    const near = drawing && (L.isClose(g.text, word) || L.containsWord(g.text, word));
    if (st.filter && L.hasBadWord(g.text)) this.onNote({ name: p.name });
    else if (near) this.say(v, { type: 'close', uid: g.uid });
    else if (!st.chatLock) this.say(v, { type: 'chat', uid: g.uid, name: p.name, text: g.text });
    this.send(v);
  }

  tick() {
    const { meta, turn: t } = this.room;
    if (!meta || this.busy) return;
    const job = this.due(meta, t);
    if (!job) return;
    this.busy = true;
    this.run(job).finally(() => { this.busy = false; });
  }
  due(meta, t) {
    const n = net.now();
    const gone = Object.entries(this.players).find(([u, p]) => p.connected === false && p.leftAt && n - p.leftAt > L.EVICT_MS && u !== meta.hostUid);
    if (gone) return () => this.evict(gone[0], false);
    if (meta.status !== 'playing' || !t || t.paused) return null;
    if (t.phase === 'choosing' && n > t.endsAt) return () => this.choose({ n: t.n, i: Math.floor(Math.random() * 3) });
    if (t.phase !== 'drawing') return null;
    if (n > t.endsAt + 600) return () => this.reveal('시간이 끝났어요');
    const left = (t.endsAt - n) / t.len;
    if (t.hint < 1 && left < 0.5) return () => this.hint(1);
    if (t.hint < 2 && left < 0.25) return () => this.hint(2);
    return null;
  }

  async hint(level) {
    const t = this.room.turn;
    if (!t || t.phase !== 'drawing' || t.hint >= level) return;
    const slots = L.slots(this.secret.word, level);
    Object.assign(t, { hint: level, slots });
    await net.update(this.code, this.say({ 'turn/hint': level, 'turn/slots': slots }, { type: 'hint', text: `${level === 1 ? '초성' : '첫 글자'} 힌트가 열렸어요: ${slots}` }));
  }
  nextHint() { return this.run(() => (this.room.turn?.hint || 0) < 2 && this.hint((this.room.turn?.hint || 0) + 1)); }

  pause() {
    return this.run(async () => {
      const t = this.room.turn;
      if (!t || t.phase === 'reveal') return;
      const v = t.paused ? { paused: null, left: null, endsAt: net.now() + t.left } : { paused: true, left: Math.max(1000, t.endsAt - net.now()) };
      Object.assign(t, v);
      await net.update(this.code, Object.fromEntries(Object.entries(v).map(([k, x]) => ['turn/' + k, x])));
    });
  }
  addTime() {
    return this.run(async () => {
      const t = this.room.turn;
      if (t?.phase !== 'drawing') return;
      const v = t.paused ? { 'turn/left': t.left + 15000 } : { 'turn/endsAt': t.endsAt + 15000 };
      if (t.paused) t.left += 15000; else t.endsAt += 15000;
      v['turn/extra'] = t.extra = (t.extra || 0) + 15000;
      await net.update(this.code, v);
    });
  }

  async reveal(reason) {
    const t = this.room.turn;
    if (!t || t.phase === 'reveal') return;
    if (t.phase === 'choosing') return this.goto(this.state.pos + 1);
    const ok = Object.entries(this.state.correct || {}).map(([uid, c]) => ({ uid, ...c })).sort((a, b) => b.pts - a.pts);
    const nx = L.nextPos(this.state.queue, this.state.pos + 1, this.players);
    const turn = { ...t, phase: 'reveal', paused: null, left: null, word: this.secret.word, reason, results: ok, nextName: nx < 0 ? null : this.players[this.state.queue[nx]].name };
    this.room.turn = turn;
    const v = { turn, ['history/t' + t.n]: { n: t.n, word: turn.word, uid: t.drawerUid, name: t.drawerName, ok: ok.length, fast: ok[0] ? ok.reduce((a, b) => (b.sec < a.sec ? b : a)) : null } };
    this.say(v, { type: 'system', text: `정답은 ${turn.word}!` });
    await net.update(this.code, v);
  }
  showAnswer() { return this.run(() => this.reveal('선생님이 정답을 공개했어요')); }
  next() { return this.run(async () => { if (this.room.turn?.phase === 'reveal') await this.goto(this.state.pos + 1); }); }
  skip() {
    return this.run(async () => {
      if (!this.room.turn || this.room.turn.phase === 'reveal') return;
      await net.remove(this.code, 'drawings/t' + this.room.turn.n);
      await this.goto(this.state.pos + 1);
    });
  }
  async finish() { await net.update(this.code, { 'meta/status': 'ended', 'meta/open': false, turn: null, secret: null, pick: null, guesses: null }); }
  end() { return this.run(() => this.finish()); }
  again() {
    return this.run(() => net.update(this.code, { 'meta/status': 'lobby', 'meta/open': true, turn: null, secret: null, scores: null, chat: null, history: null, drawings: null, reactions: null }));
  }
  setOpen(open) { return net.set(this.code, 'meta/open', open); }

  async evict(uid, ban) {
    const p = this.players[uid];
    if (!p) return;
    const v = { ['players/' + uid]: null, ['names/' + p.name.toLowerCase()]: null };
    if (ban) { v['banned/' + uid] = true; v['members/' + uid] = null; v['scores/' + uid] = null; }
    this.say(v, { type: 'system', text: ban ? `${p.name} 님이 나갔어요` : `${p.name} 님의 연결이 끊겼어요` });
    delete this.players[uid];
    await net.update(this.code, v);
    const t = this.room.turn;
    if (this.room.meta.status !== 'playing' || !t || t.phase === 'reveal') return;
    if (t.drawerUid === uid) await this.reveal('그리는 친구가 나갔어요');
    else if (t.phase === 'drawing' && this.guessers().length && this.guessers().every(u => (this.state.correct || {})[u])) await this.reveal('모두 맞혔어요!');
  }
  kick(uid) { return this.run(() => this.evict(uid, true)); }

  // 늦게 들어온 학생은 마지막 차례 뒤에 붙인다
  syncQueue() {
    const { meta, turn } = this.room;
    if (meta?.status !== 'playing' || !turn || !this.state?.queue) return;
    const add = Object.keys(this.players).filter(u => !this.state.queue.includes(u));
    if (!add.length) return;
    this.run(async () => {
      const more = add.filter(u => this.players[u] && !this.state.queue.includes(u));
      if (!more.length) return;
      const queue = [...this.state.queue, ...more];
      this.state.queue = queue;
      if (this.room.turn) this.room.turn.total = queue.length;
      await net.update(this.code, { 'host/queue': queue, 'turn/total': queue.length });
    });
  }
}
