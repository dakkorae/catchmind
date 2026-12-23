// 게임 규칙 (순수 함수: Firebase와 화면을 모름)
import { WORDS, BAD_WORDS } from './words.js';

export const TIMES = [30, 45, 60, 90];
export const ROUNDS = [1, 2, 3];
export const MAX_PLAYERS = 30;
export const CHOOSE_MS = 15000;
export const EVICT_MS = 30000;
export const DEFAULT_SETTINGS = { time: 60, rounds: 1, filter: true, hostPlays: false };

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export const chosung = s => [...s].map(c => {
  const i = c.charCodeAt(0) - 44032;
  return i < 0 || i > 11171 ? c : CHO[Math.floor(i / 588)];
}).join('');

export const compact = s => String(s).normalize('NFC').toLowerCase().replace(/\s/g, '');
export const isCorrect = (guess, word) => compact(guess) === compact(word);

// 세 글자 이상에서 한 글자만 다르면 "거의 맞았어요"
export function isClose(guess, word) {
  const a = [...compact(guess)], b = [...compact(word)];
  return b.length >= 3 && a.length === b.length && a.filter((c, i) => c !== b[i]).length === 1;
}

export const containsWord = (text, word) => [...compact(word)].length >= 2 && compact(text).includes(compact(word));

// 빈칸 표시: 힌트 0 = 빈칸, 1 = 초성, 2 = 첫 글자 + 초성
export function slots(word, hint) {
  const w = [...word], c = [...chosung(word)];
  return w.map((ch, i) => (ch === ' ' ? ' ' : hint >= 2 && i === 0 ? ch : hint >= 1 ? c[i] : '_')).join('');
}

export function guessScore(leftMs, totalMs) {
  const p = Math.max(0, Math.min(1, leftMs / totalMs));
  return Math.round(50 + 450 * p);
}
export const DRAWER_SCORE = 50;

export function hasBadWord(text) {
  const t = String(text).toLowerCase().replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-z]/g, '');
  return BAD_WORDS.some(b => t.includes(b));
}

// 닉네임: 한글, 영문, 숫자, 밑줄 8자까지
export const cleanName = s => String(s || '').normalize('NFC').replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9_]/g, '').slice(0, 8);

export function parseWords(text) {
  const seen = new Set();
  return String(text || '').normalize('NFC').split(/[,\n]/).map(w => w.trim().replace(/\s+/g, ' ')).filter(w => {
    if (!w || [...w].length > 12 || seen.has(w)) return false;
    seen.add(w); return true;
  }).slice(0, 200);
}

export function shuffle(list, rnd = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// 단어 3개: 우리 반 단어가 남아 있으면 하나는 꼭 넣는다
export function pickChoices(used, custom, rnd = Math.random) {
  const u = new Set(used);
  const all = Object.values(WORDS).flat();
  let mine = shuffle(custom.filter(w => !u.has(w)), rnd);
  let base = shuffle(all.filter(w => !u.has(w) && !custom.includes(w)), rnd);
  if (mine.length + base.length < 3) { mine = shuffle(custom, rnd); base = shuffle(all, rnd); }
  const first = mine.splice(0, 1);
  return shuffle([...first, ...shuffle([...mine, ...base], rnd).slice(0, 3 - first.length)], rnd);
}
export function categoryOf(word, custom = []) {
  if (custom.includes(word)) return '우리 반 단어';
  return Object.keys(WORDS).find(k => WORDS[k].includes(word)) || '기타';
}

// 순위: 점수가 같으면 같은 등수
export function ranking(players, scores) {
  const list = Object.entries(players || {}).map(([uid, p]) => ({ uid, name: p.name, score: (scores || {})[uid] || 0, joinedAt: p.joinedAt || 0 }))
    .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  let rank = 0, prev = null;
  list.forEach((p, i) => { if (p.score !== prev) { rank = i + 1; prev = p.score; } p.rank = rank; });
  return list;
}

export function buildQueue(uids, rounds) {
  return Array.from({ length: rounds }, () => uids).flat();
}
// pos부터 접속 중인 다음 출제자의 자리. 없으면 -1
export function nextPos(queue, pos, players) {
  for (let i = pos; i < queue.length; i++) if (players[queue[i]] && players[queue[i]].connected !== false) return i;
  return -1;
}
