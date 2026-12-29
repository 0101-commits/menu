// 온디맨드 평점 조회 Worker.
//
// 하는 일은 넷이다.
//   1) 브라우저가 직접 못 부르는 곳(네이버·카카오 플레이스, CORS 없음)을 대신 부른다.
//   2) 받은 값을 KV 에 둔다. 구글 값(g:)은 TTL 없이 영구 보관하고, 대신 수집 시각(at)을
//      KV metadata 에 같이 적어 "오래된 것부터" 롤링 갱신한다.
//   3) 키를 여기에만 둔다. 프런트 번들에 구글 키가 들어가면 누구나 긁어 쓴다.
//   4) 매일 새벽(cron) 가장 오래된 몇 건만 다시 받는다. 무료 한도 안에서 신선도를 유지한다.
//
// 요청
//   GET /?n={네이버 place ID}&k={카카오 place ID}&g={구글 place ID}
//        셋 다 선택. 있는 것만 조회해서 합쳐 준다.
//   GET /google?ids={구글 place ID 콤마구분, 최대 60}
//        KV 에 이미 있는 것만 돌려준다. 구글 API 를 절대 부르지 않는다(요금 0).
//   GET /health
//        배포본이 어느 커밋인지(commit · builtAt), 구글 키가 붙어 있는지, 구글 호출이 마지막으로
//        성공·실패한 시각(googleOkAt · googleErrAt · googleError)을 알려준다. 키 값은 안 준다.
//
// 없어도 앱은 돈다. 앱은 이 Worker 가 없으면 발견 모드 평점과 구글 칸만 끈다.

import { fetchGoogle, fetchKakao, fetchNaver } from '../shared/parse-place.mjs';
import { take } from './quota.js';

export { QuotaCounter } from './quota.js'; // wrangler.toml 의 QUOTA 바인딩이 찾는 클래스

const DAY = 86400;
const TTL = 30 * DAY; // 네이버·카카오 합성 캐시(r:). 구글 값은 여기 해당 없음.
const GONE_TTL = 90 * DAY; // 폐업 표시. 영구로 두면 일시적 404 한 번에 영영 안 뜬다.

// 배포본 표식은 코드에 박지 않는다. 손으로 고치는 상수(옛 BUILT_AT = '2026-09-21')는 그 뒤 배포에서
// 아무도 안 바꿔 /health 가 배포본을 가리지 못했다. `npm run worker:deploy`(scripts/deploy-worker.mjs)가
// 배포 때 --var DEPLOY_SHA(git 짧은 커밋)·DEPLOY_AT(배포 날짜)를 넣는다. 비어 있으면 그 스크립트를 거치지
// 않은 배포다.

const IDS_MAX = 60; // 한 요청에 물을 수 있는 구글 place ID 수
const KV_CONCURRENCY = 20; // 동시에 여는 KV 읽기 수
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
// 네이버·카카오 place ID 는 숫자뿐이다. 아무 글자나 받으면 없는 ID 로 바깥 호출 몫만 태운다.
const NUM_ID_RE = /^\d{1,20}$/;

/**
 * IP 마다 분당 상한(Workers Rate Limiting 바인딩, 데이터센터별 셈).
 * Origin 헤더는 curl 로 얼마든지 꾸밀 수 있어서, 그것만으로는 하루 몫(네이버·카카오 500 · 구글 32)을
 * 한 사람이 다 태우는 걸 못 막는다. 바인딩이 없는 환경(로컬)에서는 그냥 통과.
 * ⚠ 2026-10-26 실측: 한국에서 1분에 200번 보내도 429 0 — 셈이 느슨하게 맞춰져 느린 반복은 못 잡는다.
 *   큰 폭주를 늦추는 완충일 뿐, 진짜 상한은 하루 몫(quota.js)과 구글 콘솔 할당량이다.
 */
async function overRate(limiter, request) {
  if (!limiter) return false;
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const { success } = await limiter.limit({ key: ip }).catch(() => ({ success: true }));
  return !success;
}

function corsHeaders(origin, allowed) {
  // 비어 있으면 막는다. 열어 두면 vars 설정을 빠뜨린 배포에서 아무 사이트나
  // 이 Worker 를 통해 구글 쿼터를 태울 수 있다(키가 새는 건 아니지만 과금은 난다).
  const ok = allowed.length > 0 && allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? (origin || '*') : 'null',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const json = (body, status, headers) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });

// 동시 실행 상한을 둔 map. 60건을 한꺼번에 열면 KV 연결이 몰린다.
async function mapLimit(items, limit, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += limit) {
    out.push(...(await Promise.all(items.slice(i, i + limit).map(fn))));
  }
  return out;
}

// 구글 값을 KV 에 쓰는 한 곳. 값 안에도 at 을 넣고 metadata 에도 넣는다 —
// 값의 at 은 화면이 "언제 받은 값인지" 적을 때 쓰고,
// metadata 의 at 은 scheduled 가 값을 읽지 않고 "오래된 것" 을 고를 때 쓴다(list 는 공짜로 준다).
async function putGoogle(env, gid, value) {
  const at = new Date().toISOString();
  const gone = Boolean(value.gone);
  try {
    await env.RATINGS.put(`g:${gid}`, JSON.stringify({ ...value, at }), {
      metadata: { at, ...(gone ? { gone: true } : {}) },
      ...(gone ? { expirationTtl: GONE_TTL } : {}),
    });
  } catch (e) {
    _googlePutFailedAt = Date.now(); // 저장이 안 되면 받아도 남지 않는다 — overQuota 가 한동안 구글을 쉰다
    throw e;
  }
  keepGoogle(gid, { ...value, at }); // KV 가 잠시 옛 값을 돌려줘도 새 값을 쓴다
}

/**
 * 하루 호출 몫을 쓴다. 넘으면 true — 그 소스만 건너뛰고 앱 전체를 죽이지 않는다.
 * 셈은 Durable Object 한곳(quota.js)에서 한다. 동시에 몰려도 몫을 넘지 않는다.
 *
 * 구글은 돈이 드므로 셀 수 없으면 부르지 않는다. 네이버·카카오는 이어 간다.
 *
 * **요금의 진짜 상한은 Google Cloud 콘솔의 API 일일 할당량(Quotas)에도 걸어야 한다.**
 * 여기 값은 그 앞의 완충이다. docs/keys.html 3단계 참고.
 */
let _googlePutFailedAt = -Infinity;
const PUT_FAIL_PAUSE = 3600_000;

async function overQuota(env, key, limit) {
  const paid = key === 'google';
  if (!(limit > 0)) return paid;
  if (paid && Date.now() - _googlePutFailedAt < PUT_FAIL_PAUSE) return true;
  return !(await take(env, key, limit, { failClosed: paid }));
}

const googleLimit = (env) => Number(env.DAILY_GOOGLE_LIMIT ?? 30);

// 구글 호출 결과를 남기는 한 곳. 예전에는 실패를 catch 가 그냥 삼키고 /health 는 키가 「있는지」만 답해,
// 키가 거절돼(403) 갱신 성공이 0건인 것을 화면도 /health 도 알려 주지 않았다(2026-12).
// 마지막 성공·실패 시각을 KV 한 키(stat:google)에 두고 /health 가 그대로 보여 준다.
// 무료 put 한도(1,000/일)를 아끼려고, 결과 종류(성공·실패)가 바뀌었거나 같은 종류의 마지막 기록이
// 한 시간 넘게 묵었을 때만 쓴다. 실패는 Workers 로그에도 남긴다(무료).
export const GOOGLE_STAT_KEY = 'stat:google';
const STAT_WRITE_MS = 3600_000;
const _googleStat = { kind: '', at: 0 }; // 이 isolate 가 마지막으로 본 기록(KV 읽기를 줄인다)

const _ms = (s) => Date.parse(s ?? '') || 0;

async function noteGoogle(env, ok, error) {
  if (!ok) console.warn(`google fetch failed: ${String(error ?? '')}`);
  const now = Date.now();
  const kind = ok ? 'ok' : 'err';
  if (_googleStat.kind === kind && now - _googleStat.at < STAT_WRITE_MS) return;
  try {
    const prev = (await env.RATINGS.get(GOOGLE_STAT_KEY, 'json')) ?? {};
    const lastKind = _ms(prev.okAt) >= _ms(prev.errAt) ? 'ok' : 'err';
    const lastAt = Math.max(_ms(prev.okAt), _ms(prev.errAt));
    if (lastKind === kind && now - lastAt < STAT_WRITE_MS) {
      Object.assign(_googleStat, { kind, at: lastAt });
      return;
    }
    const at = new Date(now).toISOString();
    // 오류 문구는 상태 코드 수준만 온다(fetchGoogle 이 `HTTP 403` 꼴로 던진다). 키는 들어 있지 않다.
    const next = ok ? { ...prev, okAt: at } : { ...prev, errAt: at, error: String(error ?? '').slice(0, 60) };
    await env.RATINGS.put(GOOGLE_STAT_KEY, JSON.stringify(next));
    Object.assign(_googleStat, { kind, at: now });
    _statSeen = { v: next, until: now + STAT_SEEN_MS };
  } catch (_) { /* 한도 초과 등 — 상태 기록 때문에 응답을 망치지 않는다 */ }
}

// /health 가 보여 줄 기록. 1분은 메모리 값으로 답하고, KV 를 읽을 때는 다른 조회와 같은 하루 읽기 몫에서 센다.
const STAT_SEEN_MS = 60_000;
let _statSeen = { v: null, until: 0 };

async function googleStat(env) {
  const now = Date.now();
  if (_statSeen.until > now) return _statSeen.v;
  if (!(await take(env, 'kvread', Number(env.DAILY_KV_READS ?? 30000)))) return _statSeen.v;
  const v = await env.RATINGS.get(GOOGLE_STAT_KEY, 'json').catch(() => null);
  _statSeen = { v, until: now + STAT_SEEN_MS };
  return v;
}

/** fetchGoogle 을 부르고 결과를 stat 에 남긴다. 실패면 null. */
async function callGoogle(env, gid) {
  try {
    const r = await fetchGoogle(gid, env.GOOGLE_PLACES_KEY);
    await noteGoogle(env, true);
    return r;
  } catch (e) {
    await noteGoogle(env, false, e?.message ?? e);
    return null;
  }
}

async function collect(env, { n, k, g }) {
  const out = {};
  const gone = new Set(); // 「없는 가게」라고 답한 소스
  let outside = false; // 바깥에서 새로 받은 게 있나. 저장된 값을 되돌려준 것뿐이면 KV 에 다시 쓸 이유가 없다
  const jobs = [];

  if (n) {
    jobs.push(
      (async () => {
        if (await overQuota(env, 'naver', Number(env.DAILY_NAVER_LIMIT ?? 500))) return;
        const r = await fetchNaver(n).catch(() => null);
        if (r?.gone) gone.add('naver');
        else if (r && !r.parseError) { out.naver = r; outside = true; }
      })(),
    );
  }
  if (k) {
    jobs.push(
      (async () => {
        if (await overQuota(env, 'kakao', Number(env.DAILY_KAKAO_LIMIT ?? 500))) return;
        const r = await fetchKakao(k).catch(() => null);
        if (r?.gone) gone.add('kakao');
        else if (r) { out.kakao = r; outside = true; }
      })(),
    );
  }
  if (g && env.GOOGLE_PLACES_KEY) {
    jobs.push(
      (async () => {
        // 이미 받아 둔 값이 있으면 API 를 안 부른다. 채우는 건 scripts/google-fill.mjs 의
        // 시드와 아래 scheduled 의 롤링 갱신이 한다. 이 키에는 TTL 이 없다 — 있으면
        // 한 달마다 3,613건을 다시 받아야 하고 그게 곧 요금이다.
        let seeded;
        try { seeded = await env.RATINGS.get(`g:${g}`, 'json'); } catch { return; } // 받아 둔 값이 있는지 모르면 부르지 않는다
        if (seeded && !seeded.gone) { out.google = seeded; return; }
        if (seeded?.gone) { gone.add('google'); return; } // 사라진 장소. 90일 동안 다시 묻지 않는다.

        // 채워지지 않은 곳(새로 늘어난 가게 등)만 그때그때 받는다.
        // 온디맨드와 롤링 갱신이 같은 카운터를 나눠 쓴다.
        if (await overQuota(env, 'google', googleLimit(env))) return;
        const r = await callGoogle(env, g);
        if (!r) return;
        // 폐업도 기록한다. 안 남기면 죽은 장소 하나에 매 방문마다 돈이 나간다.
        if (r.gone) { gone.add('google'); await putGoogle(env, g, { gone: true }).catch(() => {}); return; }
        out.google = r;
        outside = true;
        await putGoogle(env, g, r).catch(() => {}); // 저장이 안 돼도 받은 값은 보여 준다
      })(),
    );
  }

  await Promise.all(jobs);
  return { out, outside, gone };
}

// 구글 값을 isolate 메모리에 잠깐 들고 있는다. 목록을 다시 열거나 정렬할 때 KV 를 또 읽지 않는다.
const _googleMem = new Map(); // gid → { v, until }
const GOOGLE_MEM_MS = 600_000;
const GOOGLE_MEM_MAX = 6000;
function keepGoogle(gid, v) {
  if (_googleMem.size >= GOOGLE_MEM_MAX) _googleMem.clear();
  _googleMem.set(gid, { v, until: Date.now() + GOOGLE_MEM_MS });
}
// 하루 읽기 몫에서 한 요청이 적어도 이만큼 쓴 것으로 친다. 하나씩 나눠 물어 셈 자체를 늘리는 일을 막는다.
const READ_MIN = 20;

/** 있는 값만 담아 준다. KV 읽기는 하루 몫(DAILY_KV_READS) 안에서만 한다. */
async function readGoogle(env, ids) {
  const now = Date.now();
  const found = new Map();
  const need = [];
  for (const id of ids) {
    const m = _googleMem.get(id);
    if (m && m.until > now) found.set(id, m.v);
    else need.push(id);
  }
  if (!need.length) return found;
  const limit = Number(env.DAILY_KV_READS ?? 30000);
  if (!(await take(env, 'kvread', limit, { count: Math.max(need.length, READ_MIN) }))) return found;

  await mapLimit(need, KV_CONCURRENCY, async (id) => {
    const v = await env.RATINGS.get(`g:${id}`, 'json').catch(() => null);
    if (!v) return;
    found.set(id, v);
    keepGoogle(id, v);
  });
  return found;
}

// 뒤에서 새로 받는 중인 구글 ID. 같은 가게를 동시에 두 번 받지 않는다.
const _refreshing = new Set();

// GET /google?ids=a,b,c — 미리 받아 둔 구글 값을 있는 것만 돌려준다.
// 프런트가 보내는 건 places.json 의 googlePlaceId 다. 워커는 네이버↔구글 매핑을 모른다.
async function googleByIds(env, url, cors, ctx) {
  const raw = (url.searchParams.get('ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!raw.length) return json({ error: 'empty' }, 400, cors);
  if (raw.length > IDS_MAX) return json({ error: `too many ids (max ${IDS_MAX})` }, 400, cors);
  if (!raw.every((id) => ID_RE.test(id))) return json({ error: 'bad ids' }, 400, cors);

  const ids = [...new Set(raw)];
  const found = await readGoogle(env, ids);

  const out = {};
  const stale = [];
  const cutoff = Date.now() - Number(env.REFRESH_AFTER_DAYS ?? 30) * 86400 * 1000;
  for (const [id, v] of found) {
    if (v.gone) continue; // 없는 것은 키를 빼고 준다
    out[id] = v;
    // 낡은 값은 이번 응답에는 그대로 쓰고(화면이 멈추면 안 된다), 뒤에서 조용히 새로 받는다.
    if (!v.at || Date.parse(v.at) < cutoff) stale.push(id);
  }

  // 본 것만 갱신한다.
  //
  // 원래는 매일 크론이 오래된 것부터 훑을 계획이었는데, 이 계정은 Workers 무료 요금제의
  // cron trigger 5개를 이미 다 쓰고 있다(배포 시 code 10072 로 거절됐다). 그래서 갱신을
  // "사람이 실제로 본 순간" 에 붙였다 — 오히려 이쪽이 낫다. 아무도 안 보는 가게를 갱신하는 데
  // 무료 한도를 쓰지 않고, 보는 가게는 보는 순간 한 번 낡은 채로 보인 뒤 다음부터 새 값이 된다.
  // 한 번에 몇 건만 집는다. 목록 한 장(40건)이 전부 낡았다고 40건을 한꺼번에 태우지 않는다.
  const pick = stale.filter((id) => !_refreshing.has(id)).slice(0, Number(env.VIEW_REFRESH_MAX ?? 5));
  if (ctx && pick.length && env.GOOGLE_PLACES_KEY) {
    for (const id of pick) _refreshing.add(id);
    ctx.waitUntil(refreshSome(env, pick).finally(() => { for (const id of pick) _refreshing.delete(id); }));
  }

  return json(out, 200, {
    ...cors,
    'x-cache': `${Object.keys(out).length}/${ids.length}`,
    'cache-control': 'private, max-age=600',
  });
}

export default {
  async fetch(request, env, ctx) {
    const allowed = String(env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const origin = request.headers.get('Origin') ?? '';
    const cors = corsHeaders(origin, allowed);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return json({ error: 'method' }, 405, cors);
    if (!allowed.length) {
      return json({ error: 'ALLOWED_ORIGINS 가 설정되지 않았습니다' }, 403, cors);
    }
    if (!allowed.includes(origin)) return json({ error: 'origin' }, 403, cors);

    const url = new URL(request.url);

    if (url.pathname === '/google') {
      if (await overRate(env.IDS_LIMIT, request)) return json({ error: 'rate' }, 429, cors);
      return googleByIds(env, url, cors, ctx);
    }

    if (url.pathname === '/health') {
      // 키가 「있다」와 「된다」는 다르다. 마지막 성공·실패 시각을 같이 준다(키 값은 절대 안 준다).
      const g = env.GOOGLE_PLACES_KEY ? await googleStat(env) : null;
      return json(
        {
          ok: true,
          counter: Boolean(env.QUOTA), // 하루 몫을 세는 곳이 붙었는지. 없으면 구글을 부르지 않는다.
          google: Boolean(env.GOOGLE_PLACES_KEY), // 키가 붙었는지만. 값은 절대 안 준다.
          googleOkAt: g?.okAt ?? '',
          googleErrAt: g?.errAt ?? '',
          googleError: g?.error ?? '',
          routes: ['/', '/google', '/health'],
          builtAt: env.DEPLOY_AT ?? '',
          commit: env.DEPLOY_SHA ?? '',
        },
        200,
        { ...cors, 'cache-control': 'no-store' },
      );
    }

    const q = {
      n: url.searchParams.get('n') ?? '',
      k: url.searchParams.get('k') ?? '',
      g: url.searchParams.get('g') ?? '',
    };
    // ID 는 숫자·영문·하이픈·밑줄만. 그 밖의 값으로 외부 주소를 만들지 않는다.
    for (const [key, v] of Object.entries(q)) {
      if (v && !(key === 'g' ? ID_RE : NUM_ID_RE).test(v)) return json({ error: `bad ${key}` }, 400, cors);
    }
    if (!q.n && !q.k && !q.g) return json({ error: 'empty' }, 400, cors);

    const cacheKey = `r:${q.n}|${q.k}|${q.g}`;
    // 캐시는 세 층이다. KV 는 새로 받은 완성 결과만(전역·30일, 하루 DAILY_KV_WRITES 건),
    // isolate 메모리와 엣지 Cache API 는 부분 결과와 「없는 가게」까지(1시간).
    // KV put 은 무료 한도가 하루 1,000번이라 아껴 쓴다. 나머지 둘은 한도에 안 걸리지만
    // 메모리는 isolate 마다 따로고, Cache API 는 workers.dev 주소에서 듣지 않을 수 있다.
    const edge = caches.default;
    const edgeKey = new Request(`https://matpin-cache/${encodeURIComponent(cacheKey)}`);

    const mem = memoGet(cacheKey);
    if (mem) return json(mem, 200, { ...cors, 'x-cache': 'mem', 'cache-control': 'public, max-age=3600' });

    // 구글만 물었으면 g: 가 곧 저장본이다. r: 로 한 벌 더 읽고 쓰지 않는다.
    const useKv = Boolean(q.n || q.k);
    const hit = useKv ? await env.RATINGS.get(cacheKey, 'json').catch(() => null) : null;
    if (hit) return json(hit, 200, { ...cors, 'x-cache': 'hit', 'cache-control': 'public, max-age=3600' });

    const edgeHit = await edge.match(edgeKey).catch(() => null);
    if (edgeHit) {
      const body = await edgeHit.json().catch(() => null);
      if (body) return json(body, 200, { ...cors, 'x-cache': 'edge', 'cache-control': 'public, max-age=3600' });
    }

    // 캐시에 없을 때만 바깥을 부른다 — 상한도 여기서만 센다(캐시 적중은 몫을 안 쓴다).
    if (await overRate(env.MISS_LIMIT, request)) return json({ error: 'rate' }, 429, cors);
    const { out, outside, gone } = await collect(env, q);

    // 요청한 소스가 전부 채워졌을 때만 30 일을 준다.
    // 구글 일일 한도가 소진된 뒤의 응답은 {naver, kakao} 뿐인데, 이걸 30 일 캐시하면
    // 그 가게의 구글 평점이 한 달 내내 비어 있게 된다. 부분 결과는 한 시간만 둔다.
    const wanted = [q.n && 'naver', q.k && 'kakao', q.g && env.GOOGLE_PLACES_KEY && 'google'].filter(Boolean);
    const complete = wanted.length > 0 && wanted.every((k) => out[k]);
    // 물은 곳이 모두 「없는 가게」라고 답했으면 그것도 잠깐 기억한다. 같은 번호를 되풀이해 몫을 쓰지 않는다.
    const allGone = wanted.length > 0 && wanted.every((k) => gone.has(k));
    if (Object.keys(out).length || allGone) {
      memoSet(cacheKey, out);
      const body = JSON.stringify(out);
      const ttl = complete ? TTL : 3600;
      // 부분 결과는 엣지에만 둔다 — 한 시간 뒤 어차피 다시 받아야 하는 값에 KV 쓰기를 쓰지 않는다.
      ctx.waitUntil(edge.put(edgeKey, new Response(body, {
        headers: { 'content-type': 'application/json', 'cache-control': `max-age=${ttl}` },
      })).catch(() => {}));
      if (complete && outside && useKv) ctx.waitUntil(saveResult(env, cacheKey, body));
    }
    return json(out, 200, { ...cors, 'x-cache': 'miss', 'cache-control': 'public, max-age=3600' });
  },

  /**
   * 롤링 갱신. 매일 새벽에 가장 오래된 몇 건만 다시 받는다.
   *
   * 전량을 한 번에 갱신하는 크론은 못 쓴다 — 3,613곳 × 매달이면 무료 한도(월 1,000)를
   * 세 배 넘는다. 대신 매일 DAILY_REFRESH 건씩 오래된 순서로 돌리면 월 1,000건 안에서
   * 약 넉 달에 한 바퀴를 돈다. 어떤 값도 넉 달보다 낡지 않는다.
   *
   * 오래된 것을 고르는 데 값을 읽지 않는다. list() 가 metadata 를 함께 주므로
   * at 비교는 공짜다(값을 3,613번 읽으면 그것대로 KV 읽기 한도를 먹는다).
   */
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(refreshOldest(env));
  },
};

/** 새로 받은 완성 결과를 KV 에 남긴다. 하루 쓰기 몫을 넘었거나 실패하면 메모리 보관으로 충분하다. */
async function saveResult(env, key, body) {
  try {
    if (await take(env, 'kvwrite', Number(env.DAILY_KV_WRITES ?? 100))) {
      await env.RATINGS.put(key, body, { expirationTtl: TTL });
    }
  } catch (_) { /* 한도 초과 등 */ }
}

// isolate 메모리의 결과 보관(1시간). 오래 넣어 둔 것부터 버린다.
const _memo = new Map(); // cacheKey → { v, until }
const MEMO_MAX = 500;

function memoGet(key) {
  const m = _memo.get(key);
  return m && m.until > Date.now() ? m.v : null;
}

function memoSet(key, v) {
  _memo.delete(key);
  if (_memo.size >= MEMO_MAX) _memo.delete(_memo.keys().next().value);
  _memo.set(key, { v, until: Date.now() + 3600_000 });
}

/** 지정한 구글 place ID 들을 다시 받아 덮어쓴다. 하루 한도 안에서만. */
async function refreshSome(env, gids) {
  for (const gid of gids) {
    if (await overQuota(env, 'google', googleLimit(env))) return;
    // 실패한 건은 at 이 그대로라 다음에 볼 때 다시 대상이 된다. 실패 사실은 callGoogle 이 stat 에 남긴다.
    const r = await callGoogle(env, gid);
    if (r) await putGoogle(env, gid, r.gone ? { gone: true } : r).catch(() => {});
  }
}

async function refreshOldest(env) {
  if (!env.GOOGLE_PLACES_KEY) return; // 키가 없으면 조용히 끝낸다

  const n = Number(env.DAILY_REFRESH ?? 33);
  if (!(n > 0)) return;

  // g: 키를 전부 훑는다. 값은 안 읽는다 — 이름과 metadata 뿐이다.
  const candidates = [];
  let cursor;
  do {
    const page = await env.RATINGS.list({ prefix: 'g:', cursor });
    for (const k of page.keys) {
      if (k.metadata?.gone) continue; // 폐업은 90일 TTL 로 알아서 빠진다. 돈 쓸 이유 없다.
      // metadata.at 이 없는 옛 키는 가장 오래된 것으로 본다.
      candidates.push({ gid: k.name.slice(2), at: k.metadata?.at ?? '' });
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  candidates.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const targets = candidates.slice(0, n);

  let ok = 0;
  let gone = 0;
  let failed = 0;
  let quota = 0;

  for (const t of targets) {
    // 온디맨드와 같은 카운터를 쓴다 — 갱신과 사용자가 하루 한도를 나눠 쓴다.
    if (await overQuota(env, 'google', googleLimit(env))) { quota = targets.length - ok - gone - failed; break; }
    // 한 건이 죽어도 나머지는 계속한다. 실패한 건은 at 이 그대로라 내일 다시 앞에 선다.
    const r = await callGoogle(env, t.gid);
    if (!r) { failed++; continue; }
    try {
      await putGoogle(env, t.gid, r.gone ? { gone: true } : r);
      if (r.gone) gone++; else ok++;
    } catch {
      failed++;
    }
  }

  console.log(
    `google refresh: 대상 ${candidates.length}건 중 ${targets.length}건 · 성공 ${ok} · 폐업 ${gone} · 실패 ${failed} · 한도초과 ${quota}`,
  );
}
