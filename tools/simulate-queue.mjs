// AC6 반복 출제 시나리오 검사. 실패하면 exit 1.
import { emptyState, pick, record, forPoint, COOLDOWN } from '../src/js/queue.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};
const fixedRng = (v) => () => v;
const mk = (n, extra = () => ({})) =>
  Array.from({ length: n }, (_, i) => ({ id: `Q${String(i).padStart(2, '0')}`, pointIds: [`P${i}`], ...extra(i) }));

// 1) 틀린 문제는 4~7문항 뒤에 다시 나온다 (그 전 3문항 안에는 나오지 않는다)
for (const r of [0, 0.5, 0.99]) {
  const qs = mk(12);
  const s = emptyState();
  let now = 0;
  const first = pick(qs, s, now);
  record(s, first, 'wrong', now, fixedRng(r));
  const seq = [];
  for (let i = 0; i < 10; i += 1) {
    now += 60000;
    const q = pick(qs, s, now);
    seq.push(q.id);
    record(s, q, 'right', now, fixedRng(r));
  }
  const pos = seq.indexOf(first.id) + 1;
  check(`오답 재출제 위치 (rng=${r})`, pos >= 4 && pos <= 7, `${pos}번째 뒤`);
}

// 2) 헷갈림 문제가 맞힌 문제보다 먼저
{
  const qs = mk(2);
  const s = emptyState();
  s.turn = 20;
  s.q.Q00 = { h: ['right'], t: 0, n: 5 };
  s.q.Q01 = { h: ['unsure'], t: 0, n: 5 };
  const q = pick(qs, s, 10 * 60000);
  check('헷갈림 우선', q.id === 'Q01', q.id);
}

// 3) 30분 전에 푼 문제가 방금(쿨다운 밖) 푼 문제보다 먼저
{
  const qs = mk(2);
  const s = emptyState();
  s.turn = 20;
  const now = 60 * 60000;
  s.q.Q00 = { h: ['right'], t: now - 60000, n: 20 - (COOLDOWN + 1) };
  s.q.Q01 = { h: ['right'], t: now - 30 * 60000, n: 2 };
  const q = pick(qs, s, now);
  check('오래 안 푼 문제 우선', q.id === 'Q01', q.id);
}

// 4) 같은 variantOf 연속 출제 0 (다른 후보가 있을 때)
{
  const qs = mk(14, (i) => ({ variantOf: i < 6 ? 'V-timer' : i < 10 ? 'V-io' : undefined, pointIds: [i < 6 ? 'P-timer' : i < 10 ? 'P-io' : `P${i}`] }));
  const s = emptyState();
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let prev = null;
  let repeats = 0;
  let now = 0;
  for (let i = 0; i < 200; i += 1) {
    now += 45000;
    const q = pick(qs, s, now, { mustIds: new Set(['P-timer']) });
    if (prev && q.variantOf && q.variantOf === prev.variantOf) repeats += 1;
    const roll = rng();
    record(s, q, roll < 0.3 ? 'wrong' : roll < 0.5 ? 'unsure' : 'right', now, rng);
    prev = q;
  }
  check('같은 variantOf 연속 0', repeats === 0, `${repeats}회`);
}

// 5) 쿨다운: 방금 푼 문제는 3문항 동안 다시 안 나온다
{
  const qs = mk(6);
  const s = emptyState();
  let now = 0;
  const seen = [];
  for (let i = 0; i < 30; i += 1) {
    now += 1000;
    const q = pick(qs, s, now);
    seen.push(q.id);
    record(s, q, 'right', now);
  }
  let ok = true;
  for (let i = 0; i < seen.length; i += 1) {
    for (let j = 1; j <= COOLDOWN; j += 1) if (seen[i + j] === seen[i]) ok = false;
  }
  check('쿨다운 3문항', ok);
}

// 6) 포인트별 풀기: 걸러 낸 목록에서만 나오고, 다른 포인트의 오답 재출제는 끼어들지 않는다
{
  const qs = mk(8, (i) => ({ pointIds: [i < 3 ? 'PA' : 'PB'] }));
  const only = forPoint(qs, 'PA');
  check('forPoint 걸러 내기', only.length === 3 && only.every((q) => q.pointIds.includes('PA')), `${only.length}개`);
  check('forPoint 빈 pointId 는 전체', forPoint(qs, '').length === qs.length);
  const s = emptyState();
  let now = 0;
  const other = qs.find((q) => q.pointIds.includes('PB'));
  record(s, other, 'wrong', now, fixedRng(0));
  let leaked = 0;
  for (let i = 0; i < 20; i += 1) {
    now += 1000;
    const q = pick(only, s, now);
    if (!q.pointIds.includes('PA')) leaked += 1;
    record(s, q, i % 3 ? 'right' : 'wrong', now, fixedRng(0));
  }
  check('포인트 밖 문제 0', leaked === 0, `${leaked}회`);
  const one = forPoint(qs, 'PA').slice(0, 1);
  check('문제 1개 포인트도 계속 나온다', pick(one, s, now + 1)?.id === one[0].id);
}

if (failures) {
  console.error(`simulate-queue: ${failures} failure(s)`);
  process.exit(1);
}
console.log('simulate-queue: all scenarios pass');
