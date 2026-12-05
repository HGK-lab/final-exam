import { pick, record, summary } from './queue.js';
import * as store from './store.js';

const BUILD = document.querySelector('meta[name="build"]')?.content || 'dev';
const PAGES_CACHE = 'pages-v1';
const app = document.getElementById('app');
const cache = { subjects: null, manifest: null, data: {} };
let sw = { reg: null, waiting: null };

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
const norm = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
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

function setTabs(current) {
  document.querySelectorAll('.subjtab').forEach((a) => {
    if (a.dataset.subject === current) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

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
async function home() {
  setTabs(null);
  const list = await subjects();
  const rows = await Promise.all(
    list.map(async (s) => {
      const d = await subjectData(s.id);
      const sum = summary(d.questions, store.load(s.id));
      return `<tr><td><a href="#/${s.id}">${esc(s.name)}</a><div class="faint">${esc(s.scope)}</div></td><td class="num">${d.questions.length}</td><td class="num">${sum.seen}</td><td class="num">${sum.answered ? `${pct(sum.right, sum.answered)}%` : '–'}</td></tr>`;
    }),
  );
  return `<div class="head"><h1>기말 학습</h1><p>교수가 짚은 출제 포인트를 시험과 같은 형식으로 반복합니다.</p></div>
  <div class="scrollx"><table class="register"><caption>과목 레지스터</caption><thead><tr><th>과목</th><th class="num">문제</th><th class="num">푼 문제</th><th class="num">정답률</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
  <footer class="colophon"><a href="#/data">기록 백업</a><a href="#/probe">진단</a></footer>`;
}

async function subjectView(id) {
  setTabs(id);
  const s = (await subjects()).find((x) => x.id === id);
  if (!s) return errorState('없는 과목입니다', `주소의 과목 이름(${id})을 찾지 못했습니다.`, '#/');
  const d = await subjectData(id);
  const st = store.load(id);
  const sum = summary(d.questions, st);
  if (!d.questions.length) {
    return `<div class="head"><h1>${esc(s.short)}</h1><p>${esc(s.scope)}</p></div>
    <section class="state"><h2>문제 준비 중</h2><p>이 과목의 예상문제는 아직 만들어지지 않았습니다. 출제 포인트가 확정되면 여기에 쌓입니다.</p><div class="actions"><a class="cmd cmd--quiet" href="#/">다른 과목 보기</a></div></section>`;
  }
  const byPoint = new Map(d.points.map((p) => [p.id, []]));
  d.questions.forEach((q) => q.pointIds.forEach((pid) => byPoint.get(pid)?.push(q)));
  const lastOf = (qs) => {
    const hs = qs.map((q) => st.q[q.id]).filter((r) => r && r.h.length).sort((a, b) => b.t - a.t);
    return hs.length ? { right: '맞음', unsure: '헷갈림', wrong: '틀림' }[hs[0].h[hs[0].h.length - 1]] : '–';
  };
  const rows = d.points
    .map((p) => {
      const qs = byPoint.get(p.id) || [];
      const pr = { must: '반드시', high: '강조', normal: '일반' }[p.priority] || p.priority;
      const tent = p.status === 'tentative' ? ' <span class="flag flag--plain">미확정 범위</span>' : '';
      return `<tr><td class="num">${esc(p.id)}</td><td>${esc(p.title)}${tent}</td><td>${pr}</td><td class="num">${qs.length}</td><td>${lastOf(qs)}</td></tr>`;
    })
    .join('');
  return `<div class="head"><h1>${esc(s.short)}</h1><p>${esc(s.scope)}</p><p>${esc(s.format)}</p></div>
  <div class="actions"><a class="cmd" href="#/${id}/drill">문제 풀기</a><button class="cmd cmd--quiet" type="button" data-offline="${id}">오프라인 저장</button></div>
  <p class="faint" data-offline-status="${id}" aria-live="polite"></p>
  ${dimension(sum.seen, sum.total, '푼 문제', '전체 문제')}
  <section class="section"><h2>출제 포인트 레지스터</h2><div class="scrollx"><table class="register"><thead><tr><th class="num">번호</th><th>포인트</th><th>비중</th><th class="num">문제</th><th>최근</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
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
      const good = [b.answer, ...(b.accept || [])].some((a) => norm(a) === norm(el.value));
      el.dataset.state = good ? 'right' : 'wrong';
      if (!good) ok = false;
    });
    return ok ? 'right' : 'wrong';
  }
  if (q.type === 'enumerate') {
    const canon = (v) => {
      const n = norm(v);
      for (const a of q.answerSet) {
        if (norm(a) === n || (q.synonyms?.[a] || []).some((s) => norm(s) === n)) return a;
      }
      return null;
    };
    const got = new Set([...root.querySelectorAll('[data-enum]')].map((el) => canon(el.value)).filter(Boolean));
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

async function questionView(id, qid) {
  setTabs(id);
  const d = await subjectData(id);
  if (!d.questions.length) return subjectView(id);
  const st = store.load(id);
  const q = qid ? d.questions.find((x) => x.id === qid) : pick(d.questions, st, Date.now(), { mustIds: mustIds(d) });
  if (!q) return errorState('문제를 찾지 못했습니다', `${qid} 번호의 문제가 이 과목에 없습니다. 범위가 바뀌어 빠진 문제일 수 있습니다.`, `#/${id}`);
  const tags = [`<span class="flag">AI 예상문제</span>`, q.reviewed ? '' : `<span class="flag">미검토</span>`, d.points.some((p) => q.pointIds.includes(p.id) && p.status === 'tentative') ? `<span class="flag">미확정 범위</span>` : '', `<span class="flag flag--plain">${TYPE_LABEL[q.type] || q.type}</span>`, `<span class="flag flag--plain num">${esc(q.id)}</span>`].join('');
  return `<article class="qfig" data-qid="${esc(q.id)}" data-subject="${id}">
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
      location.hash = `#/${subject}/drill?t=${st.turn}`;
    }),
  );
  art.querySelector('[data-source]').addEventListener('click', () => openSource(q));
}

function alertSaveFailed() {
  const t = document.getElementById('toast');
  t.querySelector('span').textContent = '기록을 저장하지 못했습니다. 저장 공간을 확인하고 기록 백업을 해 두세요.';
  t.querySelector('button').hidden = true;
  t.hidden = false;
}

// ---------- original page sheet ----------
const sheet = document.getElementById('source');
let sheetState = null;

async function openSource(q) {
  const man = await manifest();
  const pageSources = q.sources.filter((s) => s.doc && s.page);
  sheetState = { q, man, doc: pageSources[0]?.doc, page: pageSources[0]?.page };
  renderSheet();
  if (!sheet.open) sheet.showModal();
}

function renderSheet() {
  const { q, man, doc, page } = sheetState;
  const label = man.docs[doc]?.label || doc;
  const pagesOfDoc = Object.keys(man.pages).filter((k) => k.startsWith(`${doc}:`)).map((k) => +k.split(':')[1]).sort((a, b) => a - b);
  const idx = pagesOfDoc.indexOf(page);
  const src = man.pages[`${doc}:${page}`];
  const body = sheet.querySelector('.sheet__body');
  sheet.querySelector('.sheet__title').textContent = `${label} ${page}쪽`;
  sheet.querySelector('[data-prev]').disabled = idx <= 0;
  sheet.querySelector('[data-next]').disabled = idx < 0 || idx >= pagesOfDoc.length - 1;
  const notes = q.sources.filter((s) => s.transcript || s.memo).map((s) => (s.transcript ? `녹음 ${esc(s.transcript)} ${esc(s.time)}` : `메모: ${esc(s.memo)}`));
  body.innerHTML = `<div class="page">${src ? `<div class="page__state" data-page-loading>${skeleton(3)}</div><img alt="${esc(label)} ${page}쪽 원본" hidden>` : `<p class="page__state">이 쪽의 이미지가 아직 없습니다.</p>`}</div>
    <p class="evidence">${esc(q.evidence)}</p>
    ${q.transcriptExcerpt ? `<p class="evidence">${esc(q.transcriptExcerpt)}</p>` : ''}
    ${notes.length ? `<p class="faint">${notes.join('<br>')}</p>` : ''}`;
  const img = body.querySelector('img');
  if (img) {
    img.addEventListener('load', () => {
      img.hidden = false;
      body.querySelector('[data-page-loading]')?.remove();
    });
    img.addEventListener('error', () => {
      body.querySelector('[data-page-loading]').textContent = navigator.onLine
        ? '이미지를 불러오지 못했습니다. 인터넷이 끊겼다면 연결된 상태에서 과목 화면의 오프라인 저장을 먼저 눌러 주세요.'
        : '오프라인입니다. 과목 화면에서 오프라인 저장을 하면 원본을 볼 수 있습니다.';
    });
    img.src = src;
  }
  sheetState.pagesOfDoc = pagesOfDoc;
}

sheet.querySelector('[data-close]').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', (e) => {
  if (e.target === sheet) sheet.close();
});
for (const [sel, step] of [['[data-prev]', -1], ['[data-next]', 1]]) {
  sheet.querySelector(sel).addEventListener('click', () => {
    const i = sheetState.pagesOfDoc.indexOf(sheetState.page) + step;
    if (i >= 0 && i < sheetState.pagesOfDoc.length) {
      sheetState.page = sheetState.pagesOfDoc[i];
      renderSheet();
    }
  });
}

// ---------- offline save ----------
async function offlineStatus(id) {
  const el = app.querySelector(`[data-offline-status="${id}"]`);
  if (!el || !('caches' in window)) return;
  const man = await manifest();
  const urls = Object.entries(man.pages).filter(([k]) => man.docs[k.split(':')[0]]?.subject === id).map(([, v]) => v);
  const c = await caches.open(PAGES_CACHE);
  let have = 0;
  for (const u of urls) if (await c.match(u)) have += 1;
  el.textContent = urls.length ? `원본 쪽 ${have} / ${urls.length}장 저장됨` : '이 과목은 원본 쪽 이미지가 아직 없습니다.';
  return { urls, have };
}

async function offlineSave(id, btn) {
  if (!('caches' in window)) return;
  const el = app.querySelector(`[data-offline-status="${id}"]`);
  const { urls } = await offlineStatus(id);
  btn.setAttribute('aria-busy', 'true');
  btn.disabled = true;
  const c = await caches.open(PAGES_CACHE);
  let done = 0;
  let failed = 0;
  for (const u of urls) {
    try {
      if (!(await c.match(u))) await c.add(new Request(u, { cache: 'reload' }));
    } catch {
      failed += 1;
    }
    done += 1;
    el.textContent = `원본 쪽 저장 중 ${done} / ${urls.length}`;
  }
  btn.removeAttribute('aria-busy');
  btn.disabled = false;
  el.textContent = failed ? `${failed}장을 저장하지 못했습니다. 온라인에서 다시 눌러 주세요.` : `원본 쪽 ${urls.length}장 모두 저장됨. 오프라인에서도 원본 보기가 열립니다.`;
}

// ---------- data, probe ----------
function dataView() {
  setTabs(null);
  return `<div class="head"><h1>기록</h1><p>진행 기록을 다른 기기로 옮기거나 백업합니다.</p></div>
  <section class="section"><h2>내보내기</h2><textarea class="area" readonly data-export aria-label="내보낸 기록">${esc(store.exportAll())}</textarea><div class="actions"><button class="cmd cmd--quiet" type="button" data-copy>복사</button><span class="faint" data-copy-status aria-live="polite"></span></div></section>
  <section class="section"><h2>가져오기</h2><div class="field"><label for="imp">내보낸 기록을 붙여 넣으세요</label><textarea class="area" id="imp" data-import></textarea></div><div class="actions"><button class="cmd" type="button" data-do-import>가져오기</button><span data-import-status aria-live="polite"></span></div></section>`;
}

function probeView() {
  setTabs(null);
  const standalone = matchMedia('(display-mode: standalone)').matches;
  return `<div class="head"><h1>진단</h1><p>폰에서 기록이 유지되는지 확인하는 화면입니다.</p></div>
  <table class="register"><tbody>
    <tr><th>카운터</th><td class="num" data-count>${store.probeCount()}</td></tr>
    <tr><th>빌드</th><td class="num">${esc(BUILD)}</td></tr>
    <tr><th>실행 방식</th><td>${standalone ? '홈 화면 앱' : '브라우저 탭'}</td></tr>
    <tr><th>서비스 워커</th><td data-sw>${navigator.serviceWorker?.controller ? '작동 중' : '아직 없음'}</td></tr>
    <tr><th>저장소 보존</th><td data-persist>확인 중</td></tr>
    <tr><th>네트워크</th><td>${navigator.onLine ? '온라인' : '오프라인'}</td></tr>
  </tbody></table>
  <div class="actions section"><button class="cmd" type="button" data-inc>카운터 +1</button></div>`;
}

function wireMisc() {
  app.querySelector('[data-offline]')?.addEventListener('click', (e) => offlineSave(e.currentTarget.dataset.offline, e.currentTarget));
  const off = app.querySelector('[data-offline]');
  if (off) offlineStatus(off.dataset.offline);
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
  const hash = location.hash.replace(/^#\/?/, '').split('?')[0];
  const [a, b, c] = hash.split('/');
  app.setAttribute('aria-busy', 'true');
  app.innerHTML = skeleton();
  let html;
  try {
    if (!a) html = await home();
    else if (a === 'probe') html = probeView();
    else if (a === 'data') html = dataView();
    else if (b === 'drill') html = await questionView(a);
    else if (b === 'q' && c) html = await questionView(a, decodeURIComponent(c));
    else html = await subjectView(a);
  } catch (err) {
    html = errorState('데이터를 불러오지 못했습니다', navigator.onLine ? `서버 응답을 읽지 못했습니다 (${err.message}).` : '오프라인이고, 이 화면의 데이터가 아직 저장되지 않았습니다. 온라인에서 한 번 열어 주세요.', location.hash || '#/');
  }
  if (seq !== routeSeq) return; // 그사이 다른 화면으로 이동함
  app.innerHTML = html;
  app.removeAttribute('aria-busy');
  document.documentElement.classList.add('ready');
  wireQuestion();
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

// ---------- service worker, update toast ----------
const toast = document.getElementById('toast');
function showUpdate(worker) {
  sw.waiting = worker;
  toast.hidden = false;
}
// 새로고침은 사용자가 토스트를 눌러 업데이트를 요청했을 때만 한다(첫 설치 때 controllerchange 로 저절로 새로고침되지 않게).
let updateRequested = false;
toast.querySelector('button').addEventListener('click', () => {
  updateRequested = true;
  if (sw.waiting) sw.waiting.postMessage('SKIP_WAITING');
  else location.reload();
  toast.hidden = true;
});

if ('serviceWorker' in navigator) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || !updateRequested) return;
    reloaded = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
    sw.reg = reg;
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(w);
      });
    });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sw.reg?.update().catch(() => {});
  });
}
store.requestPersist();
