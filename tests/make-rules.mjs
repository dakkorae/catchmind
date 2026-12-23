// 통합 규칙 만들기: node tests/make-rules.mjs <mahe의 database.rules.json>
// 다른 게임의 규칙은 그대로 두고 catchmind 부분만 바꿔 database.rules.json에 씁니다.
import fs from 'node:fs';
const base = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
base.rules.catchmind = JSON.parse(fs.readFileSync(new URL('../catchmind.rules.json', import.meta.url), 'utf8'));
fs.writeFileSync(new URL('../database.rules.json', import.meta.url), JSON.stringify(base, null, 2) + '\n');
