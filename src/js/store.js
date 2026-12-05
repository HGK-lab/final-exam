// 진행 기록 저장. 키는 exam-app:{subject} 로 고정하고, 버전은 값 안의 schemaVersion 으로만 관리한다.
import { emptyState, migrate, SCHEMA_VERSION } from './queue.js';

export const SUBJECT_IDS = ['java', 'crisis', 'mobile'];
const PREFIX = 'exam-app:';
const PROBE_KEY = `${PREFIX}probe`;

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function load(subject) {
  return migrate(read(PREFIX + subject));
}

// 저장 한도 초과·사생활 보호 모드에서도 풀이가 멈추지 않게 실패는 false 로 돌려준다
export function save(subject, state) {
  try {
    localStorage.setItem(PREFIX + subject, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function exportAll() {
  const out = { app: 'final-exam', schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), subjects: {} };
  for (const id of SUBJECT_IDS) out.subjects[id] = load(id);
  return JSON.stringify(out);
}

// 성공하면 가져온 과목 수, 형식이 틀리면 Error 를 던진다
export function importAll(text) {
  const data = JSON.parse(text);
  if (!data || data.app !== 'final-exam' || typeof data.subjects !== 'object') {
    throw new Error('이 앱에서 내보낸 기록이 아닙니다.');
  }
  let n = 0;
  for (const id of SUBJECT_IDS) {
    if (data.subjects[id]) {
      save(id, migrate(data.subjects[id]));
      n += 1;
    }
  }
  return n;
}

export function reset(subject) {
  save(subject, emptyState());
}

export function probeCount() {
  const v = read(PROBE_KEY);
  return typeof v === 'number' ? v : 0;
}

export function probeIncrement() {
  const next = probeCount() + 1;
  localStorage.setItem(PROBE_KEY, JSON.stringify(next));
  return next;
}

export async function requestPersist() {
  if (navigator.storage && navigator.storage.persist) {
    try {
      return (await navigator.storage.persisted()) || (await navigator.storage.persist());
    } catch {
      return false;
    }
  }
  return false;
}
