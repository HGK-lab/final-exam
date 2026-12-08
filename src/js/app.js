import { enumCanon, norm } from './grade.js';
import { forPoint, pick, record, summary } from './queue.js';
import * as store from './store.js';

const BUILD = document.querySelector('meta[name="build"]')?.content || 'dev';
const app = document.getElementById('app');
const cache = { subjects: null, manifest: null, data: {} };

const TYPE_LABEL = {
  mcq: '객관식',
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
// 화면 글(노트, 문제, 보기, 제목). esc() 한 뒤 줄바꿈 자리를 다듬는다
//   줄이 갈리면 안 되는 자리에 WORD JOINER(U+2060): 괄호 앞 기본값(디폴트값), 괄호·세미콜론 뒤 조사 onKey()와, setOnClickListener(this);처럼, 가운뎃점 앞뒤 생성·중단, 꺾쇠 안쪽 <키, 값>
//   긴 코드 이름은 메서드 호출 사이(getSettings(). 뒤)와 문자열 인자 앞(loadUrl( 뒤)에서만 접히게 <wbr>
//   괄호가 붙은 짧은 코드 낱말(start()로, run()을), 출처 표기((강조 모음 13쪽), 교안 72쪽, (교수님 설명)), 예제 번호(예제 13-3)는 한 줄에 둔다
//   끝 낱말이 짧으면(때문, 반환) 앞 낱말과 줄바꿈 없는 공백으로 이어 마지막 줄에 혼자 남지 않게 한다. 둘을 합쳐 22자가 넘으면 넘칠 수 있어 그대로 둔다
//   코드 이름 끝 밑줄 뒤 조사(Guide_부터), 수와 세는 말(세 번째, 두 가지), 할 수 있다·쓸 수 없는 묶음, O 또는 X는 WORD JOINER나 줄바꿈 없는 공백으로 붙인다
//   속성값에는 쓰지 않는다(HTML이 들어간다)
const WJ = '\u2060';
const prose = (s) => esc(s)
  .replace(/(\S+) (\S{1,6})$/, (m, a, b) => (a.length + b.length <= 22 ? `${a}\u00a0${b}` : m))
  .replace(/_(?=[가-힣])/g, `_${WJ}`)
  .replace(/(^|[^가-힣])(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) (번째|가지|개|번|줄|칸|쪽|문장|단계)/g, '$1$2\u00a0$3')
  .replace(/([가-힣]) 수 (있|없)/g, '$1\u00a0수\u00a0$2')
  .replace(/(^|[^A-Za-z])O 또는 X(?![A-Za-z])/g, '$1O\u00a0또는\u00a0X')
  .replace(/([^\s(])(?=\()/g, `$1${WJ}`)
  .replace(/([);\]])(?=[가-힣])/g, `$1${WJ}`)
  .replace(/(\S)·(?=\S)/g, `$1${WJ}·${WJ}`)
  .replace(/&lt;(?=\S)/g, `&lt;${WJ}`)
  .replace(/(\S)&gt;/g, `$1${WJ}&gt;`)
  .replace(/\)\.(?=[A-Za-z])/g, ').<wbr>')
  .replace(/\((?=&quot;)/g, '(<wbr>')
  .replace(/[^\s<>]*\([^\s<>]*?\)[^\s<>]*/g, (m) => (m.length <= 28 ? `<span class="nowrap">${m}</span>` : m))
  .replace(/\(?(?:강조 모음|교안) \d+(?:~\d+)?쪽\)?[.,]?|\((?:교수님 설명|시험 예시|수업 실습|실습 코드|12\/06 공지)\)[.,]?/g, (m) => `<span class="nowrap">${m}</span>`)
  .replace(/(?:예제|그림) \d+-\d+|\d+-\d+/g, (m) => `<span class="nowrap">${m}</span>`);
const enc = encodeURIComponent;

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
// 마지막에 고른 과목: 학습 탭과 문제 탭이 같이 쓴다(예전 키는 학습 탭 전용이라 읽기만 한다)
const SUBJECT_KEY = 'final-exam:subject';
const OLD_SUBJECT_KEY = 'final-exam:learn-subject';

// 과목 고르기: 학습 화면과 문제 화면 안에 둔다. href(id) 가 각 과목의 주소를 만든다.
// 과목을 바꿔도 기록 칸을 새로 쌓지 않는다(data-replace). 폰의 뒤로 키가 과목 전환을 되짚지 않게.
function subjSwitch(list, current, href) {
  return `<nav class="subjtabs" aria-label="과목">${list
    .map((s) => `<a class="subjtab" href="${href(s.id)}" data-replace${s.id === current ? ' aria-current="page"' : ''}>${esc(s.short)}</a>`)
    .join('')}</nav>`;
}

// 화면 주소
const listHref = (id, unit = '') => `#/learn/${id}${unit ? `?u=${enc(unit)}` : ''}`;
const noteHref = (id, pid, unit = '') => `#/learn/${id}/${enc(pid)}${unit ? `?u=${enc(unit)}` : ''}`;
const unitsOf = (d) => [...new Set(d.points.map((p) => p.chapter).filter(Boolean))];
// 학습 목록 순서: 반드시 → 강조 → 일반, 같은 중요도는 교안 순서. unit 이 있으면 그 단원만
function noteOrder(d, unit) {
  return d.points
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => !unit || p.chapter === unit)
    .sort((a, b) => (PRIO_ORDER[a.p.priority] ?? 9) - (PRIO_ORDER[b.p.priority] ?? 9) || a.i - b.i)
    .map(({ p }) => p);
}

// 하단 탭: 홈, 학습, 문제, 설정
function setDock(section) {
  document.querySelectorAll('.dock__item').forEach((a) => {
    if (a.dataset.dock === section) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

// 포인트 하나의 최근 기록: 그 포인트 문제들 가운데 가장 최근에 푼 문제의 기록(같은 시각이면 앞 문제)
function lastRecord(qs, st) {
  let best = null;
  for (const q of qs) {
    const r = st.q[q.id];
    if (r && r.h.length && (!best || r.t > best.t)) best = r;
  }
  return best;
}
// 포인트 하나의 최근 결과: 최근 기록의 마지막 결과
function lastResult(qs, st) {
  const r = lastRecord(qs, st);
  return r ? r.h[r.h.length - 1] : null;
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

// ---------- navigation: 상단 바(뒤로, 홈), 기록 칸, 스크롤 ----------
// 브라우저 기록 한 칸마다 {h: 주소, d: 앱 안 깊이, y: 스크롤} 을 남기고, 깊이별 주소(trail)를 sessionStorage 에 둔다.
//   뒤로(상단 바): 앱 안에서 거쳐 온 칸이 있으면 브라우저 뒤로(그 화면의 스크롤까지 복원). 주소로 바로 열었으면 상위 화면으로 바꾼다.
//   홈(상단 바 홈, 하단 탭 홈): 기록에 홈 칸이 있으면 그 칸으로 돌아가고, 없으면 새로 연다.
//   문제 넘기기, 이웃 노트, 과목 탭, 단원 고르기는 칸을 새로 쌓지 않고 바꾼다(replace). 폰의 뒤로 키가 푼 문제를 하나씩 되짚지 않게.
const TRAIL_KEY = 'final-exam:trail';
const PENDING_KEY = 'final-exam:pending';
const HOME = '#/';
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
let lastStamp = null; // 마지막으로 그린 칸의 stamp
let replacing = false; // 다음 hashchange 가 replace 로 생긴 칸인지
// 지금 그리는 화면의 상단 바 설정. 화면 함수가 v.chrome 에 적는다. route 마다 새 객체라 그리는 도중 다른 화면으로 넘어가도 섞이지 않는다
let view = { chrome: {} };

const ss = {
  get(k) {
    try {
      return JSON.parse(sessionStorage.getItem(k));
    } catch {
      return null;
    }
  },
  set(k, val) {
    try {
      sessionStorage.setItem(k, JSON.stringify(val));
    } catch {
      /* 저장이 막혀도 이동은 된다 */
    }
  },
  del(k) {
    try {
      sessionStorage.removeItem(k);
    } catch {
      /* 무시 */
    }
  },
};
const here = () => location.hash || HOME;
const sameHash = (a, b) => {
  try {
    return decodeURIComponent(a) === decodeURIComponent(b);
  } catch {
    return a === b;
  }
};
const isHome = (h) => h === HOME;
const isLearnList = (h) => /^#\/learn\/[^/?]+(\?.*)?$/.test(h);
const isHub = (h) => /^#\/[^/?]+$/.test(h) && !/^#\/(learn|data|probe|exam)$/.test(h);
const depth = () => (Number.isInteger(history.state?.d) ? history.state.d : 0);
// 하단 탭의 첫 화면: 같은 탭을 다시 누르면 이 화면으로 돌아간다
const SECTION_ROOT = {
  home: { href: HOME, match: isHome },
  learn: { href: '#/learn', match: isLearnList },
  exam: { href: '#/exam', match: isHub },
  data: { href: '#/data', match: (h) => h === '#/data' },
};

// 지금 칸에 stamp 를 남긴다. 뒤로·앞으로 이동이나 새로 고침이면 남겨 둔 값(스크롤 포함)을 돌려준다
function stampEntry() {
  const h = here();
  const st = history.state;
  if (st && sameHash(st.h, h) && Number.isInteger(st.d)) {
    replacing = false;
    const trail = ss.get(TRAIL_KEY) || [];
    trail[st.d] = h;
    ss.set(TRAIL_KEY, trail);
    lastStamp = st;
    return { ...st, traversed: true };
  }
  const d = !lastStamp ? 0 : replacing ? lastStamp.d : lastStamp.d + 1;
  replacing = false;
  const stamp = { h, d, y: 0 };
  history.replaceState(stamp, '');
  const trail = (ss.get(TRAIL_KEY) || []).slice(0, d);
  trail[d] = h;
  ss.set(TRAIL_KEY, trail);
  lastStamp = stamp;
  return stamp;
}

function saveScroll() {
  const st = history.state;
  if (st && Number.isInteger(st.d) && sameHash(st.h, here())) history.replaceState({ ...st, y: Math.round(scrollY) }, '');
}
let scrollTimer = 0;
addEventListener(
  'scroll',
  () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(saveScroll, 200);
  },
  { passive: true },
);

// 지금 칸을 h 로 바꾼다(기록 칸이 늘지 않음)
function replaceTo(h) {
  if (sameHash(h, here())) {
    route();
    return;
  }
  replacing = true;
  location.replace(h);
}

// target 화면이 기록에 있으면 그 칸으로 돌아간다. 없으면 push 일 때 새로 열고, 아니면 지금 칸을 바꾼다
function navTo(target, { push = false, match = (h) => sameHash(h, target) } = {}) {
  const d = depth();
  const trail = ss.get(TRAIL_KEY) || [];
  for (let i = d - 1; i >= 0; i--) {
    if (trail[i] && match(trail[i])) {
      history.go(i - d);
      return;
    }
  }
  if (push) location.hash = target;
  else replaceTo(target);
}

// 위 화면(up) 칸으로 돌아간 뒤 그 칸을 target 으로 바꾼다. 결과 화면의 '다음 노트'가 기록을 [목록, 다음 노트]로 남긴다
function upThenReplace(up, target) {
  const d = depth();
  const trail = ss.get(TRAIL_KEY) || [];
  for (let i = d - 1; i >= 0; i--) {
    if (trail[i] && sameHash(trail[i], up)) {
      ss.set(PENDING_KEY, { to: target, d: i });
      history.go(i - d);
      return;
    }
  }
  replaceTo(target);
}

function goBack() {
  if (depth() > 0) history.back();
  else if (view.chrome.back) replaceTo(view.chrome.back);
}

// 링크 누름: 떠나는 화면의 스크롤을 남기고, data-replace / data-up / data-swap 링크는 기록 칸을 알맞게 다룬다
document.addEventListener(
  'click',
  (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    saveScroll();
    const href = a.getAttribute('href');
    if (a.dataset.dock) {
      if (a.getAttribute('aria-current') !== 'page') {
        if (a.dataset.dock !== 'home') return; // 다른 탭은 새 칸으로 연다
        // 홈 탭은 상단 바 홈과 같다: 지나온 기록에 홈 칸이 있으면 그 칸으로 돌아간다(뒤로 키가 홈 앞의 화면으로 간다)
        e.preventDefault();
        navTo(HOME, { push: true, match: isHome });
        return;
      }
      e.preventDefault();
      // 지금 탭의 첫 화면이면 맨 위로, 안쪽 화면이면 그 탭의 첫 화면으로
      if (!view.chrome.back) window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      else navTo(SECTION_ROOT[a.dataset.dock].href, { push: true, match: SECTION_ROOT[a.dataset.dock].match });
    } else if (a.dataset.swap) {
      e.preventDefault();
      upThenReplace(a.dataset.swap, href);
    } else if ('replace' in a.dataset) {
      e.preventDefault();
      replaceTo(href);
    } else if ('up' in a.dataset) {
      e.preventDefault();
      navTo(href);
    }
  },
  true,
);

// 상단 바: 첫 화면(홈, 각 탭 첫 화면)은 앱 이름과 오른쪽 화면 모드 버튼, 안쪽 화면은 뒤로 버튼, 화면 이름, 오른쪽 홈 버튼
const bar = {
  back: document.querySelector('[data-back]'),
  home: document.querySelector('[data-home]'),
  theme: document.querySelector('[data-theme-toggle]'),
  mark: document.querySelector('.mark'),
  title: document.querySelector('[data-title]'),
};
function applyChrome(c) {
  const deep = Boolean(c.back);
  bar.back.hidden = !deep;
  bar.mark.hidden = deep;
  bar.title.hidden = !deep;
  bar.title.textContent = c.title || '';
  bar.home.hidden = !deep;
  bar.theme.hidden = deep;
  document.title = c.title ? `${c.title} - 기말 학습` : '기말 학습';
}
bar.back.addEventListener('click', () => {
  saveScroll();
  goBack();
});
bar.home.addEventListener('click', () => {
  saveScroll();
  navTo(HOME, { push: true, match: isHome });
});

// 화면 모드: 기기 설정(기본), 밝게, 어둡게. 고른 값은 localStorage 에 두고 <html data-theme> 로 붙인다.
// 첫 그리기 전 적용은 index.html 머리 스크립트가 하고, 여기서는 바꾸기와 버튼·주소창 색 맞추기를 한다
const THEME_KEY = 'final-exam:theme';
const THEME_COLOR = { light: '#faf7ef', dark: '#1d1e15' };
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
let themeChoice = ['light', 'dark'].includes(document.documentElement.dataset.theme) ? document.documentElement.dataset.theme : '';
const isDark = () => (themeChoice ? themeChoice === 'dark' : darkQuery.matches);
function setTheme(t) {
  themeChoice = t;
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  try {
    if (t) localStorage.setItem(THEME_KEY, t);
    else localStorage.removeItem(THEME_KEY);
  } catch {
    /* 저장이 막혀 있으면 이번에 연 동안만 적용된다 */
  }
  syncTheme();
}
function syncTheme() {
  const dark = isDark();
  // 버튼은 '어두운 화면' 켜고 끄기: 밝을 때 달, 어두울 때 해 모양
  bar.theme.setAttribute('aria-pressed', String(dark));
  // 휴대폰 주소창 색: 고른 모드가 있으면 두 meta 모두 그 색, 기기 설정이면 media 별 원래 색
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute('content', themeChoice ? THEME_COLOR[themeChoice] : (m.getAttribute('media') || '').includes('dark') ? THEME_COLOR.dark : THEME_COLOR.light);
  });
  app.querySelectorAll('[data-theme-pick]').forEach((i) => (i.checked = i.value === themeChoice));
}
bar.theme.addEventListener('click', () => setTheme(isDark() ? 'light' : 'dark'));
darkQuery.addEventListener('change', syncTheme);
syncTheme();

// 문제 풀기 기록(이 탭에서만): 과목 전체 풀기는 session, 내용별 풀기는 pass
const sessionKey = (id) => `final-exam:session:${id}`;
const passKey = (id, pid) => `final-exam:pass:${id}:${pid}`;
function newSession(id, st) {
  const ses = { start: st.turn, n: 0, right: 0, unsure: 0, wrong: 0, items: [], pending: null };
  ss.set(sessionKey(id), ses);
  return ses;
}

const ICON = {
  prev: '<path d="M14.5 6l-6 6 6 6"/>',
  next: '<path d="M9.5 6l6 6-6 6"/>',
};
const icon = (name) => `<svg class="pager__icon" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
// 이웃 화면으로 가는 카드: 방향 글("다음 노트")과 그 화면의 제목
function pagerLink(dir, label, title, href, attrs = '') {
  return `<a class="pager__link pager__link--${dir}" href="${esc(href)}" ${attrs}><span class="pager__dir">${dir === 'prev' ? icon('prev') : ''}${esc(label)}${dir === 'next' ? icon('next') : ''}</span><span class="pager__title">${prose(title)}</span></a>`;
}

// ---------- screens ----------
async function subjectView(id, v = view) {
  const list = await subjects();
  const s = list.find((x) => x.id === id);
  if (!s) return errorState('없는 과목입니다', `주소의 과목 이름(${id})을 찾지 못했습니다.`, '#/exam');
  v.chrome = {};
  rememberSubject(id);
  const d = await subjectData(id);
  const st = store.load(id);
  const sum = summary(d.questions, st);
  const tabs = subjSwitch(list, id, (x) => `#/${x}`);
  if (!d.questions.length) {
    const other = list.find((x) => x.id !== id);
    return `${tabs}<div class="head"><h1>${esc(s.short)}</h1><p>${prose(s.scope)}</p></div>
    <section class="state"><h2>문제 준비 중</h2><p>이 과목의 예상문제는 아직 만들어지지 않았습니다. 시험 범위가 정리되면 여기에 쌓입니다.</p>${other ? `<div class="actions"><a class="cmd cmd--quiet" href="#/${other.id}" data-replace>다른 과목 보기</a></div>` : ''}</section>`;
  }
  // 내용별 문제(교안 순서): 누르면 그 내용 문제만 풀고 문제 탭 안에 머문다. 문제 없이 노트만 있는 내용은 노트를 연다
  const items = d.points
    .map((p) => {
      const qs = questionsOf(d, p.id);
      return pointItem(id, p, qs, st, { chapter: false, href: qs.length ? `#/${id}/drill?p=${enc(p.id)}` : noteHref(id, p.id) });
    })
    .join('');
  return `${tabs}<div class="head"><h1>${esc(s.short)}</h1><p>${prose(s.scope)}</p><p>${prose(s.format)}</p></div>
  <div class="actions"><a class="cmd" href="#/${id}/drill">문제 풀기</a></div>
  ${dimension(sum.seen, sum.total, '푼 문제', '전체 문제')}
  <section class="section"><h2>내용별 문제 <span class="num">${d.points.length}</span></h2><ul class="pointlist">${items}</ul></section>`;
}

// 공부할 내용 한 줄: 제목, 중요도, (과목), (단원), 문제 수, 최근 결과. href 는 학습 화면이면 노트, 문제 화면이면 그 내용 문제.
// subject 는 여러 과목을 섞어 보이는 홈의 '다시 볼 내용'에서만 넘긴다
function pointItem(id, p, qs, st, { chapter = true, href = noteHref(id, p.id), subject = '' } = {}) {
  const last = lastResult(qs, st);
  return `<li><a class="pointlist__item" href="${esc(href)}">
    <span class="pointlist__title">${prose(p.title)}</span>
    <span class="pointlist__meta"><span class="flag${p.priority === 'must' ? '' : ' flag--plain'}">${esc(PRIO[p.priority] || p.priority)}</span>${subject ? `<span class="pointlist__fact">${esc(subject)}</span>` : ''}${chapter && p.chapter ? `<span class="pointlist__fact">${esc(p.chapter)}</span>` : ''}<span class="pointlist__fact"><span class="num">${qs.length}</span>문제</span>${p.summary ? '' : '<span class="pointlist__fact">노트 준비 중</span>'}<span class="pointlist__last"${last ? ` data-state="${last}"` : ''}>${last ? `최근 ${RESULT[last]}` : '아직 안 풂'}</span></span>
  </a></li>`;
}

// ---------- 홈: 이어서 보기, 과목, 다시 볼 내용 ----------
const HOME_WEAK_MAX = 5;
async function homeView(v = view) {
  v.chrome = {};
  const list = await subjects();
  const data = await Promise.all(list.map((s) => subjectData(s.id)));
  const states = list.map((s) => store.load(s.id));
  const sums = data.map((d, k) => summary(d.questions, states[k]));
  const total = sums.reduce((n, x) => n + x.total, 0);
  const seen = sums.reduce((n, x) => n + x.seen, 0);
  const nw = (n, unit) => `<span class="nowrap">${n}${unit}</span>`;
  const lead = seen
    ? `${nw(list.length, '과목')} ${nw(total, '문제')} 가운데 ${nw(seen, '문제')}를 풀었습니다.`
    : `${nw(list.length, '과목')} ${nw(total, '문제')}가 있습니다. 노트를 읽고 <span class="nowrap">문제로 확인해 보세요.</span>`;

  // 이어서 보기: 마지막에 연 노트가 지금 데이터에도 있을 때만
  let resume = '';
  const ln = lastNote();
  const at = ln ? list.findIndex((s) => s.id === ln.s) : -1;
  const lp = at >= 0 ? data[at].points.find((p) => p.id === ln.p) : null;
  if (lp) {
    const u = unitsOf(data[at]).includes(ln.u) ? ln.u : '';
    resume = `<nav class="pager pager--single pager--flush" aria-label="이어서 보기">${pagerLink('next', `${list[at].short} 노트 이어서 보기`, lp.title, noteHref(list[at].id, lp.id, u))}</nav>`;
  }

  // 다시 볼 내용: 최근 결과가 틀림이나 헷갈림인 내용, 최근에 푼 것부터
  const weak = [];
  list.forEach((s, k) => {
    for (const p of data[k].points) {
      const qs = questionsOf(data[k], p.id);
      const r = lastRecord(qs, states[k]);
      const res = r?.h[r.h.length - 1];
      if (res === 'wrong' || res === 'unsure') weak.push({ k, p, qs, t: r.t });
    }
  });
  weak.sort((a, b) => b.t - a.t);
  const weakBy = list.map((_, k) => weak.filter((w) => w.k === k).length);

  const cards = list
    .map((s, k) => {
      const sum = sums[k];
      const facts = [`<span class="nowrap">공부할 내용 <span class="num">${data[k].points.length}</span></span>`, weakBy[k] ? `<span class="nowrap">다시 볼 내용 <span class="num">${weakBy[k]}</span></span>` : ''].join('');
      const prog = sum.total
        ? `<div class="course__prog"><span>푼 문제</span><span class="num">${sum.seen} / ${sum.total}</span></div><div class="dim__line" role="img" aria-label="푼 문제 ${sum.seen}, 전체 문제 ${sum.total}"><span class="dim__fill" style="width:${((sum.seen / sum.total) * 100).toFixed(1)}%"></span></div>`
        : '<p class="faint">문제 준비 중</p>';
      return `<article class="course"><h3 class="course__name">${esc(s.name)}</h3><p class="course__facts">${facts}</p>${prog}<div class="course__acts"><a class="cmd cmd--quiet" href="${esc(listHref(s.id))}">노트 보기</a>${sum.total ? `<a class="cmd" href="#/${esc(s.id)}/drill">문제 풀기</a>` : ''}</div></article>`;
    })
    .join('');

  const shown = weak.slice(0, HOME_WEAK_MAX);
  const weakList = weak.length
    ? `<section class="section"><h2>다시 볼 내용 <span class="num">${weak.length}</span></h2><p class="faint">최근 결과가 틀림이나 헷갈림인 내용입니다.${weak.length > shown.length ? ` <span class="nowrap">최근에 푼 ${shown.length}개만 보여 줍니다.</span>` : ''}</p><ul class="pointlist">${shown
        .map(({ k, p, qs }) => pointItem(list[k].id, p, qs, states[k], { chapter: false, subject: list[k].short }))
        .join('')}</ul></section>`
    : '';

  return `<div class="head"><h1>시험 준비</h1><p>${lead}</p></div>${resume}
  <section class="section"><h2>과목</h2><div class="courses">${cards}</div></section>${weakList}`;
}

// ---------- 학습: 과목 → 단원 → 포인트 목록 → 포인트 노트 ----------
function rememberSubject(id) {
  try {
    localStorage.setItem(SUBJECT_KEY, id);
  } catch {
    /* 저장이 막혀 있으면 다음에 첫 과목을 연다 */
  }
}
function lastSubject(list) {
  let id = null;
  try {
    id = localStorage.getItem(SUBJECT_KEY) || localStorage.getItem(OLD_SUBJECT_KEY);
  } catch {
    /* 무시 */
  }
  return list.some((s) => s.id === id) ? id : list[0]?.id;
}
// 마지막에 연 노트: 홈의 '이어서 보기' 카드가 쓴다. {s: 과목, p: 내용, u: 단원}
const LAST_NOTE_KEY = 'final-exam:last-note';
function rememberNote(id, pid, unit) {
  try {
    localStorage.setItem(LAST_NOTE_KEY, JSON.stringify({ s: id, p: pid, u: unit }));
  } catch {
    /* 저장이 막혀 있으면 홈에 이어서 보기 카드가 없다 */
  }
}
function lastNote() {
  try {
    const n = JSON.parse(localStorage.getItem(LAST_NOTE_KEY));
    return n && typeof n.s === 'string' && typeof n.p === 'string' ? n : null;
  } catch {
    return null;
  }
}

async function learnView(id, unit, v = view) {
  const list = await subjects();
  if (!id) id = lastSubject(list);
  const s = list.find((x) => x.id === id);
  if (!s) return errorState('없는 과목입니다', `주소의 과목 이름(${id})을 찾지 못했습니다.`, '#/');
  v.chrome = {};
  rememberSubject(id);
  const d = await subjectData(id);
  const st = store.load(id);
  const units = unitsOf(d);
  const cur = units.includes(unit) ? unit : '';
  const top = `${subjSwitch(list, id, (x) => `#/learn/${x}`)}<div class="head"><h1>학습</h1><p>${prose(s.scope)}</p></div>`;
  if (!d.points.length) {
    const other = list.find((x) => x.id !== id);
    return `${top}<section class="state"><h2>공부할 내용 준비 중</h2><p>이 과목은 공부할 내용이 아직 정리되지 않았습니다. 범위가 확정되면 내용과 노트가 여기에 쌓입니다.</p>${other ? `<div class="actions"><a class="cmd cmd--quiet" href="#/learn/${other.id}" data-replace>다른 과목 보기</a></div>` : ''}</section>`;
  }
  const unitLink = (u, label) => `<a class="unitpick__opt" href="${esc(listHref(id, u))}" data-replace${u === cur ? ' aria-current="true"' : ''}>${esc(label)}</a>`;
  const picker = units.length ? `<nav class="unitpick" aria-label="단원">${unitLink('', '전체')}${units.map((u) => unitLink(u, u)).join('')}</nav>` : '';
  // 노트 주소에 단원을 붙여 둔다: 노트의 이전·다음과 뒤로 가기가 이 목록(같은 단원) 순서를 따른다
  const order = noteOrder(d, cur);
  const shown = order.map((p) => pointItem(id, p, questionsOf(d, p.id), st, { href: noteHref(id, p.id, cur) })).join('');
  return `${top}${picker}<section class="section"><h2>공부할 내용 <span class="num">${order.length}</span></h2><ul class="pointlist">${shown}</ul></section>`;
}

function keyCode(k) {
  const hl = new Set(k.hl || []);
  return `<pre class="code" aria-label="핵심 코드">${k.code
    .split('\n')
    .map((l, i) => `<span class="code__l${hl.has(i + 1) ? ' code__l--hl' : ''}">${esc(l) || ' '}</span>`)
    .join('')}</pre>`;
}

async function noteView(id, pid, unit = '', v = view) {
  const list = await subjects();
  const s = list.find((x) => x.id === id);
  if (!s) return errorState('없는 과목입니다', `주소의 과목 이름(${id})을 찾지 못했습니다.`, '#/');
  const d = await subjectData(id);
  const u = unitsOf(d).includes(unit) ? unit : '';
  v.chrome = { title: `${s.short} 노트`, back: listHref(id, u) };
  const p = d.points.find((x) => x.id === pid);
  if (!p) return errorState('이 내용을 찾지 못했습니다', '주소의 내용이 이 과목에 없습니다. 범위가 바뀌어 빠졌을 수 있습니다.', listHref(id, u));
  rememberSubject(id);
  rememberNote(id, p.id, u);
  const qs = questionsOf(d, p.id);
  const last = lastResult(qs, store.load(id));
  const tags = [
    `<span class="flag${p.priority === 'must' ? '' : ' flag--plain'}">${esc(PRIO[p.priority] || p.priority)}</span>`,
    p.chapter ? `<span class="flag flag--plain">${esc(p.chapter)}</span>` : '',
    p.status === 'tentative' ? '<span class="flag flag--plain">미확정 범위</span>' : '',
  ].join('');
  const parts = [];
  const lead = p.summary ? `<p class="leaf__lead">${prose(p.summary)}</p>` : '';
  // 핵심 코드가 있으면 코드를 먼저 보이고 그 아래에 설명. 코드가 없으면 설명이 제목 바로 아래
  if (p.keyLines?.code) parts.push(`<section class="leaf__part leaf__part--code"><h2>핵심 코드</h2>${keyCode(p.keyLines)}${lead}</section>`);
  else if (lead) parts.push(lead);
  if (p.table?.rows?.length) {
    parts.push(`<section class="leaf__part"><h2>정리 표</h2><div class="scrollx"><table class="register leaf__table"><thead><tr>${p.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${p.table.rows
      .map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td${p.table.head.length > 2 ? ` data-label="${esc(p.table.head[i])}"` : ''}>${prose(c)}</td>`)).join('')}</tr>`)
      .join('')}</tbody></table></div></section>`);
  }
  if (p.steps?.length) parts.push(`<section class="leaf__part"><h2>순서 정리</h2><ol class="leaf__seq">${p.steps.map((x) => `<li>${prose(x)}</li>`).join('')}</ol></section>`);
  if (p.memorize?.length) parts.push(`<section class="leaf__part"><h2>외울 것</h2><ul class="leaf__keep">${p.memorize.map((x) => `<li>${prose(x)}</li>`).join('')}</ul></section>`);
  const body = parts.length
    ? parts.join('')
    : '<section class="state"><h2>노트 준비 중</h2><p>이 내용의 노트는 아직 원본에서 정리되지 않았습니다. 원본 보기로 교안 쪽을 먼저 볼 수 있습니다.</p></section>';
  const drill = qs.length
    ? `<a class="cmd" href="${esc(`#/${id}/drill?p=${enc(p.id)}&via=note${u ? `&u=${enc(u)}` : ''}`)}">이 내용 문제 풀기 <span class="num">${qs.length}</span></a>`
    : p.noteOnly
      ? '' // 30문제 상한 때문에 노트만 두는 포인트
      : '<button class="cmd" type="button" disabled>이 내용 문제 준비 중</button>';
  // 이웃 노트: 목록에서 보던 순서(단원을 골랐으면 그 단원 안) 그대로. 지금 칸을 바꾸므로 뒤로 가면 목록이 나온다
  const order = noteOrder(d, u);
  const k = order.findIndex((x) => x.id === p.id);
  const prev = k > 0 ? order[k - 1] : null;
  const next = k >= 0 ? order[k + 1] : null;
  const pager = `<nav class="pager" aria-label="이전 노트와 다음 노트">${prev ? pagerLink('prev', '이전 노트', prev.title, noteHref(id, prev.id, u), 'data-replace') : '<span></span>'}${
    next ? pagerLink('next', '다음 노트', next.title, noteHref(id, next.id, u), 'data-replace') : pagerLink('next', '마지막 노트', '목록으로', listHref(id, u), 'data-up')
  }</nav>`;
  return `<article class="leaf" data-point="${esc(p.id)}" data-subject="${id}">
    <div class="tags">${tags}${k >= 0 ? `<span class="flag flag--plain"><span class="num">${k + 1} / ${order.length}</span></span>` : ''}</div>
    <h1 class="leaf__title">${prose(p.title)}</h1>
    ${body}
    <div class="actions leaf__actions">${drill}<button class="cmd cmd--quiet" type="button" data-point-source>원본 보기</button></div>
    <p class="faint">${p.noteOnly ? '이 내용은 문제 없이 노트로만 봅니다.' : last ? `이 내용 최근 결과: <span class="pointlist__last" data-state="${last}">${RESULT[last]}</span>` : '이 내용 문제는 아직 풀지 않았습니다.'}</p>
    ${pager}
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

const codeBlock = (code) => `<pre class="code">${code.split('\n').map((l) => `<span class="code__l">${esc(l) || ' '}</span>`).join('')}</pre>`;
// 채점 뒤 고른 보기 옆에 붙는 표시. 색만으로 알리지 않게 글자로도 쓴다
const optKey = '<span class="opt__key" data-key hidden></span>';

function answerArea(q) {
  switch (q.type) {
    case 'code-blank':
      return `<pre class="code" aria-label="코드">${codeHTML(q)}</pre>`;
    case 'enumerate':
      return Array.from({ length: q.k }, (_, i) => `<div class="field"><label for="e${i}">${i + 1}</label><input class="input" id="e${i}" data-enum="${i}" autocomplete="off" spellcheck="false"></div>`).join('');
    case 'mcq':
    case 'mcq-not':
      return `${q.code ? codeBlock(q.code) : ''}${q.stem ? `<div class="qfig__stem">${prose(q.stem)}</div>` : ''}<fieldset class="opts"><legend class="visually-hidden">선택지</legend>${q.choices
        .map((c, i) => `<label class="opt"><input type="radio" name="mcq" value="${i}"><span><span class="num">${i + 1}</span> ${prose(c)}${optKey}</span></label>`)
        .join('')}</fieldset>`;
    case 'ox':
      return q.items
        .map(
          (it, i) => `<fieldset class="field fieldset"><legend>${i + 1}. ${prose(it.statement)}</legend><div class="actions">${['O', 'X']
            .map((v) => `<label class="opt opt--box"><input type="radio" name="ox${i}" value="${v}"><span><span class="num">${v}</span>${optKey}</span></label>`)
            .join('')}</div></fieldset>`,
        )
        .join('');
    case 'method-result':
      return `${q.code ? codeBlock(q.code) : ''}<div class="field"><label for="mr">실행 결과</label><input class="input" id="mr" autocomplete="off" autocapitalize="off" spellcheck="false"></div>`;
    case 'code-explain':
      return `${codeBlock(q.code)}${q.parts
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
  if (q.type === 'mcq' || q.type === 'mcq-not') {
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

// 객관식·O/X 채점 뒤: 정답 보기와 잘못 고른 보기를 표시한다(테두리 색과 '정답'·'고른 답' 글자)
function markAnswers(q, root) {
  const mark = (opt, right, chosen) => {
    const key = opt.querySelector('[data-key]');
    const state = right ? 'right' : chosen ? 'wrong' : '';
    if (state) opt.dataset.state = state;
    else delete opt.dataset.state;
    key.hidden = !state;
    key.textContent = right ? '정답' : chosen ? '고른 답' : '';
  };
  if (q.type === 'mcq' || q.type === 'mcq-not') {
    root.querySelectorAll('input[name="mcq"]').forEach((input) => mark(input.closest('.opt'), +input.value === q.answerIndex, input.checked));
  } else if (q.type === 'ox') {
    q.items.forEach((it, i) =>
      root.querySelectorAll(`input[name="ox${i}"]`).forEach((input) => mark(input.closest('.opt'), input.value === (it.answer ? 'O' : 'X'), input.checked)),
    );
  }
}

function answerKey(q) {
  switch (q.type) {
    case 'code-blank':
      return `<ul>${q.blanks.map((b, i) => `<li>빈칸 ${i + 1}: <code class="num">${esc(b.answer)}</code>${b.accept?.length ? ` (인정: ${b.accept.map((a) => `<code class="num">${esc(a)}</code>`).join(', ')})` : ''}</li>`).join('')}</ul>`;
    case 'enumerate':
      return `<ul>${q.answerSet.map((a) => `<li>${esc(a)}${q.synonyms?.[a]?.length ? ` (${q.synonyms[a].map(esc).join(', ')})` : ''}</li>`).join('')}</ul>`;
    case 'mcq':
    case 'mcq-not':
      return `<p>정답: <span class="num">${q.answerIndex + 1}</span>번. ${prose(q.choices[q.answerIndex])}</p>`;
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

// 문제 화면. 세 갈래:
//   과목 전체 풀기 #/과목/drill?t=차례: 간격 반복 큐(pick)가 고른다. 위 막대에 이번에 푼 수와 '그만 풀기'(→ 결과)
//   내용별 풀기 #/과목/drill?p=내용&i=번째: 그 내용 문제를 차례로 한 번씩. 위 막대에 i / n, 마지막 문제 뒤에는 결과 화면
//   문제 하나 #/과목/q/문제id
// 기록하면 지금 칸을 다음 문제로 바꾼다(replace). 그래서 상단 바 뒤로와 폰의 뒤로 키가 한 번에 풀기 전 화면으로 간다.
async function questionView(id, qid, pid, params, v = view) {
  const list = await subjects();
  const s = list.find((x) => x.id === id);
  if (!s) return errorState('없는 과목입니다', `주소의 과목 이름(${id})을 찾지 못했습니다.`, '#/exam');
  const d = await subjectData(id);
  if (!d.questions.length) return subjectView(id, v);
  rememberSubject(id);
  v.chrome = { title: `${s.short} 문제`, back: `#/${id}` };
  const point = pid ? d.points.find((x) => x.id === pid) : null;
  if (pid && !point) return errorState('이 내용을 찾지 못했습니다', '주소의 내용이 이 과목에 없습니다. 범위가 바뀌어 빠졌을 수 있습니다.', `#/${id}`);
  const st = store.load(id);
  const via = params.get('via') === 'note';
  const unit = params.get('u') || '';
  let q;
  let top;
  let extra = '';
  let last = false;
  if (point) {
    const pool = forPoint(d.questions, pid);
    if (!pool.length) return noteView(id, pid, unit, v);
    if (via) v.chrome.back = noteHref(id, pid, unit);
    if (!params.has('i')) ss.set(passKey(id, pid), { grades: {} }); // 이 내용 풀기를 처음부터 시작
    const i = Math.min(Math.max(0, parseInt(params.get('i'), 10) || 0), pool.length - 1);
    q = pool[i];
    last = i === pool.length - 1;
    const ctx = `${via ? '&via=note' : ''}${unit ? `&u=${enc(unit)}` : ''}`;
    extra = ` data-point="${esc(pid)}" data-index="${i}" data-last="${last}" data-ctx="${esc(ctx)}"`;
    top = `<div class="drillbar"><p class="drillbar__what">${prose(point.title)}</p><p class="drillbar__count"><span class="num">${i + 1} / ${pool.length}</span></p><div class="dim__line" role="img" aria-label="이 내용 문제 ${pool.length}개 가운데 ${i + 1}번째"><span class="dim__fill" style="width:${(((i + 1) / pool.length) * 100).toFixed(1)}%"></span></div></div>`;
  } else {
    let ses = ss.get(sessionKey(id));
    if (!ses || (!qid && !params.has('t'))) ses = newSession(id, st); // 과목 화면에서 '문제 풀기'로 새로 시작
    if (qid) q = d.questions.find((x) => x.id === qid);
    else {
      // 같은 차례에 다시 그리면(새로 고침, 관련 노트를 보고 돌아옴) 같은 문제를 낸다
      const kept = ses.pending?.turn === st.turn ? d.questions.find((x) => x.id === ses.pending.qid) : null;
      q = kept || pick(d.questions, st, Date.now(), { mustIds: mustIds(d) });
      ses.pending = q ? { turn: st.turn, qid: q.id } : null;
      ss.set(sessionKey(id), ses);
    }
    top = `<div class="drillbar"><p class="drillbar__count">이번에 푼 문제 <span class="num">${ses.n}</span></p><a class="cmd cmd--quiet drillbar__end" href="#/${id}/result" data-replace>그만 풀기</a></div>`;
  }
  if (!q) return errorState('문제를 찾지 못했습니다', '주소의 문제가 이 과목에 없습니다. 범위가 바뀌어 빠진 문제일 수 있습니다.', `#/${id}`);
  const tags = [`<span class="flag">AI 예상문제</span>`, q.reviewed ? '' : `<span class="flag">미검토</span>`, d.points.some((p) => q.pointIds.includes(p.id) && p.status === 'tentative') ? `<span class="flag">미확정 범위</span>` : '', `<span class="flag flag--plain">${TYPE_LABEL[q.type] || q.type}</span>`].join('');
  // 관련 노트: 노트에서 온 내용별 풀기는 뒤로가 곧 그 노트라 뺀다
  const noteLink = via ? '' : `<div class="actions"><a class="cmd cmd--quiet" href="${esc(noteHref(id, q.pointIds[0]))}">관련 노트 보기</a></div>`;
  return `${top}<article class="qfig" data-qid="${esc(q.id)}" data-subject="${id}"${extra}>
    <div class="tags">${tags}</div>
    <p class="qfig__prompt">${prose(q.prompt)}</p>
    <form class="qfig__form" data-form novalidate>${answerArea(q)}
      <div class="actions"><button class="cmd" type="submit">확인</button><button class="cmd cmd--quiet" type="button" data-source>원본 보기</button></div>
    </form>
    <div class="reveal" data-reveal hidden>
      <p class="outcome" data-verdict></p>
      ${answerKey(q)}
      <p class="evidence">${prose(q.evidence)}</p>
      ${noteLink}
      <p class="faint">이번 풀이를 어떻게 기록할까요? <span class="nowrap">${point && last ? '기록하면 이 내용 결과로 넘어갑니다.' : '기록하면 다음 문제로 넘어갑니다.'}</span></p>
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
    markAnswers(q, form);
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
      art.querySelectorAll('[data-grade]').forEach((x) => (x.disabled = true)); // 두 번 눌러 두 번 기록되지 않게
      const grade = b.dataset.grade;
      const st = store.load(subject);
      record(st, q, grade, Date.now());
      if (!store.save(subject, st)) alertSaveFailed();
      const pid = art.dataset.point;
      if (pid) {
        const pass = ss.get(passKey(subject, pid)) || { grades: {} };
        pass.grades[q.id] = grade;
        ss.set(passKey(subject, pid), pass);
        const ctx = art.dataset.ctx || '';
        replaceTo(art.dataset.last === 'true' ? `#/${subject}/result?p=${enc(pid)}${ctx}` : `#/${subject}/drill?p=${enc(pid)}&i=${+art.dataset.index + 1}${ctx}`);
      } else {
        const ses = ss.get(sessionKey(subject)) || newSession(subject, st);
        ses.n += 1;
        ses[grade] = (ses[grade] || 0) + 1;
        ses.items = [...(ses.items || []), { qid: q.id, grade }].slice(-200);
        ses.pending = null;
        ss.set(sessionKey(subject), ses);
        replaceTo(`#/${subject}/drill?t=${st.turn}`);
      }
    }),
  );
  art.querySelector('[data-source]').addEventListener('click', () => openSource(q));
}

const tally = (c) =>
  `<div class="tally">${['right', 'unsure', 'wrong']
    .map((k) => `<p class="tally__item" data-state="${k}"><span class="tally__num num">${c[k] || 0}</span><span class="tally__label">${RESULT[k]}</span></p>`)
    .join('')}</div>`;

// 풀이 결과. 과목 전체 풀기(#/과목/result)는 이번에 푼 수와 다시 볼 내용, 내용별 풀기(?p=)는 그 내용 결과와 다음 화면
async function resultView(id, params, v = view) {
  const list = await subjects();
  const s = list.find((x) => x.id === id);
  if (!s) return errorState('없는 과목입니다', `주소의 과목 이름(${id})을 찾지 못했습니다.`, '#/exam');
  const d = await subjectData(id);
  v.chrome = { title: '풀이 결과', back: `#/${id}` };
  const st = store.load(id);
  const pid = params.get('p') || '';
  if (pid) {
    const point = d.points.find((x) => x.id === pid);
    if (!point) return errorState('이 내용을 찾지 못했습니다', '주소의 내용이 이 과목에 없습니다. 범위가 바뀌어 빠졌을 수 있습니다.', `#/${id}`);
    const via = params.get('via') === 'note';
    const unit = params.get('u') || '';
    const pool = forPoint(d.questions, pid);
    const grades = ss.get(passKey(id, pid))?.grades || {};
    const c = { right: 0, unsure: 0, wrong: 0 };
    let done = 0;
    for (const q of pool) {
      if (!RESULT[grades[q.id]]) continue;
      c[grades[q.id]] += 1;
      done += 1;
    }
    const ctx = `${via ? '&via=note' : ''}${unit ? `&u=${enc(unit)}` : ''}`;
    let next = '';
    let up;
    if (via) {
      // 노트에서 왔으면 다음 노트로. 노트 칸으로 돌아간 뒤 그 칸을 다음 노트로 바꿔 기록이 [목록, 다음 노트]로 남는다
      up = noteHref(id, pid, unit);
      v.chrome.back = up;
      const order = noteOrder(d, unitsOf(d).includes(unit) ? unit : '');
      const nx = order[order.findIndex((x) => x.id === pid) + 1];
      next = nx ? pagerLink('next', '다음 노트', nx.title, noteHref(id, nx.id, unit), `data-swap="${esc(up)}"`) : pagerLink('next', '마지막 노트', '목록으로', listHref(id, unit), 'data-up');
    } else {
      // 문제 화면에서 왔으면 교안 순서로 다음 내용 문제
      up = `#/${id}`;
      const order = d.points.filter((p) => forPoint(d.questions, p.id).length);
      const nx = order[order.findIndex((x) => x.id === pid) + 1];
      next = nx ? pagerLink('next', '다음 내용 문제', nx.title, `#/${id}/drill?p=${enc(nx.id)}`, 'data-replace') : pagerLink('next', '마지막 내용', '과목으로', up, 'data-up');
    }
    const msg = done >= pool.length ? `이 내용 문제 <span class="num">${pool.length}</span>개를 다 풀었습니다.` : `이 내용 문제 <span class="num">${pool.length}</span>개 가운데 <span class="num">${done}</span>개를 풀었습니다.`;
    return `<div class="head"><h1>${prose(point.title)}</h1><p>${msg}</p></div>
    ${tally(c)}
    <nav class="pager pager--single" aria-label="다음 화면">${next}</nav>
    <div class="actions actions--after"><a class="cmd cmd--quiet" href="${esc(`#/${id}/drill?p=${enc(pid)}${ctx}`)}" data-replace>다시 풀기</a><a class="cmd cmd--quiet" href="${esc(up)}" data-up>${via ? '노트로' : '과목으로'}</a></div>`;
  }
  const ses = ss.get(sessionKey(id));
  if (!ses?.n) {
    return `<section class="state"><h2>이번에 푼 문제가 없습니다</h2><p>문제를 풀고 기록하면 맞음, 헷갈림, 틀림 수와 다시 볼 내용을 여기서 보여 줍니다.</p><div class="actions"><a class="cmd" href="#/${id}/drill" data-replace>문제 풀기</a><a class="cmd cmd--quiet" href="#/${id}" data-up>과목으로</a></div></section>`;
  }
  // 다시 볼 내용: 이번에 틀림·헷갈림으로 기록한 문제의 내용(교안 순서, 한 번씩)
  const weak = new Set();
  for (const it of ses.items || []) {
    if (it.grade === 'right') continue;
    for (const p of d.questions.find((x) => x.id === it.qid)?.pointIds || []) weak.add(p);
  }
  const weakPoints = d.points.filter((p) => weak.has(p.id));
  const items = weakPoints.map((p) => pointItem(id, p, questionsOf(d, p.id), st, { chapter: false })).join('');
  return `<div class="head"><h1>이번 풀이</h1><p>${esc(s.short)} 문제 <span class="num">${ses.n}</span>개를 풀었습니다.</p></div>
  ${tally(ses)}
  ${weakPoints.length ? `<section class="section"><h2>다시 볼 내용 <span class="num">${weakPoints.length}</span></h2><ul class="pointlist">${items}</ul></section>` : '<p class="faint section">틀리거나 헷갈린 문제가 없습니다.</p>'}
  <div class="actions actions--after"><a class="cmd" href="#/${id}/drill?t=${st.turn}" data-replace>이어서 풀기</a><a class="cmd cmd--quiet" href="#/${id}" data-up>과목으로</a></div>`;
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
    ${q.evidence ? `<p class="evidence">${prose(q.evidence)}</p>` : ''}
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

// ---------- 설정(화면 모드, 기록 백업, 앱 정보), 진단 ----------
function dataView(v = view) {
  v.chrome = {};
  const pick = (value, label) => `<label class="themepick__opt"><input type="radio" name="theme" value="${value}" data-theme-pick${value === themeChoice ? ' checked' : ''}><span>${label}</span></label>`;
  return `<div class="head"><h1>설정</h1><p>화면 모드를 고르고, 진행 기록을 백업하거나 <span class="nowrap">다른 기기로 옮깁니다.</span></p></div>
  <section class="section"><h2>화면</h2><fieldset class="themepick"><legend class="visually-hidden">화면 모드</legend>${pick('', '기기 설정')}${pick('light', '밝게')}${pick('dark', '어둡게')}</fieldset><p class="faint">기기 설정은 휴대폰의 <span class="nowrap">다크 모드를 따릅니다.</span> <span class="nowrap">위쪽 버튼으로도 바꿀 수 있습니다.</span></p></section>
  <section class="section"><h2>기록 내보내기</h2><p class="faint">진행 기록은 이 브라우저에만 저장됩니다. <span class="nowrap">다른 기기로 옮기려면</span> 아래 글을 복사해 <span class="nowrap">그 기기의 기록 가져오기에</span> <span class="nowrap">붙여 넣으세요.</span></p><textarea class="area" readonly data-export aria-label="내보낸 기록">${esc(store.exportAll())}</textarea><div class="actions"><button class="cmd cmd--quiet" type="button" data-copy>복사</button><span class="faint" data-copy-status aria-live="polite"></span></div></section>
  <section class="section"><h2>기록 가져오기</h2><div class="field"><label for="imp">내보낸 기록을 붙여 넣으세요</label><textarea class="area" id="imp" data-import></textarea></div><div class="actions"><button class="cmd" type="button" data-do-import>가져오기</button><span data-import-status aria-live="polite"></span></div></section>
  <section class="section"><h2>앱 정보</h2><table class="register"><tbody><tr><th>빌드</th><td class="num">${esc(BUILD)}</td></tr></tbody></table><div class="actions"><a class="cmd cmd--quiet" href="#/probe">진단 열기</a></div></section>`;
}

function probeView(v = view) {
  v.chrome = { title: '진단', back: '#/data' };
  const standalone = matchMedia('(display-mode: standalone)').matches;
  return `<div class="head"><h1>진단</h1><p>폰에서 기록이 유지되는지 확인하는 화면입니다.</p></div>
  <table class="register"><tbody>
    <tr><th>카운터</th><td class="num" data-count>${store.probeCount()}</td></tr>
    <tr><th>빌드</th><td class="num">${esc(BUILD)}</td></tr>
    <tr><th>실행 방식</th><td>${standalone ? '홈 화면 앱' : '브라우저 탭'}</td></tr>
    <tr><th>저장소 보존</th><td class="nowrap" data-persist>확인 중</td></tr>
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
  if (persist) store.requestPersist().then((ok) => (persist.textContent = ok ? '보존됨' : '거절 또는 미지원'));
  app.querySelectorAll('[data-theme-pick]').forEach((i) => i.addEventListener('change', () => i.checked && setTheme(i.value)));
}

// ---------- router ----------
// 주소 → 화면
//   #/                              홈
//   #/learn/과목[?u=단원]           학습 탭 첫 화면(공부할 내용 목록). #/learn 은 마지막 과목 목록으로 바꿔 적는다
//   #/learn/과목/내용[?u=단원]      노트
//   #/과목                          문제 탭 첫 화면(과목별). #/exam 은 마지막 과목으로 바꿔 적는다
//   #/과목/drill[?t= | ?p=&i=&via=&u=]  문제 풀기,  #/과목/result[?p=…]  풀이 결과,  #/과목/q/문제id
//   #/data 설정(화면 모드, 기록 백업),  #/probe 진단
let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  // 결과 화면의 '다음 노트': 노트 칸으로 돌아왔으면 그리지 않고 그 칸을 다음 노트로 바꾼다
  const pending = ss.get(PENDING_KEY);
  if (pending) ss.del(PENDING_KEY);
  if (pending?.to && history.state?.d === pending.d) {
    lastStamp = history.state;
    replaceTo(pending.to);
    return;
  }
  const v = (view = { chrome: {} });
  app.setAttribute('aria-busy', 'true');
  app.innerHTML = skeleton();
  let html;
  let stamp = { y: 0 };
  try {
    // 과목을 고르지 않은 탭 첫 화면(#/learn, #/exam)은 마지막에 본 과목 주소로 바꿔 적는다. 기록 칸과 뒤로 가기가 같은 주소를 보게
    const raw = here();
    if (raw === '#/learn' || raw === '#/exam') {
      const list = await subjects();
      if (seq !== routeSeq) return;
      const id = lastSubject(list);
      history.replaceState(history.state, '', raw === '#/exam' ? `#/${id}` : `#/learn/${id}`);
    }
    stamp = stampEntry();
    const [path, query = ''] = here().replace(/^#\/?/, '').split('?');
    const params = new URLSearchParams(query);
    const [a, b, c] = path.split('/');
    setDock(!a ? 'home' : a === 'learn' ? 'learn' : a === 'data' || a === 'probe' ? 'data' : 'exam');
    if (!a) html = await homeView(v);
    else if (a === 'learn' && c) html = await noteView(b, decodeURIComponent(c), params.get('u') || '', v);
    else if (a === 'learn') html = await learnView(b, params.get('u') || '', v);
    else if (a === 'probe') html = probeView(v);
    else if (a === 'data') html = dataView(v);
    else if (b === 'drill') html = await questionView(a, null, params.get('p') || '', params, v);
    else if (b === 'result') html = await resultView(a, params, v);
    else if (b === 'q' && c) html = await questionView(a, decodeURIComponent(c), '', params, v);
    else html = await subjectView(a, v);
  } catch (err) {
    html = errorState('데이터를 불러오지 못했습니다', navigator.onLine ? `서버 응답을 읽지 못했습니다 (${err.message}).` : '인터넷에 연결되어 있지 않습니다. 연결한 뒤 다시 시도해 주세요.', here());
  }
  if (seq !== routeSeq) return; // 그사이 다른 화면으로 이동함
  app.innerHTML = html;
  app.removeAttribute('aria-busy');
  document.documentElement.classList.add('ready');
  applyChrome(v.chrome);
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
  // 뒤로 가기로 돌아온 화면은 떠날 때의 스크롤 위치로, 새 화면은 맨 위에서
  window.scrollTo(0, stamp.traversed ? stamp.y || 0 : 0);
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
