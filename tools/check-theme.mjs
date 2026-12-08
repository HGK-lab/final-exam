// 화면 모드 검사: tokens.css 의 다크 토큰은 두 번 적혀 있다
//   1) @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { … } }  기기가 다크 모드이고 밝게를 고르지 않았을 때
//   2) :root[data-theme="dark"] { … }                                              설정에서 어둡게를 골랐을 때
// 한쪽만 고치면 기기 설정과 어둡게의 색이 달라진다. 두 블록의 선언이 같은지, 밝은 토큰의 색을 빠짐없이 덮는지 확인한다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const css = readFileSync(join(ROOT, 'src', 'css', 'tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// 여는 중괄호 위치에서 짝이 맞는 닫는 중괄호까지의 내용
function blockAt(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i);
  }
  throw new Error('중괄호 짝이 맞지 않습니다');
}
function blockAfter(text, selector) {
  const at = text.indexOf(selector);
  if (at < 0) throw new Error(`없음: ${selector}`);
  return blockAt(text, at + selector.indexOf('{'));
}
const decls = (body) =>
  new Map(
    body
      .split(';')
      .map((d) => d.trim())
      .filter((d) => d.startsWith('--'))
      .map((d) => {
        const k = d.indexOf(':');
        return [d.slice(0, k).trim(), d.slice(k + 1).replace(/\s+/g, ' ').trim()];
      }),
  );

const fail = [];
const media = blockAfter(css, '@media (prefers-color-scheme: dark) {');
const viaSystem = decls(blockAfter(media, ':root:not([data-theme="light"]) {'));
const viaChoice = decls(blockAfter(css, ':root[data-theme="dark"] {\n'));
for (const [k, v] of viaSystem) if (viaChoice.get(k) !== v) fail.push(`${k}: 기기 설정 다크 "${v}" ≠ 어둡게 "${viaChoice.get(k) ?? '(없음)'}"`);
for (const k of viaChoice.keys()) if (!viaSystem.has(k)) fail.push(`${k}: 어둡게에만 있음`);

// 밝은 토큰(:root 첫 블록)의 색·그림자를 다크가 모두 덮는지
const light = decls(blockAfter(css, ':root {'));
for (const k of light.keys()) if (/^--(color|shadow)-/.test(k) && !viaSystem.has(k)) fail.push(`${k}: 다크 값이 없음`);

if (fail.length) {
  console.error(`check-theme: FAIL\n  ${fail.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-theme: PASS (다크 토큰 ${viaSystem.size}개, 기기 설정과 어둡게가 같음)`);
