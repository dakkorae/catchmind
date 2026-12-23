// Firebase 연결: 익명 로그인, 방 만들기·입장, 접속 상태
import { firebaseConfig } from './firebase-config.js';
import { DEFAULT_SETTINGS, MAX_PLAYERS } from './logic.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const ROOM_TTL = 24 * 60 * 60 * 1000;
const emulator = new URLSearchParams(location.search).get('emu') === '1' && ['localhost', '127.0.0.1'].includes(location.hostname);

let fb, db, uid = null, offset = 0, ready = null;
export const myUid = () => uid;
export const now = () => Date.now() + offset;
export const stamp = () => fb.serverTimestamp();

export function init() {
  ready ||= start().catch(e => { ready = null; throw e; });
  return ready;
}
async function start() {
  const mods = await Promise.all(['app', 'auth', 'database'].map(m => import(`${SDK}firebase-${m}.js`)));
  fb = Object.assign({}, ...mods);
  const app = fb.getApps()[0] || fb.initializeApp(emulator
    ? { apiKey: 'demo-key', projectId: 'demo-mahe', databaseURL: 'http://127.0.0.1:9000?ns=demo-mahe-default-rtdb' } : firebaseConfig);
  const auth = fb.getAuth(app);
  db = fb.getDatabase(app);
  if (emulator && !uid) {
    fb.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    fb.connectDatabaseEmulator(db, '127.0.0.1', 9000);
  }
  await auth.authStateReady();
  uid = auth.currentUser ? auth.currentUser.uid : (await fb.signInAnonymously(auth)).user.uid;
  fb.onValue(fb.ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
}

const ref = (code, path = '') => fb.ref(db, `catchmind/rooms/${code}${path ? '/' + path : ''}`);
export const get = async (code, path) => (await fb.get(ref(code, path))).val();
export const set = (code, path, v) => fb.set(ref(code, path), v);
export const update = (code, values) => fb.update(ref(code), values);
export const remove = (code, path) => fb.remove(ref(code, path));
export const newKey = (code, path) => fb.push(ref(code, path)).key;
export const push = (code, path, v) => fb.set(fb.push(ref(code, path)), v);
export const watch = (code, path, cb, onDenied) => fb.onValue(ref(code, path), s => cb(s.val()), onDenied || (() => {}));
export const watchLast = (code, path, n, cb, onDenied) => fb.onValue(fb.query(ref(code, path), fb.limitToLast(n)), s => cb(s.val()), onDenied || (() => {}));
export const watchAdded = (code, path, cb) => fb.onChildAdded(ref(code, path), s => cb(s.key, s.val()), () => {});
export function watchChildren(code, path, { added, changed, removed }) {
  const r = ref(code, path), no = () => {};
  const offs = [fb.onChildAdded(r, s => added(s.key, s.val()), no), fb.onChildChanged(r, s => changed(s.key, s.val()), no), fb.onChildRemoved(r, s => removed(s.key), no)];
  return () => offs.forEach(f => f());
}
export const watchConnection = cb => fb.onValue(fb.ref(db, '.info/connected'), s => cb(s.val() === true));

export class RoomError extends Error {}

export async function createRoom(settings, session) {
  await init();
  for (let i = 0; i < 25; i++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    const meta = await get(code, 'meta');
    if (meta) {
      if ((meta.createdAt || 0) > now() - ROOM_TTL) continue;
      try { await remove(code); } catch { continue; }
    }
    try {
      await set(code, 'meta', { hostUid: uid, status: 'lobby', open: true, createdAt: now(), online: true, session, settings: { ...DEFAULT_SETTINGS, ...settings } });
      return code;
    } catch { /* 다른 선생님이 같은 코드를 먼저 잡음 */ }
  }
  throw new RoomError('참여 코드를 만들지 못했어요. 다시 눌러 주세요.');
}

export async function nameTaken(code, name) {
  await init();
  const owner = await get(code, 'names/' + name.toLowerCase());
  return !!owner && owner !== uid;
}

export async function joinRoom(code, name, asHost = false) {
  await init();
  if (!/^\d{4}$/.test(code)) throw new RoomError('참여 코드는 숫자 4자리예요.');
  const meta = await get(code, 'meta');
  if (!meta || meta.createdAt < now() - ROOM_TTL) throw new RoomError('이 코드의 방이 없어요. 코드를 다시 확인해 주세요.');
  if (await get(code, 'banned/' + uid)) throw new RoomError('선생님이 내보낸 방에는 다시 들어갈 수 없어요.');
  const host = meta.hostUid === uid;
  if (host && !asHost) throw new RoomError('이 브라우저는 지금 이 방의 선생님이에요. 학생으로 시험하려면 다른 기기나 시크릿 창을 써 주세요.');
  const member = await get(code, 'members/' + uid);
  if (!meta.open && !member && !host) throw new RoomError('게임이 이미 시작됐어요. 선생님께 늦은 입장을 열어 달라고 말해 주세요.');
  if (await nameTaken(code, name)) throw new RoomError('이미 쓰고 있는 닉네임이에요.');
  let old = null;
  try { old = await get(code, 'players/' + uid); } catch { /* 아직 참가 전이면 읽을 수 없음 */ }
  const v = {
    ['players/' + uid]: { name, joinedAt: old?.joinedAt || now(), connected: true },
    ['names/' + name.toLowerCase()]: uid,
    ['members/' + uid]: true,
  };
  if (old && old.name.toLowerCase() !== name.toLowerCase()) v['names/' + old.name.toLowerCase()] = null;
  try { await update(code, v); } catch {
    throw new RoomError(await nameTaken(code, name) ? '방금 다른 친구가 같은 닉네임을 썼어요.' : '들어가지 못했어요. 다시 시도해 주세요.');
  }
  const count = Object.keys(await get(code, 'players') || {}).length;
  if (count > MAX_PLAYERS && !host) { await leave(code, name); throw new RoomError(`방이 가득 찼어요. (최대 ${MAX_PLAYERS}명)`); }
}

export const leave = (code, name) => update(code, { ['players/' + uid]: null, ['names/' + name.toLowerCase()]: null, ['members/' + uid]: null });

// 접속이 끊기면 서버가 대신 표시한다
export function presence(code, isHost, isPlayer) {
  const jobs = [];
  const off = watchConnection(async on => {
    if (!on) return;
    try {
      if (isHost()) {
        await fb.onDisconnect(ref(code, 'meta/online')).set(false);
        await set(code, 'meta/online', true);
      }
      if (isPlayer()) {
        await fb.onDisconnect(ref(code, 'players/' + uid)).update({ connected: false, leftAt: stamp() });
        await update(code, { [`players/${uid}/connected`]: true, [`players/${uid}/leftAt`]: null });
      }
    } catch { /* 방이 닫힘 */ }
  });
  jobs.push(off);
  return () => jobs.forEach(f => f());
}
export async function cancelPresence(code) {
  try { await fb.onDisconnect(ref(code, 'meta/online')).cancel(); await fb.onDisconnect(ref(code, 'players/' + uid)).cancel(); } catch { /* 무시 */ }
}

export function joinLink(code) {
  const u = new URL(location.href);
  u.search = ''; u.hash = '';
  u.searchParams.set('room', code);
  if (emulator) u.searchParams.set('emu', '1');
  return u.toString();
}
