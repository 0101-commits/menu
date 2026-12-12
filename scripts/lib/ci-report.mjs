// CI 실패를 사람이 읽을 말로 바꾸는 한 곳. 워크플로(bash · github-script)와 selftest 가 같이 쓴다.
//
// 예전에는 규칙이 워크플로 YAML 안에 흩어져 있었다.
//   - 수집 단계의 사유는 「종료 코드가 0 이 아니면 네이버 API 수집 오류」라, 코드 결함(ReferenceError)도
//     네이버 탓으로 적혔다(2026-12-11).
//   - 실패 단계 목록에 커밋 · 배포 깨우기가 없어, 그 단계가 실패하면 이슈에 「알 수 없는 단계」로 적혔다.
// 단계 목록(SYNC_STAGES)은 sync-myplace.yml 의 단계 id 와 같아야 한다 — selftest 가 둘을 맞춰 본다.
//
//   node scripts/lib/ci-report.mjs fetch-reason <로그 파일> <종료 코드>

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CODE_ERROR = /\b(ReferenceError|TypeError|SyntaxError|RangeError)\b/;

/** 즐겨찾기 수집(fetch-myplace.mjs) 로그와 종료 코드로 실패 사유 한 줄. 성공이면 빈 문자열. */
export function fetchReason(log, code) {
  if (Number(code) === 0) return '';
  const text = String(log ?? '');
  if (text.includes('LOGIN_REQUIRED')) return 'NAVER_COOKIE 만료 또는 Actions IP 무효';
  if (text.includes('NAVER_COOKIE 가 없습니다')) return 'NAVER_COOKIE secret 누락';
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
  if (!failed.length) lines.push('- 실패 단계: **목록에 없는 단계**(준비·설치 등) — Actions 로그를 확인하세요.');
  for (const [id, s] of failed) {
    const stage = SYNC_STAGES[id] ?? { label: id, hint: '' };
    const hint = (id === 'fetch' && s.outputs?.reason) || stage.hint || 'Actions 로그를 확인하세요.';
    lines.push(`- 실패 단계: **${stage.label}** — ${hint}`);
  }
  if (steps?.fetch?.outcome === 'failure' && steps?.ratings?.outcome === 'success') {
    lines.push('- 즐겨찾기 수집은 실패했지만 매칭·평점은 기존 장소 목록으로 계속 갱신했습니다.');
  }
  lines.push(`- 로그: ${url}`);
  return lines.join('\n');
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
