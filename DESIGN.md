# DESIGN.md — 기말 학습 앱

이 문서가 화면 구현의 유일한 기준이다. 값의 원본은 `src/css/tokens.css`이고, 컴포넌트 규칙은 `src/css/app.css`에 있다.

## 방향
- **A4 아침 노트(명조 제목)**: 따뜻한 종이색 바탕에 초록 강조 하나, 둥근 카드와 옅은 그림자, 제목만 명조체로 쓴다. 사용자가 시안 A1~A7 가운데 골랐다(2026-12-06).
- **다크 모드는 A7**: 휴대폰이 다크 모드면(`prefers-color-scheme: dark`) 짙은 올리브 갈색 바탕에 밝은 초록으로 바뀐다. 구조와 글꼴은 같고 색 토큰만 바뀐다. 앱 안 토글은 아직 없다(시안 `a4-toggle`만 있음).
- 분위기는 편안하고 차분하다. 장식 애니메이션은 쓰지 않는다. 움직임은 상태 변화에만 쓰고 `--dur-micro`·`--dur-short`를 따른다.
- 시그니처는 **출제 포인트 레지스터**다. 교수가 짚은 포인트마다 문제 수와 최근 결과를 둥근 카드 표로 보여 준다.

## 토큰
| 역할 | 토큰 | 밝게(A4) | 어둡게(A7) |
|---|---|---|---|
| 바탕 | `--color-paper` | oklch(97.6% 0.011 88) | oklch(23% 0.016 115) |
| 카드 | `--color-card` | oklch(99.4% 0.008 84) | oklch(27% 0.018 115) |
| 옅은 채움(hover, 지문, 근거) | `--color-paper-2` | oklch(95.5% 0.018 140) | oklch(31% 0.02 118) |
| 트랙(탭 바탕, 진행 막대, 스켈레톤) | `--color-paper-3` | oklch(93% 0.02 150) | oklch(34% 0.02 125) |
| 코드 바탕 | `--color-code` | oklch(96.5% 0.02 160) | oklch(19% 0.014 120) |
| 글자 | `--color-ink` / `-2` | oklch(21% 0.025 170) / 31% | oklch(94% 0.014 90) / 84% |
| 보조 글자 | `--color-muted` | oklch(46% 0.024 165) | oklch(74% 0.02 100) |
| 괘선 | `--color-rule` / `-2` | oklch(86.5% / 90.5% 0.02 140) | oklch(38% / 33% 0.02 120) |
| 강조(버튼, 진행, 빈칸 밑줄) | `--color-accent` | oklch(50% 0.13 160) | oklch(76% 0.14 158) |
| 강조 hover | `--color-accent-strong` | oklch(42% 0.11 162) | oklch(82% 0.12 158) |
| 강조 위 글자 | `--color-accent-ink` | oklch(99% 0.006 160) | oklch(20% 0.04 160) |
| 옅은 강조(배지, 고른 보기) | `--color-accent-soft` / `-ink` | oklch(90% 0.07 160) / 30% | oklch(36% 0.07 158) / 90% |
| 채점 | `--color-success` / `--color-unsure` / `--color-error` | 맞음·헷갈림·틀림에만 쓴다 | 같음 |
| 그림자 | `--shadow-card` / `--shadow-raised` | 옅은 초록빛 두 겹 | 카드는 없음, 시트·토스트만 |
| 모서리 | `--radius-card` 16px, `--radius-control` 12px, `--radius-code` 10px, `--radius-pill` 999px | | |

## 글꼴
- `--font-body`: 시스템 한글(Noto Sans KR → Noto Sans CJK KR → Apple SD Gothic Neo → Malgun Gothic). 내려받지 않는다.
- `--font-display`: **Study Serif** = Noto Serif KR 700을 제목에 쓰는 글자만 남긴 서브셋(`src/fonts/noto-serif-kr-700.woff2`, 약 52KB). 없는 글자는 시스템 명조로 대체된다.
  - 서브셋에 든 한글 목록은 `src/fonts/serif-chars.txt`에 있다. 과목 이름이나 포인트 제목에 새 글자가 생기면 빌드가 경고한다. 그때 `python tools/subset-serif.py <NotoSerifKR[wght].ttf>`를 다시 실행한다(`pip install fonttools brotli` 필요).
- `--font-outlier`: DM Mono 500(라틴만, `src/fonts/dm-mono-500.woff2`). 코드, 번호, 수치에 쓴다.
- 라이선스는 둘 다 SIL OFL 1.1이고 `src/fonts/OFL.txt`에 있다. 외부 CDN은 쓰지 않는다.

## 타이포
- 본문은 17px, 줄 간격 1.65, `word-break: keep-all`.
- h1·h2는 명조 700. 대문자 변환은 하지 않는다.
- 코드는 14px DM Mono를 쓰고, 줄 번호는 counter로 붙인다.
- 가장 작은 글자는 14px(`--text-sm`)이다. 12px 글자는 쓰지 않는다.
- 숫자+단위, 코드 이름, 버튼 라벨은 `nowrap`으로 한 줄에 둔다.

## 컴포넌트와 상태
- **버튼** `.cmd`: 초록으로 채운 기본 버튼, 높이 48px, 모서리 12px. `.cmd--quiet`는 카드색 바탕에 1px 괘선. 상태는 hover, active, focus-visible, disabled, aria-busy, aria-pressed를 갖춘다.
- **하단 탭** `.dock`: 학습(`#/`), 문제(`#/exam`), 기록(`#/data`) 세 칸. 화면 아래에 고정하고 아이폰 홈 막대 영역(`safe-area-inset-bottom`)만큼 띄운다. 현재 탭은 아이콘 뒤에 옅은 초록 알약을 깔고 글자를 `--color-accent-soft-ink`로 쓴다. 높이는 `--dock-h` 64px이고, `main` 아래 여백과 토스트 위치가 이 값을 따른다.
- **과목 탭** `.subjtab`: 트랙 바탕의 세그먼트 컨트롤. 헤더가 아니라 학습 화면과 과목 문제 화면 맨 위에 둔다. 세 과목이 폭을 똑같이 나눈다. 현재 과목(`aria-current`)은 카드색 바탕에 그림자를 준다.
- **단원 고르기** `.unitpick`: 알약 모양 링크("전체", "12장" …). 고른 단원은 옅은 초록 바탕에 초록 테두리.
- **포인트 목록** `.pointlist`: 카드 하나 안에 포인트를 줄로 쌓는다. "반드시"가 맨 위다. 줄마다 제목, 비중 배지, 단원, 문제 수, 최근 결과가 있다. 최근 결과(`.pointlist__last`)만 채점 색을 쓴다.
- **포인트 노트** `.leaf`: 목록으로 돌아가는 링크, 배지, 명조 제목, 한 줄 요약(`.leaf__lead`, 왼쪽 초록 띠 카드)이 먼저 나온다. 그 아래 핵심 코드, 정리 표, 순서 정리, 외울 것을 데이터에 있는 것만 차례로 보여 준다. 핵심 코드의 강조 줄(`.code__l--hl`)은 옅은 초록 바탕이다. 맨 아래에 "이 포인트 문제 풀기"와 "원본 보기"를 둔다. 노트 문장 속 `start()로` 같은 코드 낱말은 줄 끝에서 갈라지지 않게 묶는다. 정리 표(`.leaf__table`)는 폰 폭(40rem 이하)에서 머리 행을 숨기고 행마다 첫 칸 아래에 나머지 칸을 쌓는다. 열이 3개 이상이면 각 칸 위에 열 이름을 작게 붙인다.
- **포인트 문제 풀기** `.drillscope`: 문제 카드 위에 "포인트 문제 N개만 풉니다", 노트로 돌아가기, 과목 전체 풀기를 한 줄로 둔다.
- **레지스터** `.register`: 카드 표. 행 사이에만 1px 선을 긋고, 머리 행은 보조 글자색이다. `.scrollx`가 그림자와 가로 스크롤을 맡는다.
- **진행** `.dim`: 둥근 트랙 위 초록 막대와 "푼 문제 / 전체 문제" 수치. 실제 수치에만 쓴다.
- **문제** `.qfig`: 카드 안에 배지(`.flag`), 지문, 답 영역, 확인 버튼, 원본 보기가 들어간다.
  - 배지는 알약 모양이다. 기본은 옅은 초록, `.flag--plain`은 트랙색이다.
  - 코드 빈칸 `.blank`는 초록 밑줄 입력이다. 예측 가능한 줄은 `.dimmed`로 흐리게 한다.
  - 자기 채점 `.selfgrade`는 맞음, 헷갈림, 틀림 버튼 3개다. 글자색이 각각 success, unsure, error이고, 누르면 테두리가 같은 색이 된다.
- **원본 보기** `.sheet`: `<dialog>`로 띄우는 바텀시트. 위 모서리 20px. 쪽 이미지는 둥근 틀 안에 두고 이전·다음 쪽으로 넘긴다. 아래 근거 문장(`.evidence`)은 왼쪽에 초록 띠를 둔다.
- **4상태**:
  - loading: 카드 안의 둥근 회색 막대 스켈레톤. 정적이며 반짝임 효과 없음.
  - empty: "문제 준비 중"과 행동 하나.
  - error: 왼쪽 빨간 띠, 무엇이 실패했는지, 다시 시도 버튼.
  - full: 정상 화면.
- **노트 데이터**: `data/points/*.json`의 포인트에 `chapter`, `summary`, `keyLines{lang, code, hl[1부터 센 줄 번호]}`, `table{head, rows}`, `steps[]`, `memorize[]`를 넣는다. `summary`가 없으면 노트 대신 "노트 준비 중" 상태를 보여 준다.
- **스크립트 꺼짐**: 빌드가 과목 레지스터와 포인트 레지스터를 정적으로 미리 그려 둔다(`.prerender`).
- **아이콘**: 초록 바탕에 종이색 명조 "기말"과 옅은 초록 밑줄. `theme-color`는 밝게 `#faf7ef`, 어둡게 `#1d1e15`.

## 금지
- 이전 앱(`android-exam-study`)과 cbt-builder 화면의 클래스는 쓰지 않는다. `tools/check-no-reuse.mjs`로 확인한다.
- 강조색은 초록 하나만 쓴다. 채점 색(success, unsure, error)은 채점 결과에만 쓴다.
- 그라데이션 배경, 반짝임 애니메이션, 가운뎃점으로 이은 메타 문자열은 쓰지 않는다.
- 다크 모드에서 카드 그림자는 쓰지 않는다. 깊이는 바탕과 카드의 밝기 차이로 낸다.
