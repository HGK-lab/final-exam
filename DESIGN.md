# DESIGN.md — 기말 학습 앱

이 문서가 화면 구현의 유일한 기준이다. 값의 원본은 `src/css/tokens.css`이고, 컴포넌트 규칙은 `src/css/app.css`에 있다.

## 방향
- Hallmark, 앱 화면(`--scope app`). 테마는 Blueprint, 시트는 **whiteprint**: 밝은 도면지 바탕에 프러시안 블루 선을 쓴다.
- 분위기는 잔잔하고 정적이다(사용자 요청: "공학 패턴, 잔잔하고 정적"). 장식 애니메이션은 쓰지 않는다. 움직임은 상태 변화에만 쓰고 `--dur-micro`·`--dur-short`를 따른다.
- 시그니처는 **출제 포인트 레지스터**다. 교수가 짚은 포인트마다 문제 수와 최근 결과를 도면 레지스터처럼 괘선 표로 보여 준다.

## 토큰
| 역할 | 토큰 | 값 |
|---|---|---|
| 바탕 | `--color-paper` / `-2` / `-3` | oklch 97.5% / 95% / 91.5%, hue 240~248 |
| 선·글자 | `--color-ink` | oklch(35% 0.105 256) |
| 보조 글자 | `--color-muted` | oklch(49% 0.07 255) |
| 괘선 | `--color-rule` / `--color-rule-2` | ink 85% / 30% |
| 강조 | `--color-accent` | ink와 같음. 선 자체가 강조색이다 |
| 오류·정답 | `--color-error` / `--color-success` | 채점 결과에만 쓴다 |
| 글꼴 | `--font-body` | 시스템 한글(Noto Sans KR → Apple SD Gothic Neo → Malgun Gothic) |
| | `--font-display` | Chakra Petch 600(라틴만 로컬 woff2), 한글은 본문 글꼴로 대체 |
| | `--font-outlier` | IBM Plex Mono 500(로컬 woff2): 코드, 번호, 수치 |
| 모서리 | `--radius-*` | 0. 둥근 모서리는 쓰지 않는다 |
| 그림자 | `--shadow-card` | none. 깊이는 두 번째 선으로 표현한다 |

외부 CDN은 쓰지 않는다. 글꼴은 `src/fonts/`에 있다.

## 타이포
- 본문은 17px, 줄 간격 1.65, `word-break: keep-all`.
- h1·h2는 대문자 변환(라틴에만 적용)에 굵기 600을 쓴다.
- 코드는 14px Plex Mono를 쓰고, 줄 번호는 counter로 붙인다.
- 숫자+단위, 코드 이름, 버튼 라벨은 `nowrap`으로 한 줄에 둔다.

## 컴포넌트와 상태
- **버튼** `.cmd`: 잉크로 채운 기본 버튼, 높이 48px. `.cmd--quiet`는 1px 괘선 버튼이다. 상태는 hover, active, focus-visible, disabled, aria-busy, aria-pressed를 갖춘다.
- **과목 탭** `.subjtab`: 괘선 세그먼트. 현재 과목은 `aria-current`로 표시하고 잉크로 채운다.
- **레지스터** `.register`: 1px 괘선 표. 머리 행 아래에만 2px 선을 긋는다.
- **문제** `.qfig`: 괘선 틀 안에 배지(`.flag`), 지문, 답 영역, 확인 버튼, 원본 보기가 들어간다.
  - 배지는 "AI 예상문제", "미검토", "미확정 범위", 그리고 유형과 번호를 표시한다.
  - 코드 빈칸 `.blank`는 밑줄 입력이다. 예측 가능한 줄은 `.dimmed`로 흐리게 한다.
  - 자기 채점 `.selfgrade`는 맞음, 헷갈림, 틀림 버튼 3개다.
- **원본 보기** `.sheet`: `<dialog>`로 띄우는 바텀시트. 쪽 이미지에 이중 괘선을 두르고 이전·다음 쪽으로 넘긴다. 아래에 근거 문장(`.evidence`)을 둔다.
- **치수선** `.dim`: 실제 수치에만 쓴다. 예: 푼 문제 / 전체 문제.
- **4상태**:
  - loading: 괘선 틀 안의 회색 막대 스켈레톤. 정적이며 반짝임 효과 없음.
  - empty: "문제 준비 중"과 행동 하나.
  - error: 무엇이 실패했는지, 다시 시도 버튼.
  - full: 정상 화면.
- **스크립트 꺼짐**: 빌드가 과목 레지스터와 포인트 레지스터를 정적으로 미리 그려 둔다(`.prerender`).

## 금지
- 이전 앱(`android-exam-study`)과 cbt-builder 화면의 클래스·스타일은 쓰지 않는다. `tools/check-no-reuse.mjs`로 확인한다.
- 둥근 모서리, 그림자, 그라데이션 배경, 가운뎃점으로 이은 메타 문자열은 쓰지 않는다.
