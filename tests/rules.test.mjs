// 보안 규칙 테스트. 에뮬레이터를 켠 뒤 실행: node --test tests/rules.test.mjs
//   firebase emulators:start --only auth,database --project demo-mahe
import assert from 'node:assert/strict';
import test from 'node:test';
const DB = 'http://127.0.0.1:9000', NS = 'ns=demo-mahe-default-rtdb', now = { '.sv': 'timestamp' };
async function user() {
  const r = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"returnSecureToken":true}' })).json();
  const call = method => async (path, body) => { const x = await fetch(`${DB}/catchmind/rooms/${path}.json?${NS}&auth=${r.idToken}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }); return x.ok; };
  return { uid: r.localId, get: call('GET'), put: call('PUT'), patch: call('PATCH'), del: call('DELETE') };
}
const join = (r, u, name) => u.patch(r, { ['players/' + u.uid]: { name, joinedAt: 1, connected: true }, ['names/' + name]: u.uid, ['members/' + u.uid]: true });
async function room() {
  const [host, a, b, out] = await Promise.all([user(), user(), user(), user()]);
  const r = String(1000 + Math.floor(Math.random() * 9000));
  await fetch(`${DB}/catchmind/rooms/${r}.json?${NS}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
  assert.ok(await host.put(r + '/meta', { hostUid: host.uid, status: 'lobby', open: true, createdAt: Date.now() }));
  assert.ok(await join(r, a, '하늘')); assert.ok(await join(r, b, '바다'));
  return { r, host, a, b, out };
}
const no = async p => assert.equal(await p, false), ok = async p => assert.equal(await p, true);

test('방과 닉네임', async () => {
  const { r, host, a, b, out } = await room();
  await no(out.put(r + '/meta', { hostUid: out.uid, status: 'lobby', createdAt: 1 }));
  await no(out.put('12345/meta', { hostUid: out.uid, status: 'lobby', createdAt: 1 }));
  await no(a.put(r + '/meta/open', false));
  await no(join(r, out, '하늘'));
  await no(out.put(`${r}/names/하늘`, null)); await no(b.put(`${r}/names/하늘`, null));
  await no(a.patch(`${r}/players/${a.uid}`, { name: '바다' }));
  await no(a.put(`${r}/players/${b.uid}`, null));
  await no(out.get(r + '/players')); await ok(a.get(r + '/players'));
  await ok(host.put(r + '/meta/open', false));
  await no(join(r, out, '늦은이'));
  await ok(host.patch(r, { ['players/' + a.uid]: null, ['names/하늘']: null }));
  await ok(join(r, a, '하늘')); // 끊겼다가 돌아온 학생
  await ok(host.patch(r, { ['players/' + a.uid]: null, ['names/하늘']: null, ['members/' + a.uid]: null, ['banned/' + a.uid]: true }));
  await ok(host.put(r + '/meta/open', true));
  await no(join(r, a, '하늘')); // 강퇴된 학생
  await no(a.put(`${r}/banned/${a.uid}`, null));
  await no(b.del(r)); await ok(host.del(r));
});
test('정답 비밀, 점수, 채점', async () => {
  const { r, host, a, b, out } = await room();
  await ok(host.patch(r, { turn: { n: 1, drawerUid: a.uid, phase: 'choosing' }, secret: { choices: ['사과', '배', '귤'] } }));
  await ok(a.get(r + '/secret')); await no(b.get(r + '/secret')); await no(out.get(r + '/secret'));
  await no(b.get(r)); await no(b.get(r + '/host')); await no(b.get(r + '/guesses'));
  await no(b.put(r + '/pick', { n: 1, i: 0 })); await ok(a.put(r + '/pick', { n: 1, i: 0 })); await no(a.put(r + '/pick', { n: 2, i: 0 }));
  await no(a.put(`${r}/drawings/t1/x`, { c: '#232326', w: 5, s: ['1 1'] }));
  await ok(host.patch(r, { 'turn/phase': 'drawing', secret: { word: '사과' } }));
  await no(b.put(`${r}/scores/${b.uid}`, 9999)); await no(b.put(r + '/turn/phase', 'reveal')); await no(b.put(r + '/chat/x', { text: '가짜' }));
  await ok(b.put(r + '/guesses/g1', { uid: b.uid, text: '사과', at: now }));
  await no(b.put(r + '/guesses/g1', { uid: b.uid, text: '배', at: now }));
  await no(b.put(r + '/guesses/g2', { uid: a.uid, text: '사과', at: now }));
  await no(b.put(r + '/guesses/g3', { uid: b.uid, text: '사과', at: 1 }));
  await no(b.put(r + '/guesses/g4', { uid: b.uid, text: '가'.repeat(31), at: now }));
  await no(out.put(r + '/guesses/g5', { uid: out.uid, text: '사과', at: now }));
  await no(b.put(`${r}/drawings/t1/y`, { c: '#232326', w: 5, s: ['1 1'] }));
  await ok(a.put(`${r}/drawings/t1/x`, { c: '#232326', w: 5, s: ['1 1'] })); await ok(a.put(`${r}/drawings/t1/x/s/1`, '2 2'));
  await no(a.put(`${r}/drawings/t2/x`, { c: '#232326', w: 5, s: ['1 1'] }));
  await no(a.put(`${r}/drawings/t1/z`, { c: 'red', w: 5, s: ['1 1'] }));
  await ok(b.put(r + '/reactions/t1/q', { uid: b.uid, k: 1 })); await no(b.put(r + '/reactions/t1/w', { uid: b.uid, k: 9 }));
  await ok(host.put(r + '/turn/paused', true));
  await no(a.put(`${r}/drawings/t1/x/s/2`, '3 3')); await no(b.put(r + '/guesses/g6', { uid: b.uid, text: '사과', at: now }));
  await ok(a.del(`${r}/drawings/t1`).then(x => !x));
});
