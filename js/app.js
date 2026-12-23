// 화면: 첫 화면 → 대기실 → 게임(그리기·맞히기·정답 공개) → 결과
import * as net from './net.js';
import * as L from './logic.js';
import { Host } from './host.js';
import { Board, COLORS, WIDTHS, paint } from './board.js';
import qrcode from '../vendor/qrcode.mjs';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const app = $('#app'), banner = $('#banner'), dialog = $('#dialog');

const ICONS = [
  ['좋아요', 'M8 21V11L13 3C15 3 16 5 15 8L14 10H20C21 10 22 12 21 13L19 20C19 21 18 21 17 21ZM3 11H6V21H3Z'],
  ['하트', 'M12 21C4 15 2 11 3 7C4 3 9 3 12 7C15 3 20 3 21 7C22 11 20 15 12 21Z'],
  ['별', 'M12 2L15 9L22 9.5L16.500 14L18.500 21.500L12 17L5.500 21.500L7.500 14L2 9.500L9 9Z'],
  ['번쩍', 'M13 2L4 14H11L10 22L20 9H13Z'],
];
const icon = i => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[i][1]}"/></svg>`;
const SPLAT = `<svg class="splat" viewBox="-120 -120 240 240" aria-hidden="true"><path d="M46.5 -13.2C46 -10 59.600 -9.500 63.500 -7.700C70 -4.300 70 -0.600 63.900 3.200C60 6.100 48.200 10.800 46.200 14.600C44.200 18.400 55 29 54.600 33.300C53 35 39.800 32 38.100 33.800C36.300 35.700 38 51 36.300 52.700C34 54 22.700 43.100 21.700 49.200C20.600 55.400 24 79.400 23.100 87C22 95 12.100 97.600 7.700 89.700C3.300 81.800 -3.500 48.200 -10.100 47.300C-16.600 46.400 -26.300 77.800 -31.600 84.300C-37 91 -49 84.400 -46.700 76.900C-44.300 69.500 -25.300 43.600 -27.800 41.700C-30.300 39.800 -54.500 61.700 -61.700 65.500C-69 69 -75.500 62.200 -70.700 55.600C-66 49.100 -40.100 29.100 -42.100 25.700C-44.200 22.200 -74.700 34.400 -83 34.900C-91 35 -94.700 24 -88 19C-81.200 14 -52.200 4.200 -51 -1.200C-49.800 -6.700 -75.200 -10.100 -80.800 -13.700C-87 -18 -83.300 -29.400 -76.700 -29.100C-70 -28.800 -48.800 -20.300 -44.900 -21.300C-41 -22.400 -57 -40 -54.200 -44.300C-51 -47 -29.200 -35.800 -28 -41.900C-26.800 -48 -37.300 -73.500 -38.100 -81.500C-39 -90 -27.400 -93.900 -22.900 -87C-18.500 -80.100 -9.900 -52.600 -5.800 -48.700C-1.700 -44.900 3 -69 8.600 -69.500C14 -69 14.900 -47.300 17.100 -45.400C19.300 -43.500 33 -54 36.200 -52.800C39 -51 34.300 -34 38.100 -33C42 -32 56 -37.600 61.200 -38C70 -38 71 -31 66.600 -27.200C62.800 -23.500 47 -16.500 46.500 -13.200Z"/><circle cx="85" cy="-44" r="4"/><circle cx="-100" cy="-27" r="5"/><circle cx="19" cy="107" r="5.500"/></svg>`;

const store = {
  get() { try { return JSON.parse(localStorage.getItem('catchmind_session')); } catch { return null; } },
  set(v) { try { v ? localStorage.setItem('catchmind_session', JSON.stringify(v)) : localStorage.removeItem('catchmind_session'); } catch { /* 무시 */ } },
};

// ── 현재 방 ──
let S = null; // { code, name, isHost, room, host, offs, chat, notes, … }
let screen = '', board = null, ticker = null, toastTimer = null;
const home = { tab: 'student', code: (new URLSearchParams(location.search).get('room') || '').replace(/\D/g, '').slice(0, 4), name: '', role: false, time: 60 };

function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
}
function explain(e) {
  console.warn(e);
  if (e instanceof net.RoomError) return e.message;
  const m = String(e?.code || e?.message || e);
  if (/permission/i.test(m)) return '서버가 요청을 거절했어요. 보안 규칙에 catchmind가 게시됐는지 확인해 주세요.';
  if (/admin-restricted|operation-not-allowed/.test(m)) return '파이어베이스에서 익명 로그인이 꺼져 있어요.';
  return '연결하지 못했어요. 인터넷 상태를 확인하고 다시 눌러 주세요.';
}
const act = p => Promise.resolve(p).catch(e => toast(explain(e)));

// 버튼 2~3개짜리 확인 창. 고른 버튼의 값을 돌려준다
function ask(title, body, buttons, field) {
  dialog.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><p>${esc(body)}</p>${field ? `<input id="askField" maxlength="8" autocomplete="off" aria-label="${esc(field)}" placeholder="${esc(field)}">` : ''}<div class="row">${buttons.map(([v, t, main]) => `<button class="btn ${main ? 'main' : ''}" value="${v}">${esc(t)}</button>`).join('')}</div></form>`;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(r => dialog.addEventListener('close', () => r({ value: dialog.returnValue, text: $('#askField')?.value }), { once: true }));
}

// ── 첫 화면 ──
function showHome(message) {
  leaveScreen(); screen = 'home';
  const T = home.tab === 'teacher';
  app.innerHTML = `<main class="home">${SPLAT}
  <div class="hero"><h1>캐치<br>마인드!</h1><p>그리고, 맞히고, 1등까지!</p></div>
  <div class="entry"><div class="tabs"><button data-tab="student" aria-pressed="${!T}">학생 입장</button><button data-tab="teacher" aria-pressed="${T}">선생님 방 만들기</button></div>
  <form class="card" novalidate>${T ? `
    <fieldset><legend>선생님 역할</legend><div class="stack">
      <button type="button" class="choice" data-role="0" aria-pressed="${!home.role}"><b>진행만 하기</b><span>게임에는 빠지고 전체 화면을 관전해요</span></button>
      <button type="button" class="choice" data-role="1" aria-pressed="${home.role}"><b>함께 플레이하기</b><span>진행하면서 문제도 같이 맞혀요</span></button></div></fieldset>
    ${home.role ? `<div><label for="nick">닉네임</label><input id="nick" maxlength="8" autocomplete="off" value="${esc(home.name)}"></div>` : ''}
    <fieldset><legend>한 사람이 그리는 시간</legend><div class="seg">${L.TIMES.map(t => `<button type="button" data-time="${t}" aria-pressed="${t === home.time}">${t}초</button>`).join('')}</div><p class="sub">24명이 한 번씩 그리면 그리는 시간만 약 ${home.time * 24 / 60}분이에요.</p></fieldset>
    <button class="btn main big" id="go">방 만들기</button><p class="sub center">로그인 없이 바로 만들 수 있어요.</p>` : `
    <div><label for="code">참여 코드 (숫자 4자리)</label><input id="code" class="code" inputmode="numeric" maxlength="4" autocomplete="off" value="${esc(home.code)}"></div>
    <div><label for="nick">닉네임</label><input id="nick" maxlength="8" autocomplete="off" value="${esc(home.name)}"><p class="hint" id="nickMsg" role="status">한글, 영문, 숫자로 8자까지 쓸 수 있어요.</p></div>
    <button class="btn main big" id="go">입장하기</button><p class="sub">QR 코드로 들어오면 참여 코드가 자동으로 채워져요.</p>`}
    <p class="error" id="error" role="alert">${esc(message || '')}</p></form></div></main>`;
  const form = $('form', app), nick = $('#nick'), code = $('#code'), err = t => { const e = $('#error'); if (e) e.textContent = t; };
  $$('[data-tab]').forEach(b => { b.onclick = () => { home.tab = b.dataset.tab; showHome(); }; });
  $$('[data-role]').forEach(b => { b.onclick = () => { home.role = b.dataset.role === '1'; showHome(); }; });
  $$('[data-time]').forEach(b => { b.onclick = () => { home.time = +b.dataset.time; showHome(); }; });
  let timer;
  const check = () => {
    clearTimeout(timer);
    const m = $('#nickMsg'), n = L.cleanName(home.name);
    if (!m) return;
    const say = (t, bad) => { m.textContent = t; m.classList.toggle('bad', !!bad); };
    if (!n) return say('한글, 영문, 숫자로 8자까지 쓸 수 있어요.');
    if (L.hasBadWord(n)) return say('이 닉네임은 쓸 수 없어요.', true);
    if (home.code.length < 4) return say('');
    timer = setTimeout(async () => {
      try {
        const taken = await net.nameTaken(home.code, n);
        if (L.cleanName(home.name) === n && $('#nickMsg') === m) say(taken ? `이미 쓰고 있는 닉네임이에요. ${n.slice(0, 7)}2는 어때요?` : '쓸 수 있는 닉네임이에요!', taken);
      } catch { say(''); }
    }, 350);
  };
  if (nick) nick.oninput = () => { home.name = nick.value; check(); };
  if (code) code.oninput = () => { home.code = code.value = code.value.replace(/\D/g, ''); check(); if (home.code.length === 4) nick.focus(); };
  if (home.name && !T) check();
  form.onsubmit = async e => {
    e.preventDefault();
    const n = L.cleanName(home.name), go = $('#go');
    if (nick && !n) { err('닉네임을 입력해 주세요.'); return nick.focus(); }
    if (nick && L.hasBadWord(n)) return err('이 닉네임은 쓸 수 없어요.');
    if (!T && home.code.length < 4) { err('참여 코드 4자리를 입력해 주세요.'); return code.focus(); }
    go.disabled = true; go.textContent = T ? '만드는 중' : '들어가는 중'; err('');
    try {
      if (T) {
        const session = newSession();
        const c = await net.createRoom({ time: home.time, hostPlays: home.role }, session);
        if (home.role) await net.joinRoom(c, n, true);
        enter({ code: c, name: home.role ? n : null, isHost: true, session });
      } else {
        await net.joinRoom(home.code, n);
        enter({ code: home.code, name: n, isHost: false });
      }
    } catch (x) { go.disabled = false; go.textContent = T ? '방 만들기' : '입장하기'; err(explain(x)); }
  };
}
const newSession = () => Math.random().toString(36).slice(2);

// ── 방 들어가기·나가기 ──
function enter({ code, name, isHost, session }) {
  exit(); leaveScreen();
  store.set({ code, name, isHost });
  const room = { meta: undefined, players: {}, scores: {}, turn: undefined };
  const me = S = { code, name, isHost, session, room, chat: [], notes: [], offs: [], tab: 'chat', since: 0 };
  const live = fn => v => { if (S === me) fn(v); };
  const lost = () => { if (S === me) recover(me); };
  me.offs.push(net.watch(code, 'meta', live(v => {
    if (!v) return finish(me.closing ? '' : '방이 닫혔어요. 함께해 줘서 고마워요!');
    if (isHost && v.session !== session) return finish('다른 창에서 이 방을 진행하고 있어요. 그 창에서 계속해 주세요.', true);
    room.meta = v; refresh();
  })));
  me.offs.push(net.watch(code, 'banned/' + net.myUid(), live(v => v && finish('선생님이 방에서 내보냈어요.'))));
  me.offs.push(
    net.watch(code, 'players', live(v => { room.players = v || {}; me.host?.syncQueue(); if (me.name && !me.leaving && !room.players[net.myUid()]) lost(); else refresh(); }), lost),
    net.watch(code, 'scores', live(v => { room.scores = v || {}; refresh(); })),
    net.watch(code, 'turn', live(v => { const n = room.turn?.n; room.turn = v; if (v?.n !== n) me.reactOff?.(), me.reactOff = null; refresh(); })),
    net.watchLast(code, 'chat', 60, live(v => { me.chat = Object.values(v || {}); drawChat(); })),
    net.presence(code, () => isHost, () => !!me.name),
    net.watchConnection(live(on => { me.online = on; if (!on) me.wasOff = true; showBanner(); })),
  );
  if (isHost) {
    me.host = new Host(code, room, note => { me.notes.push({ type: 'note', at: net.now(), ...note }); drawChat(); });
    me.offs.push(net.watch(code, 'host', live(() => { if (screen === 'lobby') refresh(); })));
  }
  clearInterval(ticker); ticker = setInterval(drawTime, 200);
  history.replaceState(null, '', net.joinLink(code));
}
function exit() {
  if (!S) return;
  const s = S; S = null;
  clearInterval(ticker); s.reactOff?.(); s.host?.stop(); s.offs.forEach(f => f());
  banner.hidden = true;
  if (dialog.open) dialog.close();
}
function finish(message, keep) {
  const code = S?.code;
  if (code && !keep) net.cancelPresence(code);
  exit(); store.set(null);
  home.code = '';
  const u = new URL(location.href); u.searchParams.delete('room'); history.replaceState(null, '', u);
  showHome(message);
}
// 연결이 오래 끊겨 자동 퇴장된 학생은 같은 닉네임으로 되돌린다
async function recover(me) {
  if (me.recovering) return;
  me.recovering = true;
  try {
    const meta = await net.get(me.code, 'meta');
    if (S !== me) return;
    if (!meta) return finish('방이 닫혔어요. 함께해 줘서 고마워요!');
    await net.joinRoom(me.code, me.name, me.isHost);
    if (S === me) enter({ code: me.code, name: me.name, isHost: me.isHost, session: me.session });
  } catch (e) {
    if (S !== me) return;
    const { code, name } = me;
    finish(explain(e)); home.code = code; home.name = name; showHome(explain(e));
  }
}
async function leaveRoom() {
  const r = await ask('방에서 나갈까요?', S.room.meta.status === 'playing' ? '게임 중에 나가면 다시 들어오지 못할 수 있어요.' : '참여 코드로 다시 들어올 수 있어요.', [['no', '계속하기', 1], ['yes', '나가기']]);
  if (r.value !== 'yes' || !S) return;
  const { code, name } = S;
  S.leaving = true;
  await net.cancelPresence(code);
  try { await net.leave(code, name); } catch (e) { console.warn(e); }
  finish('');
}
async function closeRoom() {
  const playing = S.room.meta.status === 'playing';
  const r = await ask('방을 닫을까요?', `학생 ${Object.keys(S.room.players).length}명이 모두 나가고, 지금까지의 점수와 그림은 사라져요.`,
    [['no', '계속하기', 1], ...(playing ? [['end', '끝내고 결과 보기']] : []), ['yes', '방 닫기']]);
  if (!S) return;
  if (r.value === 'end') return act(S.host.end());
  if (r.value !== 'yes') return;
  S.closing = true;
  const { code } = S;
  await net.cancelPresence(code);
  act(net.remove(code));
}
async function kick(uid) {
  const p = S.room.players[uid];
  if (!p) return;
  const r = await ask(`${p.name} 님을 내보낼까요?`, '이 방에 다시 들어올 수 없어요.', [['no', '취소', 1], ['yes', '내보내기']]);
  if (r.value === 'yes' && S) act(S.host.kick(uid));
}

function showBanner() {
  if (!S) { banner.hidden = true; return; }
  const m = S.room.meta;
  const t = S.wasOff && !S.online ? '인터넷 연결이 끊겼어요. 다시 연결하는 중' : m && !S.isHost && m.online === false ? '선생님 연결을 기다리는 중이에요. 그림은 계속 볼 수 있어요' : '';
  if (banner.textContent !== t) banner.textContent = t;
  banner.hidden = !t;
}

// ── 화면 고르기 ──
function leaveScreen() { board?.stop(); board = null; screen = ''; }
function refresh() {
  if (!S?.room.meta || S.room.turn === undefined) return; // 다 읽기 전에는 그리지 않는다
  showBanner();
  const { meta, turn } = S.room;
  const want = meta.status === 'playing' && turn ? 'game' : meta.status === 'ended' ? 'result' : 'lobby';
  if (screen !== want) {
    leaveScreen(); screen = want;
    ({ game: buildGame, lobby: buildLobby, result: buildResult })[want]();
  }
  ({ game: drawGame, lobby: drawLobby, result: drawResult })[want]();
}
function put(el, html) { if (el && el._html !== html) { el._html = html; el.innerHTML = html; return true; } return false; }

// ── 대기실 ──
function qrSvg(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg class="qr" viewBox="-3 -3 ${n + 6} ${n + 6}" role="img" aria-label="입장용 QR 코드" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
}
function buildLobby() {
  const H = S.isHost;
  app.innerHTML = `<main class="lobby ${H ? 'is-host' : ''}"><header><h1 id="lbTitle"></h1><div class="row">${H ? '<button class="btn" id="shuffle">그리는 순서 섞기</button><button class="btn" id="close">방 닫기</button>' : '<button class="btn" id="leave">나가기</button>'}</div></header>
  <section class="card people"><div class="between"><h2>들어온 친구들</h2><span class="sub">${H ? '이름 옆 ×를 누르면 내보낼 수 있어요' : '선생님이 시작하면 바로 게임이 열려요'}</span></div><div class="names" id="names"></div></section>
  <aside><div class="invite">${qrSvg(net.joinLink(S.code))}<div><span>참여 코드</span><strong>${S.code}</strong>${H ? '<button class="btn small" id="copy">주소 복사</button>' : ''}</div></div>
  ${H ? `<div class="card options" id="options"></div><button class="btn main big" id="start">게임 시작!</button>` : `<div class="card"><h2 id="lbMe"></h2><p>친구가 그린 그림을 보고 정답을 먼저 맞히면 높은 점수를 받아요. 내 차례가 되면 단어 3개 중 하나를 골라 그려요.</p></div>`}</aside></main>`;
  if (!H) { $('#leave').onclick = leaveRoom; return; }
  $('#close').onclick = closeRoom;
  $('#shuffle').onclick = () => act(S.host.shuffleOrder()).then(() => toast('그리는 순서를 섞었어요.'));
  $('#copy').onclick = () => navigator.clipboard.writeText(net.joinLink(S.code)).then(() => toast('참여 주소를 복사했어요.'), () => toast(`참여 코드는 ${S.code}이에요.`));
  $('#start').onclick = async e => {
    const b = e.currentTarget; b.disabled = true;
    const h = S.host;
    await act(saveWords());
    const n = Object.values(S.room.players).filter(p => p.connected !== false).length;
    if (n < 2) toast('두 명 이상 있어야 시작할 수 있어요.'); else await act(h.start());
    b.disabled = false;
  };
  $('#names').onclick = e => { const b = e.target.closest('[data-kick]'); if (b) kick(b.dataset.kick); };
  const box = $('#options');
  box.innerHTML = `<div data-seg="time"></div><div data-seg="rounds"></div><p class="sub" id="est"></p><div class="two"><div data-seg="filter"></div><div data-seg="hostPlays"></div></div><div><label for="words">우리 반 단어 <span class="sub">쉼표로 구분, 단어 고르기에 하나씩 꼭 나와요</span></label><textarea id="words" rows="2" placeholder="예: 김장, 고드름, 우리 학교"></textarea></div>`;
  box.onclick = async e => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    const k = b.closest('[data-seg]').dataset.seg, v = JSON.parse(b.dataset.v);
    if (k === 'hostPlays') return setHostPlays(v);
    act(S.host.setSettings({ [k]: v }));
  };
  $('#words').onchange = () => act(saveWords());
}
const saveWords = () => { const w = $('#words'); return w && w._touched !== w.value ? (w._touched = w.value, S.host.setWords(w.value)) : null; };
async function setHostPlays(on) {
  if (on === !!S.name) return;
  if (!on) {
    const name = S.name; S.name = null;
    store.set({ code: S.code, name: null, isHost: true });
    await act(net.leave(S.code, name));
    return act(S.host.setSettings({ hostPlays: false }));
  }
  const r = await ask('어떤 이름으로 참여할까요?', '학생들에게 보이는 이름이에요.', [['yes', '참여하기', 1], ['no', '취소']], '닉네임');
  const n = L.cleanName(r.text);
  if (r.value !== 'yes' || !S) return;
  if (!n) return toast('닉네임을 입력해 주세요.');
  try {
    await net.joinRoom(S.code, n, true);
    await S.host.setSettings({ hostPlays: true });
    enter({ code: S.code, name: n, isHost: true, session: S.session });
  } catch (e) { toast(explain(e)); }
}
const seg = (label, opts, cur) => `<span class="label">${label}</span><div class="seg">${opts.map(([v, t]) => `<button type="button" data-v='${JSON.stringify(v)}' aria-pressed="${v === cur}">${t}</button>`).join('')}</div>`;
function drawLobby() {
  const { players, meta } = S.room, H = S.isHost, n = Object.keys(players).length, st = meta.settings;
  $('#lbTitle').textContent = `친구들을 기다리는 중! ${n}명`;
  const ids = H ? S.host.lobbyOrder() : Object.keys(players).sort((a, b) => players[a].joinedAt - players[b].joinedAt);
  put($('#names'), ids.map(u => `<div class="name ${players[u].connected === false ? 'off' : ''} ${u === net.myUid() ? 'me' : ''}"><span>${esc(players[u].name)}</span>${players[u].connected === false ? '<small>끊김</small>' : ''}${H && u !== net.myUid() ? `<button data-kick="${esc(u)}" aria-label="${esc(players[u].name)} 내보내기">×</button>` : ''}</div>`).join('') || '<p class="empty">QR을 찍거나 참여 코드를 입력하면 여기에 이름이 나타나요.</p>');
  if (!H) { $('#lbMe').textContent = `${S.name}, 준비됐어요!`; return; }
  put($('[data-seg=time]'), seg('한 사람이 그리는 시간', L.TIMES.map(t => [t, t + '초']), st.time));
  put($('[data-seg=rounds]'), seg('한 사람이 그리는 횟수', L.ROUNDS.map(t => [t, t + '번']), st.rounds));
  put($('[data-seg=filter]'), seg('채팅 필터', [[true, '켜기'], [false, '끄기']], st.filter));
  put($('[data-seg=hostPlays]'), seg('선생님', [[false, '진행만'], [true, '참여']], !!S.name));
  const min = Math.round(Math.max(n, 1) * st.time * st.rounds / 6) / 10;
  $('#est').textContent = `${n}명 기준, 그리는 시간만 약 ${min}분`;
  const w = $('#words');
  if (w._touched === undefined && S.host.state) { w.value = S.host.custom.join(', '); w._touched = w.value; }
}

// ── 게임 ──
function buildGame() {
  const H = S.isHost, P = !!S.name;
  app.innerHTML = `<main class="game ${H ? 'host' : ''} ${P ? 'plays' : 'watch'}">
  <header class="top"><span class="brand">캐치마인드!</span><span class="pill" id="turnNo"></span><div class="tops" id="tops"></div><div class="mine" id="mine"></div>${H ? '' : '<button class="btn small" id="leave">나가기</button>'}</header>
  <section class="stage"><div class="info" id="info"></div><div class="play"><div class="fit"><div class="sheet"><canvas id="canvas" aria-label="그림판"></canvas><div class="float" id="float" aria-hidden="true"></div><div class="cover" id="cover" hidden></div></div></div><div class="tank" id="tank" role="timer"><i></i><b></b></div></div></section>
  <aside class="side"><section class="card answer" id="answer" hidden></section>
    <section class="card tools" id="tools" hidden><div class="colors">${COLORS.map(([c, n]) => `<button data-color="${c}" style="background:${c}" aria-label="${n}"></button>`).join('')}</div><div class="widths">${WIDTHS.map(w => `<button data-width="${w}" aria-label="굵기 ${w}"><i style="width:${w + 5}px;height:${w + 5}px"></i></button>`).join('')}</div><div class="acts"><button class="btn small" id="eraser">지우개</button><button class="btn small" id="undo">되돌리기</button><button class="btn small" id="clear">전체 지우기</button></div></section>
    ${H ? '<div class="sidetabs"><button data-side="chat">채팅</button><button data-side="people">학생</button></div>' : ''}
    <section class="card chat" id="chatBox"><h2 id="chatTitle">채팅</h2><div class="log" id="log" aria-live="polite"></div>${P ? `<div class="reacts">${ICONS.map((x, i) => `<button data-react="${i}" aria-label="${x[0]}">${icon(i)}</button>`).join('')}</div><form id="say"><input id="text" maxlength="30" autocomplete="off" enterkeyhint="send" aria-label="정답 입력"><button class="btn main small">보내기</button></form>` : ''}${H ? '<button class="btn small" id="lock"></button>' : ''}</section>
    ${H ? '<section class="card roster" id="roster"><div class="between"><h2 id="rosterTitle"></h2><span class="sub" id="rosterOk"></span></div><div class="log" id="people"></div><button class="btn small" id="late"></button></section>' : ''}
  </aside>
  ${H ? '<footer class="dock"><button class="btn main" id="pause">일시정지</button><button class="btn" id="hint">힌트 열기</button><button class="btn" id="more">+15초</button><button class="btn" id="skip">이 차례 건너뛰기</button><button class="btn" id="show">정답 공개</button><span></span><button class="btn" id="close">방 닫기</button></footer>' : ''}</main>`;
  board = new Board($('#canvas'));
  board.n = null;
  const tools = $('#tools');
  const mark = () => {
    $$('[data-color]', tools).forEach(b => b.setAttribute('aria-pressed', !board.eraser && b.dataset.color === board.color));
    $$('[data-width]', tools).forEach(b => b.setAttribute('aria-pressed', +b.dataset.width === board.width));
    $('#eraser').setAttribute('aria-pressed', board.eraser);
  };
  tools.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.color) { board.color = b.dataset.color; board.eraser = false; }
    if (b.dataset.width) board.width = +b.dataset.width;
    if (b.id === 'eraser') board.eraser = !board.eraser;
    if (b.id === 'undo') board.undo();
    if (b.id === 'clear') board.clear();
    mark();
  };
  mark();
  $('#cover').onclick = e => { const b = e.target.closest('[data-pick]'); if (b) act(net.set(S.code, 'pick', { n: S.room.turn.n, i: +b.dataset.pick })); };
  $('.side').addEventListener('click', e => {
    const r = e.target.closest('[data-react]'), k = e.target.closest('[data-kick]'), s = e.target.closest('[data-side]');
    if (r) react(+r.dataset.react);
    if (k) kick(k.dataset.kick);
    if (s) { S.tab = s.dataset.side; drawGame(); }
    if (e.target.closest('#next')) act(S.host.next());
  });
  if (P) $('#say').onsubmit = e => {
    e.preventDefault();
    const i = $('#text'), text = i.value.trim();
    if (!text) return;
    i.value = '';
    if (S.room.meta.settings.filter && L.hasBadWord(text)) toast('고운 말로 이야기해 주세요.');
    act(net.push(S.code, 'guesses', { uid: net.myUid(), text, at: net.stamp() }));
  };
  if (H) {
    const h = () => S.host;
    $('#pause').onclick = () => act(h().pause());
    $('#hint').onclick = () => act(h().nextHint());
    $('#more').onclick = () => act(h().addTime());
    $('#show').onclick = () => act(h().showAnswer());
    $('#skip').onclick = () => act(h().skip());
    $('#close').onclick = closeRoom;
    $('#lock').onclick = () => act(h().setSettings({ chatLock: !S.room.meta.settings.chatLock }));
    $('#late').onclick = () => act(h().setOpen(!S.room.meta.open));
  } else $('#leave').onclick = leaveRoom;
  S.secretOff = null; S.choices = null; S.word = null;
}
function drawGame() {
  const { turn: t, players, scores, meta } = S.room, me = net.myUid(), H = S.isHost, P = !!S.name;
  const root = $('.game'), drawer = t.drawerUid === me && P, reveal = t.phase === 'reveal', done = !!t.correct?.[me];
  root.dataset.phase = t.phase; root.classList.toggle('drawer', drawer && !reveal);
  // 그림판
  board.setActive(drawer && t.phase === 'drawing' && !t.paused);
  if (board.n !== t.n) { board.n = t.n; board.eraser = false; board.follow(S.code, t.n); $('#eraser').setAttribute('aria-pressed', false); }
  if (!S.reactOff) { const from = new Set(); let first = true; S.reactOff = net.watchLast(S.code, 'reactions/t' + t.n, 12, v => { for (const [k, r] of Object.entries(v || {})) if (!from.has(k)) { from.add(k); if (!first) floatIcon(r); } first = false; }); }
  // 단어는 출제자와 진행만 하는 선생님만 받는다
  const see = drawer || (H && !P);
  const key = see ? t.n + t.phase : null;
  if (S.secretKey !== key) {
    S.secretKey = key; S.secretOff?.(); S.secretOff = null; S.choices = S.word = null;
    if (see) { const s = S; s.secretOff = net.watch(s.code, 'secret', v => { if (S !== s) return; s.choices = v?.choices; s.word = v?.word; if (screen === 'game') drawStage(); }); s.offs.push(() => s.secretOff?.()); }
  }
  const rank = L.ranking(players, scores);
  $('#turnNo').textContent = `${t.total}번 중 ${t.n}번째`;
  put($('#tops'), rank.slice(0, 3).map(p => `<div><span>${p.rank}위 ${esc(p.name)}</span><span>${p.score}</span></div>`).join(''));
  const my = rank.find(p => p.uid === me);
  put($('#mine'), my ? `<span>${esc(my.name)}</span><span>${my.rank}위 · ${my.score}점</span>` : '');
  drawStage();
  $('#tools').hidden = !drawer || reveal;
  const ans = $('#answer'); ans.hidden = !reveal;
  if (reveal) put(ans, `<p>${esc(t.reason || '')}</p><p class="is">정답은</p><h1 class="${[...(t.word || '')].length > 4 ? 'long' : ''}">${esc(t.word)}</h1><p class="sub">${esc(t.drawerName)}의 그림</p><h2>이번 차례 점수</h2><div class="gains">${(t.results || []).map(r => `<div><span>${esc(r.name)}</span><b>+${r.pts}</b></div>`).join('') || '<p>아쉽지만 맞힌 친구가 없어요.</p>'}${t.results?.length ? `<div><span>${esc(t.drawerName)} (그린 사람)</span><b>+${t.results.length * L.DRAWER_SCORE}</b></div>` : ''}</div>${H ? `<button class="btn main big" id="next">${t.nextName ? '다음 차례로' : '결과 보기'}</button>` : ''}<p class="sub center">${t.nextName ? `다음은 ${esc(t.nextName)} 차례예요.` : '모든 차례가 끝났어요.'}${H ? '' : ' 선생님이 넘길 때까지 그림을 감상해요.'}</p>`);
  if (P) {
    const i = $('#text'), off = !reveal && (drawer || done || t.paused || t.phase === 'choosing');
    i.disabled = off; $('#say button').disabled = off;
    i.placeholder = reveal ? '한마디 남기기' : drawer ? '그리는 동안은 쓸 수 없어요' : done ? '정답을 맞혔어요!' : t.paused ? '잠깐 멈춤' : t.phase === 'choosing' ? '곧 시작해요' : meta.settings.chatLock ? '정답만 보낼 수 있어요' : '정답을 입력하세요';
    if (!off && S.focusN !== t.n && t.phase === 'drawing' && matchMedia('(hover: hover)').matches && !dialog.open) { S.focusN = t.n; i.focus(); }
  }
  $('#chatTitle').textContent = drawer ? '친구들의 답' : '채팅';
  if (H) drawHost(t, players, meta);
  drawTime(); drawChat();
}
function drawStage() {
  const t = S.room.turn;
  if (!t || screen !== 'game') return;
  const me = net.myUid(), drawer = t.drawerUid === me && !!S.name, reveal = t.phase === 'reveal';
  const slot = [...(t.slots || '')].map(c => (c === ' ' ? '<i></i>' : `<span>${c === '_' ? '' : esc(c)}</span>`)).join('');
  const cat = t.category ? `<span class="pill">분류: ${esc(t.category)}</span>` : '';
  put($('#info'), reveal ? `<b class="who">${esc(t.drawerName)}의 그림</b>`
    : drawer ? `<span>내가 그릴 단어</span><b class="word">${esc(S.word || '')}</b><span class="pill right">글자와 숫자는 쓰지 않기</span>`
      : S.isHost && !S.name ? `<b class="word">${esc(S.word || '')}</b>${S.word ? '<span class="pill">선생님에게만 보여요</span>' : ''}<span class="right">그리는 사람: ${esc(t.drawerName)}</span>`
        : `<div class="slots ${(t.slots || '').length > 5 ? 'many' : ''}" aria-label="힌트">${slot}</div>${cat}<span class="right">${esc(t.drawerName)} ${t.phase === 'drawing' ? '그리는 중' : '차례'}</span>`);
  const c = $('#cover');
  const html = t.paused ? '<h2>잠깐 멈춤</h2><p>선생님이 다시 시작하면 이어서 해요</p>'
    : t.phase === 'choosing' ? (drawer ? `<h2>무엇을 그릴까요?</h2><div class="picks">${(S.choices || []).map((w, i) => `<button class="btn" data-pick="${i}">${esc(w)}</button>`).join('')}</div>` : `<h2>${esc(t.drawerName)} 차례</h2><p>무엇을 그릴지 고르고 있어요</p>`) : '';
  c.hidden = !html; put(c, html);
}
function drawHost(t, players, meta) {
  const reveal = t.phase === 'reveal', ok = t.correct || {};
  $('#pause').textContent = t.paused ? '다시 시작' : '일시정지';
  $('#pause').disabled = $('#skip').disabled = reveal;
  $('#hint').disabled = t.phase !== 'drawing' || t.hint >= 2 || !!t.paused;
  $('#more').disabled = $('#show').disabled = t.phase !== 'drawing';
  $('#lock').textContent = meta.settings.chatLock ? '채팅 열기' : '채팅 잠그기';
  $('#late').textContent = meta.open ? '늦은 입장 닫기' : `늦은 입장 열기 (코드 ${S.code})`;
  $('.side').dataset.tab = S.tab;
  $$('[data-side]').forEach(b => b.setAttribute('aria-pressed', b.dataset.side === S.tab));
  const ids = Object.keys(players), w = u => (u === t.drawerUid ? 0 : players[u].connected === false ? 1 : ok[u] ? 2 : 3);
  ids.sort((a, b) => w(a) - w(b) || players[a].name.localeCompare(players[b].name, 'ko'));
  $('#rosterTitle').textContent = `학생 ${ids.length}명`;
  $('#rosterOk').textContent = `정답 ${Object.keys(ok).length}명`;
  put($('#people'), ids.map(u => { const p = players[u]; const s = p.connected === false ? `<small class="bad" data-left="${p.leftAt || 0}">연결 끊김</small>` : u === t.drawerUid ? '<small>그리는 사람</small>' : ok[u] ? '<small class="ok">정답</small>' : ''; return `<div class="person"><b>${esc(p.name)}</b>${s}${u === net.myUid() ? '' : `<button data-kick="${esc(u)}" aria-label="${esc(p.name)} 내보내기">×</button>`}</div>`; }).join(''));
}
function drawTime() {
  if (screen !== 'game' || !S?.room.turn) return;
  const t = S.room.turn, tank = $('#tank');
  const ms = t.phase === 'reveal' ? 0 : Math.max(0, t.paused ? t.left : t.endsAt - net.now()), sec = Math.ceil(ms / 1000);
  tank.classList.toggle('low', t.phase === 'drawing' && sec <= 10);
  tank.firstElementChild.style.setProperty('--p', Math.min(100, ms / t.len * 100).toFixed(1) + '%');
  const b = tank.lastElementChild; if (b.textContent !== String(sec)) b.textContent = sec;
  for (const s of $$('[data-left]')) { const l = Math.ceil((L.EVICT_MS - (net.now() - s.dataset.left)) / 1000); s.textContent = +s.dataset.left && l > 0 ? `연결 끊김 ${l}초` : '연결 끊김'; }
}
function drawChat() {
  const log = $('#log');
  if (!log || !S) return;
  const me = net.myUid();
  const list = [...S.chat, ...S.notes].sort((a, b) => a.at - b.at).slice(-70);
  log.onscroll ||= () => { log._up = log.scrollHeight - log.scrollTop - log.clientHeight > 60; };
  const html = list.map(c => (c.type === 'chat' ? `<p><b>${esc(c.name)}</b>${esc(c.text)}</p>`
    : c.type === 'correct' ? `<p class="correct">${esc(c.name)} 정답! +${c.pts}</p>`
      : c.type === 'close' ? (c.uid === me ? '<p class="sys">거의 맞았어요!</p>' : '')
        : c.type === 'note' ? `<p class="note"><b>${esc(c.name)}</b> 님의 말을 필터가 가렸어요</p>`
          : `<p class="sys">${esc(c.text)}</p>`)).join('');
  const up = log._up;
  put(log, html);
  if (!up) log.scrollTop = log.scrollHeight;
}
function react(k) {
  const n = Date.now();
  if (n - (S.lastReact || 0) < 700) return;
  S.lastReact = n;
  net.push(S.code, 'reactions/t' + S.room.turn.n, { uid: net.myUid(), k }).catch(() => {});
}
function floatIcon(r) {
  const f = $('#float');
  if (!f || !ICONS[r.k]) return;
  const d = document.createElement('div');
  d.style.left = 8 + Math.random() * 80 + '%';
  d.innerHTML = `${icon(r.k)}<small>${esc(S.room.players[r.uid]?.name || '')}</small>`;
  f.append(d); setTimeout(() => d.remove(), 2400);
}

// ── 결과 ──
function buildResult() {
  app.innerHTML = `<main class="result">${SPLAT}<section class="left"><h1 id="winner"></h1><div class="ranks" id="ranks"></div><div class="row">${S.isHost ? '<button class="btn main" id="again">한 판 더</button>' : ''}<button class="btn" id="gallery">그림 모아 보기</button>${S.isHost ? '<button class="btn" id="close">방 닫기</button>' : '<button class="btn" id="leave">나가기</button>'}</div></section><section class="right"><div class="podium" id="podium"></div><div class="card awards" id="awards"></div></section></main>`;
  $('#gallery').onclick = () => act(showGallery());
  if (S.isHost) { $('#again').onclick = () => act(S.host.again()); $('#close').onclick = closeRoom; } else $('#leave').onclick = leaveRoom;
  act(loadAwards());
}
function drawResult() {
  const rank = L.ranking(S.room.players, S.room.scores);
  const firsts = rank.filter(p => p.rank === 1);
  put($('#winner'), firsts.length > 1 ? '공동<br>1등!' : `${esc(firsts[0]?.name || '')}<br>1등!`);
  put($('#ranks'), rank.slice(3).map(p => `<div><b>${p.rank}</b><span>${esc(p.name)}</span><span>${p.score}점</span></div>`).join(''));
  put($('#podium'), [1, 0, 2].map(i => rank[i] ? `<div class="p${Math.min(3, rank[i].rank)}"><b>${esc(rank[i].name)}</b><div><strong>${rank[i].rank}</strong><span>${rank[i].score}점</span></div></div>` : '<div></div>').join(''));
}
async function loadAwards() {
  const s = S, [hist, re] = await Promise.all([net.get(s.code, 'history'), net.get(s.code, 'reactions')]);
  if (S !== s || screen !== 'result') return;
  const h = Object.values(hist || {}), rows = [];
  const best = (list, f) => list.reduce((a, b) => (!a || f(b) > f(a) ? b : a), null);
  const fast = best(h.filter(x => x.fast), x => -x.fast.sec), known = best(h.filter(x => x.ok), x => x.ok), n = x => Object.keys(re?.['t' + x.n] || {}).length, loved = best(h.filter(n), n);
  if (fast) rows.push(['가장 빨리 맞힌 친구', `${fast.fast.name}, ${fast.fast.sec}초 만에 정답`]);
  if (known) rows.push(['가장 많이 알아본 그림', `${known.name}의 ${known.word}, ${known.ok}명 정답`]);
  if (loved) rows.push(['반응을 많이 받은 그림', `${loved.name}의 ${loved.word}, ${n(loved)}개`]);
  $('#awards').innerHTML = `<h2>오늘의 친구들</h2>${rows.length ? `<dl>${rows.map(r => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl>` : '<p>다음 판에서는 꼭 맞혀 봐요!</p>'}`;
}
async function showGallery() {
  const s = S, [hist, pics] = await Promise.all([net.get(s.code, 'history'), net.get(s.code, 'drawings')]);
  if (S !== s) return;
  const h = Object.values(hist || {}).sort((a, b) => a.n - b.n);
  dialog.innerHTML = `<form method="dialog" class="gallery"><div class="between"><h2>그림 모아 보기</h2><button class="btn small">닫기</button></div><div class="pics">${h.map(x => `<figure><canvas data-n="${x.n}"></canvas><figcaption><b>${esc(x.word)}</b> ${esc(x.name)}<button type="button" class="btn small" data-save="${x.n}">저장</button></figcaption></figure>`).join('') || '<p>아직 그림이 없어요.</p>'}</div></form>`;
  $$('canvas', dialog).forEach(c => paint(c, pics?.['t' + c.dataset.n]));
  $('.pics', dialog).onclick = e => {
    const n = e.target.dataset?.save;
    if (!n) return;
    const x = h.find(y => y.n === +n), a = document.createElement('a');
    a.download = `${x.word}_${x.name}.png`; a.href = $(`canvas[data-n="${n}"]`, dialog).toDataURL('image/png'); a.click();
  };
  dialog.showModal();
}

// ── 시작: 참여 중이던 방이 있으면 이어서 ──
(async () => {
  const s = store.get();
  if (s && (!home.code || home.code === s.code)) {
    try {
      await net.init();
      const meta = await net.get(s.code, 'meta');
      if (meta && s.isHost && meta.hostUid === net.myUid()) {
        const session = newSession();
        await net.set(s.code, 'meta/session', session);
        return enter({ ...s, session });
      }
      if (meta && !s.isHost) { await net.joinRoom(s.code, s.name); return enter(s); }
      store.set(null);
    } catch (e) { home.code = s.code; home.name = s.name || ''; return showHome(explain(e)); }
  }
  showHome();
  net.init().catch(() => {});
})();
