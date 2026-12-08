// 데이터 검사: 틀린 근거, 빈 노트, 문제 없는 포인트가 앱에 들어가지 않게 빌드 전에 막는다. 실패하면 exit 1.
//   모든 과목: id 중복, 근거 쪽 이미지 존재, 문제 유형별 필드, 코드 빈칸 위치가 정답 글자와 맞는지
//   subjects.json 의 "pageRange": 문서별 시험 범위 쪽 밖의 근거 금지
//   subjects.json 의 "docs": 이 문서들만 근거로 허용(예: 위기대응은 시험 강조 모음만). 녹음·영상 시각 인용 금지(쪽으로 적는다)
//   모든 과목: 문제 30개 이하. 그래서 "noteOnly": true 인 normal 포인트는 문제 없이 노트만 둘 수 있다
//   data/scope.json: 원본 보기에 싣는 시험 범위 쪽과 쪽 설명. 모든 근거 쪽이 범위 안에 있어야 하고, 설명은 비어 있거나 너무 길면 안 된다
//   subjects.json 에서 "filled": true 인 과목: 모든 포인트에 노트(summary)와 문제 1개 이상, 반드시 출제 포인트는 문제 3개 이상
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { enumCanon } from '../src/js/grade.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const readJSON = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const manifest = readJSON('pages/manifest.json');
const subjects = readJSON('data/subjects.json');
const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const MAX_QUESTIONS = 30;
const MAX_NOTE = 100; // 쪽 설명은 폰 화면에서 두세 줄 안
const scope = readJSON('data/scope.json');
const inScope = (doc, page) => Boolean(scope[doc]?.[String(page)]);
for (const doc of Object.keys(manifest.docs)) if (!scope[doc]) err('scope', `문서 ${doc} 의 시험 범위 쪽이 없음`);
for (const [doc, notes] of Object.entries(scope)) {
  if (doc.startsWith('_')) continue;
  if (!manifest.docs[doc]) { err('scope', `모르는 문서 ${doc}`); continue; }
  for (const [page, note] of Object.entries(notes)) {
    const key = `${doc}:${page}`;
    if (!manifest.pages[key]) err('scope', `쪽 이미지 없음 ${key}`);
    else if (!existsSync(join(ROOT, manifest.pages[key]))) err('scope', `쪽 이미지 파일 없음 ${manifest.pages[key]}`);
    if (typeof note !== 'string' || !note.trim()) err('scope', `${key} 설명이 비어 있음`);
    else if (note.length > MAX_NOTE) err('scope', `${key} 설명 ${note.length}자(${MAX_NOTE}자 이하)`);
  }
}
const OUTSIDE = /원격보강|\d{2}:\d{2}:\d{2}/;

function checkSources(where, sources, { needPage, range, docs }) {
  if (!Array.isArray(sources) || !sources.length) return err(where, 'sources 가 비어 있음');
  let pages = 0;
  for (const s of sources) {
    if (s.memo || s.transcript) { if (docs) err(where, '허용 문서 밖 근거(메모·녹음)'); continue; }
    if (docs && !docs.includes(s.doc)) err(where, `허용 문서(${docs.join(', ')}) 밖 근거 ${s.doc}`);
    const r = range?.[s.doc];
    if (r && (s.page < r[0] || s.page > r[1])) err(where, `${s.doc} ${s.page}쪽이 시험 범위 ${r[0]}~${r[1]}쪽 밖`);
    const key = `${s.doc}:${s.page}`;
    const file = manifest.pages[key];
    if (!manifest.docs[s.doc]) err(where, `모르는 문서 ${s.doc}`);
    else if (!file) err(where, `쪽 이미지 없음 ${key}`);
    else if (!existsSync(join(ROOT, file))) err(where, `쪽 이미지 파일 없음 ${file}`);
    else if (!inScope(s.doc, s.page)) err(where, `${key} 가 시험 범위 쪽(data/scope.json)에 없음`);
    else pages += 1;
  }
  if (needPage && !pages) err(where, '근거 쪽 이미지가 하나도 없음');
}

const qIds = new Set();
for (const s of subjects) {
  const points = existsSync(join(ROOT, `data/points/${s.id}.json`)) ? readJSON(`data/points/${s.id}.json`) : [];
  const questions = existsSync(join(ROOT, `data/questions/${s.id}.json`)) ? readJSON(`data/questions/${s.id}.json`) : [];
  const pIds = new Set();
  for (const p of points) {
    const w = `${s.id} 포인트 ${p.id}`;
    if (pIds.has(p.id)) err(w, 'id 중복');
    pIds.add(p.id);
    if (p.subject !== s.id) err(w, `subject 가 ${p.subject}`);
    if (!p.title) err(w, 'title 없음');
    if (!['must', 'high', 'normal'].includes(p.priority)) err(w, `priority ${p.priority}`);
    checkSources(w, p.sources, { needPage: true, range: s.pageRange, docs: s.docs });
    if (p.keyLines) {
      const n = p.keyLines.code.split('\n').length;
      for (const h of p.keyLines.hl || []) if (h < 1 || h > n) err(w, `keyLines.hl ${h} 가 1~${n} 밖`);
    }
    if (p.table) for (const r of p.table.rows) if (r.length !== p.table.head.length) err(w, `표 열 수가 머리(${p.table.head.length})와 다름: ${r[0]}`);
  }
  const perPoint = new Map([...pIds].map((id) => [id, 0]));
  for (const q of questions) {
    const w = `${s.id} 문제 ${q.id}`;
    if (qIds.has(q.id)) err(w, 'id 중복');
    qIds.add(q.id);
    if (q.subject !== s.id) err(w, `subject 가 ${q.subject}`);
    if (!q.prompt) err(w, 'prompt 없음');
    if (!q.evidence) err(w, 'evidence 없음');
    if (!q.pointIds?.length) err(w, 'pointIds 없음');
    for (const pid of q.pointIds || []) {
      if (!pIds.has(pid)) err(w, `없는 포인트 ${pid}`);
      else perPoint.set(pid, perPoint.get(pid) + 1);
    }
    checkSources(w, q.sources, { needPage: true, range: s.pageRange, docs: s.docs });
    switch (q.type) {
      case 'code-blank': {
        const lines = q.code.split('\n');
        if (!(q.blanks?.length >= 1 && q.blanks.length <= 2)) err(w, `빈칸 수 ${q.blanks?.length}`);
        for (const b of q.blanks || []) {
          const seg = lines[b.line]?.slice(b.start, b.end);
          if (seg !== b.answer) err(w, `빈칸 위치가 정답과 다름: 줄 ${b.line} "${seg}" ≠ "${b.answer}"`);
          if (!Array.isArray(b.accept)) err(w, 'blank.accept 배열 없음');
        }
        for (const d of q.dim || []) if (!lines[d.line] || d.end > lines[d.line].length || d.start < 0) err(w, `dim 범위 밖: 줄 ${d.line}`);
        break;
      }
      case 'ox':
        if (q.items?.length !== 3 || q.items.some((it) => typeof it.answer !== 'boolean' || !it.statement)) err(w, 'O/X 는 statement·answer 3문');
        break;
      case 'mcq': // 옳은 것(맞는 것) 하나 고르기
      case 'mcq-not': // 옳지 않은 것 하나 고르기
        if (!(q.choices?.length >= 4) || !(q.answerIndex >= 0 && q.answerIndex < q.choices.length)) err(w, '선택지 4개 이상, answerIndex 범위');
        if (new Set(q.choices || []).size !== (q.choices || []).length) err(w, '같은 선택지가 두 번 있음');
        break;
      case 'method-result':
        if (!q.answer) err(w, 'answer 없음');
        if (!Array.isArray(q.accept)) err(w, 'accept 배열 없음');
        break;
      case 'enumerate':
        if (!(q.answerSet?.length >= q.k)) err(w, 'answerSet 이 k 보다 적음');
        // 정답과 대체 정답은 앱 채점에서 반드시 자기 항목으로 잡혀야 한다(다른 항목에 먹히면 오답 처리된다)
        for (const a of q.answerSet || []) {
          for (const key of [a, ...(q.synonyms?.[a] || [])]) {
            const got = enumCanon(q, key);
            if (got !== a) err(w, `"${key}" 가 "${a}" 가 아니라 ${got ? `"${got}"` : '없음'}(으)로 채점됨`);
          }
        }
        // mustReject: 검토에서 찾은 '그럴듯한 오답'. 어느 항목으로도 정답 처리되면 안 된다
        for (const bad of q.mustReject || []) {
          const got = enumCanon(q, bad);
          if (got) err(w, `오답 "${bad}" 가 "${got}" 로 정답 처리됨`);
        }
        break;
      case 'code-explain':
        if (!q.code || !q.parts?.length || q.parts.some((p) => !p.rubric?.length)) err(w, 'code·parts·rubric 필요');
        break;
      case 'method-role':
        if (!q.rubric?.length) err(w, 'rubric 없음');
        break;
      default:
        err(w, `모르는 유형 ${q.type}`);
    }
  }
  // 사용자 지시(12/06): 과목당 문제는 30개까지
  if (questions.length > MAX_QUESTIONS) err(`${s.id}`, `문제 ${questions.length}개(${MAX_QUESTIONS}개 이하로 줄일 것)`);
  // 근거 문서가 정해진 과목: 녹음·영상은 시각이 아니라 강조 모음 쪽으로 적는다
  if (s.pageRange || s.docs) {
    for (const x of [...points, ...questions]) {
      const m = JSON.stringify(x).match(OUTSIDE);
      if (m) err(`${s.id} ${x.id}`, `녹음·영상 시각 인용 "${m[0]}"`);
    }
  }
  if (s.filled) {
    for (const p of points) {
      const w = `${s.id} 포인트 ${p.id}`;
      if (!p.summary) err(w, '노트(summary) 없음');
      const n = perPoint.get(p.id);
      // noteOnly: 30문제 상한 때문에 노트만 두는 포인트. 보통(normal) 포인트에만 허용한다
      if (p.noteOnly && p.priority !== 'normal') err(w, `noteOnly 는 normal 포인트에만 허용(지금 ${p.priority})`);
      if (n < 1 && !p.noteOnly) err(w, '문제 없음');
      if (n > 0 && p.noteOnly) err(w, `noteOnly 인데 문제 ${n}개`);
      if (p.priority === 'must' && n < 3) err(w, `반드시 출제 포인트인데 문제 ${n}개(3개 이상 필요)`);
    }
  }
  console.log(`validate ${s.short}: 포인트 ${points.length}, 문제 ${questions.length}${s.filled ? ' (내용 완성 검사 포함)' : ''}`);
}

if (errors.length) {
  console.error(`validate: FAIL ${errors.length}건\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  process.exit(1);
}
console.log('validate: PASS');
