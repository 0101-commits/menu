// 저장된 맛집을 카카오·구글의 장소 ID 에 연결한다.
//
// 왜 필요한가: 우리 데이터의 유일한 외부 키는 네이버 place ID 뿐이다.
// 카카오 평점(panel3)과 구글 평점(Place Details)은 각자의 ID 를 요구한다.
//
// 오매칭이 가장 나쁜 실패다 — 다른 가게의 평점이 붙는다.
// 그래서 이름과 거리가 함께 맞을 때만 채택하고, 애매하면 비워 둔다.
// 비어 있으면 화면에서 "—" 로 보일 뿐이지만, 틀린 값은 거짓말이 된다.
//
// 채택 규칙은 scripts/lib/match-rules.mjs 의 judge() 한 곳에 있고
// scripts/selftest.mjs 가 실제 사례로 검사한다.
//
// 키
//   KAKAO_REST_KEY    카카오 개발자 콘솔 > 내 애플리케이션 > 앱 키 > REST API 키
//                     무료. 카드 등록 불필요. 일 100,000 건.
//   GOOGLE_PLACES_KEY Google Cloud > Places API (New)
//                     Text Search 는 월 5,000 건까지 무료지만 결제수단 등록이 필요하다.
//                     없으면 구글 매칭만 건너뛰고 카카오는 그대로 돈다.
//
// 사용:
//   node scripts/match.mjs                  아직 매칭 안 된 것만
//   node scripts/match.mjs --limit=200
//   node scripts/match.mjs --source=kakao   구글 건너뛰기
//   node scripts/match.mjs --retry-miss     지난번에 못 찾은 것만 다시 (알고리즘을 고친 뒤)
//   node scripts/match.mjs --recheck        이미 매칭된 것도 다시

import fs from 'node:fs';
import { readPlaces, readJson, writeJson, sleep, args } from './lib/places-io.mjs';
import { distanceM, judge, norm } from './lib/match-rules.mjs';
import { googleAuthInfo } from './lib/ci-report.mjs';
import { kakaoVanished, STATE_FILE } from './lib/ratings-state.mjs';

const OUT = 'raw/match.json';
const A = args();
const SOURCE = A.source ?? 'both';
const DELAY = Number(A.delay ?? 120);

// 구글 Text Search 는 월 5,000건이 무료다. 한 실행이 그걸 통째로 넘기지 못하게 막는다.
// 넘치면 그 회차는 거기서 멈추고 다음 실행이 이어받는다(이미 붙은 건 건너뛰므로 낭비가 없다).
const GOOGLE_CAP = Number(A['google-cap'] ?? 4500);
let googleCalls = 0;
let kakaoOff = ''; // 카카오가 연속으로 실패하면 이번 실행은 카카오를 더 부르지 않는다
let kakaoErrRun = 0;
const KAKAO_ERR_STOP = 10;
let googleOff = ''; // GOOGLE_AUTH 사유. 한 번 막히면 이번 실행은 구글을 더 부르지 않는다
let googleAuth = null; // 거절 정보(공개해도 되는 것만) — raw/google-status.json 으로 남긴다
let googleOk = false; // 이번 실행에서 구글 호출이 한 번이라도 성공했는지

// 워크플로가 이 파일로 「구글 키」 이슈를 열고 닫는다(scripts/lib/ci-report.mjs googleKeyIssue).
// raw/ 는 보강 워크플로가 캐시에서 되살리므로, 지난 실행 것이 남아 있지 않게 먼저 지운다.
const GOOGLE_STATUS = 'raw/google-status.json';
fs.rmSync(GOOGLE_STATUS, { force: true });

const KAKAO_KEY = process.env.KAKAO_REST_KEY;
const GOOGLE_KEY = process.env.GOOGLE_PLACES_KEY;

if (!KAKAO_KEY && SOURCE !== 'google') {
  console.error('KAKAO_REST_KEY 가 없습니다. .env 에 넣거나 환경변수로 전달하세요. (docs/keys.html 참고)');
  process.exit(1);
}


// 우리 대분류 ↔ 카카오 category_name 1단계. 30m 이내 근접 매칭의 보조 판정에만 쓴다.
const COARSE = {
  카페: '음식점', 디저트: '음식점', 술집: '음식점',
};
function coarseOk(place, doc) {
  const head = String(doc.category_name ?? '').split('>')[0].trim();
  return head === (COARSE[place.category] ?? '음식점');
}

// ---------- 카카오 ----------
async function kakaoQuery(query, place) {
  const url = new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
  url.searchParams.set('query', query);
  url.searchParams.set('x', String(place.lng));
  url.searchParams.set('y', String(place.lat));
  url.searchParams.set('radius', '1000');
  url.searchParams.set('size', '15');
  url.searchParams.set('sort', 'distance');

  const res = await fetch(url, {
    headers: { Authorization: `KakaoAK ${KAKAO_KEY}` },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 401 || res.status === 403) throw new Error('KAKAO_AUTH: REST 키를 확인하세요');
  if (res.status === 429) throw new Error('RATE_LIMIT');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).documents ?? [];
}

/** 지점 표기를 뗀 이름. "연서네떡갈비 2호점" → "연서네떡갈비" */
function baseName(name) {
  return String(name ?? '').replace(/\s*(본점|직영점|\d+호점|[가-힣A-Za-z]{1,10}점)$/, '').trim();
}

/**
 * 이름 그대로 찾고, 후보가 없으면 지점 표기를 떼고 다시 찾는다.
 *
 * 미매칭의 주된 원인이 이것이었다. 우리 데이터는 "연서네떡갈비 2호점" 인데
 * 카카오에는 "연서네떡갈비" 로만 있어서, 원문 질의가 0건을 내고 비교할 후보 자체가 없었다.
 * 이름 판정은 어차피 정규화해서 하므로 후보만 데려오면 된다.
 */
async function kakaoSearch(place) {
  const docs = await kakaoQuery(place.name, place);
  if (docs.length) return docs;

  const base = baseName(place.name);
  if (base && base !== place.name) {
    await sleep(DELAY);
    return kakaoQuery(base, place);
  }
  return docs;
}

/**
 * 후보 순위. 같은 high 라도 이름이 정확히 같은 후보가 접두로만 맞은 후보보다 앞선다.
 * 같은 건물의 형제 가게(「아루히」와 「아루히 니와」)는 둘 다 high 라, 거리만으로 고르면 더 가까운
 * 다른 가게가 붙었다(2026-12 외부 ID 중복 9묶음).
 */
function rankOf(place, candName, confidence) {
  if (confidence !== 'high') return 2;
  return norm(place.name) === norm(candName) ? 0 : 1;
}

function pickKakao(place, docs, { exclude } = {}) {
  let best = null;
  for (const d of docs) {
    if (exclude && String(d.id) === String(exclude)) continue;
    const dist = distanceM(place.lat, place.lng, Number(d.y), Number(d.x));
    let confidence = judge(place, d.place_name, dist);
    if (!confidence && dist <= 30 && coarseOk(place, d)) confidence = 'medium';
    if (!confidence) continue;
    const rank = rankOf(place, d.place_name, confidence);
    if (!best || rank < best.rank || (rank === best.rank && dist < best.dist)) {
      best = { id: String(d.id), confidence, dist, rank, name: d.place_name };
    }
  }
  return best;
}

// ---------- 구글 ----------
// fieldMask 를 id·location·displayName 으로 제한하면 Text Search Pro SKU 다.
// 월 5,000 건까지 무료라 4,000 여 건 1 회 매칭은 요금이 발생하지 않는다.
// 이름 확인 없이 id 만 받으면(무료 IDs Only) 오매칭을 걸러낼 수 없어 쓰지 않는다.
async function googleQuery(textQuery, place) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_KEY,
      'X-Goog-FieldMask': 'places.id,places.location,places.displayName',
    },
    body: JSON.stringify({
      textQuery,
      languageCode: 'ko',
      regionCode: 'KR',
      // 요금은 요청 단위라 후보를 더 받아도 비용이 같다. 넓게 보고 판정에서 거른다.
      maxResultCount: 10,
      locationBias: {
        circle: { center: { latitude: place.lat, longitude: place.lng }, radius: 1000 },
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  // 403 사유(API 미사용·키 제한·결제 중지)는 본문에만 있다. 본문에 키는 들어 있지 않다.
  if (res.status === 401 || res.status === 403) {
    const text = await res.text();
    const e = new Error(`GOOGLE_AUTH: API 키·결제 설정을 확인하세요 — HTTP ${res.status} ${text.slice(0, 400)}`);
    e.googleAuth = googleAuthInfo(res.status, text);
    throw e;
  }
  if (res.status === 429) throw new Error('RATE_LIMIT');
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
  return (await res.json()).places ?? [];
}

/**
 * 카카오와 같은 이유로 지점 표기가 발목을 잡는다. 이름 그대로 찾아 후보가 없으면
 * 지점 표기를 떼고 한 번 더 찾는다. 채택 규칙(이름 정규화 일치 + 거리)은 그대로다 —
 * 후보를 넓게 데려올 뿐, 무엇을 받아들일지는 느슨해지지 않는다.
 */
async function googleSearch(place) {
  const where = `${place.sigungu ?? ''} ${place.dong ?? ''}`.trim();
  const docs = await googleQuery(`${place.name} ${where}`.trim(), place);
  if (docs.length) return docs;

  const base = baseName(place.name);
  if (base && base !== place.name) {
    await sleep(DELAY);
    return googleQuery(`${base} ${where}`.trim(), place);
  }
  return docs;
}

// --debug 일 때, 왜 떨어졌는지 보려고 후보를 그대로 찍는다.
// 미매칭 원인이 "후보가 없음" 인지 "후보는 있는데 이름·거리가 안 맞음" 인지
// 구분하지 못하면 어디를 고쳐야 할지 알 수 없다.
function debugCandidates(kind, place, docs, coords) {
  if (!A.debug) return;
  if (!docs.length) { console.log(`  [${kind}] ${place.name} — 후보 0건`); return; }
  const lines = docs.slice(0, 3).map((d) => {
    const c = coords(d);
    const dist = c ? Math.round(distanceM(place.lat, place.lng, c[0], c[1])) : '?';
    return `${d.name ?? d.place_name ?? d.displayName?.text} (${dist}m)`;
  });
  console.log(`  [${kind}] ${place.name} → ${lines.join(' | ')}`);
}

function pickGoogle(place, docs) {
  let best = null;
  for (const d of docs) {
    const lat = d.location?.latitude, lng = d.location?.longitude;
    if (lat == null || lng == null) continue;
    const dist = distanceM(place.lat, place.lng, lat, lng);
    const confidence = judge(place, d.displayName?.text, dist);
    if (!confidence) continue;
    const rank = rankOf(place, d.displayName?.text, confidence);
    if (!best || rank < best.rank || (rank === best.rank && dist < best.dist)) {
      best = { id: d.id, confidence, dist, rank, name: d.displayName?.text };
    }
  }
  return best;
}

// ---------- 실행 ----------
async function withRetry(fn, label) {
  for (let i = 0; i < 4; i++) {
    try {
      return await fn();
    } catch (e) {
      // fetch 가 연결 단계에서 죽으면 message 는 「fetch failed」 하나뿐이고 진짜 이유는 cause 에 있다.
      const cause = e.cause ? ` (${[e.cause.code, e.cause.message].filter(Boolean).join(': ')})` : '';
      const msg = String(e.message ?? e) + cause;
      if (msg.startsWith('KAKAO_AUTH') || msg.startsWith('GOOGLE_AUTH')) throw e; // 재시도해도 안 된다
      if (i === 3) return { __error: msg };
      await sleep(msg.includes('RATE_LIMIT') ? 20000 * (i + 1) : 1000 * (i + 1));
    }
  }
}

const places = readPlaces();
const store = readJson(OUT, {});
const wantGoogle = SOURCE !== 'kakao' && Boolean(GOOGLE_KEY);

if (SOURCE !== 'kakao' && !GOOGLE_KEY) {
  console.log('GOOGLE_PLACES_KEY 없음 — 구글 매칭은 건너뜁니다 (카카오만 진행)');
}

// 이미 붙어 있는 매칭은 다시 조회하지 않는다.
//
// raw/match.json 은 커밋되지 않아 CI 에서는 매 실행이 빈 상태로 시작한다. places.json 의
// kakaoId·googlePlaceId 를 보지 않으면 매번 4,084건을 처음부터 다시 부르게 되는데,
// 구글 Text Search 무료 한도가 월 5,000건이라 한 달에 두 번만 돌려도 요금이 나온다.
// --retry-miss 는 "못 찾음" 표시를 무시한다. 표시가 남아 있으면 개선한 알고리즘이
// 영영 적용되지 않는다(진행분 캐시가 그 표시를 실행 간에 이어 주기 때문에).
const RETRY_MISS = Boolean(A['retry-miss']);
const missOK = (flag) => (RETRY_MISS ? false : Boolean(flag));
const matchedK = (p, cur) => Boolean(p.kakaoId || cur?.kakaoId) || missOK(cur?.kakaoMiss);
const matchedG = (p, cur) => Boolean(p.googlePlaceId || cur?.googlePlaceId) || missOK(cur?.googleMiss);

// 카카오에서 사라진 가게. 평점 수집이 카카오 상세 404 를 띄워서 두 번 확인한 ID 는 지우고 다시 찾는다
// (data/ratings-state.json 의 kg). 예전에는 kakaoId 가 남아 있어 「이미 매칭됨」으로 건너뛰었다.
// 다시 못 찾으면 kakaoCleared 표시만 남기고, build-places 가 그걸 보고 places.json 에서도 뺀다.
const ratingState = readJson(STATE_FILE, {});
const vanished = new Set(
  places.filter((p) => SOURCE !== 'google' && kakaoVanished(ratingState[p.placeId], p)).map((p) => p.placeId),
);
if (vanished.size) console.log(`카카오에서 사라진 것으로 두 번 확인된 ID ${vanished.size}건 — 지우고 다시 찾습니다`);
const needKakao = (p, cur) => A.recheck || !matchedK(p, cur) || vanished.has(p.placeId);

const needing = places.filter((p) => {
  const cur = store[p.placeId];
  if (A.recheck) return true;
  const needK = SOURCE !== 'google' && needKakao(p, cur);
  const needG = wantGoogle && !matchedG(p, cur);
  return needK || needG;
});
const alreadyMatched = places.length - needing.length;
let targets = needing;
if (A.limit) targets = targets.slice(0, Number(A.limit));

console.log(`장소 ${places.length}건 · 대상 ${targets.length}건 · 예상 ${Math.ceil((targets.length * DELAY * (wantGoogle ? 2 : 1)) / 60000)}분`);

const stat = { kHigh: 0, kMed: 0, kMiss: 0, kErr: 0, kGone: 0, gHigh: 0, gMed: 0, gMiss: 0, gErr: 0 };
let done = 0;

for (const p of targets) {
  const cur = (store[p.placeId] ??= { name: p.name });

  if (SOURCE !== 'google' && !kakaoOff && needKakao(p, cur)) {
    // 보강 캐시에는 예전에 지운 다른 ID 의 표시가 남아 있을 수 있다. 지금 사라진 ID 로 바꿔 적는다.
    if (vanished.has(p.placeId) && String(cur.kakaoCleared ?? '') !== String(p.kakaoId)) {
      cur.kakaoCleared = p.kakaoId;
      for (const key of ['kakaoId', 'confidence', 'kakaoName', 'kakaoDist', 'kakaoMiss']) delete cur[key];
      stat.kGone++;
    }
    const docs = await withRetry(() => kakaoSearch(p), 'kakao');
    if (docs.__error) {
      // 처음 몇 건은 이유를 남긴다. 12-11 에는 오류 건수만 찍혀 원인을 알 수 없었다.
      if (++stat.kErr <= 3) console.log(`::warning title=카카오 오류 ${stat.kErr}::${p.name} — ${docs.__error}`);
      // 한 곳에 재시도까지 최대 2분이 든다. 615곳이 모두 실패하면 동기화가 제한 시간(3시간)을 넘긴다(2026-12-11).
      if (++kakaoErrRun >= KAKAO_ERR_STOP) {
        kakaoOff = docs.__error;
        console.log(`::warning title=카카오 매칭 중단::연속 ${KAKAO_ERR_STOP}건 실패. 마지막 오류: ${kakaoOff}`);
      }
    }
    else {
      kakaoErrRun = 0;
      // 사라진 그 ID 는 검색에 나와도 다시 붙이지 않는다(상세가 두 번 404 였다).
      const hit = pickKakao(p, docs, { exclude: cur.kakaoCleared });
      if (!hit) debugCandidates('kakao', p, docs, (d) => [Number(d.y), Number(d.x)]);
      if (hit) {
        cur.kakaoId = hit.id;
        cur.confidence = hit.confidence;
        cur.kakaoName = hit.name;
        cur.kakaoDist = Math.round(hit.dist);
        hit.confidence === 'high' ? stat.kHigh++ : stat.kMed++;
        delete cur.kakaoMiss;
      } else { cur.kakaoMiss = true; stat.kMiss++; }
    }
    await sleep(DELAY);
  }

  if (wantGoogle && !googleOff && googleCalls < GOOGLE_CAP && (A.recheck || !matchedG(p, cur))) {
    googleCalls++;
    const docs = await withRetry(() => googleSearch(p), 'google').catch((e) => {
      // 키·결제가 막히면 구글만 접고 카카오는 끝까지 간다. "키가 없으면 그 소스만 건너뛴다" 와 같은 규칙이다.
      // 구글 하나 때문에 월간 보강(영업시간·메뉴·평점)이 통째로 멈추던 것(2026-10-01).
      if (!String(e.message).startsWith('GOOGLE_AUTH')) throw e;
      googleOff = String(e.message).replace(/\s+/g, ' ');
      googleAuth = e.googleAuth ?? { http: 0, status: '', reason: '' };
      console.log(`::warning title=구글 매칭 중단::${googleOff}`);
      return null;
    });
    if (docs?.__error) { stat.gErr++; }
    else if (docs) {
      googleOk = true;
      const hit = pickGoogle(p, docs);
      if (!hit) debugCandidates('google', p, docs, (d) => (d.location ? [d.location.latitude, d.location.longitude] : null));
      if (hit) {
        cur.googlePlaceId = hit.id;
        cur.googleConfidence = hit.confidence;
        // 구글 쪽 이름. 같은 구글 ID 가 여러 가게에 붙었을 때 누구를 남길지 이걸로 정한다(build-places).
        cur.googleName = hit.name;
        hit.confidence === 'high' ? stat.gHigh++ : stat.gMed++;
        delete cur.googleMiss;
      } else { cur.googleMiss = true; stat.gMiss++; }
    }
    await sleep(DELAY);
  }

  if (++done % 50 === 0) {
    writeJson(OUT, store);
    console.log(`  ${done}/${targets.length} · 카카오 high ${stat.kHigh}/med ${stat.kMed}/미매칭 ${stat.kMiss}/오류 ${stat.kErr}` +
      (wantGoogle ? ` · 구글 high ${stat.gHigh}/med ${stat.gMed}/미매칭 ${stat.gMiss}/오류 ${stat.gErr}` : ''));
  }
}

writeJson(OUT, store);
// 구글 키 상태. 이번 실행에서 구글을 부르지 않았으면(대상 없음·키 없음) 판단하지 않는다.
writeJson(GOOGLE_STATUS, googleAuth ? { state: 'auth-error', ...googleAuth }
  : googleOk ? { state: 'ok' } : { state: wantGoogle ? 'unchecked' : 'no-key' });

const total = places.length;
const kRate = ((stat.kHigh + stat.kMed) / (targets.length || 1)) * 100;
console.log(`\n완료 → ${OUT}`);
console.log(JSON.stringify(stat));
console.log(`이번 회차 카카오 매칭률 ${kRate.toFixed(1)}%`);
console.log(`이미 매칭돼 건너뛴 장소 ${alreadyMatched}건 · 아직 남은 것 ${needing.length - targets.length}건`);
if (wantGoogle && googleCalls >= GOOGLE_CAP) {
  console.log(`구글 호출 상한(${GOOGLE_CAP})에 걸려 중단했습니다. 다시 실행하면 이어서 받습니다.`);
}

// medium 은 사람이 확인할 수 있게 리포트로 남긴다. 확정·교정은 raw/match.json 을 직접 고치면 된다.
fs.mkdirSync('reports', { recursive: true });
const med = Object.entries(store).filter(([, v]) => v.confidence === 'medium');
fs.writeFileSync(
  `reports/match-${new Date().toISOString().slice(0, 10)}.md`,
  [
    `# 매칭 리포트 — ${new Date().toISOString().slice(0, 10)}`, '',
    `전체 ${total}건 · 이번 대상 ${targets.length}건`, '',
    ...(googleOff ? [`> ⚠ 구글 매칭 중단 — ${googleOff}`, ''] : []),
    '```json', JSON.stringify(stat, null, 2), '```', '',
    `## 확인이 필요한 medium 매칭 (${med.length})`, '',
    '이름이나 거리 중 하나만 맞은 건입니다. 틀렸으면 `raw/match.json` 에서 해당 항목의 `kakaoId` 를 지우세요.', '',
    '| 우리 이름 | 카카오 이름 | 거리 |', '|---|---|---:|',
    ...med.map(([, v]) => `| ${v.name} | ${v.kakaoName ?? '—'} | ${v.kakaoDist ?? '—'}m |`),
  ].join('\n'),
);
console.log(`리포트 → reports/match-${new Date().toISOString().slice(0, 10)}.md`);
