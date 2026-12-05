// 이전 디자인 재사용 검사: android-exam-study 와 cbt-builder 화면의 클래스 셀렉터가 이 앱 CSS 에 없어야 한다.
// 원본 파일은 이 PC 에만 있으므로, `node tools/check-no-reuse.mjs --refresh` 로 목록을 tools/forbidden-classes.json 에 저장해 두고
// CI 를 포함한 평소 검사는 그 목록을 쓴다.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LIST = join(ROOT, 'tools', 'forbidden-classes.json');
const SOURCES = [
  join(ROOT, '..', '모바일 프로그래밍', 'android-exam-study', 'css', 'style.css'),
  join(homedir(), '.claude', 'skills', 'cbt-builder', 'assets', 'app.html'),
];
const classesIn = (text) => new Set([...text.matchAll(/\.(-?[_a-zA-Z][\w-]*)(?=[\s{:,.>+~[)#])/g)].map((m) => m[1]));

if (process.argv.includes('--refresh')) {
  const all = new Set();
  for (const f of SOURCES) {
    if (!existsSync(f)) throw new Error(`원본 없음: ${f}`);
    let text = readFileSync(f, 'utf8');
    if (f.endsWith('.html')) text = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
    classesIn(text).forEach((c) => all.add(c));
  }
  writeFileSync(LIST, JSON.stringify([...all].sort(), null, 0));
  console.log(`forbidden-classes.json: ${all.size}개 저장`);
}

const forbidden = new Set(JSON.parse(readFileSync(LIST, 'utf8')));
const mine = classesIn(readFileSync(join(ROOT, 'src', 'css', 'app.css'), 'utf8'));
const overlap = [...mine].filter((c) => forbidden.has(c));
if (overlap.length) {
  console.error(`check-no-reuse: FAIL, 겹치는 클래스 ${overlap.length}개: ${overlap.join(', ')}`);
  process.exit(1);
}
console.log(`check-no-reuse: PASS (앱 클래스 ${mine.size}개, 금지 목록 ${forbidden.size}개, 교집합 0)`);
