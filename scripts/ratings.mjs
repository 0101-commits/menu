// 저장된 맛집의 평점·영업정보를 네이버·카카오에서 수집해 raw/ratings.json 에 쌓는다.
//
// 왜 두 소스인가: 공식 검색 API(네이버 지역검색·카카오 로컬)에는 평점 필드가 없다.
// 실측 결과 평점이 나오는 경로는 아래 둘뿐이다. 스펙과 실측 기록은 docs/ratings-api.md.
//
//   네이버  m.place.naver.com/restaurant/{sid}/home  → visitorReviewsScore / visitorReviewsTotal
//   카카오  place-api.map.kakao.com/places/panel3/{id} → kakaomap_review.score_set
//
// 둘 다 인증이 필요 없지만 비공식 경로다. 조용히 실패하지 않도록 실패율을 리포트로 남기고,
// 게이트(build-ratings.mjs)가 그 값을 검사한다.
//
// 재개 가능하다. 중간에 끊겨도 이미 받은 건 raw/ratings.json 에 남고 다시 돌리면 이어서 받는다.
//
// 사용:
//   node scripts/ratings.mjs                      전체, 양쪽 소스
//   node scripts/ratings.mjs --source=naver       네이버만 (카카오는 kakaoId 매칭 후에 가능)
//   node scripts/ratings.mjs --limit=100          앞에서 100건만
//   node scripts/ratings.mjs --shard=1/4          4등분 중 1번째 (CI 주간 롤링용)
//   node scripts/ratings.mjs --refresh=30         30일보다 오래된 것도 다시 받기
//   node scripts/ratings.mjs --force              --refresh 무시하고 전량 재수집
//   node scripts/ratings.mjs --missing=hours      영업시간이 비어 있는 곳만 (재수집 주기 무시)
//   node scripts/ratings.mjs --missing=entry      평점 기록이 아예 없는 곳만 (새로 저장한 곳)
//   node scripts/ratings.mjs --missing=entry,naver,kakao
//                                                 + 네이버 칸이 없는 곳 · 카카오 ID 는 있는데 카카오 칸이 없는 곳
//   node scripts/ratings.mjs --deadline=<초>      이 시각(date +%s)이 지나면 모은 데까지만 저장하고 끝낸다 (CI 용)
//
// 실패는 직전 정상 값을 지우지 않는다(lastError 만 단다) — 규칙은 scripts/lib/ratings-state.mjs settle().

import fs from 'node:fs';
import { readPlaces, readJson, writeJson, sleep, args } from './lib/places-io.mjs';
import { fetchNaver, fetchKakao } from '../shared/parse-place.mjs';
import { settle, missingWants } from './lib/ratings-state.mjs';

const OUT = 'raw/ratings.json';
const A = args();
const SOURCE = A.source ?? 'both';
// 소스마다 견디는 간격이 다르다. 카카오는 공식 API 에 가까워 700ms 로도 안 막히지만
// 네이버는 비공식 경로라 1.1초 밑으로 내리면 400/429 가 쏟아진다. --delay 를 주면 그 값이 이긴다.
const DEFAULT_DELAY = SOURCE === 'kakao' ? 700 : 1100;
const DELAY = Number(A.delay ?? DEFAULT_DELAY);
const MAX_RETRY = 4;
const REFRESH_DAYS = A.force ? 0 : Number(A.refresh ?? 30);
const DEADLINE = A.deadline ? Number(A.deadline) * 1000 : Infinity;
// 한 소스가 연달아 이만큼 실패하면 이번 실행은 그 소스를 더 부르지 않는다(match.mjs 와 같은 규칙).
// 연결이 안 되는 날은 한 곳에 재시도까지 50초가 들어 1,032곳이면 작업 제한(180분)을 넘긴다. 제한에 걸리면
// 커밋도 실패 이슈도 돌지 않아, 먼저 받은 즐겨찾기까지 소리 없이 사라진다(2027-01-02).
const ERR_STOP = 10;

// 파서와 호출은 shared/parse-place.mjs 한 곳에 있다. Worker 도 같은 것을 쓴다.
// 여기서는 타임아웃만 얹는다 — 네이버 페이지가 600KB 라 가끔 오래 끈다.
const withTimeout = (ms) => (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(ms) });

const getNaver = (sid) => fetchNaver(sid, withTimeout(30000));
const getKakao = (id) => fetchKakao(id, withTimeout(30000));

async function withRetry(fn, label) {
  for (let i = 0; i < MAX_RETRY; i++) {
    try {
      return await fn();
    } catch (e) {
      const rate = String(e).includes('RATE_LIMIT');
      // 연결 단계에서 죽으면 message 는 「fetch failed」 하나뿐이고 진짜 이유는 cause 에 있다.
      const cause = e.cause ? ` (${[e.cause.code, e.cause.message].filter(Boolean).join(': ')})` : '';
      if (i === MAX_RETRY - 1) return { error: String(e.message ?? e) + cause };
      const wait = rate ? 30000 * (i + 1) : 1500 * (i + 1);
      if (rate) console.log(`    레이트리밋(${label}) — ${wait / 1000}초 대기`);
      await sleep(wait);
    }
  }
}

// ---------- 실행 ----------

const places = readPlaces();
const store = readJson(OUT, {});

const cutoff = Date.now() - REFRESH_DAYS * 86400000;
const isFresh = (entry) => entry?.at && Date.parse(entry.at) > cutoff;
// 카카오 값은 그 값을 받은 카카오 ID 가 지금 장소의 ID 와 같을 때만 신선하다(매칭이 바뀌면 다시 받는다).
const kakaoFresh = (cur, p) => isFresh(cur?.kakao) && (!cur.kakao.id || cur.kakao.id === p.kakaoId);

// 실패로 남은 것만 다시 받는다. 파서를 고친 뒤 재분류할 때 쓴다. 직전 값을 남긴 실패(lastError)도 포함.
const failed = (e) => Boolean(e?.error || e?.parseError || e?.lastError);

// 특정 필드가 빈 곳만 고른다. 전량 재수집이 현실적이지 않을 때 쓴다 —
// 네이버는 레이트리밋 때문에 4,084곳이 14시간이 걸린다(실측: 30초 백오프가 전체의 92%).
// 판단 기준은 이미 내보낸 public/data/ratings.json 이다. 그게 지금 화면에 보이는 상태다.
// 쉼표로 여럿을 줄 수 있다(모드별 뜻은 ratings-state.mjs missingWants).
const MISSING = A.missing ? String(A.missing).split(',').map((m) => m.trim()).filter(Boolean) : null;
if (MISSING) missingWants(MISSING, undefined, {}); // 이상한 값이면 여기서 멈춘다
const published = MISSING ? readJson('public/data/ratings.json', {}) : {};
// 같은 실행에서 앞 단계(주간 샤드)가 이미 물은 칸은 결측 모드에서 다시 묻지 않는다.
const RECENT_MS = 6 * 3600 * 1000;
const triedAt = (e) => Math.max(...[e?.at, e?.lastErrorAt, e?.errorAt].map((t) => Date.parse(t ?? '') || 0));
const justTried = (e) => Date.now() - triedAt(e) < RECENT_MS;
const missingFor = (p, cur) => {
  const w = missingWants(MISSING, published[p.placeId], p);
  return { naver: w.naver && !justTried(cur?.naver), kakao: w.kakao && !justTried(cur?.kakao) };
};

let targets = places.filter((p) => {
  const cur = store[p.placeId];
  if (A['retry-failed']) return failed(cur?.naver) || (p.kakaoId && failed(cur?.kakao));
  // --missing 은 재수집 주기를 보지 않는다. 주기로 거르면 이미 받아 둔(그러나 그 필드가 빈)
  // 곳이 전부 걸러져 대상이 0건이 된다.
  if (MISSING) {
    const w = missingFor(p, cur);
    return (SOURCE !== 'kakao' && w.naver) || (SOURCE !== 'naver' && w.kakao);
  }
  const needNaver = SOURCE !== 'kakao' && !isFresh(cur?.naver);
  const needKakao = SOURCE !== 'naver' && p.kakaoId && !kakaoFresh(cur, p);
  return needNaver || needKakao;
});

if (A.shard) {
  const [n, of] = String(A.shard).split('/').map(Number);
  targets = targets.filter((_, i) => i % of === n - 1);
  console.log(`샤드 ${n}/${of}`);
}
if (A.limit) targets = targets.slice(0, Number(A.limit));

const withKakaoId = places.filter((p) => p.kakaoId).length;
console.log(`장소 ${places.length}건 (kakaoId 보유 ${withKakaoId}건) · 이미 받은 것 ${Object.keys(store).length}건`);
console.log(`대상 ${targets.length}건${MISSING ? ` (${MISSING} 결측분만)` : ''} · 소스 ${SOURCE} · 간격 ${DELAY}ms · 예상 ${Math.ceil((targets.length * DELAY) / 60000)}분`);

const stat = { naverOk: 0, naverNull: 0, naverErr: 0, kakaoOk: 0, kakaoErr: 0, kakaoGone: 0, gone: 0, parseErr: 0 };
let done = 0;

const flush = () => writeJson(OUT, store);

const LABEL = { naver: '네이버', kakao: '카카오' };
const errRun = { naver: 0, kakao: 0 }; // 연달아 실패한 수
const off = {}; // 멈춘 소스 → 마지막 오류

function watch(source, r, name) {
  if (!r.error) { errRun[source] = 0; return; }
  // 처음 몇 건은 이유를 남긴다. 건수만 찍으면 왜 실패했는지 알 수 없다.
  if (stat[`${source}Err`] <= 3) console.log(`::warning title=${LABEL[source]} 평점 오류::${name}: ${r.error}`);
  if (++errRun[source] < ERR_STOP) return;
  off[source] = r.error;
  console.log(`::warning title=${LABEL[source]} 평점 수집 중단::연속 ${ERR_STOP}곳 실패. 마지막 오류: ${r.error}`);
}

const live = () => ['naver', 'kakao'].some((s) => (SOURCE === 'both' || SOURCE === s) && !off[s]);
let timeUp = false;

for (const p of targets) {
  timeUp = Date.now() >= DEADLINE;
  if (timeUp || !live()) break;
  const cur = (store[p.placeId] ??= { name: p.name });
  const now = new Date().toISOString();

  const miss = MISSING ? missingFor(p, cur) : null;
  const wantNaver = miss ? miss.naver : A['retry-failed'] ? failed(cur.naver) : !isFresh(cur.naver);
  const wantKakao = miss ? miss.kakao : A['retry-failed'] ? failed(cur.kakao) : !kakaoFresh(cur, p);

  if (SOURCE !== 'kakao' && !off.naver && wantNaver) {
    const r = await withRetry(() => getNaver(p.placeId), 'naver');
    if (r.error) stat.naverErr++;
    else if (r.gone) stat.gone++;
    else if (r.parseError) stat.parseErr++;
    else if (r.score === null) stat.naverNull++;
    else stat.naverOk++;
    watch('naver', r, p.name);
    cur.naver = settle(cur.naver, r, now);
  }

  if (SOURCE !== 'naver' && !off.kakao && p.kakaoId && wantKakao) {
    if (SOURCE === 'both') await sleep(300);
    const r = await withRetry(() => getKakao(p.kakaoId), 'kakao');
    if (r.error) stat.kakaoErr++;
    else if (r.gone) stat.kakaoGone++;
    else stat.kakaoOk++;
    watch('kakao', r, p.name);
    // 어느 카카오 ID 로 받은 값인지 남긴다. 매칭이 바뀌면 옛 ID 의 값을 새 가게에 붙이지 않는다.
    cur.kakao = settle(cur.kakao, r, now, { id: p.kakaoId });
  }

  if (++done % 25 === 0) {
    flush();
    const pct = ((done / targets.length) * 100).toFixed(1);
    console.log(
      `  ${done}/${targets.length} (${pct}%) · 네이버 점수 ${stat.naverOk} / 점수없음 ${stat.naverNull} / 실패 ${stat.naverErr} · 카카오 ${stat.kakaoOk}/${stat.kakaoErr} · 폐업 ${stat.gone} · 카카오에서 사라짐 ${stat.kakaoGone}`,
    );
  }
  await sleep(DELAY);
}

flush();
console.log(`\n완료 → ${OUT}`);
console.log(JSON.stringify(stat));

// 다 못 모았으면 이유를 남긴다. 동기화 워크플로가 이걸 보고, 모은 데까지 올린 뒤 실행을 실패로 끝내 이슈를 연다.
const reasons = Object.entries(off).map(([s, e]) => `${LABEL[s]}가 연속 ${ERR_STOP}곳 실패해 멈춤(${e})`);
if (timeUp) reasons.push('시간 한도가 되어 멈춤');
if (reasons.length) {
  const seen = done < targets.length ? `, ${targets.length}곳 중 ${done}곳까지 확인` : '';
  const stopped = (reasons.join(', ') + seen).replace(/\s+/g, ' ');
  console.log(`다 모으지 못함: ${stopped}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `stopped=${stopped}\n`);
}

// 실제로 받은 게 있을 때만 남긴다. build-meta 가 이 시각으로 「평점 갱신일」을 쓴다.
// 평점을 건너뛴 실행(동기화 빠른 반영, 보강 skip_ratings)이 갱신일을 그날로 덮던 것(2026-12-11).
if (stat.naverOk + stat.naverNull + stat.kakaoOk > 0) {
  fs.mkdirSync('raw', { recursive: true });
  fs.writeFileSync('raw/ratings-collected-at.txt', `${new Date().toISOString()}\n`);
}

fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync(
  `reports/ratings-${new Date().toISOString().slice(0, 10)}.json`,
  JSON.stringify({ at: new Date().toISOString(), source: SOURCE, targets: targets.length, ...stat }, null, 2),
);
