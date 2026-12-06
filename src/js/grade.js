// 채점 도우미. 브라우저(app.js)와 node(tools/validate.mjs) 양쪽에서 import 하는 순수 모듈이다.
export const norm = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
const clean = (v) => norm(v).replace(/[()（）[\]·,.~]/g, '');

// 열거형 답 하나를 answerSet 의 어느 항목으로 볼지 정한다. 못 찾으면 null.
// 답이 정답·대체 정답과 같거나, 답 문장 안에 세 글자 이상인 정답·대체 정답이 들어 있거나,
// 두 글자 정답·대체 정답으로 답이 시작하면(예: '대류 현상' → '대류') 그 항목이다. 여러 개가 걸리면 가장 긴 것.
// 두 글자를 문장 중간에서 찾지 않는 까닭: '것인지'의 '인지'처럼 다른 낱말 속에서 잘못 걸린다.
// 예: '119에 신고할 것' → '119 신고', 'A급 일반화재' → '일반화재'. 괄호·가운뎃점·쉼표는 무시한다.
export function enumCanon(q, value) {
  // 답 앞의 단계 번호(1단계, 2번, ①)는 떼고 비교한다. 교수님이 '1단계 뭐, 2단계 뭐'로 쓰라고 했다
  const n = clean(value).replace(/^(?:\d+단계|\d+번|[①-⑳])/, '');
  if (!n) return null;
  let best = null;
  let len = 0;
  for (const a of q.answerSet) {
    for (const key of [a, ...(q.synonyms?.[a] || [])]) {
      const k = clean(key);
      if ((n === k || (k.length >= 3 && n.includes(k)) || (k.length === 2 && n.startsWith(k))) && k.length > len) {
        best = a;
        len = k.length;
      }
    }
  }
  return best;
}
