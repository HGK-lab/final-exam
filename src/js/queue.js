// 반복 출제 엔진. 브라우저와 node 양쪽에서 import 하는 순수 모듈이다(DOM·저장소 접근 없음).
//
// 과목 상태(state) 모양:
//   { schemaVersion: 1, turn: 0, lastId: null, q: { [id]: { h: ['right'|'unsure'|'wrong'], t: ms, n: turn } }, reinsert: [{ id, due }] }
//
// 우선순위 = 3·recentWrong + 2·unsure + log(1+경과분) + (must ? 2 : 0) + (미풀이 ? 1.5 : 0)
//   recentWrong: 최근 3회 결과 중 오답 수 (맞히면 자연히 줄어든다)
//   unsure: 최근 결과가 '헷갈림'이면 1
// 방금 푼 문제는 COOLDOWN 문항 동안 후보에서 뺀다. 틀린 문제는 4~7문항 뒤에 다시 넣는다.
// 같은 variantOf, 같은 pointId 는 연속으로 내지 않는다(다른 후보가 있을 때).

export const SCHEMA_VERSION = 1;
export const COOLDOWN = 3;
export const REINSERT_MIN = 4;
export const REINSERT_MAX = 7;
const HISTORY_KEEP = 10;

export function emptyState() {
  return { schemaVersion: SCHEMA_VERSION, turn: 0, lastId: null, q: {}, reinsert: [] };
}

export function migrate(raw) {
  if (!raw || typeof raw !== 'object') return emptyState();
  const s = { ...emptyState(), ...raw };
  if (typeof s.q !== 'object' || s.q === null || Array.isArray(s.q)) s.q = {};
  for (const [id, rec] of Object.entries(s.q)) {
    if (!rec || !Array.isArray(rec.h)) delete s.q[id];
    else s.q[id] = { h: rec.h.filter((r) => r === 'right' || r === 'unsure' || r === 'wrong'), t: Number(rec.t) || 0, n: Number(rec.n) || 0 };
  }
  if (!Array.isArray(s.reinsert)) s.reinsert = [];
  s.reinsert = s.reinsert.filter((r) => r && typeof r.id === 'string' && Number.isFinite(r.due));
  if (!Number.isFinite(s.turn)) s.turn = 0;
  s.schemaVersion = SCHEMA_VERSION;
  return s;
}

export function priority(question, rec, now, mustIds) {
  const must = mustIds && question.pointIds && question.pointIds.some((p) => mustIds.has(p)) ? 2 : 0;
  if (!rec || rec.h.length === 0) return 1.5 + must;
  const recent = rec.h.slice(-3);
  const recentWrong = recent.filter((r) => r === 'wrong').length;
  const unsure = rec.h[rec.h.length - 1] === 'unsure' ? 1 : 0;
  const elapsedMin = Math.max(0, (now - rec.t) / 60000);
  return 3 * recentWrong + 2 * unsure + Math.log(1 + elapsedMin) + must;
}

function sameFamily(a, b) {
  if (!a || !b) return false;
  if (a.variantOf && a.variantOf === b.variantOf) return true;
  const pa = a.pointIds || [];
  const pb = b.pointIds || [];
  return pa.some((p) => pb.includes(p));
}

// questions: 문제 배열, state: 과목 상태, now: ms, opts.mustIds: Set<pointId>
export function pick(questions, state, now, opts = {}) {
  if (!questions.length) return null;
  const byId = new Map(questions.map((q) => [q.id, q]));
  const last = state.lastId ? byId.get(state.lastId) : null;
  const cooling = (q) => {
    const rec = state.q[q.id];
    return rec && rec.h.length > 0 && state.turn - rec.n <= COOLDOWN;
  };
  const allowed = (q) => q.id !== state.lastId && !cooling(q);

  // 1) 다시 낼 차례가 된 오답
  const due = state.reinsert
    .filter((r) => r.due <= state.turn && byId.has(r.id))
    .sort((a, b) => a.due - b.due);
  for (const r of due) {
    const q = byId.get(r.id);
    if (q.id !== state.lastId && !sameFamily(q, last)) return q;
  }
  for (const r of due) {
    const q = byId.get(r.id);
    if (q.id !== state.lastId) return q;
  }

  // 2) 점수가 높은 순
  const score = (q) => priority(q, state.q[q.id], now, opts.mustIds);
  const order = (list) => list.slice().sort((a, b) => score(b) - score(a) || (a.id < b.id ? -1 : 1));
  const tiers = [
    questions.filter((q) => allowed(q) && !sameFamily(q, last)),
    questions.filter((q) => allowed(q)),
    questions.filter((q) => q.id !== state.lastId && !sameFamily(q, last)),
    questions.filter((q) => q.id !== state.lastId),
    questions,
  ];
  for (const tier of tiers) {
    if (tier.length) return order(tier)[0];
  }
  return null;
}

// result: 'right' | 'unsure' | 'wrong'. rng: 0 이상 1 미만을 돌려주는 함수(시뮬레이션에서 고정 가능)
export function record(state, question, result, now, rng = Math.random) {
  const rec = state.q[question.id] || { h: [], t: 0, n: 0 };
  rec.h = [...rec.h, result].slice(-HISTORY_KEEP);
  rec.t = now;
  rec.n = state.turn;
  state.q[question.id] = rec;
  state.reinsert = state.reinsert.filter((r) => r.id !== question.id);
  state.turn += 1;
  state.lastId = question.id;
  if (result === 'wrong') {
    const k = REINSERT_MIN + Math.floor(rng() * (REINSERT_MAX - REINSERT_MIN + 1));
    // due 는 이 문제를 푼 뒤 k번째 문항 차례
    state.reinsert.push({ id: question.id, due: state.turn + k - 1 });
  }
  return state;
}

// 한 출제 포인트의 문제만 남긴다. pointId 가 없으면 과목 전체를 그대로 돌려준다.
// 걸러 낸 목록을 pick 에 넘기면 다른 포인트의 오답 재출제(reinsert)는 건너뛰고, 기록은 과목 상태에 그대로 쌓인다.
export function forPoint(questions, pointId) {
  if (!pointId) return questions;
  return questions.filter((q) => (q.pointIds || []).includes(pointId));
}

export function summary(questions, state) {
  let seen = 0;
  let right = 0;
  let answered = 0;
  for (const q of questions) {
    const rec = state.q[q.id];
    if (!rec || !rec.h.length) continue;
    seen += 1;
    answered += rec.h.length;
    right += rec.h.filter((r) => r === 'right').length;
  }
  return { total: questions.length, seen, answered, right };
}
