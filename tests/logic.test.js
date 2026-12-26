/* 핵심 로직 테스트: node tests/logic.test.js */
'use strict';
const assert = require('assert');
const core = require('../app.js');
const { LAYER_KEYS, PLATFORMS, recommendLayers, recommendLayer,
        reviewProject, generateDoc, extractJson, normalizeLayers, normalizeReview } = core;

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('  ok - ' + name); }

const sample = {
  title: '아침 브리핑 에이전트',
  task: '매일 아침 이메일과 일정, GitHub 이슈를 모아 오늘 할 일을 우선순위 순으로 정리해 브리핑 문서를 만든다. 답장 초안은 작성하되 발송은 하지 않는다.',
  io: '입력: Gmail, Google Calendar, GitHub 이슈 / 출력: 브리핑 문서(Markdown)',
  constraints: '메일 발송·일정 변경은 승인 후에만. 개인정보 노출 금지.',
  platform: 'claude',
};

check('추천: 7레이어 모두 제목·설명·세부 항목 생성', () => {
  const layers = recommendLayers(sample);
  for (const k of LAYER_KEYS) {
    assert(layers[k].title.length > 0, k + ' title');
    assert(layers[k].desc.length > 0, k + ' desc');
    assert(layers[k].items.length >= 1, k + ' items');
  }
});

check('추천: 키워드가 MCP/Connect에 반영 (GitHub·Gmail·Calendar)', () => {
  const layers = recommendLayers(sample);
  assert(/GitHub/.test(layers.connect.title));
  assert(/Gmail/.test(layers.connect.title));
  assert(/Calendar/.test(layers.connect.title));
  assert(/GitHub MCP/.test(layers.mcp.items.join(' ')));
});

check('추천: 자동화 작업은 스케줄 하네스', () => {
  const layers = recommendLayers(sample);
  assert(/스케줄/.test(layers.harness.title));
  assert(/승인/.test(layers.harness.items.join(' ')));
});

check('추천: 연동 없는 작업은 MCP/Connect 없음으로 일치', () => {
  const layers = recommendLayers({ task: '짧은 시를 써 주는 글쓰기 도우미', io: '', constraints: '', platform: 'chatgpt' });
  assert(/없음/.test(layers.mcp.title));
  assert(/없음/.test(layers.connect.title));
});

check('레이어 재추천: 힌트 반영', () => {
  const l = recommendLayer(sample, 'llm', '더 저렴하고 빠르게');
  assert(l.items.some(i => i.includes('힌트 반영')));
  assert(/경량|균형/.test(l.title));
});

check('검토: 잘 구성된 프로젝트는 높은 점수', () => {
  const p = { ...sample, layers: recommendLayers(sample) };
  const r = reviewProject(p);
  assert(r.score >= 85, 'score=' + r.score);
  assert.strictEqual(r.verdict, '진행 가능');
  assert(r.strengths.length >= 2);
});

check('검토: 빈 프로젝트는 낮은 점수와 high 이슈', () => {
  const p = { title: '', task: '', io: '', constraints: '', platform: 'claude', layers: core.emptyLayers() };
  const r = reviewProject(p);
  assert(r.score < 60, 'score=' + r.score);
  assert.strictEqual(r.verdict, '재구성 필요');
  assert(r.issues.some(i => i.severity === 'high'));
});

check('검토: 위험 작업 + 승인 절차 없음 → high 이슈', () => {
  const p = {
    title: '배포 봇', task: '코드를 수정하고 저장소에 푸시한 뒤 서비스를 배포한다. 오래된 파일은 삭제한다.',
    io: '입력: 코드 / 출력: 배포 결과', constraints: '빠르게 처리할 것',
    platform: 'openai', layers: recommendLayers({ task: '코드 배포', platform: 'openai' }),
  };
  // 승인 언급을 모두 제거해 규칙이 발화하는지 확인
  for (const k of LAYER_KEYS) {
    p.layers[k].items = p.layers[k].items.filter(i => !/승인/.test(i));
    p.layers[k].desc = p.layers[k].desc.replace(/승인/g, '');
    p.layers[k].title = p.layers[k].title.replace(/승인 게이트/g, '게이트');
  }
  const r = reviewProject(p);
  assert(r.issues.some(i => i.severity === 'high' && /승인/.test(i.title)), JSON.stringify(r.issues));
});

check('문서: 4개 형식 모두 7레이어와 작업 내용 포함', () => {
  const p = { ...sample, layers: recommendLayers(sample) };
  p.review = reviewProject(p);
  for (const fmt of Object.keys(PLATFORMS)) {
    const doc = generateDoc(p, fmt);
    for (const name of ['LLM', 'Harness', 'Agent', 'Skill', 'Tool', 'MCP', 'Connect'])
      assert(doc.includes(name), fmt + ' missing ' + name);
    assert(doc.includes(sample.title), fmt + ' title');
    assert(doc.includes(String(p.review.score)), fmt + ' review score');
  }
  assert(generateDoc(p, 'claude').includes('CLAUDE.md'));
  assert(generateDoc(p, 'openai').includes('AGENTS.md'));
  assert(generateDoc(p, 'chatgpt').includes('ChatGPT'));
  assert(generateDoc(p, 'muse').includes('MUSE.md'));
});

check('문서: 검토 전이면 미실행 안내 포함', () => {
  const p = { ...sample, layers: recommendLayers(sample), review: null };
  assert(generateDoc(p, 'claude').includes('검토를 실행하지 않았습니다'));
});

check('BYOK 응답 파싱: 코드펜스 섞인 JSON 추출·정규화', () => {
  const raw = '```json\n{"llm":{"title":"M","desc":"D","items":["a",1]},"harness":{"title":"H","desc":"D","items":[]}}\n```';
  const layers = normalizeLayers(extractJson(raw));
  assert.strictEqual(layers.llm.title, 'M');
  assert.deepStrictEqual(layers.llm.items, ['a', '1']);
  assert.strictEqual(layers.agent.title, ''); // 누락 레이어는 빈 값으로
  const r = normalizeReview({ score: 130, verdict: '이상한값', strengths: ['s'], issues: [{ severity: 'x', title: 't', suggestion: 'g' }] });
  assert.strictEqual(r.score, 100);
  assert.strictEqual(r.verdict, '진행 가능');
  assert.strictEqual(r.issues[0].severity, 'medium');
});


check('추천: 7레이어 모두 근거(rationale) 생성', () => {
  const layers = recommendLayers(sample);
  for (const k of LAYER_KEYS) assert(layers[k].rationale.length > 0, k + ' rationale');
  const p = { ...sample, layers };
  assert(generateDoc(p, 'claude').includes('**근거:**'));
});

check('레이어 메타: 공간 버전 고정 색상과 연결 라벨 순서', () => {
  const byKey = Object.fromEntries(core.LAYERS.map(l => [l.key, l]));
  assert.strictEqual(byKey.llm.color, '#f5b544');
  assert.strictEqual(byKey.harness.color, '#38c8d8');
  assert.strictEqual(byKey.agent.color, '#9a7bff');
  assert.deepStrictEqual(core.LAYERS.map(l => l.link),
    ['실행', '구동', '절차', '호출', '노출', '연동', '']);
});

check('검토: 입력·출력(io) 없어도 감점 없음 (화면에서 제거된 필드)', () => {
  const noIo = { ...sample, io: '' };
  const p = { ...noIo, layers: recommendLayers(noIo) };
  const r = reviewProject(p);
  assert(!r.issues.some(i => /입력·출력/.test(i.title)), JSON.stringify(r.issues));
});


/* --- MCP 현행 사양 검토 기준 (2026-12-26 추가) --- */
const { mcpReview, detectSessionPremise, MCP_SPEC_BASELINE } = core;

check('MCP: 추천 구성은 stateless 사양 기준 포함, 세션 전제 아님', () => {
  const layers = recommendLayers(sample);
  assert(/2026-07-28/.test(layers.mcp.items.join(' ')));
  assert(/server\/discover/.test(layers.mcp.items.join(' ')));
  const m = mcpReview({ ...sample, layers });
  assert.strictEqual(m.specVersion, '2026-07-28');
  assert.strictEqual(m.stateless, '준수');
  assert.strictEqual(m.sessionPremise, false);
  assert(m.servers.length >= 3, 'servers ' + m.servers.length);
  assert(m.servers.every(sv => /확인 필요/.test(sv.security)));
  assert(m.servers.every(sv => sv.checkedAt === MCP_SPEC_BASELINE.checkedAt));
});

check('MCP: 작업지시서에 사양 버전·준수 여부·보안 확인 상태·확인일 표시', () => {
  const layers = recommendLayers(sample);
  const project = { ...sample, layers };
  project.review = reviewProject(project);
  const doc = generateDoc(project, 'claude');
  assert(/MCP 적용 사양: 2026-07-28/.test(doc));
  assert(/stateless 준수 여부: 준수/.test(doc));
  assert(/추천 서버 보안 확인 상태/.test(doc));
  assert(doc.includes('확인일 ' + MCP_SPEC_BASELINE.checkedAt));
});

check('MCP: 세션 전제 구성은 현행 사양과 어긋남으로 표시', () => {
  const layers = recommendLayers(sample);
  layers.mcp = {
    title: 'MCP 서버 구성 (GitHub)',
    desc: '연결 시 initialize 핸드셰이크 후 Mcp-Session-Id로 세션을 유지한다.',
    items: ['GitHub MCP 서버 (저장소·이슈·PR)', '프로토콜 세션을 유지하며 호출'],
    rationale: '', custom: true, hint: '',
  };
  const project = { ...sample, layers };
  const m = mcpReview(project);
  assert.strictEqual(m.sessionPremise, true);
  assert(/어긋남/.test(m.stateless));
  const r = reviewProject(project);
  assert(r.issues.some(i => i.severity === 'high' && /MCP 구성이 현행 사양과 어긋남/.test(i.title)));
  project.review = r;
  assert(/어긋남/.test(generateDoc(project, 'claude')));
});

check('MCP: 금지 표현은 세션 전제로 오인하지 않음', () => {
  assert.strictEqual(detectSessionPremise('프로토콜 세션 전제 금지, server/discover 구현'), false);
  assert.strictEqual(detectSessionPremise('initialize 핸드셰이크 후 호출'), true);
});

check('MCP: MCP 없는 구성은 해당 없음 표시', () => {
  const layers = recommendLayers({ task: '짧은 시를 써 주는 글쓰기 도우미', io: '', constraints: '', platform: 'chatgpt' });
  const project = { title: '시', task: '짧은 시를 써 주는 글쓰기 도우미', io: '', constraints: '개인정보 금지', platform: 'chatgpt', layers };
  project.review = reviewProject(project);
  assert(/사양 검토 해당 없음/.test(generateDoc(project, 'claude')));
});

check('MCP: LLM 검토 정규화에도 MCP 판정 부착', () => {
  const layers = recommendLayers(sample);
  const r = normalizeReview({ score: 90, verdict: '진행 가능', strengths: [], issues: [] }, { ...sample, layers });
  assert(r.mcp && r.mcp.specVersion === '2026-07-28');
});

console.log('\nMCP 기준선:', MCP_SPEC_BASELINE.version, '확인일', MCP_SPEC_BASELINE.checkedAt);

console.log('\n모든 테스트 통과: ' + passed + '개');
