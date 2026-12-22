# AI 에이전트 스튜디오 (AgentStudioMuse)

LLM · Harness · Agent · Skill · Tool · MCP · Connect, 일곱 가지 기술 요소를 조합해
AI 에이전트 구성을 설계하고, 검토를 거쳐 플랫폼별 작업지시서를 만들어 주는 정적 웹 도구입니다.

서버 없이 브라우저에서만 동작하므로 GitHub Pages에 그대로 배포하거나,
`index.html` 파일을 직접 열어서 사용할 수 있습니다.

## 기능

1. **작업 입력** — 작업 제목, 작업 내용, 제약·선호, 목표 플랫폼(Claude / OpenAI / ChatGPT / Muse). 예제 작업 칩으로 바로 채울 수 있습니다
2. **레이어 구성** — LLM → Harness → Agent → Skill → Tool → MCP → Connect 카드 스택
   (카드 사이 연결 라벨: 실행 · 구동 · 절차 · 호출 · 노출 · 연동)
   - 레이어마다 추천 구성(제목·설명·구성 요소 칩·근거) 제공
   - 카드의 "지정" 버튼으로 직접 지정하면 "직접 지정"으로 표시되고,
     전체 재추천 시 유지할지 직접 지정까지 덮어쓸지 확인합니다
   - 카드의 "AI 추천" 버튼으로 힌트(예: "더 저렴하게")를 주고 레이어별 재추천 가능
   - "빈 구성으로 시작해 직접 지정"으로 추천 없이 시작할 수도 있습니다
3. **구성 검토** — 0~100점 점수, 판정(진행 가능 / 보완 후 진행 / 재구성 필요),
   강점, 심각도별 문제와 개선 제안
4. **작업지시서 생성** — 네 가지 형식, 편집·복사·다운로드 지원
   - Claude: `CLAUDE.md`
   - OpenAI: `AGENTS.md`
   - ChatGPT: `chatgpt-instructions.md` (프로젝트 지침에 붙여넣기)
   - Muse: `MUSE.md`
5. **프로젝트 관리** — 브라우저 localStorage에 저장, 목록/열기/복제/삭제,
   JSON 내보내기·가져오기. 목록에는 레이어별 색상 진행 바와 검토 점수가 표시됩니다

## 추천·검토 엔진

- **내장 추천 엔진 (기본)**: 작업 텍스트의 키워드(코드, 문서, 데이터, 웹/검색, 이메일,
  일정, 자동화, 이미지, 파일, GitHub, 장비 등)를 분석해 규칙 기반으로 구성을 추천하고,
  빈 레이어·승인 절차 부재·검증 방법 부재·MCP/Connect 불일치 등을 규칙으로 검토합니다.
  네트워크 없이 동작합니다.
- **BYOK LLM 모드 (선택)**: 상단 워크플로 스트립 오른쪽 "LLM 설정 (BYOK)"에서 본인의 OpenAI 또는
  Anthropic API 키와 모델 이름을 입력하면, 추천·검토를 실제 LLM이 수행합니다.
  호출이 실패하면 내장 엔진 결과로 자동 대체하고 사유를 표시합니다.

### BYOK 보안 주의

- API 키는 **이 브라우저의 localStorage에만** 저장되며, 선택한 제공사의 공식 API
  (`api.openai.com` / `api.anthropic.com`)로만 전송됩니다. 이 저장소의 코드에는
  어떤 키도 포함되어 있지 않습니다.
- 브라우저에서 직접 API를 호출하는 방식이라, 키가 브라우저 환경에 노출됩니다.
  **공용 PC에서는 사용하지 말고**, 사용 후에는 설정의 "키 삭제"로 반드시 지우세요.
- 가능하면 사용량 한도를 건 전용 키를 발급해 사용하는 것을 권장합니다.

## 로컬 실행

빌드 과정이 없습니다. 아래 중 하나로 실행하세요.

```bash
# 방법 1: 파일 직접 열기
#   index.html 을 브라우저로 열면 됩니다 (file:// 동작).

# 방법 2: 간단한 정적 서버 (권장)
python -m http.server 8000
#   http://localhost:8000 접속
```

핵심 로직 테스트(Node 필요):

```bash
node --check app.js
node tests/logic.test.js
```

## GitHub Pages 배포

이 저장소에는 `.github/workflows/pages.yml` 워크플로가 포함되어 있어,
`main` 브랜치에 푸시하면 자동으로 GitHub Pages에 배포됩니다.

1. 저장소를 GitHub에 푸시합니다.
2. (최초 1회) 워크플로의 `actions/configure-pages`가 `enablement: true`로
   Pages를 자동 활성화합니다. 수동으로 하려면 저장소 **Settings → Pages →
   Build and deployment → Source**를 **GitHub Actions**로 설정하세요.
3. Actions 탭에서 배포 완료를 확인한 뒤
   `https://<사용자명>.github.io/<저장소명>/` 으로 접속합니다.

## 파일 구성

| 파일 | 설명 |
| --- | --- |
| `index.html` | 화면 구조 |
| `style.css` | 청회색 격자 배경 + 앰버 액센트, 라이트/다크 자동 전환, 3열 반응형 레이아웃 |
| `app.js` | 핵심 로직(추천 엔진·검토·문서 생성·BYOK 호출) + 브라우저 UI |
| `tests/logic.test.js` | Node 로직 테스트 |
| `.github/workflows/pages.yml` | GitHub Pages 자동 배포 |

외부 CDN 의존성이 없어 오프라인에서도 동작합니다.
프로젝트 데이터는 서버로 전송되지 않고 브라우저에만 저장됩니다.
