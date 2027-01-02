// CI 실패를 사람이 읽을 말로 바꾸는 한 곳. 워크플로(bash · github-script)와 selftest 가 같이 쓴다.
//
// 예전에는 규칙이 워크플로 YAML 안에 흩어져 있었다.
//   - 수집 단계의 사유는 「종료 코드가 0 이 아니면 네이버 API 수집 오류」라, 코드 결함(ReferenceError)도
//     네이버 탓으로 적혔다(2026-12-11).
//   - 실패 단계 목록에 커밋 · 배포 깨우기가 없어, 그 단계가 실패하면 이슈에 「알 수 없는 단계」로 적혔다.
// 단계 목록(SYNC_STAGES)은 sync-myplace.yml 의 단계 id 와 같아야 한다 — selftest 가 둘을 맞춰 본다.
// 구글 키 거절(match.mjs 가 남기는 raw/google-status.json)을 이슈로 올리는 규칙도 여기 있다.
//
//   node scripts/lib/ci-report.mjs fetch-reason <로그 파일> <종료 코드>

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CODE_ERROR = /\b(ReferenceError|TypeError|SyntaxError|RangeError)\b/;
// 연결 단계의 실패. Node 의 fetch 는 이것을 「TypeError: fetch failed」로 던지므로 코드 결함보다 먼저 본다
// (이름만 보고 코드 오류로 적으면 네트워크가 흔들린 날의 실패가 「코드를 고쳐야 합니다」가 된다).
const NETWORK_ERROR = /TypeError: fetch failed|TimeoutError|UND_ERR_|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN/;

/** 즐겨찾기 수집(fetch-myplace.mjs) 로그와 종료 코드로 실패 사유 한 줄. 성공이면 빈 문자열. */
export function fetchReason(log, code) {
  if (Number(code) === 0) return '';
  const text = String(log ?? '');
  if (text.includes('LOGIN_REQUIRED')) return 'NAVER_COOKIE 만료 또는 Actions IP 무효';
  if (text.includes('NAVER_COOKIE 가 없습니다')) return 'NAVER_COOKIE secret 누락';
  if (NETWORK_ERROR.test(text)) return '네이버 연결 실패(네트워크) — 시간을 두고 다시 실행하세요';
  // 네이버가 아니라 우리 코드가 죽은 것. 쿠키를 바꿔도 안 낫는다.
  if (CODE_ERROR.test(text)) return '코드 오류(스크립트 결함) — 로그의 오류 줄을 보고 코드를 고쳐야 합니다';
  if (/RATE_LIMIT|HTTP 429/.test(text)) return '네이버 요청 한도 초과 — 시간을 두고 다시 실행하세요';
  if (text.includes('대분류 폴더를 찾지 못했습니다')) return '네이버 즐겨찾기 폴더 구성이 바뀜 — 폴더 이름을 확인하세요';
  return '네이버 API 수집 오류';
}

/** sync-myplace.yml 의 단계 id → 이슈에 적을 이름 · 진단. id 가 있는 단계는 전부 여기 있어야 한다. */
export const SYNC_STAGES = {
  fetch: { label: '즐겨찾기 수집', hint: '네이버 API 수집 오류' },
  enrich: { label: '신규 장소 보강', hint: '보강 스크립트·입력 경로 또는 네트워크 오류' },
  places: { label: 'places 게이트', hint: '장소 데이터 축소·중복·정규화 게이트 실패' },
  match: { label: '외부 장소 ID 매칭', hint: '카카오·구글 매칭 오류' },
  google_status: { label: '구글 키 상태 이슈', hint: '구글 키 이슈 열기·닫기 실패(데이터와는 무관)' },
  places_merge: { label: '매칭 결과 반영', hint: '매칭을 합친 뒤 places 게이트 실패' },
  ratings: { label: '평점 수집', hint: '평점 소스 조회 오류' },
  ratings_build: { label: 'ratings 게이트', hint: '평점 데이터 축소·파싱 게이트 실패' },
  meta: { label: '메타데이터', hint: 'meta.json 생성 게이트 실패' },
  verify: { label: '검증', hint: '테스트·타입·빌드 실패' },
  report: { label: '리포트 읽기', hint: '변경 리포트 파일을 읽지 못함' },
  commit: { label: '커밋', hint: 'main 에 올리지 못함(다른 커밋과 충돌 등) — 다음 실행이 다시 만듭니다' },
  deploy_wake: { label: '배포 깨우기', hint: '배포 워크플로를 부르지 못함(권한 actions: write 확인) — 데이터는 main 에 올라갔습니다' },
};

/**
 * 실패 이슈 본문. steps 는 워크플로의 `toJSON(steps)` 그대로(id → { outcome, outputs }).
 * 실패한 단계를 전부 적는다 — 첫 실패 하나만 적으면 같은 실행의 다른 실패를 로그를 열어 다시 찾아야 했다.
 */
export function failureReport(steps, { runId, url }) {
  const failed = Object.entries(steps ?? {}).filter(([, s]) => s?.outcome === 'failure');
  const lines = [`실행 ${runId} 실패`, ''];
  // 평점을 다 모으지 못한 날은 단계가 모두 성공하고, 데이터를 올린 뒤에 실행만 실패로 돌린다.
  const stopped = steps?.ratings?.outputs?.stopped;
  if (!failed.length && !(stopped && steps.commit?.outcome === 'success')) lines.push('- 실패 단계: **목록에 없는 단계**(준비·설치 등) — Actions 로그를 확인하세요.');
  for (const [id, s] of failed) {
    const stage = SYNC_STAGES[id] ?? { label: id, hint: '' };
    const hint = (id === 'fetch' && s.outputs?.reason) || stage.hint || 'Actions 로그를 확인하세요.';
    lines.push(`- 실패 단계: **${stage.label}** — ${hint}`);
  }
  if (stopped) lines.push(`- 평점을 다 모으지 못함: ${stopped}. 모은 데까지만 반영하고 나머지는 예전 값을 씁니다.`);
  if (steps?.fetch?.outcome === 'failure' && steps?.ratings?.outcome === 'success') {
    lines.push('- 즐겨찾기 수집은 실패했지만 매칭·평점은 기존 장소 목록으로 계속 갱신했습니다.');
  }
  lines.push(`- 로그: ${url}`);
  return lines.join('\n');
}

/**
 * 구글이 401·403 으로 돌려준 본문에서 공개해도 되는 것만 고른다(상태 코드 · status · reason).
 * message 에는 프로젝트 번호가 들어 있어 공개 이슈로 옮기지 않는다.
 */
export function googleAuthInfo(http, bodyText) {
  let status = '';
  let reason = '';
  try {
    const err = JSON.parse(bodyText)?.error ?? {};
    if (typeof err.status === 'string') status = err.status;
    reason = (Array.isArray(err.details) ? err.details : []).map((d) => d?.reason).find((r) => typeof r === 'string') ?? '';
  } catch {
    // JSON 이 아니면 상태 코드만 남긴다.
  }
  return { http: Number(http), status, reason };
}

/**
 * match.mjs 가 남긴 raw/google-status.json 으로 「구글 키」 이슈를 어떻게 할지.
 * 예전에는 키가 거절돼도 경고 한 줄만 찍고 성공으로 끝나, 새 가게 구글 매칭이 몇 달 동안 멈춘 걸
 * 아무도 몰랐다(2026-11~12). 거절이면 이슈를 열고(이미 있으면 댓글), 다시 성공하면 닫는다.
 */
export function googleKeyIssue(status) {
  if (status?.state === 'ok') return { action: 'close', comment: '구글 호출이 다시 성공해 자동으로 닫습니다.' };
  if (status?.state !== 'auth-error') return { action: 'none' };
  const what = [`HTTP ${status.http}`, status.status, status.reason].filter(Boolean).join(' · ');
  return {
    action: 'open',
    title: '구글 API 키가 거절됨 — 새 가게 구글 매칭이 멈춤',
    body: [
      `구글 Places API 가 GitHub 시크릿 GOOGLE_PLACES_KEY 를 거절했습니다(${what}).`,
      '이 키로 하는 새 가게 구글 place ID 매칭이 멈췄습니다. 카카오 매칭과 평점은 계속 돕니다.',
      '',
      '확인할 것',
      '1. Google Cloud 콘솔에서 이 키의 프로젝트에 Places API (New) 가 켜져 있는지, 결제가 살아 있는지 봅니다.',
      '2. 키의 API 제한·애플리케이션 제한(리퍼러·IP)이 Actions 에서 부르는 것을 막지 않는지 봅니다.',
      '3. 새 키를 만들었으면 `gh secret set GOOGLE_PLACES_KEY` 로 바꿉니다. Worker 키(`wrangler secret put GOOGLE_PLACES_KEY`)도',
      '   같은 이유로 막혔을 수 있습니다 — Worker `/health` 의 googleErrAt · googleError 를 봅니다.',
      '',
      '다음 실행에서 구글 호출이 성공하면 이 이슈는 자동으로 닫힙니다.',
    ].join('\n'),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'fetch-reason') {
    const [file, code] = rest;
    const log = fs.existsSync(file ?? '') ? fs.readFileSync(file, 'utf8') : '';
    process.stdout.write(fetchReason(log, code));
  } else {
    console.error('사용법: node scripts/lib/ci-report.mjs fetch-reason <로그 파일> <종료 코드>');
    process.exit(2);
  }
}
