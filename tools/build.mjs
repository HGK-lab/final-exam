// src/ + data/ + pages/ 를 dist/ 로 묶는다. 과목별 data 병합, 시험 범위 쪽 이미지와 쪽 설명(data/scope.json)만 싣기,
// 정적 선렌더(스크립트 꺼도 내용 보임), 빌드 해시 주입. 앱은 온라인 전용이라 sw.js 는 옛 서비스 워커를 지우는 파일 그대로 복사한다.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');
const DIST = join(ROOT, 'dist');
const readJSON = (p) => JSON.parse(readFileSync(p, 'utf8'));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

mkdirSync(DIST, { recursive: true });
for (const name of readdirSync(DIST)) rmSync(join(DIST, name), { recursive: true, force: true }); // 폴더는 남김(로컬 서버가 잡고 있어도 됨)
for (const d of ['css', 'js', 'fonts', 'icons']) if (existsSync(join(SRC, d))) cpSync(join(SRC, d), join(DIST, d), { recursive: true });
cpSync(join(SRC, 'manifest.webmanifest'), join(DIST, 'manifest.webmanifest'));
cpSync(join(SRC, 'sw.js'), join(DIST, 'sw.js'));

// pages: 시험 범위 쪽만 싣는다. 원본 보기는 manifest.pages 에 있는 쪽만 넘기고, notes 는 쪽 위 설명 문구
const pageManifest = readJSON(join(ROOT, 'pages', 'manifest.json'));
const scope = readJSON(join(ROOT, 'data', 'scope.json'));
const shipped = { docs: pageManifest.docs, pages: {}, notes: {} };
for (const [doc, notes] of Object.entries(scope)) {
  if (doc.startsWith('_')) continue;
  for (const [page, note] of Object.entries(notes)) {
    const key = `${doc}:${page}`;
    const file = pageManifest.pages[key];
    if (!file) continue; // validate 가 막는다
    mkdirSync(join(DIST, file, '..'), { recursive: true });
    cpSync(join(ROOT, file), join(DIST, file));
    shipped.pages[key] = file;
    shipped.notes[key] = note;
  }
}
writeFileSync(join(DIST, 'pages', 'manifest.json'), JSON.stringify(shipped));

// data: 과목별 병합
const subjects = readJSON(join(ROOT, 'data', 'subjects.json'));
mkdirSync(join(DIST, 'data'), { recursive: true });
writeFileSync(join(DIST, 'data', 'subjects.json'), JSON.stringify(subjects));
const merged = {};
for (const s of subjects) {
  const pf = join(ROOT, 'data', 'points', `${s.id}.json`);
  const qf = join(ROOT, 'data', 'questions', `${s.id}.json`);
  const points = existsSync(pf) ? readJSON(pf) : [];
  const questions = existsSync(qf) ? readJSON(qf) : [];
  merged[s.id] = { subject: s.id, points, questions };
  writeFileSync(join(DIST, 'data', `${s.id}.json`), JSON.stringify(merged[s.id]));
}

// 제목 명조는 서브셋이다. 데이터 제목에 서브셋에 없는 한글이 생기면 tools/subset-serif.py 를 다시 돌리라고 알린다.
const serifChars = new Set(readFileSync(join(SRC, 'fonts', 'serif-chars.txt'), 'utf8'));
const titleText = subjects.map((s) => s.name + s.short).join('') + Object.values(merged).flatMap((m) => m.points.map((p) => p.title)).join('');
const missing = [...new Set(titleText)].filter((c) => c >= '가' && c <= '힣' && !serifChars.has(c));
if (missing.length) console.warn(`경고: 제목 명조 서브셋에 없는 글자 ${missing.length}자(${missing.join('')}). python tools/subset-serif.py 를 다시 실행하세요.`);

// 정적 선렌더: 과목 표 + 과목별 공부할 내용 표
const prio = { must: '반드시', high: '강조', normal: '일반' };
let pre = `<div class="head"><h1>기말 학습</h1><p>교수님이 강조한 내용을 시험과 같은 형식으로 풀어 봅니다. 문제 풀이는 자바스크립트를 켜야 동작합니다.</p></div>
<div class="scrollx"><table class="register"><caption>과목</caption><thead><tr><th>과목</th><th class="num">내용</th><th class="num">문제</th></tr></thead><tbody>${subjects
  .map((s) => `<tr><td><a href="#p-${s.id}">${esc(s.name)}</a><div class="faint">${esc(s.scope)}</div></td><td class="num">${merged[s.id].points.length}</td><td class="num">${merged[s.id].questions.length}</td></tr>`)
  .join('')}</tbody></table></div>`;
for (const s of subjects) {
  const { points, questions } = merged[s.id];
  const rows = points
    .map((p, i) => `<tr><td class="num">${i + 1}</td><td>${esc(p.title)}</td><td>${prio[p.priority] || esc(p.priority)}</td><td class="num">${questions.filter((q) => q.pointIds.includes(p.id)).length}</td></tr>`)
    .join('');
  pre += `<section class="section" id="p-${s.id}"><h2>${esc(s.short)}</h2><p class="faint">${esc(s.format)}</p>${
    points.length
      ? `<div class="scrollx"><table class="register"><thead><tr><th class="num">번호</th><th>공부할 내용</th><th>중요도</th><th class="num">문제</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p>공부할 내용 준비 중입니다.</p>'
  }</section>`;
}

// 빌드 해시: index.html 을 뺀 dist 내용 + index 템플릿 + 선렌더
const hash = createHash('sha256');
const files = walk(DIST).sort();
// 경로 구분자를 '/' 로 맞춰 Windows 와 CI(Linux) 빌드의 해시가 같게 한다
for (const f of files) hash.update(relative(DIST, f).split(sep).join('/')).update(readFileSync(f));
hash.update(readFileSync(join(SRC, 'index.html'))).update(pre);
const BUILD = hash.digest('hex').slice(0, 10);

writeFileSync(join(DIST, 'index.html'), readFileSync(join(SRC, 'index.html'), 'utf8').replaceAll('__BUILD__', BUILD).replace('__PRERENDER__', pre));

writeFileSync(join(DIST, '.nojekyll'), '');

const size = walk(DIST).reduce((n, f) => n + statSync(f).size, 0);
const counts = subjects.map((s) => `${s.short} ${merged[s.id].questions.length}문항(미검토 ${merged[s.id].questions.filter((q) => !q.reviewed).length})`).join(', ');
console.log(`build ${BUILD}: dist ${(size / 1024 / 1024).toFixed(2)}MB, 원본 쪽 ${Object.keys(shipped.pages).length}장, ${counts}`);
