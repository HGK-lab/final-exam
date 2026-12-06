import { enumCanon, norm } from './grade.js';
import { forPoint, pick, record, summary } from './queue.js';
import * as store from './store.js';

const BUILD = document.querySelector('meta[name="build"]')?.content || 'dev';
const app = document.getElementById('app');
const cache = { subjects: null, manifest: null, data: {} };

const TYPE_LABEL = {
  'mcq-not': '객관식(옳지 않은 것)',
  enumerate: '열거형 주관식',
  'code-explain': '코드 설명 서술형',
  'method-role': '메서드 역할 서술형',
  ox: 'O/X',
  'method-result': '실행 결과',
  'code-blank': '코드 빈칸',
};

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 노트 문장: 괄호가 붙은 코드 낱말(start()로, run()을)과 출처 표기((강조 모음 13쪽), 교안 72쪽, (교수님 설명), (실습 코드))가 줄 끝에서 갈라지지 않게 묶는다
const prose = (s) => esc(s)
  .replace(/[^\s<>]*\([^\s<>]*?\)[^\s<>]*/g, (m) => `<span class="nowrap">${m}</span>`)
  .replace(/\(?(?:강조 모음|교안) \d+(?:~\d+)?쪽\)?[.,]?|\((?:교수님 설명|시험 예시|수업 실습|실습 코드|12\/06 공지)\)[.,]?/g, (m) => `<span class="nowrap">${m}</span>`);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} 응답 ${res.status}`);
  return res.json();
}
async function subjects() {
  if (!cache.subjects) cache.subjects = await getJSON('./data/subjects.json');
  return cache.subjects;
}
async function manifest() {
  if (!cache.manifest) cache.manifest = await getJSON('./pages/manifest.json');
  return cache.manifest;
}
async function subjectData(id) {
  if (!cache.data[id]) cache.data[id] = await getJSON(`./data/${id}.json`);
  return cache.data[id];
}
const mustIds = (data) => new Set(data.points.filter((p) => p.priority === 'must').map((p) => p.id));

const PRIO = { must: '반드시', high: '강조', normal: '일반' };
const PRIO_ORDER = { must: 0, high: 1, normal: 2 };
const RESULT = { right: '맞음', unsure: '헷갈림', wrong: '틀림' };
const LAST_KEY = 'final-exam:learn-subject';

// 과목 고르기: 학습 화면과 문제 화면 안에 둔다. href(id) 가 각 과목의 주소를 만든다.
function subjSwitch(list, current, href) {
  return `<nav class="subjtabs" aria-label="과목">${list
    .map((s) => `<a class="subjtab" href="${href(s.id)}"${s.id === current ? ' aria-current="page"' : ''}>${esc(s.short)}</a>`)
    .join('')}</nav>`;
}

// 하단 탭: 학습 · 문제 · 기록
function setDock(section) {
  document.querySelectorAll('.dock__item').forEach((a) => {
    if (a.dataset.dock === section) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

// 포인트 하나의 최근 결과: 그 포인트 문제들 가운데 가장 최근에 푼 기록의 마지막 결과
function lastResult(qs, st) {
  const hs = qs.map((q) => st.q[q.id]).filter((r) => r && r.h.length).sort((a, b) => b.t - a.t);
  return hs.length ? hs[0].h[hs[0].h.length - 1] : null;
}
const questionsOf = (d, pid) => forPoint(d.questions, pid);

function skeleton(rows = 4) {
  return `<div class="sk" aria-busy="true" aria-label="불러오는 중"><div class="sk__bar sk__bar--title"></div><div class="sk__bar sk__bar--short"></div><div class="sk__table">${'<div class="sk__row"></div>'.repeat(rows)}</div></div>`;
}

function errorState(title, detail, retryHash) {
  return `<section class="state state--error" role="alert"><h2>${esc(title)}</h2><p>${esc(detail)}</p><div class="actions"><a class="cmd cmd--quiet" href="${retryHash}" data-retry>다시 시도</a></div></section>`;
}

function dimension(done, total, labelLeft, labelRight) {
  const ratio = total ? done / total : 0;
  return `<div class="dim" role="img" aria-label="${esc(labelLeft)} ${done}, ${esc(labelRight)} ${total}">
    <div class="dim__value num">${done} / ${total}</div>
    <div class="dim__line"><span class="dim__fill" style="width:${(ratio * 100).toFixed(1)}%"></span></div>
    <div class="dim__ends"><span>0</span><span>${total}</span></div>
  </div>`;
}

// ---------- screens ----------
async function examHome() {
  const list = await subjects();
  const items = await Promise.all(
    list.map(async (s) => {
      const d = await subjectData(s.id);
      const sum = summary(d.questions, store.load(s.id));
      return `<li><a class="pointlist__item" href="#/${s.id}">
        <span class="pointlist__title">${esc(s.name)}</span>
        <span class="pointlist__scope">${esc(s.scope)}</span>
        <span class="pointlist__meta"><span class="pointlist__fact"><span class="num">${d.questions.length}</span>문제</span><span class="pointlist__fact">푼 문제 <span class="num">${sum.seen}</span></span><span class="pointlist__fact">정답률 ${sum.answered ? `<span class="num">${pct(sum.right, sum.answered)}%</span>` : '–'}</span></span>
      </a></li>`;
    }),
  );
  return `<div class="head"><h1>문제</h1><p>교수님이 강조한 내용을 시험과 같은 형식으로 풀어 봅니다.</p></div>
  <section class="section"><h2>과목별 진행</h2><ul class="pointlist">${items.join('')}</ul></section>`;
}

async function subjectView(id) {
  const list = await subjects();
  const s = list.find((x) => x.id === id);
  if (!s) return errorState('없는 과목입니다', `주소의 과목 이름(${id})을 찾지 못했습니다.`, '#/');
  const d = await subjectData(id);
  const st = store.load(id);
  const sum = summary(d.questions, st);
  if (!d.questions.length) {
    return `${subjSwitch(list, id, (x) => `#/${x}`)}<div class="head"><h1>${esc(s.short)}</h1><p>${esc(s.scope)}</p></div>
    <section class="state"><h2>문제 준비 중</h2><p>이 과목의 예상문제는 아직 만들어지지 않았습니다. 시험 범위가 정리되면 여기에 쌓입니다.</p><div class="actions"><a class="cmd cmd--quiet" href="#/">다른 과목 보기</a></div></section>`;
  }
  // 폰에서 표 칸이 어긋나지 않게 학습 화면과 같은 카드 목록으로 그린다(교안 순서 그대로)
  const items = d.points.map((p) => pointItem(id, p, questionsOf(d, p.id), st, { chapter: false })).join('');
  return `${subjSwitch(list, id, (x) => `#/${x}`)}<div class="head"><h1>${esc(s.short)}</h1><p>${esc(s.scope)}</p><p>${esc(s.format)}</p></div>
  <div class="actions"><a class="cmd" href="#/${id}/drill">문제 풀기</a></div>
  ${dimension(sum.seen, sum.total, '푼 문제', '전체 문제')}
  <section class="section"><h2>내용별 문제 <span class="num">${d.points.length}</span></h2><ul class="pointlist">${items}</ul></section>`;
}

// 공부할 내용 한 줄: 제목, 중요도, (단원), 문제 수, 최근 결과
function pointItem(id, p, qs, st, { chapter = true } = {}) {
  const last = lastResult(qs, st);
  return `<li><a class="pointlist__item" href="#/learn/${id}/${encodeURIComponent(p.id)}">
    <span class="pointlist__title">${esc(p.title)}</span>
    <span class="pointlist__meta"><span class="flag${p.priority === 'must' ? '' : ' flag--plain'}">${esc(PRIO[p.priority] || p.priority)}</span>${chapter && p.chapter ? `<span class="pointlist__fact">${esc(p.chapter)}</span>` : ''}<span class="pointlist__fact"><span class="num">${qs.length}</span>문제</span>${p.summary ? '' : '<span class="pointlist__fact">노트 준비 중</span>'}<span class="pointlist__last"${last ? ` data-state="${last}"` : ''}>${last ? `최근 ${RESULT[last]}` : '아직 안 풂'}</span></span>
  </a></li>`;
}

// ---------- 학습: 과목 → 단원 → 포인트 목록 → 포인트 노트 ----------
function rememberSubject(id) {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    /* 저장이 막혀 있으면 다음에 첫 과목을 연다 */
  }
}
function lastSubject(list) {
  let id = null;
  try {
    id = localStorage.getItem(LAST_KEY);
  } catch {
    /* 무시 */
  }
  return list.some((s) => s.id === id) ? id : list[0]?.id;
}

async function learnView(id, unit) {
  const list = await subjects();
  if (!id) id = lastSubject(list);
  const s = list.find((x) => x.id === id);
  if (!s) return errorState('없는 과목입니다', `주소의 과목 이름(${id})을 찾지 못했습니다.`, '#/');
  rememberSubject(id);
  const d = await subjectData(id);
  const st = store.load(id);
  const units = [...new Set(d.points.map((p) => p.chapter).filter(Boolean))];
  const cur = units.includes(unit) ? unit : '';
  const top = `${subjSwitch(list, id, (x) => `#/learn/${x}`)}<div class="head"><h1>학습</h1><p>${esc(s.scope)}</p></div>`;
  if (!d.points.length) {
    return `${top}<section class="state"><h2>공부할 내용 준비 중</h2><p>이 과목은 공부할 내용이 아직 정리되지 않았습니다. 범위가 확정되면 내용과 노트가 여기에 쌓입니다.</p><div class="actions"><a class="cmd cmd--quiet" href="#/learn/${list.find((x) => x.id !== id)?.id || ''}">다른 과목 보기</a></div></section>`;
  }
  const unitLink = (u, label) => `<a class="unitpick__opt" href="#/learn/${id}${u ? `?u=${encodeURIComponent(u)}` : ''}"${u === cur ? ' aria-current="true"' : ''}>${esc(label)}</a>`;
  const picker = units.length ? `<nav class="unitpick" aria-label="단원">${unitLink('', '전체')}${units.map((u) => unitLink(u, u)).join('')}</nav>` : '';
  const shown = d.points
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => !cur || p.chapter === cur)
    .sort((a, b) => (PRIO_ORDER[a.p.priority] ?? 9) - (PRIO_ORDER[b.p.priority] ?? 9) || a.i - b.i)
    .map(({ p }) => pointItem(id, p, questionsOf(d, p.id), st))
    .join('');
  return `${top}${picker}<section class="section"><h2>공부할 내용 <span class="num">${d.points.filter((p) => !cur || p.chapter === cur).length}</span></h2><ul class="pointlist">${shown}</ul></section>`;
}

function keyCode(k) {
  const hl = new Set(k.hl || []);
  return `<pre class="code" aria-label="핵심 코드">${k.code
    .split('\n')
    .map((l, i) => `<span class="code__l${hl.has(i + 1) ? ' code__l--hl' : ''}">${esc(l) || ' '}</span>`)
    .join('')}</pre>`;
}

async function noteView(id, pid) {
  const list = await subjects();
  const s = list.find((x) => x.id === id);
  if (!s) return errorState('없는 과목입니다', `주소의 과목 이름(${id})을 찾지 못했습니다.`, '#/');
  const d = await subjectData(id);
  const p = d.points.find((x) => x.id === pid);
  if (!p) return errorState('이 내용을 찾지 못했습니다', '주소의 내용이 이 과목에 없습니다. 범위가 바뀌어 빠졌을 수 있습니다.', `#/learn/${id}`);
  rememberSubject(id);
  const qs = questionsOf(d, p.id);
  const last = lastResult(qs, store.load(id));
  const tags = [
    `<span class="flag${p.priority === 'must' ? '' : ' flag--plain'}">${esc(PRIO[p.priority] || p.priority)}</span>`,
    p.chapter ? `<span class="flag flag--plain">${esc(p.chapter)}</span>` : '',
    p.status === 'tentative' ? '<span class="flag flag--plain">미확정 범위</span>' : '',
  ].join('');
  const parts = [];
  if (p.summary) parts.push(`<p class="leaf__lead">${prose(p.summary)}</p>`);
  if (p.keyLines?.code) parts.push(`<section class="leaf__part"><h2>핵심 코드</h2>${keyCode(p.keyLines)}</section>`);
  if (p.table?.rows?.length) {
    parts.push(`<section class="leaf__part"><h2>정리 표</h2><div class="scrollx"><table class="register leaf__table"><thead><tr>${p.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${p.table.rows
      .map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td${p.table.head.length > 2 ? ` data-label="${esc(p.table.head[i])}"` : ''}>${esc(c)}</td>`)).join('')}</tr>`)
      .join('')}</tbody></table></div></section>`);
  }
  if (p.steps?.length) parts.push(`<section class="leaf__part"><h2>순서 정리</h2><ol class="leaf__seq">${p.steps.map((x) => `<li>${prose(x)}</li>`).join('')}</ol></section>`);
  if (p.memorize?.length) parts.push(`<section class="leaf__part"><h2>외울 것</h2><ul class="leaf__keep">${p.memorize.map((x) => `<li>${prose(x)}</li>`).join('')}</ul></section>`);
  const body = parts.length
    ? parts.join('')
    : '<section class="state"><h2>노트 준비 중</h2><p>이 내용의 노트는 아직 원본에서 정리되지 않았습니다. 원본 보기로 교안 쪽을 먼저 볼 수 있습니다.</p></section>';
  const drill = qs.length
    ? `<a class="cmd" href="#/${id}/drill?p=${encodeURIComponent(p.id)}">이 내용 문제 풀기 <span class="num">${qs.length}</span></a>`
    : p.noteOnly
      ? '' // 30문제 상한 때문에 노트만 두는 포인트
      : '<button class="cmd" type="button" disabled>이 내용 문제 준비 중</button>';
  return `<article class="leaf" data-point="${esc(p.id)}" data-subject="${id}">
    <a class="link leaf__back" href="#/learn/${id}">${esc(s.short)} 목록으로</a>
    <div class="tags">${tags}</div>
    <h1 class="leaf__title">${esc(p.title)}</h1>
    ${body}
    <div class="actions leaf__actions">${drill}<button class="cmd cmd--quiet" type="button" data-point-source>원본 보기</button></div>
    <p class="faint">${p.noteOnly ? '이 내용은 문제 없이 노트로만 봅니다.' : last ? `이 내용 최근 결과: <span class="pointlist__last" data-state="${last}">${RESULT[last]}</span>` : '이 내용 문제는 아직 풀지 않았습니다.'}</p>
  </article>`;
}

function wireNote() {
  const art = app.querySelector('.leaf');
  if (!art) return;
  const p = cache.data[art.dataset.subject].points.find((x) => x.id === art.dataset.point);
  art.querySelector('[data-point-source]').addEventListener('click', () => openSource({ sources: p.sources || [], evidence: p.summary }));
}

function codeHTML(q) {
  const lines = q.code.split('\n');
  return lines
    .map((line, i) => {
      const marks = [
        ...(q.blanks || []).map((b, bi) => ({ ...b, kind: 'blank', bi })),
        ...(q.dim || []).map((d) => ({ ...d, kind: 'dim' })),
      ]
        .filter((m) => m.line === i)
        .sort((a, b) => a.start - b.start);
      let out = '';
      let pos = 0;
      for (const m of marks) {
        if (m.start < pos) continue;
        out += esc(line.slice(pos, m.start));
        const seg = line.slice(m.start, m.end);
        if (m.kind === 'blank') {
          out += `<input class="blank" data-blank="${m.bi}" style="--w:${Math.max(4, seg.length)}" aria-label="빈칸 ${m.bi + 1}" autocomplete="off" autocapitalize="off" spellcheck="false">`;
        } else {
          out += `<span class="dimmed">${esc(seg)}</span>`;
        }
        pos = m.end;
      }
      out += esc(line.slice(pos));
      return `<span class="code__l">${out || ' '}</span>`;
    })
    .join('');
}

function answerArea(q) {
  switch (q.type) {
    case 'code-blank':
      return `<pre class="code" aria-label="코드">${codeHTML(q)}</pre>`;
    case 'enumerate':
      return Array.from({ length: q.k }, (_, i) => `<div class="field"><label for="e${i}">${i + 1}</label><input class="input" id="e${i}" data-enum="${i}" autocomplete="off"></div>`).join('');
    case 'mcq-not':
      return `${q.stem ? `<div class="qfig__stem">${esc(q.stem)}</div>` : ''}<fieldset class="opts"><legend class="visually-hidden">선택지</legend>${q.choices
        .map((c, i) => `<label class="opt"><input type="radio" name="mcq" value="${i}"><span><span class="num">${i + 1}</span> ${esc(c)}</span></label>`)
        .join('')}</fieldset>`;
    case 'ox':
      return q.items
        .map(
          (it, i) => `<fieldset class="field fieldset"><legend>${i + 1}. ${esc(it.statement)}</legend><div class="actions">${['O', 'X']
            .map((v) => `<label class="opt opt--box"><input type="radio" name="ox${i}" value="${v}"><span class="num">${v}</span></label>`)
            .join('')}</div></fieldset>`,
        )
        .join('');
    case 'method-result':
      return `${q.code ? `<pre class="code">${q.code.split('\n').map((l) => `<span class="code__l">${esc(l) || ' '}</span>`).join('')}</pre>` : ''}<div class="field"><label for="mr">실행 결과</label><input class="input" id="mr" autocomplete="off" spellcheck="false"></div>`;
    case 'code-explain':
      return `<pre class="code">${q.code.split('\n').map((l) => `<span class="code__l">${esc(l) || ' '}</span>`).join('')}</pre>${q.parts
        .map((p, i) => `<div class="field"><label for="p${i}">(${i + 1}) ${esc(p.prompt)}</label><textarea class="area" id="p${i}"></textarea></div>`)
        .join('')}`;
    case 'method-role':
    default:
      return `<div class="field"><label for="ans">답안</label><textarea class="area" id="ans"></textarea></div>`;
  }
}

// 자동 채점이 가능하면 'right' | 'wrong', 아니면 null (자기 채점)
function autoGrade(q, root) {
  if (q.type === 'code-blank') {
    let ok = true;
    root.querySelectorAll('[data-blank]').forEach((el) => {
      const b = q.blanks[+el.dataset.blank];
      // 빈칸 끝의 세미콜론은 있어도 없어도 같은 답으로 본다
      const semi = (v) => norm(v).replace(/;$/, '');
      const good = [b.answer, ...(b.accept || [])].some((a) => semi(a) === semi(el.value));
      el.dataset.state = good ? 'right' : 'wrong';
      if (!good) ok = false;
    });
    return ok ? 'right' : 'wrong';
  }
  if (q.type === 'enumerate') {
    const got = new Set([...root.querySelectorAll('[data-enum]')].map((el) => enumCanon(q, el.value)).filter(Boolean));
    return got.size >= q.k ? 'right' : 'wrong';
  }
  if (q.type === 'mcq-not') {
    const v = root.querySelector('input[name="mcq"]:checked');
    return v && +v.value === q.answerIndex ? 'right' : 'wrong';
  }
  if (q.type === 'ox') {
    return q.items.every((it, i) => root.querySelector(`input[name="ox${i}"]:checked`)?.value === (it.answer ? 'O' : 'X')) ? 'right' : 'wrong';
  }
  if (q.type === 'method-result') {
    const v = root.querySelector('#mr').value;
    return [q.answer, ...(q.accept || [])].some((a) => norm(a) === norm(v)) ? 'right' : 'wrong';
  }
  return null;
}

function answerKey(q) {
  switch (q.type) {
    case 'code-blank':
      return `<ul>${q.blanks.map((b, i) => `<li>빈칸 ${i + 1}: <code class="num">${esc(b.answer)}</code>${b.accept?.length ? ` (인정: ${b.accept.map((a) => `<code class="num">${esc(a)}</code>`).join(', ')})` : ''}</li>`).join('')}</ul>`;
    case 'enumerate':
      return `<ul>${q.answerSet.map((a) => `<li>${esc(a)}${q.synonyms?.[a]?.length ? ` (${q.synonyms[a].map(esc).join(', ')})` : ''}</li>`).join('')}</ul>`;
    case 'mcq-not':
      return `<p>정답: <span class="num">${q.answerIndex + 1}</span>번</p>`;
    case 'ox':
      return `<ul>${q.items.map((it, i) => `<li>${i + 1}. <span class="num">${it.answer ? 'O' : 'X'}</span></li>`).join('')}</ul>`;
    case 'method-result':
      return `<p>정답: <code class="num">${esc(q.answer)}</code></p>`;
    case 'code-explain':
      return q.parts.map((p, i) => `<p>(${i + 1}) 채점 포인트</p><ul>${p.rubric.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`).join('');
    default:
      return `<p>채점 포인트</p><ul>${(q.rubric || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`;
  }
}

async function questionView(id, qid, pid) {
  const d = await subjectData(id);
  if (!d.questions.length) return subjectView(id);
  const point = pid ? d.points.find((x) => x.id === pid) : null;
  if (pid && !point) return errorState('이 내용을 찾지 못했습니다', '주소의 내용이 이 과목에 없습니다. 범위가 바뀌어 빠졌을 수 있습니다.', `#/${id}`);
  const pool = forPoint(d.questions, pid);
  if (!pool.length) return noteView(id, pid);
  const st = store.load(id);
  const q = qid ? d.questions.find((x) => x.id === qid) : pick(pool, st, Date.now(), { mustIds: mustIds(d) });
  if (!q) return errorState('문제를 찾지 못했습니다', '주소의 문제가 이 과목에 없습니다. 범위가 바뀌어 빠진 문제일 수 있습니다.', `#/${id}`);
  const tags = [`<span class="flag">AI 예상문제</span>`, q.reviewed ? '' : `<span class="flag">미검토</span>`, d.points.some((p) => q.pointIds.includes(p.id) && p.status === 'tentative') ? `<span class="flag">미확정 범위</span>` : '', `<span class="flag flag--plain">${TYPE_LABEL[q.type] || q.type}</span>`, `<span class="flag flag--plain"><span><span class="num">${d.questions.length}</span>문제 중 <span class="num">${d.questions.indexOf(q) + 1}</span>번</span></span>`].join('');
  const scope = point
    ? `<div class="drillscope"><span class="faint">이 내용 문제 <span class="num">${pool.length}</span>개만 풉니다</span><a class="link" href="#/learn/${id}/${encodeURIComponent(point.id)}">노트로 돌아가기</a><a class="link" href="#/${id}/drill">과목 전체 풀기</a></div>`
    : '';
  return `${scope}<article class="qfig" data-qid="${esc(q.id)}" data-subject="${id}"${point ? ` data-point="${esc(point.id)}"` : ''}>
    <div class="tags">${tags}</div>
    <p class="qfig__prompt">${esc(q.prompt)}</p>
    <form class="qfig__form" data-form novalidate>${answerArea(q)}
      <div class="actions"><button class="cmd" type="submit">확인</button><button class="link" type="button" data-source>원본 보기</button></div>
    </form>
    <div class="reveal" data-reveal hidden>
      <p class="outcome" data-verdict></p>
      ${answerKey(q)}
      <p class="evidence">${esc(q.evidence)}</p>
      <p class="faint">이번 풀이를 어떻게 기록할까요?</p>
      <div class="selfgrade"><button class="cmd cmd--quiet" type="button" data-grade="right">맞음</button><button class="cmd cmd--quiet" type="button" data-grade="unsure">헷갈림</button><button class="cmd cmd--quiet" type="button" data-grade="wrong">틀림</button></div>
    </div>
  </article>`;
}

function wireQuestion() {
  const art = app.querySelector('.qfig');
  if (!art) return;
  const subject = art.dataset.subject;
  const qid = art.dataset.qid;
  const q = cache.data[subject].questions.find((x) => x.id === qid);
  const form = art.querySelector('[data-form]');
  const reveal = art.querySelector('[data-reveal]');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const auto = autoGrade(q, form);
    const v = art.querySelector('[data-verdict]');
    if (auto) {
      v.dataset.state = auto;
      v.textContent = auto === 'right' ? '정답입니다.' : '정답과 다릅니다.';
    } else {
      v.textContent = '채점 포인트와 내 답안을 비교해 보세요.';
    }
    art.querySelectorAll('[data-grade]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.grade === auto)));
    reveal.hidden = false;
    reveal.querySelector('[data-grade]').focus({ preventScroll: true });
    reveal.scrollIntoView({ block: 'nearest' });
  });
  art.querySelectorAll('[data-grade]').forEach((b) =>
    b.addEventListener('click', () => {
      const st = store.load(subject);
      record(st, q, b.dataset.grade, Date.now());
      if (!store.save(subject, st)) alertSaveFailed();
      const pq = art.dataset.point ? `p=${encodeURIComponent(art.dataset.point)}&` : '';
      location.hash = `#/${subject}/drill?${pq}t=${st.turn}`;
    }),
  );
  art.querySelector('[data-source]').addEventListener('click', () => openSource(q));
}

function alertSaveFailed() {
  const t = document.getElementById('toast');
  t.querySelector('span').textContent = '기록을 저장하지 못했습니다. 저장 공간을 확인하고 기록 백업을 해 두세요.';
  t.hidden = false;
  clearTimeout(alertSaveFailed.timer);
  alertSaveFailed.timer = setTimeout(() => (t.hidden = true), 8000);
}
document.getElementById('toast').addEventListener('click', (e) => (e.currentTarget.hidden = true));

// ---------- original page sheet ----------
// 원본 보기는 시험 범위 쪽(빌드가 manifest.pages 에 남긴 쪽)만 넘긴다. 쪽마다 manifest.notes 의 짧은 설명을 슬라이드 이미지 위에 보라색으로 겹쳐 쓴다.
const sheet = document.getElementById('source');
const sheetEl = {
  title: sheet.querySelector('.sheet__title'),
  count: sheet.querySelector('[data-pos]'),
  prev: sheet.querySelector('[data-prev]'),
  next: sheet.querySelector('[data-next]'),
  jump: sheet.querySelector('[data-jump]'),
  range: sheet.querySelector('[data-range]'),
  body: sheet.querySelector('.sheet__body'),
};
let sheetState = null;

const pagesOf = (man, doc) =>
  Object.keys(man.pages)
    .filter((k) => k.split(':')[0] === doc)
    .map((k) => +k.split(':')[1])
    .sort((a, b) => a - b);

async function openSource(q) {
  const man = await manifest();
  const first = q.sources.find((s) => s.doc && s.page);
  const doc = first?.doc;
  const pages = doc ? pagesOf(man, doc) : [];
  const page = pages.includes(first?.page) ? first.page : pages[0];
  sheetState = { q, man, doc, pages, page };
  const notes = man.notes || {};
  const short = (t) => (t.length > 26 ? `${t.slice(0, 25)}…` : t);
  sheetEl.jump.innerHTML = pages.map((p) => `<option value="${p}">${p}쪽${notes[`${doc}:${p}`] ? `: ${esc(short(notes[`${doc}:${p}`]))}` : ''}</option>`).join('');
  sheetEl.range.max = String(Math.max(0, pages.length - 1));
  const none = !pages.length;
  for (const el of [sheetEl.prev, sheetEl.next, sheetEl.jump, sheetEl.range]) el.disabled = none;
  renderSheet();
  if (!sheet.open) sheet.showModal();
}

// 쪽 번호·순번 표시만 바꾼다(슬라이더를 끄는 동안 미리 보여 줌)
function showPosition(idx) {
  const { man, doc, pages } = sheetState;
  const label = man.docs[doc]?.label || '원본';
  const page = pages[idx];
  sheetEl.title.textContent = page ? `${label}, ${page}쪽` : label;
  sheetEl.count.innerHTML = pages.length ? `시험 범위 <span class="num">${idx + 1} / ${pages.length}</span>` : '';
}

function renderSheet() {
  const { q, man, doc, pages, page } = sheetState;
  const label = man.docs[doc]?.label || '원본';
  const idx = pages.indexOf(page);
  showPosition(idx);
  sheetEl.prev.disabled = idx <= 0;
  sheetEl.next.disabled = idx < 0 || idx >= pages.length - 1;
  if (idx >= 0) {
    sheetEl.range.value = String(idx);
    sheetEl.jump.value = String(page);
  }
  const key = `${doc}:${page}`;
  const src = man.pages[key];
  const note = man.notes?.[key];
  const extra = q.sources.filter((s) => s.transcript || s.memo).map(sourceLine);
  // 설명은 슬라이드 이미지 위에 겹쳐 쓴다. 가려진 부분은 '설명 숨기기'로 볼 수 있고, 고른 상태는 쪽을 넘겨도 유지한다
  const hideNote = Boolean(sheetState.hideNote);
  const noteHTML = note
    ? `<p class="pagenote"${hideNote ? ' hidden' : ''}>${prose(note)}</p><button class="pagenote__toggle" type="button" data-note-toggle aria-pressed="${hideNote}">${hideNote ? '설명 보기' : '설명 숨기기'}</button>`
    : '';
  sheetEl.body.innerHTML = `<div class="page">${src ? `${noteHTML}<div class="page__state" data-page-loading>${skeleton(3)}</div><img alt="${esc(label)} ${page}쪽 원본" hidden>` : '<p class="page__state">이 내용에 연결된 원본 쪽이 없습니다.</p>'}</div>
    ${q.evidence ? `<p class="evidence">${esc(q.evidence)}</p>` : ''}
    ${q.transcriptExcerpt ? `<p class="evidence">${esc(q.transcriptExcerpt)}</p>` : ''}
    ${extra.length ? `<p class="faint">${extra.join('<br>')}</p>` : ''}`;
  sheetEl.body.scrollTop = 0;
  // 설명 숨기기/보기: 이미지를 다시 받지 않고 그 자리에서 바꾼다
  sheetEl.body.querySelector('[data-note-toggle]')?.addEventListener('click', (e) => {
    sheetState.hideNote = !sheetState.hideNote;
    sheetEl.body.querySelector('.pagenote').hidden = sheetState.hideNote;
    e.currentTarget.setAttribute('aria-pressed', String(sheetState.hideNote));
    e.currentTarget.textContent = sheetState.hideNote ? '설명 보기' : '설명 숨기기';
  });
  const img = sheetEl.body.querySelector('img');
  if (img) {
    img.addEventListener('load', () => {
      img.hidden = false;
      sheetEl.body.querySelector('[data-page-loading]')?.remove();
    });
    img.addEventListener('error', () => {
      const slot = sheetEl.body.querySelector('[data-page-loading]');
      if (slot) slot.textContent = '이미지를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 열어 주세요.';
    });
    img.src = src;
    // 다음 쪽을 미리 받아 두면 넘길 때 바로 보인다
    const nextSrc = man.pages[`${doc}:${pages[idx + 1]}`];
    if (nextSrc) new Image().src = nextSrc;
  }
}

// 녹음·메모 출처를 파일 이름 대신 읽기 쉬운 말로: '수업 녹음 12/02 10:30', '참고: 12/06 최종 공지의 …'
function sourceLine(s) {
  if (s.transcript) {
    const d = s.transcript.match(/(\d{2})(\d{2})(\d{2})/);
    return `수업 녹음${d ? ` ${d[2]}/${d[3]}` : ''}${s.time ? ` ${esc(s.time)}` : ''}`;
  }
  return `참고: ${esc(s.memo.replace(/\s*\((?:data|src|tools|pages)\/[^)]*\)/g, ''))}`;
}

function goTo(idx) {
  if (!sheetState) return;
  const { pages } = sheetState;
  if (idx < 0 || idx >= pages.length || pages[idx] === sheetState.page) return;
  sheetState.page = pages[idx];
  renderSheet();
}
const step = (d) => sheetState && goTo(sheetState.pages.indexOf(sheetState.page) + d);

sheet.querySelector('[data-close]').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', (e) => {
  if (e.target === sheet) sheet.close();
});
sheetEl.prev.addEventListener('click', () => step(-1));
sheetEl.next.addEventListener('click', () => step(1));
sheetEl.jump.addEventListener('change', () => goTo(sheetState.pages.indexOf(+sheetEl.jump.value)));
sheetEl.range.addEventListener('input', () => showPosition(+sheetEl.range.value));
sheetEl.range.addEventListener('change', () => goTo(+sheetEl.range.value));
sheet.addEventListener('keydown', (e) => {
  if (e.target.closest('select, input')) return;
  if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
});

// ---------- data, probe ----------
function dataView() {
  return `<div class="head"><h1>기록</h1><p>진행 기록을 다른 기기로 옮기거나 백업합니다.</p></div>
  <section class="section"><h2>내보내기</h2><textarea class="area" readonly data-export aria-label="내보낸 기록">${esc(store.exportAll())}</textarea><div class="actions"><button class="cmd cmd--quiet" type="button" data-copy>복사</button><span class="faint" data-copy-status aria-live="polite"></span></div></section>
  <section class="section"><h2>가져오기</h2><div class="field"><label for="imp">내보낸 기록을 붙여 넣으세요</label><textarea class="area" id="imp" data-import></textarea></div><div class="actions"><button class="cmd" type="button" data-do-import>가져오기</button><span data-import-status aria-live="polite"></span></div></section>
  <footer class="colophon"><a href="#/probe">진단</a></footer>`;
}

function probeView() {
  const standalone = matchMedia('(display-mode: standalone)').matches;
  return `<div class="head"><h1>진단</h1><p>폰에서 기록이 유지되는지 확인하는 화면입니다.</p></div>
  <table class="register"><tbody>
    <tr><th>카운터</th><td class="num" data-count>${store.probeCount()}</td></tr>
    <tr><th>빌드</th><td class="num">${esc(BUILD)}</td></tr>
    <tr><th>실행 방식</th><td>${standalone ? '홈 화면 앱' : '브라우저 탭'}</td></tr>
    <tr><th>저장소 보존</th><td data-persist>확인 중</td></tr>
  </tbody></table>
  <div class="actions section"><button class="cmd" type="button" data-inc>카운터 +1</button></div>`;
}

function wireMisc() {
  app.querySelector('[data-copy]')?.addEventListener('click', async () => {
    const t = app.querySelector('[data-export]');
    try {
      await navigator.clipboard.writeText(t.value);
      app.querySelector('[data-copy-status]').textContent = '복사했습니다.';
    } catch {
      t.select();
      app.querySelector('[data-copy-status]').textContent = '복사가 막혀 있습니다. 선택된 글을 길게 눌러 복사하세요.';
    }
  });
  app.querySelector('[data-do-import]')?.addEventListener('click', () => {
    const status = app.querySelector('[data-import-status]');
    try {
      const n = store.importAll(app.querySelector('[data-import]').value);
      status.textContent = `${n}개 과목 기록을 가져왔습니다.`;
    } catch (err) {
      status.textContent = `가져오지 못했습니다: ${err.message}`;
    }
  });
  app.querySelector('[data-inc]')?.addEventListener('click', () => {
    app.querySelector('[data-count]').textContent = store.probeIncrement();
  });
  const persist = app.querySelector('[data-persist]');
  if (persist) store.requestPersist().then((ok) => (persist.textContent = ok ? '보존됨' : '보존 요청 거절 또는 미지원'));
}

// ---------- router ----------
let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const params = new URLSearchParams(query);
  const [a, b, c] = path.split('/');
  setDock(!a || a === 'learn' ? 'learn' : a === 'data' || a === 'probe' ? 'data' : 'exam');
  app.setAttribute('aria-busy', 'true');
  app.innerHTML = skeleton();
  let html;
  try {
    if (!a) html = await learnView(null);
    else if (a === 'learn' && c) html = await noteView(b, decodeURIComponent(c));
    else if (a === 'learn') html = await learnView(b, params.get('u') || '');
    else if (a === 'exam') html = await examHome();
    else if (a === 'probe') html = probeView();
    else if (a === 'data') html = dataView();
    else if (b === 'drill') html = await questionView(a, null, params.get('p') || '');
    else if (b === 'q' && c) html = await questionView(a, decodeURIComponent(c));
    else html = await subjectView(a);
  } catch (err) {
    html = errorState('데이터를 불러오지 못했습니다', navigator.onLine ? `서버 응답을 읽지 못했습니다 (${err.message}).` : '인터넷에 연결되어 있지 않습니다. 연결한 뒤 다시 시도해 주세요.', location.hash || '#/');
  }
  if (seq !== routeSeq) return; // 그사이 다른 화면으로 이동함
  app.innerHTML = html;
  app.removeAttribute('aria-busy');
  document.documentElement.classList.add('ready');
  wireQuestion();
  wireNote();
  wireMisc();
  app.querySelector('[data-retry]')?.addEventListener('click', (e) => {
    e.preventDefault();
    cache.subjects = null;
    cache.manifest = null;
    cache.data = {};
    route();
  });
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
route();

// ---------- online only ----------
// 앱은 온라인 전용이다. 예전 버전이 설치한 서비스 워커와 캐시가 남아 있으면 지운다(옛 화면이 계속 뜨는 문제 방지).
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
}
if ('caches' in window) {
  caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
}
store.requestPersist();
