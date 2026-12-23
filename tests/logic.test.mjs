import assert from 'node:assert/strict';
import test from 'node:test';
import * as L from '../js/logic.js';
import { WORDS } from '../js/words.js';
test('초성과 힌트', () => {
  assert.equal(L.chosung('눈사람'), 'ㄴㅅㄹ');
  assert.equal(L.slots('눈 사람', 0), '_ __');
  assert.equal(L.slots('눈사람', 1), 'ㄴㅅㄹ');
  assert.equal(L.slots('눈사람', 2), '눈ㅅㄹ');
});
test('정답과 거의 정답', () => {
  assert.ok(L.isCorrect(' 눈 사람 ', '눈사람'));
  assert.ok(L.isCorrect('눈사람'.normalize('NFD'), '눈사람'));
  assert.ok(!L.isCorrect('눈사랑', '눈사람'));
  assert.ok(L.isClose('눈사랑', '눈사람'));
  assert.ok(!L.isClose('사가', '사과'));
});
test('점수는 50~500점', () => {
  assert.equal(L.guessScore(60000, 60000), 500);
  assert.equal(L.guessScore(-5, 60000), 50);
  assert.equal(L.guessScore(30000, 60000), 275);
});
test('채팅 필터', () => {
  assert.ok(L.hasBadWord('시 1발'));
  assert.ok(!L.hasBadWord('눈사람인가?'));
  for (const w of Object.values(WORDS).flat()) assert.ok(!L.hasBadWord(w), w);
});
test('닉네임과 우리 반 단어', () => {
  assert.equal(L.cleanName(' 하 늘.#$/[]<b>'), '하늘b');
  assert.deepEqual(L.parseWords('김장, 썰매,,김장\n 눈  싸움 '), ['김장', '썰매', '눈 싸움']);
});
test('단어는 겹치지 않는 3개, 우리 반 단어 포함', () => {
  for (let i = 0; i < 200; i++) {
    const c = L.pickChoices(['김장'], ['김장', '고드름']);
    assert.equal(new Set(c).size, 3); assert.ok(c.includes('고드름')); assert.ok(!c.includes('김장'));
  }
  const all = Object.values(WORDS).flat();
  assert.equal(new Set(all).size, all.length, '기본 단어 중복');
  assert.equal(new Set(L.pickChoices(all, [])).size, 3);
});
test('동점 순위와 다음 차례', () => {
  const p = { a: { name: 'a', joinedAt: 1 }, b: { name: 'b', joinedAt: 2, connected: false }, c: { name: 'c', joinedAt: 3 } };
  assert.deepEqual(L.ranking(p, { a: 10, b: 10, c: 5 }).map(x => x.rank), [1, 1, 3]);
  const q = L.buildQueue(['a', 'b', 'c'], 2);
  assert.equal(q.length, 6);
  assert.equal(L.nextPos(q, 1, p), 2); assert.equal(L.nextPos(q, 6, p), -1);
});
