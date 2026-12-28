/* AI 에이전트 스튜디오 (AgentStudioMuse)
 * 독립 실행형 정적 앱: 내장 추천 엔진 + 선택적 BYOK LLM(OpenAI/Anthropic).
 * 핵심 로직(AgentStudioCore)은 브라우저와 Node 테스트에서 모두 사용할 수 있다.
 */
'use strict';

/* ============================== 핵심 로직 ============================== */

/* 레이어 색상·태그라인·연결 라벨은 공간 버전과 동일하게 고정한다.
   link = 이 카드와 다음 카드 사이의 연결 라벨 */
const LAYERS = [
  { key: 'llm',     name: 'LLM',     role: '추론·생성의 두뇌',        color: '#f5b544', link: '실행' },
  { key: 'harness', name: 'Harness', role: '실행 환경·컨텍스트·권한', color: '#38c8d8', link: '구동' },
  { key: 'agent',   name: 'Agent',   role: '역할·오케스트레이션',     color: '#9a7bff', link: '절차' },
  { key: 'skill',   name: 'Skill',   role: '재사용 절차·작업 규칙',   color: '#34c98e', link: '호출' },
  { key: 'tool',    name: 'Tool',    role: '함수·CLI·실행 도구',      color: '#f2784b', link: '노출' },
  { key: 'mcp',     name: 'MCP',     role: '외부 시스템 연결 서버',   color: '#e5639e', link: '연동' },
  { key: 'connect', name: 'Connect', role: '계정·서비스 연결',        color: '#5b8def', link: '' },
];
const LAYER_KEYS = LAYERS.map(l => l.key);

const PLATFORMS = {
  claude:  { label: 'Claude',  file: 'CLAUDE.md',               docTitle: 'Claude 작업지시서' },
  openai:  { label: 'OpenAI',  file: 'AGENTS.md',               docTitle: 'OpenAI / Codex 작업지시서' },
  chatgpt: { label: 'ChatGPT', file: 'chatgpt-instructions.md', docTitle: 'ChatGPT 프로젝트 지침' },
  muse:    { label: 'Muse',    file: 'MUSE.md',                 docTitle: 'Muse 작업지시서' },
};

const CATEGORY_PATTERNS = {
  code:       /코드|개발|프로그래밍|버그|리팩토|스크립트|소프트웨어|앱\s|웹사이트|웹\s*앱|api|함수|빌드|테스트\s*코드/i,
  doc:        /문서|보고서|요약|번역|매뉴얼|기획|글쓰기|작성|회의록|제안서/i,
  data:       /데이터|분석|엑셀|통계|차트|csv|스프레드시트|수치|집계/i,
  web:        /웹|검색|뉴스|조사|리서치|사이트|크롤링|스크래핑/i,
  email:      /이메일|메일|gmail|받은편지함/i,
  schedule:   /일정|캘린더|회의|예약|알림|스케줄/i,
  automation: /자동화|매일|매주|주기|반복|모니터링|크론|cron|정기/i,
  image:      /이미지|사진|그림|영상|디자인|썸네일|일러스트/i,
  file:       /파일|폴더|pdf|다운로드|업로드|압축|zip/i,
  github:     /github|깃허브|저장소|커밋|푸시|풀\s*리퀘스트|이슈|배포/i,
  hardware:   /장비|plc|dmx|센서|컨트롤러|하드웨어|조명|모터|시리얼|udp|art-?net/i,
  support:    /고객|상담|문의|응대|챗봇|cs\b/i,
  finance:    /결제|비용|예산|재무|송금|구매|청구|정산/i,
};

function analyzeTask(text) {
  const t = String(text || '');
  const found = {};
  for (const [k, re] of Object.entries(CATEGORY_PATTERNS)) found[k] = re.test(t);
  found.count = Object.values(found).filter(Boolean).length;
  found.risky = /삭제|발송|전송|결제|송금|배포|푸시|게시|공개|초기화|덮어쓰/.test(t);
  found.needsApproval = /승인|확인\s*후|검토\s*후|허가|동의/.test(t);
  found.mentionsVerify = /검증|테스트|확인|검토|점검/.test(t);
  found.mentionsSecret = /api\s*키|비밀번호|토큰|시크릿|인증\s*정보|개인정보/i.test(t);
  return found;
}

function emptyLayer() { return { title: '', desc: '', items: [], rationale: '', custom: false, hint: '' }; }
function emptyLayers() { const o = {}; for (const k of LAYER_KEYS) o[k] = emptyLayer(); return o; }

function layer(title, desc, items, rationale) {
  return { title, desc, items: items || [], rationale: rationale || '', custom: false, hint: '' };
}

/**
 * 내장 추천 엔진: 작업 텍스트의 키워드를 분석해 7레이어 구성을 생성한다.
 * @param {{title,task,io,constraints,platform}} input
 * @param {string} [hint] 특정 레이어 재추천 시 사용자 힌트
 */
function recommendLayers(input, hint) {
  const task = String((input && input.task) || '');
  const io = String((input && input.io) || '');
  const constraints = String((input && input.constraints) || '');
  const platform = (input && input.platform) || 'claude';
  const a = analyzeTask([task, io, constraints, hint || ''].join('\n'));
  const h = String(hint || '');
  const cheap = /저렴|빠른|속도|경량|가벼운/.test(h);
  const precise = /정확|꼼꼼|고성능|최고|깊이|신중/.test(h);
  const local = /로컬|오프라인|온프레미스|내부망/.test(h);
  const complex = a.code || a.data || a.hardware || a.count >= 3;

  /* --- LLM --- */
  const llmByPlatform = {
    claude:  ['Claude 고성능 추론 모델', 'Claude 균형형 모델'],
    openai:  ['OpenAI 고성능 추론 모델 (GPT 계열)', 'OpenAI 균형형 모델 (GPT 계열)'],
    chatgpt: ['ChatGPT 고성능 모델', 'ChatGPT 균형형 모델'],
    muse:    ['Muse 개인 에이전트 모델', 'Muse 개인 에이전트 모델'],
  };
  const pair = llmByPlatform[platform] || llmByPlatform.claude;
  let llmTitle = (complex || precise) && !cheap ? pair[0] : pair[1];
  if (cheap) llmTitle = pair[1].replace('균형형', '경량·고속');
  if (local) llmTitle = '로컬 LLM (온프레미스) + 필요 시 클라우드 폴백';
  const llm = layer(llmTitle,
    '작업의 판단과 생성을 담당하는 중심 모델입니다. ' +
    (complex ? '복잡한 추론이 필요해 고성능 모델을 권장합니다.' : '속도와 비용의 균형을 우선했습니다.'),
    [
      '역할: 계획 수립, 도구 선택, 결과 종합',
      '추론 수준: ' + (complex || precise ? '높음 (단계별 계획 후 실행)' : '보통 (바로 실행, 막히면 계획 수립)'),
      '출력 언어: 한국어 (사용자 입력 언어에 맞춤)',
      a.doc || a.support ? '톤: 정확하고 간결하게, 근거 없는 단정 금지' : '불확실한 내용은 추정이라고 표시',
    ],
    (complex ? '작업에 복잡한 추론·판단이 포함되어 고성능 모델이 품질 차이를 만듭니다.'
             : '작업 범위가 명확해 균형형 모델로 속도와 비용을 아낄 수 있습니다.') +
    ' 목표 플랫폼(' + (PLATFORMS[platform] || PLATFORMS.claude).label + ')에 맞춘 선택입니다.');

  /* --- Harness --- */
  const harnessItems = [
    '컨텍스트: 작업 지시서 + 관련 파일/기록을 시작 시 로드',
    '메모리: 프로젝트 상태와 결정 사항을 파일로 지속 저장',
    '권한: 읽기 자유, 쓰기·외부 전송은 승인 게이트 통과 후',
    '실패 처리: 오류 시 원인 기록 후 1회 재시도, 반복 실패 시 사용자에게 보고',
    '검증 루프: 결과물을 체크리스트로 자체 검증한 뒤 완료 보고',
  ];
  if (a.automation) harnessItems.unshift('실행 방식: 스케줄러(크론/훅)로 주기 실행, 실행 로그 보관');
  if (a.risky) harnessItems.push('위험 작업(삭제·발송·배포 등)은 실행 전 대상과 영향을 명시하고 승인받기');
  if (/승인|확인/.test(h)) harnessItems.push('힌트 반영: 모든 외부 영향 작업에 명시적 승인 단계 추가');
  const harness = layer(
    a.automation ? '스케줄 실행 하네스 (크론 + 로그 + 승인 게이트)' : '대화형 실행 하네스 (컨텍스트·메모리·승인 게이트)',
    'LLM이 안전하게 일할 수 있는 실행 환경입니다. 컨텍스트 주입, 권한 통제, 검증 루프를 담당합니다.',
    harnessItems,
    (a.automation ? '주기 실행 작업이라 스케줄러와 실행 로그가 필요합니다. ' : '대화형 작업이라 컨텍스트·메모리 관리가 중심입니다. ') +
    (a.risky ? '되돌리기 어려운 작업이 포함되어 승인 게이트를 뒀습니다.' : '쓰기·외부 전송에 승인 게이트를 둬 안전하게 운용합니다.'));

  /* --- Agent --- */
  const multi = a.count >= 3 || (a.code && a.doc) || (a.web && a.data);
  const agentItems = multi
    ? ['오케스트레이터: 작업을 분해하고 서브에이전트에 위임, 결과 통합',
       '조사 담당: 자료 수집과 근거 정리',
       '실행 담당: 실제 산출물 제작',
       '검토 담당: 산출물을 기준표로 검증하고 수정 요청']
    : ['단일 에이전트가 계획 → 실행 → 자체 검토 순서로 진행',
       '막히는 지점은 임의로 진행하지 말고 선택지를 제시'];
  if (a.support) agentItems.push('응대 규칙: 모르는 내용은 지어내지 말고 담당자 연결로 안내');
  const agent = layer(
    multi ? '멀티 에이전트 (오케스트레이터 + 전문 서브에이전트)' : '단일 에이전트 + 자체 검토 단계',
    multi ? '작업 범위가 넓어 역할 분담이 품질과 속도에 유리합니다.'
          : '범위가 명확해 단일 에이전트가 단순하고 빠릅니다.',
    agentItems,
    multi ? '작업에 여러 성격의 일이 섞여 있어 조사·실행·검토를 나누는 편이 낫습니다.'
          : '단일 흐름으로 처리 가능해 오케스트레이션 비용을 줄였습니다.');

  /* --- Skill --- */
  const skillItems = ['작업 절차 스킬: 입력 확인 → 실행 → 검증 → 보고의 표준 흐름'];
  if (a.code) skillItems.push('코드 작업 스킬: 기존 코드 파악, 최소 변경, 테스트 실행 후 보고');
  if (a.doc) skillItems.push('문서 작성 스킬: 구조 먼저 합의, 실제 수치·화면 근거 사용');
  if (a.data) skillItems.push('데이터 분석 스킬: 원본 보존, 집계 기준 명시, 재현 가능한 계산');
  if (a.web) skillItems.push('리서치 스킬: 출처 확인, 최신 정보는 원문으로 검증');
  if (a.email || a.schedule) skillItems.push('커뮤니케이션 스킬: 발송 전 수신자·내용 확인, 스레드 유지');
  if (a.hardware) skillItems.push('장비 연동 스킬: 프로토콜 명세 확인, 시뮬레이션 후 실장비 테스트');
  if (a.image) skillItems.push('이미지 제작 스킬: 용도·규격 확인, 결과물 육안 검수');
  skillItems.push('보고 스킬: 완료/미확인/다음 선택지를 구분해 짧게 보고');
  const skill = layer('재사용 스킬 묶음 (' + (skillItems.length) + '종)',
    '반복되는 작업 방식을 절차로 고정해 품질을 일정하게 유지합니다.', skillItems,
    '작업 키워드에서 필요한 절차를 골라 스킬로 고정했습니다. 매번 지시하지 않아도 같은 품질이 나옵니다.');

  /* --- Tool --- */
  const toolItems = [];
  if (a.code) toolItems.push('코드 편집·실행 도구 (파일 읽기/쓰기, 셸, 테스트 러너)');
  if (a.file || a.doc) toolItems.push('파일 도구 (문서·PDF 읽기/쓰기, 변환)');
  if (a.web) toolItems.push('웹 검색·페이지 읽기 도구');
  if (a.data) toolItems.push('스프레드시트·차트 도구');
  if (a.image) toolItems.push('이미지 생성·편집 도구');
  if (a.hardware) toolItems.push('네트워크 도구 (UDP/TCP 송수신, 프로토콜 테스트)');
  if (!toolItems.length) toolItems.push('기본 파일·텍스트 도구');
  toolItems.push('계산·날짜 확인 등 정확성이 필요한 일은 도구로 검증');
  const tool = layer('도구 세트 (' + toolItems.length + '종)',
    'LLM이 실제 행동으로 옮길 때 사용하는 실행 수단입니다.', toolItems,
    '작업 내용에 등장한 실행 수단을 도구로 매핑했습니다. 정확성이 필요한 일은 도구 검증으로 분리합니다.');

  /* --- MCP / Connect (서로 일치하게 생성) --- */
  const services = [];
  if (a.github) services.push({ name: 'GitHub', mcp: 'GitHub MCP 서버 (저장소·이슈·PR)', connect: 'GitHub 계정 연결 (저장소 단위 권한)' });
  if (a.email) services.push({ name: 'Gmail', mcp: '메일 MCP 서버 (검색·초안·발송)', connect: 'Gmail 계정 연결' });
  if (a.schedule) services.push({ name: 'Google Calendar', mcp: '캘린더 MCP 서버 (일정 조회·등록)', connect: 'Google Calendar 연결' });
  if (a.file) services.push({ name: '파일 저장소', mcp: 'Filesystem/Drive MCP 서버 (파일 읽기·쓰기)', connect: '파일 저장소 연결 (허용 폴더만)' });
  if (a.data) services.push({ name: '데이터베이스', mcp: 'DB MCP 서버 (읽기 전용 쿼리 우선)', connect: '데이터베이스 연결 (읽기 권한부터)' });
  if (a.web && !services.length) services.push({ name: '웹', mcp: 'Fetch/Search MCP 서버 (공개 웹 읽기)', connect: '공개 웹 접근 (계정 연결 없음)' });

  const mcp = services.length
    ? layer('MCP 서버 구성 (' + services.map(s => s.name).join(', ') + ')',
        '외부 시스템을 표준 프로토콜(MCP)로 연결해 도구가 일관된 방식으로 호출하게 합니다.',
        services.map(s => s.mcp).concat([
          'MCP 사양 2026-07-28 stateless 기준: server/discover 구현, 요청별 _meta에 프로토콜 버전·클라이언트 기능 명시, 프로토콜 세션 전제 금지',
          '서버별 허용 도구 목록을 최소 권한으로 제한하고, 서버 버전을 고정해 보안 권고 확인 상태를 기록',
        ]),
        '연결 대상 서비스(' + services.map(s => s.name).join(', ') + ')를 표준 프로토콜로 노출해 도구 호출 방식을 통일합니다.')
    : layer('MCP 없음 (로컬 도구로 충분)',
        '외부 시스템 연동이 필요 없어 MCP 서버를 두지 않습니다. 필요해지면 그때 추가합니다.',
        ['로컬 도구만 사용', '연동 필요 시 MCP 서버를 추가하고 권한 범위를 명시'],
        '작업에 외부 시스템 연동이 없어 불필요한 연결 표면을 만들지 않았습니다.');

  const connect = services.length
    ? layer('서비스 연결: ' + services.map(s => s.name).join(', '),
        '실제 계정·서비스와의 연결입니다. 연결 범위를 작업에 필요한 만큼만 허용합니다.',
        services.map(s => s.connect).concat(['자격 증명은 코드·문서에 적지 않고 연결 설정에만 보관']),
        'MCP 서버가 붙을 실제 계정·서비스입니다. 권한은 작업에 필요한 범위로만 제한합니다.')
    : layer('연결 없음 (로컬 전용)',
        '외부 계정 연결 없이 로컬에서만 동작합니다.',
        ['외부 전송 없음', '연결이 필요해지면 대상과 권한을 먼저 합의'],
        '외부 계정 연결이 필요 없어 로컬 전용으로 두는 것이 가장 안전합니다.');

  const layers = { llm, harness, agent, skill, tool, mcp, connect };
  if (h) {
    // 힌트는 호출자가 특정 레이어에만 적용하므로 여기서는 표시만 남긴다.
    layers._hint = h;
  }
  return layers;
}

/** 특정 레이어만 힌트를 반영해 재추천한다. */
function recommendLayer(input, layerKey, hint) {
  const all = recommendLayers(input, hint);
  const picked = all[layerKey] || emptyLayer();
  if (hint) picked.items = picked.items.concat(['힌트 반영: ' + hint]);
  picked.custom = false;
  picked.hint = hint || '';
  return picked;
}


/* ============================== MCP 현행 사양 검토 기준 ==============================
 * 기준선(2026-12-26 확인): MCP 사양 2026-07-28이 현행(Current)이며 stateless 코어다.
 * - initialize/notifications/initialized 핸드셰이크와 Mcp-Session-Id 프로토콜 세션 제거
 * - 모든 요청이 _meta에 프로토콜 버전·클라이언트 기능을 실음
 * - 서버는 server/discover를 반드시 구현 (클라이언트 호출은 선택)
 * 출처: https://blog.modelcontextprotocol.io/posts/2026-07-28/
 * 보안 권고 기준선: MCP 레퍼런스 서버 v2.7.0(2026-12-05, 권고 32건),
 * v2.8.0(2026-12-11), v2.9.0(2026-12-18), v2.10.0(2026-12-25) 수정 버전.
 * 아래 최소 버전 미만은 알려진 권고에 해당할 수 있다.
 * 버전을 확인할 수 없는 서버는 안전하다고 단정하지 않고 "확인 필요"로 표시한다. */
const MCP_SPEC_BASELINE = {
  version: '2026-07-28',
  checkedAt: '2026-12-28',
  source: 'https://blog.modelcontextprotocol.io/posts/2026-07-28/',
  // 알려진 보안 수정 최소 버전 (레퍼런스 서버 기준선에서 확인된 것만)
  knownFixedVersions: [
    { match: /filesystem|파일\s*저장소/i, server: '@modelcontextprotocol/server-filesystem', minVersion: '2.5.0' },
    { match: /fetch|search|웹/i, server: 'mcp-server-fetch', minVersion: '2026.12.11' },
    { match: /memory/i, server: '@modelcontextprotocol/server-memory', minVersion: '2.2.3' },
    { match: /everything/i, server: '@modelcontextprotocol/server-everything', minVersion: '2.4.1',
      note: '2.5.1은 공식 보안 수정 목록에 없어 확인 필요' },
    { match: /git/i, server: 'mcp-server-git', minVersion: '2026.12.25',
      note: 'Python 3.11+ 필요, 3.10에서는 취약한 구버전이 조용히 유지될 수 있음' },
  ],
};

/** 구성 텍스트가 구 사양의 세션/핸드셰이크를 전제하는지 검사한다.
 *  "세션 전제 금지" 같은 부정·금지 표현은 전제로 보지 않는다. */
function detectSessionPremise(text) {
  // "세션 전제 금지/없음/제거" 같은 부정 표현은 전제가 아니므로 먼저 지운다.
  const t = String(text || '')
    .replace(/[^\n]*(전제|세션|핸드셰이크|handshake|initialize)[^\n]*(금지|없음|제거|사용하지 않|두지 않)[^\n]*/gi, '');
  const patterns = [
    /Mcp-Session-Id/i,
    /initialize\s*(핸드셰이크|교환|후|로|를|기반|단계|요청)/i,
    /(핸드셰이크|handshake)\s*(후|로|를|기반|단계|완료)/i,
    /프로토콜\s*세션\s*(유지|기반|전제|을|를|에서|으로)/,
    /세션\s*(id|아이디)\s*(유지|기반|전제|으로|를|을)/i,
    /세션을\s*(유지|전제|기반)/,
    /notifications\/initialized/i,
  ];
  return patterns.some(re => re.test(t));
}

/** MCP 레이어 구성에 대한 현행 사양·보안 확인 상태 판정. */
function mcpReview(project) {
  const layers = (project && project.layers) || emptyLayers();
  const mcp = layers.mcp || {};
  const mcpText = [mcp.title || '', mcp.desc || '', ...(mcp.items || [])].join('\n');
  const applies = !!mcpText.trim() && !/MCP 없음|사용하지 않/.test(mcpText);
  const base = {
    specVersion: MCP_SPEC_BASELINE.version,
    checkedAt: MCP_SPEC_BASELINE.checkedAt,
    source: MCP_SPEC_BASELINE.source,
    applies,
    stateless: applies ? '준수' : '해당 없음',
    sessionPremise: false,
    servers: [],
  };
  if (!applies) return base;

  base.sessionPremise = detectSessionPremise(mcpText);
  if (base.sessionPremise) base.stateless = '어긋남 (세션/핸드셰이크 전제)';

  // 추천 서버 목록: MCP 항목에서 "… MCP 서버" 형태를 뽑고, 없으면 제목에서 추정
  const names = [];
  for (const item of (mcp.items || [])) {
    const m = String(item).match(/^(.+?MCP 서버)/);
    if (m && !names.includes(m[1])) names.push(m[1]);
  }
  if (!names.length && /MCP/.test(mcp.title || '')) names.push(mcp.title);
  base.servers = names.map(name => {
    const known = MCP_SPEC_BASELINE.knownFixedVersions.find(k => k.match.test(name));
    // 구성에 버전이 고정돼 있지 않으므로 실제 사용 버전은 확인할 수 없다.
    const pinned = String(mcpText).match(new RegExp(
      name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^\\n]{0,20}?(\\d+\\.\\d+(?:\\.\\d+)?)'));
    return {
      name,
      version: pinned ? pinned[1] : '확인 필요 (구성에 버전 미고정)',
      security: known
        ? '확인 필요 — 알려진 보안 수정 최소 버전 ' + known.server + ' ' + known.minVersion + ' 이상인지 확인' +
          (known.note ? ' (' + known.note + ')' : '')
        : '확인 필요 — 보안 권고 확인 기록 없음',
      checkedAt: MCP_SPEC_BASELINE.checkedAt,
    };
  });
  return base;
}

/** 작업지시서·검토 화면 공용 MCP 검토 표시 줄. */
function mcpReviewLines(m) {
  if (!m || !m.applies)
    return ['- MCP: 구성에 MCP 서버가 없어 사양 검토 해당 없음 (기준 사양 ' +
      MCP_SPEC_BASELINE.version + ', 확인일 ' + MCP_SPEC_BASELINE.checkedAt + ')'];
  const lines = [
    '- MCP 적용 사양: ' + m.specVersion + ' (stateless 코어, 확인일 ' + m.checkedAt + ')',
    '- stateless 준수 여부: ' + m.stateless +
      (m.sessionPremise
        ? ' — initialize 핸드셰이크/프로토콜 세션 전제는 현행 사양과 어긋남. server/discover와 요청별 _meta 방식으로 바꿀 것'
        : ' — server/discover 구현과 요청별 _meta 명시를 전제로 함'),
  ];
  if (m.servers.length) {
    lines.push('- 추천 서버 보안 확인 상태:');
    m.servers.forEach(sv => lines.push(
      '  - ' + sv.name + ' / 버전: ' + sv.version + ' / 보안: ' + sv.security +
      ' (확인일 ' + sv.checkedAt + ')'));
  } else {
    lines.push('- 추천 서버 보안 확인 상태: 확인 필요 — 서버가 특정되지 않음 (확인일 ' + m.checkedAt + ')');
  }
  return lines;
}

/* ============================== 검토 엔진 ============================== */

function reviewProject(project) {
  const layers = project.layers || emptyLayers();
  const task = String(project.task || '');
  const io = String(project.io || '');
  const constraints = String(project.constraints || '');
  const allText = [task, io, constraints]
    .concat(LAYER_KEYS.flatMap(k => {
      const l = layers[k] || {};
      return [l.title || '', l.desc || '', ...(l.items || [])];
    })).join('\n');
  const a = analyzeTask(allText);
  const issues = [];
  const strengths = [];
  const add = (severity, title, suggestion) => issues.push({ severity, title, suggestion });

  if (task.trim().length < 20)
    add('high', '작업 내용이 너무 짧거나 비어 있음', '목적, 대상, 완료 기준을 한 문단으로 구체화하세요.');
  if (!constraints.trim())
    add('medium', '제약 조건이 비어 있음', '금지 사항, 권한 범위, 마감·비용 같은 제약을 명시하세요.');

  let filled = 0;
  for (const k of LAYER_KEYS) {
    const l = layers[k] || {};
    const meta = LAYERS.find(x => x.key === k);
    if (!String(l.title || '').trim() || !String(l.desc || '').trim())
      add('high', meta.name + ' 레이어가 비어 있음', meta.name + ' 구성을 지정하거나 추천을 적용하세요.');
    else {
      filled++;
      if (!(l.items || []).filter(Boolean).length)
        add('low', meta.name + ' 레이어에 세부 항목이 없음', '세부 항목을 2개 이상 적으면 지시서가 구체적이 됩니다.');
    }
  }
  if (filled === LAYER_KEYS.length) strengths.push('7개 레이어가 모두 채워져 있음');
  const customCount = LAYER_KEYS.filter(k => layers[k] && layers[k].custom).length;
  if (customCount) strengths.push('직접 지정한 레이어 ' + customCount + '개가 의도를 반영함');
  if (constraints.trim()) strengths.push('제약 조건이 명시되어 있음');

  if (a.risky && !a.needsApproval)
    add('high', '위험 작업이 있는데 승인 절차가 없음',
        '삭제·발송·배포 같은 작업은 실행 전 승인 게이트를 Harness에 명시하세요.');
  else if (a.risky && a.needsApproval)
    strengths.push('위험 작업에 승인 절차가 포함되어 있음');

  if (!a.mentionsVerify)
    add('medium', '검증 방법이 보이지 않음', '테스트, 체크리스트, 육안 확인 등 완료 검증 방법을 추가하세요.');
  else strengths.push('검증·확인 단계가 포함되어 있음');

  const mcpText = ((layers.mcp || {}).title || '') + ' ' + ((layers.mcp || {}).desc || '');
  const connectText = ((layers.connect || {}).title || '') + ' ' + ((layers.connect || {}).desc || '');
  const mcpNone = /없음|사용하지 않/.test(mcpText);
  const connectNone = /없음|로컬 전용/.test(connectText);
  if (mcpNone && !connectNone)
    add('medium', 'MCP와 Connect 구성이 어긋남', '서비스를 연결한다면 호출 경로(MCP 또는 커넥터)를 명시하세요.');
  if (!mcpNone && connectNone)
    add('medium', 'MCP 서버는 있는데 연결 대상이 없음', 'MCP 서버가 붙을 서비스/계정을 Connect에 적거나 MCP를 제거하세요.');
  if (!mcpNone && !connectNone) strengths.push('MCP와 Connect가 서로 일치함');

  if (a.mentionsSecret && !/보관|노출|금지|마스킹|환경\s*변수/.test(allText))
    add('high', '자격 증명 언급이 있으나 보안 규칙이 없음',
        '키·토큰은 코드/문서에 적지 않고 안전한 저장소에만 두는 규칙을 추가하세요.');

  if (/모든|전부|항상/.test(constraints) && constraints.length < 30)
    add('low', '제약이 지나치게 포괄적임', '예외와 우선순위를 적어 해석 여지를 줄이세요.');

  const mcp = mcpReview(project);
  if (mcp.applies && mcp.sessionPremise)
    add('high', 'MCP 구성이 현행 사양과 어긋남 (세션/핸드셰이크 전제)',
        'MCP 사양 ' + mcp.specVersion + '은 stateless입니다. initialize 핸드셰이크와 프로토콜 세션 전제를 제거하고 server/discover와 요청별 _meta 방식으로 바꾸세요.');
  else if (mcp.applies)
    strengths.push('MCP 구성이 현행 stateless 사양(' + mcp.specVersion + ') 기준을 따름');
  // 서버 버전·보안 확인 필요 상태는 점수 감점이 아니라 MCP 확인 항목으로만 표시한다.

  const deduct = { high: 15, medium: 8, low: 4 };
  let score = 100 - issues.reduce((s, i) => s + (deduct[i.severity] || 0), 0);
  score = Math.max(0, Math.min(100, score));
  const verdict = score >= 85 ? '진행 가능' : score >= 60 ? '보완 후 진행' : '재구성 필요';
  const order = { high: 0, medium: 1, low: 2 };
  issues.sort((x, y) => order[x.severity] - order[y.severity]);
  return { score, verdict, strengths, issues, mcp, reviewedAt: new Date().toISOString() };
}

/* ============================== 작업지시서 생성 ============================== */

function layerSection(project) {
  return LAYERS.map(meta => {
    const l = (project.layers || {})[meta.key] || emptyLayer();
    const items = (l.items || []).filter(Boolean);
    return [
      '### ' + meta.name + ' — ' + meta.role,
      '',
      '**구성:** ' + (l.title || '(미지정)') + (l.custom ? ' _(사용자 직접 지정)_' : ''),
      '',
      l.desc || '',
      '',
      ...(items.length ? items.map(i => '- ' + i) : ['- (세부 항목 없음)']),
      ...(l.rationale ? ['', '**근거:** ' + l.rationale] : []),
    ].join('\n');
  }).join('\n\n');
}

function reviewSection(project) {
  const r = project.review;
  if (!r) return '아직 검토를 실행하지 않았습니다. 스튜디오에서 검토 후 다시 생성하세요.';
  const lines = [
    '- 점수: ' + r.score + ' / 100',
    '- 판정: ' + r.verdict,
  ];
  if (r.strengths && r.strengths.length) {
    lines.push('- 강점:');
    r.strengths.forEach(s => lines.push('  - ' + s));
  }
  if (r.issues && r.issues.length) {
    lines.push('- 보완 사항:');
    r.issues.forEach(i => lines.push('  - [' + i.severity + '] ' + i.title + ' → ' + i.suggestion));
  } else lines.push('- 보완 사항: 없음');
  lines.push(...mcpReviewLines(r.mcp || mcpReview(project)));
  return lines.join('\n');
}

const FORMAT_NOTES = {
  claude: [
    '이 파일은 Claude(Claude Code 포함)가 프로젝트 루트에서 읽는 `CLAUDE.md`입니다.',
    '파일을 수정하기 전에 관련 코드를 먼저 읽고, 변경 범위를 최소로 유지하세요.',
    '변경 후에는 테스트/빌드를 실행하고 결과를 그대로 보고하세요.',
  ],
  openai: [
    '이 파일은 OpenAI 에이전트(Codex 등)가 읽는 `AGENTS.md`입니다.',
    '작업 전 저장소 구조와 기존 명령어(빌드·테스트)를 확인하세요.',
    '커밋·푸시는 사용자가 명시적으로 요청할 때만 수행하세요.',
  ],
  chatgpt: [
    '아래 내용을 ChatGPT 프로젝트 지침(또는 맞춤 지침)에 붙여넣어 사용하세요.',
    '파일 작업이 필요하면 사용자에게 업로드를 요청하고, 결과물은 다운로드 가능한 형태로 제공하세요.',
    '모르는 사실은 지어내지 말고 확인이 필요하다고 말하세요.',
  ],
  muse: [
    '이 파일은 Muse가 읽는 `MUSE.md` 작업지시서입니다.',
    '기존 메모리·파일·연결된 서비스를 먼저 확인하고, 확인한 사실과 추정을 구분해 보고하세요.',
    '외부 전송·삭제·결제 같은 작업은 실행 전 승인을 받으세요.',
  ],
};

function generateDoc(project, format) {
  const fmt = PLATFORMS[format] ? format : 'claude';
  const title = project.title || '제목 없는 작업';
  const notes = FORMAT_NOTES[fmt].map(n => '- ' + n).join('\n');
  return [
    '# ' + PLATFORMS[fmt].docTitle + ' — ' + title,
    '',
    '> AI 에이전트 스튜디오(AgentStudioMuse)에서 생성한 작업지시서입니다.',
    '',
    '## 사용 안내',
    '',
    notes,
    '',
    '## 1. 작업 목적',
    '',
    project.task || '(작업 내용 미입력)',
    '',
    '## 2. 입력과 출력',
    '',
    project.io || '(미정의 — 작업 시작 전에 사용자와 확정할 것)',
    '',
    '## 3. 제약 조건',
    '',
    project.constraints || '(미정의 — 권한 범위와 금지 사항을 먼저 확인할 것)',
    '',
    '## 4. 에이전트 아키텍처 (7레이어)',
    '',
    layerSection(project),
    '',
    '## 5. 작업 규칙',
    '',
    '- 시작 전에 입력·제약·완료 기준을 확인하고, 모호하면 선택지를 제시한다.',
    '- 삭제·발송·배포·결제 등 되돌리기 어려운 작업은 실행 전 승인을 받는다.',
    '- 자격 증명(API 키, 토큰, 비밀번호)은 코드·문서·로그에 적지 않는다.',
    '- 확인하지 못한 것은 확인한 것처럼 말하지 않는다. 검증 범위와 한계를 구분해 보고한다.',
    '- 기존 자산의 이름·구조·표기를 임의로 바꾸지 않는다.',
    '',
    '## 6. 작업 흐름',
    '',
    '1. 입력과 기존 자료를 읽고 현재 상태를 파악한다.',
    '2. 실행 계획을 짧게 제시하고, 범위가 갈리는 지점은 확인받는다.',
    '3. 계획대로 실행하되, 중간 결과물을 눈으로 확인할 수 있게 남긴다.',
    '4. 검증 기준에 따라 자체 검증한다.',
    '5. 완료 내용, 검증 결과, 남은 한계, 다음 선택지를 보고한다.',
    '',
    '## 7. 검증 기준',
    '',
    '- 출력이 2절의 형식과 내용을 충족하는가',
    '- 제약 조건(3절)을 위반하지 않았는가',
    '- 위험 작업에 승인 절차가 적용되었는가',
    '- 결과를 재현하거나 확인할 방법이 남아 있는가',
    '',
    '## 8. 구성 검토 결과',
    '',
    reviewSection(project),
    '',
  ].join('\n');
}

/* ============================== BYOK LLM ============================== */

function extractJson(text) {
  const s = String(text || '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('LLM 응답에서 JSON을 찾지 못했습니다.');
  return JSON.parse(s.slice(start, end + 1));
}

function normalizeLayers(raw) {
  const out = emptyLayers();
  for (const k of LAYER_KEYS) {
    const r = (raw && raw[k]) || {};
    out[k] = {
      title: String(r.title || ''),
      desc: String(r.desc || ''),
      items: Array.isArray(r.items) ? r.items.map(String).filter(Boolean) : [],
      rationale: String(r.rationale || ''),
      custom: false,
      hint: '',
    };
  }
  return out;
}

function normalizeReview(raw, project) {
  const score = Math.max(0, Math.min(100, Number(raw && raw.score) || 0));
  const verdict = ['진행 가능', '보완 후 진행', '재구성 필요'].includes(raw && raw.verdict)
    ? raw.verdict
    : (score >= 85 ? '진행 가능' : score >= 60 ? '보완 후 진행' : '재구성 필요');
  const out = {
    score,
    verdict,
    strengths: Array.isArray(raw && raw.strengths) ? raw.strengths.map(String) : [],
    issues: Array.isArray(raw && raw.issues)
      ? raw.issues.map(i => ({
          severity: ['high', 'medium', 'low'].includes(i.severity) ? i.severity : 'medium',
          title: String(i.title || ''),
          suggestion: String(i.suggestion || ''),
        }))
      : [],
    reviewedAt: new Date().toISOString(),
  };
  if (project) {
    out.mcp = mcpReview(project);
    if (out.mcp.applies && out.mcp.sessionPremise &&
        !out.issues.some(i => /MCP/.test(i.title) && /사양|세션/.test(i.title)))
      out.issues.unshift({
        severity: 'high',
        title: 'MCP 구성이 현행 사양과 어긋남 (세션/핸드셰이크 전제)',
        suggestion: 'MCP 사양 ' + out.mcp.specVersion + '은 stateless입니다. server/discover와 요청별 _meta 방식으로 바꾸세요.',
      });
  }
  return out;
}

function recommendPrompt(project, layerKey, hint) {
  const scope = layerKey
    ? '특히 "' + layerKey + '" 레이어를 다음 힌트를 반영해 다시 설계하세요: ' + (hint || '(힌트 없음)') +
      ' 그래도 JSON에는 7개 레이어를 모두 포함하세요.'
    : '7개 레이어 전체를 설계하세요.';
  return [
    '당신은 AI 에이전트 아키텍처 설계자입니다. 아래 작업에 맞는 에이전트 구성을 설계하세요.',
    scope,
    '',
    '[작업 제목] ' + (project.title || ''),
    '[작업 내용] ' + (project.task || ''),
    ...(project.io ? ['[입력·출력] ' + project.io] : []),
    '[제약·선호] ' + (project.constraints || ''),
    '[목표 플랫폼] ' + (PLATFORMS[project.platform] || PLATFORMS.claude).label,
    '',
    '레이어: llm(모델), harness(실행 환경·권한·검증), agent(역할·오케스트레이션),',
    'skill(재사용 절차), tool(실행 도구), mcp(외부 연결 서버), connect(계정·서비스 연결).',
    'MCP와 Connect는 서로 일치해야 합니다. 위험 작업에는 승인 절차를 포함하세요.',
    'MCP를 쓴다면 현행 사양 2026-07-28 stateless 기준을 따르세요: initialize 핸드셰이크나',
    '프로토콜 세션을 전제하지 말고, server/discover 구현과 요청별 _meta 명시를 포함하세요.',
    '추천 MCP 서버는 버전을 고정하고 보안 권고 확인 상태를 적으세요. 확인 못 하면 확인 필요로 표시하세요.',
    '',
    '설명 없이 아래 JSON 형식으로만 답하세요:',
    '{"llm":{"title":"...","desc":"...","items":["..."],"rationale":"이 구성을 고른 근거"},',
    '"skill":{...},"tool":{...},"mcp":{...},"connect":{...}}',
  ].join('\n');
}

function reviewPrompt(project) {
  return [
    '당신은 AI 에이전트 아키텍처 검토자입니다. 아래 구성을 엄격하게 검토하세요.',
    '누락, 레이어 간 불일치(MCP/Connect), 과도한 권한, 승인 절차 부재, 검증 방법 부재,',
    '보안 문제(자격 증명 노출)를 중심으로 보세요.',
    'MCP 구성이 있으면 현행 사양 2026-07-28 stateless 준수 여부를 반드시 확인하세요:',
    'initialize 핸드셰이크나 프로토콜 세션(Mcp-Session-Id)을 전제한 설계는 현행 사양과 어긋난다고',
    '높음 심각도로 표시하고 server/discover와 요청별 _meta 방식을 제안하세요.',
    '추천 MCP 서버의 버전이 고정되지 않았거나 보안 권고 확인 기록이 없으면 안전하다고 단정하지 말고',
    '확인 필요로 표시하게 하세요.',
    '',
    '[작업 제목] ' + (project.title || ''),
    '[작업 내용] ' + (project.task || ''),
    ...(project.io ? ['[입력·출력] ' + project.io] : []),
    '[제약·선호] ' + (project.constraints || ''),
    '[구성 JSON] ' + JSON.stringify(project.layers || {}),
    '',
    '설명 없이 아래 JSON 형식으로만 답하세요:',
    '{"score":0,"verdict":"진행 가능|보완 후 진행|재구성 필요","strengths":["..."],',
    '"issues":[{"severity":"high|medium|low","title":"...","suggestion":"..."}]}',
  ].join('\n');
}

/**
 * BYOK LLM 호출. 키는 호출자가 localStorage에서 읽어 전달하며,
 * 이 함수는 해당 제공사의 공식 API 엔드포인트로만 전송한다.
 */
async function callLLM(settings, prompt) {
  const provider = settings.provider;
  const model = String(settings.model || '').trim();
  const apiKey = String(settings.apiKey || '').trim();
  if (!model || !apiKey) throw new Error('모델 이름과 API 키를 설정에서 입력하세요.');
  const system = '당신은 AI 에이전트 아키텍처 전문가입니다. 요청된 JSON 형식으로만 답합니다.';
  let res;
  if (provider === 'anthropic') {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model, max_tokens: 4096, system,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) throw new Error('Anthropic API 오류 (HTTP ' + res.status + '): ' + (await res.text()).slice(0, 300));
    const data = await res.json();
    const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
    return extractJson(text);
  }
  // 기본: OpenAI
  res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({
      model, temperature: 0.4,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error('OpenAI API 오류 (HTTP ' + res.status + '): ' + (await res.text()).slice(0, 300));
  const data = await res.json();
  const text = data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';
  return extractJson(text);
}

const AgentStudioCore = {
  LAYERS, LAYER_KEYS, PLATFORMS,
  analyzeTask, emptyLayer, emptyLayers,
  recommendLayers, recommendLayer,
  reviewProject, generateDoc, reviewSection, layerSection,
  MCP_SPEC_BASELINE, mcpReview, mcpReviewLines, detectSessionPremise,
  extractJson, normalizeLayers, normalizeReview,
  recommendPrompt, reviewPrompt, callLLM,
};
if (typeof module !== 'undefined' && module.exports) module.exports = AgentStudioCore;

/* ============================== 브라우저 UI ==============================
 * 화면 구성은 공간 버전 "AI 에이전트 스튜디오"와 동일하게 맞춘다:
 * 워크플로 스트립 / 왼쪽 작업 입력+프로젝트 / 가운데 레이어 구성 /
 * 오른쪽 LLM 검토+작업지시서 출력. 엔진(추천·검토·문서 생성)은 위 코어 그대로. */

if (typeof document !== 'undefined') {
  const $ = sel => document.querySelector(sel);
  const STORE_PROJECTS = 'agentStudioMuse.projects.v1';
  const STORE_SETTINGS = 'agentStudioMuse.settings.v1';

  /* 레이어 아이콘 (Lucide 스타일 라인 아이콘, 인라인 SVG) */
  const ICON_PATHS = {
    llm: '<path d="M12 2a4 4 0 0 1 4 4v1h1a3 3 0 0 1 3 3v1a3 3 0 0 1-3 3h-1"/><path d="M12 2a4 4 0 0 0-4 4v1H7a3 3 0 0 0-3 3v1a3 3 0 0 0 3 3h1"/><path d="M12 14v8"/><path d="M8 22h8"/><path d="M9 9h.01M15 9h.01"/>',
    harness: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h13M21 18h-1"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="19" cy="18" r="2"/>',
    agent: '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V4M8 4h8"/><circle cx="9" cy="13" r=".5" fill="currentColor"/><circle cx="15" cy="13" r=".5" fill="currentColor"/><path d="M9 17h6"/>',
    skill: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
    tool: '<path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/>',
    mcp: '<path d="M9 2v6M15 2v6"/><path d="M6 8h12v3a6 6 0 0 1-12 0V8z"/><path d="M12 17v5"/>',
    connect: '<path d="M10 14a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 10a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  };
  function layerIcon(key) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICON_PATHS[key] || '') + '</svg>';
  }

  const EXAMPLES = [
    { label: '아침 브리핑', title: '아침 브리핑 에이전트', platform: 'claude',
      task: '매일 아침 이메일과 일정, GitHub 이슈를 모아 오늘 할 일을 우선순위 순으로 정리해 브리핑 문서를 만든다. 중요한 메일은 답장 초안까지 작성하되 발송은 하지 않는다.',
      constraints: '메일 발송·일정 변경은 승인 후에만. 개인정보는 브리핑에 그대로 노출하지 않기. 매일 오전 8시 실행.' },
    { label: '코드 리뷰 봇', title: '코드 리뷰 봇', platform: 'openai',
      task: 'GitHub 저장소에 새 풀 리퀘스트가 올라오면 코드 변경을 리뷰하고 버그 가능성과 개선점을 코멘트로 남긴다.',
      constraints: '코드를 직접 수정하거나 머지하지 않는다. 코멘트만 작성.' },
    { label: '문서 요약', title: '문서 요약 도우미', platform: 'chatgpt',
      task: '긴 보고서와 회의록 문서를 받아 핵심 결정 사항과 할 일을 요약해 정리한다.',
      constraints: '원문에 없는 내용을 지어내지 않기. 수치는 원문 그대로 인용.' },
    { label: '장비 모니터링', title: '장비 상태 모니터링', platform: 'muse',
      task: 'PLC와 센서 장비 상태를 주기적으로 확인해 이상이 있으면 알림 문서를 만들고 담당자에게 보고한다.',
      constraints: '장비 제어 명령은 보내지 않는다. 읽기 전용 모니터링만.' },
  ];

  let projects = loadJson(STORE_PROJECTS, []);
  let settings = loadJson(STORE_SETTINGS, { provider: 'openai', model: '', apiKey: '' });
  let currentId = projects.length ? projects[0].id : null;
  let docFormat = 'claude';
  let docDirty = false;
  let busy = false;
  let editingLayerKey = null;
  let hintLayerKey = null;

  function loadJson(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function saveProjects() { localStorage.setItem(STORE_PROJECTS, JSON.stringify(projects)); }
  function saveSettings() { localStorage.setItem(STORE_SETTINGS, JSON.stringify(settings)); }
  function current() { return projects.find(p => p.id === currentId) || null; }
  function uid() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function byokReady() { return Boolean(settings.apiKey && settings.model); }
  function modeLabel() {
    return byokReady()
      ? 'BYOK LLM · ' + (settings.provider === 'anthropic' ? 'Anthropic' : 'OpenAI') + ' / ' + settings.model
      : '내장 추천 엔진';
  }
  function touch(p) { p.updatedAt = new Date().toISOString(); saveProjects(); }
  function setStatus(msg, isError) {
    const el = $('#status');
    el.textContent = msg || '';
    el.className = 'status' + (isError ? ' error' : '');
    if (msg && !isError) setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 6000);
  }
  function openDialog(d) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); }
  function closeDialog(d) { if (d.close) d.close(); else d.removeAttribute('open'); }

  /* 폼 ↔ 프로젝트. io 필드는 화면에서 제거됐지만 기존 데이터는 건드리지 않고 보존한다. */
  function readForm() {
    return {
      title: $('#fTitle').value,
      task: $('#fTask').value,
      constraints: $('#fConstraints').value,
      platform: $('#fPlatform').value,
    };
  }
  function syncForm(p) { Object.assign(p, readForm()); }
  function fillForm(p) {
    $('#fTitle').value = p ? (p.title || '') : '';
    $('#fTask').value = p ? (p.task || '') : '';
    $('#fConstraints').value = p ? (p.constraints || '') : '';
    $('#fPlatform').value = p ? (p.platform || 'claude') : 'claude';
  }

  function createProject(seed) {
    const p = Object.assign({
      id: uid(), title: '', task: '', io: '', constraints: '',
      platform: 'claude', layers: emptyLayers(), review: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }, seed || {});
    projects.unshift(p);
    currentId = p.id;
    docFormat = p.platform || 'claude';
    docDirty = false;
    saveProjects();
    return p;
  }

  /* ---------- 렌더링 ---------- */

  function render() {
    $('#modeBadge').textContent = modeLabel();
    renderProjectList();
    const p = current();
    const active = document.activeElement;
    const formIds = ['fTitle', 'fTask', 'fConstraints', 'fPlatform'];
    if (!formIds.includes(active && active.id)) fillForm(p);
    $('#recommendBtn').textContent = p ? '전체 재추천' : 'AI 추천으로 구성 만들기';
    $('#centerTitle').textContent = p ? (p.title || '제목 없는 프로젝트') : '';
    $('#centerEmpty').hidden = Boolean(p);
    renderLayers(p);
    renderReview(p);
    renderDoc(p);
  }

  function renderProjectList() {
    const list = $('#projectList');
    if (!projects.length) {
      list.innerHTML = '<p class="muted small">저장된 프로젝트가 없습니다.</p>';
      return;
    }
    list.innerHTML = projects.map(p => {
      const segments = LAYERS.map(meta => {
        const filled = p.layers && p.layers[meta.key] && String(p.layers[meta.key].title || '').trim();
        return '<span class="' + (filled ? 'filled' : '') + '" style="--seg:' + meta.color +
          '" title="' + meta.name + '"></span>';
      }).join('');
      return '<div class="project-item' + (p.id === currentId ? ' active' : '') + '">' +
        '<button class="project-open" data-open="' + p.id + '">' +
          '<span class="project-title">' + esc(p.title || '제목 없는 프로젝트') + '</span>' +
          '<span class="project-meta"><span>' + esc((PLATFORMS[p.platform] || {}).label || '') + '</span>' +
            (p.review ? '<span class="project-score">' + p.review.score + '점 · ' + esc(p.review.verdict) + '</span>' : '') +
          '</span>' +
          '<span class="layer-progress">' + segments + '</span>' +
        '</button>' +
        '<span class="project-actions">' +
          '<button data-dup="' + p.id + '">복제</button>' +
          '<button data-del="' + p.id + '">삭제</button>' +
        '</span>' +
      '</div>';
    }).join('');
  }

  function renderLayers(p) {
    const wrap = $('#layerStack');
    if (!p) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = LAYERS.map(meta => {
      const l = p.layers[meta.key] || emptyLayer();
      const items = (l.items || []).filter(Boolean);
      const card = '<article class="layer-card" style="--layer:' + meta.color + '">' +
        '<div class="layer-head">' +
          '<span class="layer-icon">' + layerIcon(meta.key) + '</span>' +
          '<span><span class="layer-name">' + meta.name + '</span> ' +
          '<span class="layer-tagline">' + meta.role + '</span></span>' +
          '<span class="layer-head-actions">' +
            (l.custom ? '<span class="badge custom">직접 지정</span>' : '') +
            '<button class="btn tiny" data-edit-layer="' + meta.key + '">지정</button>' +
            '<button class="btn tiny" data-ai-layer="' + meta.key + '">AI 추천</button>' +
          '</span>' +
        '</div>' +
        (l.title
          ? '<p class="layer-title">' + esc(l.title) + '</p>'
          : '<p class="layer-title empty">아직 지정되지 않았습니다 — 지정하거나 AI 추천을 받아 보세요.</p>') +
        (l.desc ? '<p class="layer-desc">' + esc(l.desc) + '</p>' : '') +
        (items.length
          ? '<div class="item-chips">' + items.map(i => '<span class="item-chip">' + esc(i) + '</span>').join('') + '</div>'
          : '') +
        (l.rationale
          ? '<p class="layer-rationale"><span class="r-label">근거</span>' + esc(l.rationale) + '</p>'
          : '') +
      '</article>';
      return card + (meta.link
        ? '<div class="connector" aria-hidden="true">' + meta.link + '</div>' : '');
    }).join('');
  }

  function renderReview(p) {
    const box = $('#reviewResult');
    if (!p) { box.innerHTML = '<p class="muted small">구성을 만들면 여기서 검토할 수 있습니다.</p>'; return; }
    const r = p.review;
    if (!r) {
      box.innerHTML = '<p class="muted small">아직 검토하지 않았습니다. 구성을 만든 뒤 검토를 실행하세요.</p>';
      return;
    }
    const sevLabel = { high: '높음', medium: '보통', low: '낮음' };
    box.innerHTML =
      '<div class="review-head">' +
        '<div class="score-num">' + r.score + '<small> / 100</small></div>' +
        '<div><div class="verdict">' + esc(r.verdict) + '</div>' +
        '<div class="muted small">검토 시각: ' + esc(new Date(r.reviewedAt).toLocaleString('ko-KR')) + '</div></div>' +
      '</div>' +
      (r.strengths && r.strengths.length
        ? '<h4>강점</h4><ul class="plain ok">' + r.strengths.map(s => '<li>' + esc(s) + '</li>').join('') + '</ul>' : '') +
      (r.issues && r.issues.length
        ? '<h4>문제와 개선 제안</h4><ul class="issues">' + r.issues.map(i =>
            '<li><span class="sev ' + i.severity + '">' + (sevLabel[i.severity] || i.severity) + '</span>' +
            '<strong>' + esc(i.title) + '</strong><br><span class="muted">' + esc(i.suggestion) + '</span></li>').join('') + '</ul>'
        : '<p class="ok-text">발견된 문제가 없습니다.</p>') +
      '<h4>MCP 사양·보안 확인</h4><ul class="plain">' +
      mcpReviewLines(r.mcp || mcpReview(p)).map(l =>
        '<li>' + esc(l.replace(/^- /, '').replace(/^  - /, '· ')) + '</li>').join('') + '</ul>';
  }

  function renderDoc(p) {
    document.querySelectorAll('[data-doc-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.docTab === docFormat);
    });
    $('#docFileName').textContent = PLATFORMS[docFormat].file;
    $('#docText').value = p ? (docDirty ? $('#docText').value : generateDoc(p, docFormat)) : '';
    $('#docText').placeholder = p ? '' : '구성을 만들면 작업지시서가 여기에 생성됩니다.';
  }

  /* ---------- 동작 ---------- */

  async function withBusy(label, fn) {
    if (busy) return;
    busy = true;
    document.querySelectorAll('button').forEach(b => { b.disabled = true; });
    setStatus(label);
    try { await fn(); }
    finally {
      busy = false;
      document.querySelectorAll('button').forEach(b => { b.disabled = false; });
    }
  }

  async function fetchRecommendation(p, layerKey, hint) {
    if (byokReady()) {
      try {
        const layers = normalizeLayers(await callLLM(settings, recommendPrompt(p, layerKey, hint)));
        setStatus('LLM 추천을 적용했습니다.');
        return layers;
      } catch (e) {
        setStatus('LLM 호출 실패로 내장 엔진 결과를 적용했습니다: ' + e.message, true);
      }
    }
    return recommendLayers(p, hint);
  }

  async function recommendAll(keepCustom) {
    let p = current();
    if (!p) p = createProject(readForm()); else syncForm(p);
    await withBusy(byokReady() ? 'LLM이 구성을 추천하는 중…' : '내장 엔진이 구성을 생성하는 중…', async () => {
      const layers = await fetchRecommendation(p);
      for (const k of LAYER_KEYS) {
        if (keepCustom && p.layers[k] && p.layers[k].custom) continue;
        p.layers[k] = layers[k];
      }
      if (!byokReady()) setStatus('내장 추천 엔진으로 구성을 생성했습니다.');
      p.review = null;
      docDirty = false;
      touch(p); render();
    });
  }

  function onRecommendClick() {
    const p = current();
    if (p) {
      syncForm(p); touch(p);
      const customCount = LAYER_KEYS.filter(k => p.layers[k] && p.layers[k].custom).length;
      if (customCount > 0) {
        $('#overwriteText').textContent =
          '직접 지정한 레이어가 ' + customCount + '개 있습니다. 전체 재추천을 어떻게 할까요?';
        openDialog($('#overwriteDialog'));
        return;
      }
    }
    recommendAll(false);
  }

  async function recommendOne(key, hint) {
    const p = current(); if (!p) return;
    syncForm(p);
    const meta = LAYERS.find(l => l.key === key);
    await withBusy(meta.name + ' 레이어 추천 중…', async () => {
      if (byokReady()) {
        const layers = await fetchRecommendation(p, key, hint);
        p.layers[key] = layers[key];
      } else {
        p.layers[key] = recommendLayer(p, key, hint);
        setStatus(meta.name + ' 레이어를 추천했습니다.');
      }
      p.layers[key].hint = hint || '';
      docDirty = false;
      touch(p); render();
    });
  }

  async function runReview() {
    const p = current();
    if (!p) { setStatus('먼저 구성을 만들어 주세요.', true); return; }
    syncForm(p);
    await withBusy(byokReady() ? 'LLM이 구성을 검토하는 중…' : '내장 규칙으로 검토하는 중…', async () => {
      if (byokReady()) {
        try {
          p.review = normalizeReview(await callLLM(settings, reviewPrompt(p)), p);
          setStatus('LLM 검토가 완료됐습니다: ' + p.review.score + '점 · ' + p.review.verdict);
        } catch (e) {
          p.review = reviewProject(p);
          setStatus('LLM 호출 실패로 내장 검토 결과를 적용했습니다: ' + e.message, true);
        }
      } else {
        p.review = reviewProject(p);
        setStatus('검토 완료: ' + p.review.score + '점 · ' + p.review.verdict);
      }
      docDirty = false;
      touch(p); render();
    });
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type: (type || 'text/markdown') + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      const ta = $('#docText'); ta.focus(); ta.select();
      try { return document.execCommand('copy'); } catch (e2) { return false; }
    }
  }

  /* ---------- 이벤트 ---------- */

  document.addEventListener('DOMContentLoaded', () => {
    $('#setProvider').value = settings.provider || 'openai';
    $('#setModel').value = settings.model || '';
    $('#setKey').value = settings.apiKey || '';

    // 예제 작업 칩: 새 구성 폼을 채운다
    $('#exampleChips').innerHTML = EXAMPLES.map((ex, i) =>
      '<button type="button" class="chip" data-example="' + i + '">' + esc(ex.label) + '</button>').join('');
    $('#exampleChips').addEventListener('click', e => {
      const btn = e.target.closest('[data-example]');
      if (!btn) return;
      const ex = EXAMPLES[Number(btn.dataset.example)];
      currentId = null;
      docDirty = false;
      fillForm(ex);
      render();
      fillForm(ex); // render가 폼을 비우지 않도록 예제 값 유지
      setStatus('예제 작업을 채웠습니다. AI 추천으로 구성 만들기를 눌러 보세요.');
    });

    $('#newDraftBtn').addEventListener('click', () => {
      currentId = null;
      docDirty = false;
      fillForm(null);
      render();
      fillForm(null);
      $('#fTask').focus();
    });

    $('#recommendBtn').addEventListener('click', onRecommendClick);
    $('#emptyStartBtn').addEventListener('click', () => {
      let p = current();
      if (!p) { p = createProject(readForm()); }
      else {
        const filled = LAYER_KEYS.some(k => p.layers[k] && String(p.layers[k].title || '').trim());
        if (filled && !confirm('현재 구성을 비우고 빈 구성으로 다시 시작할까요?')) return;
        syncForm(p); p.layers = emptyLayers(); p.review = null;
      }
      docDirty = false;
      touch(p); render();
      setStatus('빈 구성으로 시작합니다. 레이어마다 지정 버튼으로 직접 채워 보세요.');
    });
    $('#reviewBtn').addEventListener('click', runReview);

    // 전체 재추천 확인
    $('#owKeepBtn').addEventListener('click', () => { closeDialog($('#overwriteDialog')); recommendAll(true); });
    $('#owAllBtn').addEventListener('click', () => { closeDialog($('#overwriteDialog')); recommendAll(false); });
    $('#owCancelBtn').addEventListener('click', () => closeDialog($('#overwriteDialog')));

    ['fTitle', 'fTask', 'fConstraints', 'fPlatform'].forEach(id => {
      $('#' + id).addEventListener('input', () => {
        const p = current(); if (!p) return;
        syncForm(p); touch(p); renderProjectList();
        $('#centerTitle').textContent = p.title || '제목 없는 프로젝트';
        if (!docDirty) renderDoc(p);
      });
    });

    $('#projectList').addEventListener('click', e => {
      const open = e.target.closest('[data-open]');
      const dup = e.target.closest('[data-dup]');
      const del = e.target.closest('[data-del]');
      if (open) {
        currentId = open.dataset.open;
        const p = current();
        docFormat = (p && p.platform) || 'claude';
        docDirty = false; render();
      } else if (dup) {
        const src = projects.find(p => p.id === dup.dataset.dup);
        if (!src) return;
        const copy = JSON.parse(JSON.stringify(src));
        copy.id = uid();
        copy.title = (copy.title || '제목 없는 프로젝트') + ' (복제)';
        copy.createdAt = copy.updatedAt = new Date().toISOString();
        projects.unshift(copy); currentId = copy.id; docDirty = false;
        saveProjects(); render();
        setStatus('프로젝트를 복제했습니다.');
      } else if (del) {
        const target = projects.find(p => p.id === del.dataset.del);
        if (!target) return;
        if (!confirm('"' + (target.title || '제목 없는 프로젝트') + '" 프로젝트를 삭제할까요?')) return;
        projects = projects.filter(p => p.id !== target.id);
        if (currentId === target.id) currentId = projects.length ? projects[0].id : null;
        docDirty = false;
        saveProjects(); render();
        setStatus('프로젝트를 삭제했습니다.');
      }
    });

    // 레이어 카드: 지정 / AI 추천
    $('#layerStack').addEventListener('click', e => {
      const edit = e.target.closest('[data-edit-layer]');
      const ai = e.target.closest('[data-ai-layer]');
      const p = current(); if (!p) return;
      if (edit) {
        editingLayerKey = edit.dataset.editLayer;
        const meta = LAYERS.find(l => l.key === editingLayerKey);
        const l = p.layers[editingLayerKey] || emptyLayer();
        $('#layerDialogTitle').textContent = meta.name + ' 지정 — ' + meta.role;
        $('#ldTitle').value = l.title || '';
        $('#ldDesc').value = l.desc || '';
        $('#ldItems').value = (l.items || []).join('\n');
        $('#ldRationale').value = l.rationale || '';
        openDialog($('#layerDialog'));
      } else if (ai) {
        hintLayerKey = ai.dataset.aiLayer;
        const meta = LAYERS.find(l => l.key === hintLayerKey);
        $('#hintDialogTitle').textContent = meta.name + ' AI 추천';
        $('#hintInput').value = (p.layers[hintLayerKey] && p.layers[hintLayerKey].hint) || '';
        openDialog($('#hintDialog'));
      }
    });
    $('#ldSaveBtn').addEventListener('click', () => {
      const p = current(); if (!p || !editingLayerKey) return;
      const prev = p.layers[editingLayerKey] || emptyLayer();
      p.layers[editingLayerKey] = {
        title: $('#ldTitle').value.trim(),
        desc: $('#ldDesc').value.trim(),
        items: $('#ldItems').value.split('\n').map(s => s.trim()).filter(Boolean),
        rationale: $('#ldRationale').value.trim(),
        custom: true,
        hint: prev.hint || '',
      };
      docDirty = false;
      touch(p);
      closeDialog($('#layerDialog'));
      render();
      setStatus(LAYERS.find(l => l.key === editingLayerKey).name + ' 레이어를 직접 지정했습니다.');
    });
    $('#ldCloseBtn').addEventListener('click', () => closeDialog($('#layerDialog')));
    $('#hintRunBtn').addEventListener('click', () => {
      const hint = $('#hintInput').value.trim();
      closeDialog($('#hintDialog'));
      if (hintLayerKey) recommendOne(hintLayerKey, hint);
    });
    $('#hintCloseBtn').addEventListener('click', () => closeDialog($('#hintDialog')));

    // 작업지시서 탭/복사/다운로드
    document.querySelectorAll('[data-doc-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        docFormat = btn.dataset.docTab;
        docDirty = false;
        renderDoc(current());
      });
    });
    $('#docText').addEventListener('input', () => { docDirty = true; });
    $('#docRegenBtn').addEventListener('click', () => {
      docDirty = false;
      renderDoc(current());
      setStatus('작업지시서를 다시 생성했습니다.');
    });
    $('#docCopyBtn').addEventListener('click', async () => {
      const ok = await copyText($('#docText').value);
      setStatus(ok ? '작업지시서를 복사했습니다.' : '복사에 실패했습니다. 직접 선택해 복사하세요.', !ok);
    });
    $('#docDownloadBtn').addEventListener('click', () => {
      download(PLATFORMS[docFormat].file, $('#docText').value);
      setStatus(PLATFORMS[docFormat].file + ' 파일을 다운로드했습니다.');
    });

    // JSON 내보내기/가져오기
    $('#exportBtn').addEventListener('click', () => {
      const p = current();
      if (!p) { setStatus('내보낼 프로젝트가 없습니다.', true); return; }
      syncForm(p);
      download((p.title || 'agent-project').replace(/[\\/:*?"<>|]/g, '_') + '.json',
        JSON.stringify(p, null, 2), 'application/json');
    });
    $('#importFile').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      file.text().then(text => {
        try {
          const data = JSON.parse(text);
          if (!data || typeof data !== 'object' || !data.layers) throw new Error('형식 오류');
          const p = Object.assign({
            title: '', task: '', io: '', constraints: '', platform: 'claude', review: null,
          }, data);
          p.id = uid();
          p.layers = Object.assign(emptyLayers(), data.layers);
          p.createdAt = p.updatedAt = new Date().toISOString();
          projects.unshift(p); currentId = p.id;
          docFormat = p.platform || 'claude'; docDirty = false;
          saveProjects(); render();
          setStatus('프로젝트를 가져왔습니다.');
        } catch (err) {
          setStatus('JSON 가져오기 실패: 올바른 프로젝트 파일이 아닙니다.', true);
        }
        e.target.value = '';
      });
    });

    // 설정 (BYOK)
    const dialog = $('#settingsDialog');
    $('#settingsBtn').addEventListener('click', () => {
      $('#setProvider').value = settings.provider || 'openai';
      $('#setModel').value = settings.model || '';
      $('#setKey').value = settings.apiKey || '';
      openDialog(dialog);
    });
    $('#settingsSaveBtn').addEventListener('click', () => {
      settings = {
        provider: $('#setProvider').value,
        model: $('#setModel').value.trim(),
        apiKey: $('#setKey').value.trim(),
      };
      saveSettings();
      closeDialog(dialog);
      render();
      setStatus(byokReady()
        ? 'BYOK LLM 모드로 전환했습니다. 키는 이 브라우저에만 저장됩니다.'
        : '내장 추천 엔진 모드입니다.');
    });
    $('#settingsClearBtn').addEventListener('click', () => {
      settings = { provider: settings.provider || 'openai', model: '', apiKey: '' };
      $('#setModel').value = ''; $('#setKey').value = '';
      saveSettings(); render();
      setStatus('API 키를 삭제했습니다. 내장 추천 엔진 모드로 돌아갑니다.');
    });
    $('#settingsCloseBtn').addEventListener('click', () => closeDialog(dialog));

    render();
  });
}
