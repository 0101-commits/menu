// 평점 Worker 의 하루 몫 규칙. 바깥으로는 아무것도 부르지 않는다(가짜 KV · 셈 · fetch).
//
//   node --test worker/index.test.mjs

import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = process.env.WORKER_SRC || ROOT; // 다른 판의 소스를 같은 시험으로 돌려 볼 때
const ORIGIN = 'https://matpin.pages.dev';
const KEY = 'test-' + 'x'.repeat(8);
const DAY = 86400_000;

const dirs = [];
/** Worker 는 isolate 마다 메모리가 따로다. 소스를 새 폴더에 복사해 불러오면 같은 상황이 된다. */
async function isolate() {
  const dir = mkdtempSync(join(tmpdir(), 'matpin-worker-'));
  dirs.push(dir);
  for (const d of ['worker', 'shared']) cpSync(join(SRC, d), join(dir, d), { recursive: true });
  cpSync(join(ROOT, 'package.json'), join(dir, 'package.json'));
  return import(pathToFileURL(join(dir, 'worker/index.js')).href);
}
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

/** 읽기·쓰기 횟수를 세는 KV. */
function fakeKv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  const kv = {
    m, gets: 0, puts: 0, failPut: false,
    async get(k, type) { kv.gets++; await null; const v = m.get(k); return v == null ? null : type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { kv.puts++; await null; if (kv.failPut) throw new Error('KV put limit'); m.set(k, String(v)); },
  };
  return kv;
}

/** 모든 isolate 가 나눠 쓰는 셈. 요청은 한 번에 하나씩 처리된다(Durable Object 와 같다). */
async function fakeQuota() {
  const { QuotaCounter } = await isolate();
  if (!QuotaCounter) return undefined;
  const store = new Map();
  const obj = new QuotaCounter({ storage: { get: async (k) => store.get(k), put: async (k, v) => void store.set(k, v) } });
  let tail = Promise.resolve();
  const q = {
    store, calls: 0,
    idFromName: (n) => n,
    get: () => ({ fetch: (url) => { q.calls++; tail = tail.then(() => obj.fetch(new Request(url))); return tail; } }),
  };
  return q;
}
const brokenQuota = { idFromName: (n) => n, get: () => ({ fetch: async () => { throw new Error('down'); } }) };

const makeEnv = (over) => ({
  ALLOWED_ORIGINS: ORIGIN, GOOGLE_PLACES_KEY: KEY, DAILY_GOOGLE_LIMIT: '32', DAILY_NAVER_LIMIT: '500',
  DAILY_KAKAO_LIMIT: '500', DAILY_KV_READS: '30000', DAILY_KV_WRITES: '100', VIEW_REFRESH_MAX: '5', REFRESH_AFTER_DAYS: '30', ...over,
});

const bg = [];
const ctx = { waitUntil: (p) => bg.push(p) };
const settle = async () => { while (bg.length) await bg.shift(); };
async function call(mod, env, path) {
  const res = await mod.default.fetch(new Request(`https://w.example${path}`, { headers: { Origin: ORIGIN } }), env, ctx);
  return res;
}

const real = { fetch: globalThis.fetch, caches: globalThis.caches, warn: console.warn };
let hits; // 소스별 바깥 호출 수
let missing; // 「없는 가게」로 답할지
beforeEach(() => {
  hits = { google: 0, naver: 0, kakao: 0 };
  missing = false;
  console.warn = () => {};
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } }; // workers.dev 에서는 듣지 않는 것으로 친다
  globalThis.fetch = async (url) => {
    const u = String(url);
    const src = u.includes('googleapis') ? 'google' : u.includes('naver') ? 'naver' : 'kakao';
    hits[src]++;
    if (missing) return new Response('', { status: 404 });
    if (src === 'google') return Response.json({ rating: 4.2, userRatingCount: 10 });
    if (src === 'kakao') return Response.json({ kakaomap_review: { score_set: { average_score: 4, review_count: 3 } } });
    const sid = u.match(/restaurant\/(\d+)/)[1];
    return new Response(`"PlaceDetailBase:${sid}":{"visitorReviewsScore":4.5,"visitorReviewsTotal":10}`);
  };
});
afterEach(async () => {
  await settle();
  globalThis.fetch = real.fetch; globalThis.caches = real.caches; console.warn = real.warn;
});

const fresh = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`g:G${i}`, { score: 4, count: 1, at: new Date().toISOString() }]));
const stale = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`g:G${i}`, { score: 4, count: 1, at: new Date(Date.now() - 90 * DAY).toISOString() }]));
const list = (from, n) => `/google?ids=${Array.from({ length: n }, (_, i) => `G${from + i}`).join(',')}`;

test('이미 받아 둔 구글 값을 돌려줄 때는 KV 에 쓰지 않는다', async () => {
  const kv = fakeKv(fresh(1200));
  const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota() });
  const mod = await isolate();
  for (let i = 0; i < 1200; i++) {
    const body = await (await call(mod, env, `/?g=G${i}`)).json();
    assert.equal(body.google.score, 4);
  }
  await settle();
  assert.equal(kv.puts, 0);
  assert.equal(hits.google, 0);
});

test('서로 다른 가게를 1,000번 물어도 하루 KV 쓰기는 정한 몫 안이다', async () => {
  const kv = fakeKv();
  const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota() });
  const mod = await isolate();
  for (let i = 1; i <= 500; i++) await call(mod, env, `/?n=${i}`);
  for (let i = 1; i <= 500; i++) await call(mod, env, `/?k=${i}`);
  await settle();
  assert.ok(kv.puts <= 100, `put ${kv.puts}`);
  assert.equal(hits.naver, 500);
  assert.equal(hits.kakao, 500);
});

test('몫을 넘긴 뒤와 없는 번호의 요청은 쓰기도 바깥 호출도 늘리지 않는다', async () => {
  missing = true;
  const kv = fakeKv();
  const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota() });
  const mod = await isolate();
  for (let i = 1; i <= 3000; i++) await call(mod, env, `/?n=${i}`);
  await settle();
  assert.equal(hits.naver, 500);
  assert.ok(kv.puts <= 100, `put ${kv.puts}`);
  assert.ok(env.QUOTA.calls <= 501, `셈 ${env.QUOTA.calls}`); // 몫이 찬 뒤에는 묻지도 않는다
});

test('없는 가게라는 답은 한 시간 기억해 같은 번호로 몫을 또 쓰지 않는다', async () => {
  missing = true;
  const env = makeEnv({ RATINGS: fakeKv(), QUOTA: await fakeQuota() });
  const mod = await isolate();
  for (let i = 0; i < 20; i++) assert.deepEqual(await (await call(mod, env, '/?n=77')).json(), {});
  assert.equal(hits.naver, 1);
});

test('구글 목록 조회의 하루 KV 읽기는 정한 몫 안이고, 넘어도 오류 없이 답한다', async () => {
  const kv = fakeKv(fresh(60));
  const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota(), DAILY_KV_READS: '3000' });
  const mod = await isolate();
  assert.equal(Object.keys(await (await call(mod, env, list(0, 60))).json()).length, 60);
  for (let i = 1; i <= 300; i++) {
    const res = await call(mod, env, list(i * 1000, 60));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {}); // 없는 번호는 답에 싣지 않는다
  }
  assert.ok(kv.gets <= 3000, `get ${kv.gets}`);
  // 몫을 다 쓴 날에도 최근에 읽은 값은 그대로 보인다.
  assert.equal(Object.keys(await (await call(mod, env, list(0, 60))).json()).length, 60);
});

test('같은 목록을 다시 열면 KV 를 또 읽지 않는다', async () => {
  const kv = fakeKv(fresh(60));
  const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota() });
  const mod = await isolate();
  for (let i = 0; i < 50; i++) await call(mod, env, list(0, 60));
  assert.equal(kv.gets, 60);
});

test('구글 호출은 동시에 몰려도 하루 32건을 넘지 않는다', async () => {
  const kv = fakeKv(stale(300));
  const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota() });
  const mod = await isolate();
  await Promise.all(Array.from({ length: 60 }, (_, i) => call(mod, env, list(i * 5, 5))));
  await settle();
  assert.equal(hits.google, 32);
});

test('구글 호출은 isolate 가 여럿이어도 합쳐서 하루 32건이다', async () => {
  const kv = fakeKv();
  const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota() });
  for (let w = 0; w < 10; w++) {
    const mod = await isolate();
    for (let i = 0; i < 9; i++) await call(mod, env, `/?g=N${w}_${i}`);
  }
  await settle();
  assert.equal(hits.google, 32);
});

test('구글 값을 저장하지 못하면 구글을 더 부르지 않고, 받은 값은 보여 준다', async () => {
  const kv = fakeKv(stale(100));
  kv.failPut = true;
  const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota() });
  for (let w = 0; w < 20; w++) {
    const mod = await isolate();
    const before = hits.google;
    for (let i = 0; i < 5; i++) await call(mod, env, list(i * 5, 5));
    await settle();
    assert.ok(hits.google - before <= 5, `isolate 하나에서 ${hits.google - before}`);
  }
  assert.ok(hits.google <= 32, `${hits.google}`);

  const env2 = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota() });
  const res = await call(await isolate(), env2, '/?g=NEW');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).google.score, 4.2);
});

test('셀 수 없으면 구글은 부르지 않고, 네이버·카카오는 이어 간다', async () => {
  for (const QUOTA of [brokenQuota, undefined]) {
    const kv = fakeKv(stale(20));
    kv.failPut = true;
    const env = makeEnv({ RATINGS: kv, QUOTA });
    const mod = await isolate();
    await call(mod, env, list(0, 20));
    const body = await (await call(mod, env, '/?n=1&k=2&g=NEW')).json();
    await settle();
    assert.equal(hits.google, 0);
    assert.equal(body.naver.score, 4.5);
    assert.equal(body.kakao.score, 4);
    // 저장된 구글 값도 계속 보인다.
    assert.equal(Object.keys(await (await call(mod, env, list(0, 20))).json()).length, 20);
  }
});

test('구글 상한이 0 이면 구글을 부르지 않는다', async () => {
  const env = makeEnv({ RATINGS: fakeKv(), QUOTA: await fakeQuota(), DAILY_GOOGLE_LIMIT: '0' });
  await call(await isolate(), env, '/?g=NEW');
  assert.equal(hits.google, 0);
});

// 2027-01-02 구글을 껐다(유료 계정이 필요해서). 끈 뒤에도 전에 받아 둔 평점은 계속 보여야 한다.
test('구글을 끄면(상한 0, 또는 키를 지움) 부르지 않고, 받아 둔 평점은 주고, 지난 실패는 보여 주지 않는다', async () => {
  for (const [name, off] of Object.entries({ '상한 0': { DAILY_GOOGLE_LIMIT: '0' }, '키를 지움': { GOOGLE_PLACES_KEY: undefined } })) {
    const kv = fakeKv({ ...stale(3), 'stat:google': { errAt: '2027-01-02T05:49:21.206Z', error: 'HTTP 403' } });
    const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota(), ...off });
    const mod = await isolate();
    assert.equal((await (await call(mod, env, '/?g=G0')).json()).google?.score, 4, `${name}: 받아 둔 값(한 곳)`);
    assert.equal(Object.keys(await (await call(mod, env, list(0, 3))).json()).length, 3, `${name}: 받아 둔 값(목록)`);
    // 구글이 빠졌다고 반쪽 결과로 치지 않는다. 네이버와 카카오만으로 다 받은 것이라 한 달 담아 둔다
    await call(mod, env, '/?n=1&k=2&g=NEW');
    await settle();
    assert.ok(kv.m.has('r:1|2|NEW'), `${name}: 다 받은 결과를 담아 둠`);
    assert.equal(hits.google, 0, name);
    const h = await (await call(mod, env, '/health')).json();
    assert.deepEqual([h.google, h.googleErrAt, h.googleError], [false, '', ''], name);
  }
});

test('KV 읽기가 막힌 날에도 네이버·카카오는 답하고 구글은 부르지 않는다', async () => {
  const kv = fakeKv();
  kv.get = async () => { throw new Error('KV get limit'); };
  const env = makeEnv({ RATINGS: kv, QUOTA: await fakeQuota() });
  const mod = await isolate();
  const res = await call(mod, env, '/?n=1&g=G1');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).naver.score, 4.5);
  assert.equal((await call(mod, env, list(0, 5))).status, 200);
  await settle();
  assert.equal(hits.google, 0);
});

test('앱 주소에서 온 요청만 받고, 한 사람이 짧은 시간에 몰아 부르면 멈춘다', async () => {
  const mod = await isolate();
  const asked = [];
  const limiter = (name, success) => ({ limit: async ({ key }) => { asked.push(`${name} ${key}`); return { success }; } });
  const kv = fakeKv();
  const env = (over) => makeEnv({ RATINGS: kv, QUOTA: brokenQuota, MISS_LIMIT: limiter('MISS', false), IDS_LIMIT: limiter('IDS', false), ...over });
  const ask = async (path, origin, over) => (await mod.default.fetch(new Request(`https://w.example${path}`, { headers: { Origin: origin, 'CF-Connecting-IP': '10.0.0.1' } }), env(over), ctx)).status;
  const paths = ['/?n=1', list(0, 5)];
  for (const p of paths) {
    assert.equal(await ask(p, 'https://example.com'), 403, `다른 주소 ${p}`);
    assert.equal(await ask(p, ORIGIN, { ALLOWED_ORIGINS: '' }), 403, `허용 주소 설정이 빠짐 ${p}`);
  }
  assert.deepEqual(asked, []); // 막은 요청은 셈까지 가지 않는다
  for (const p of paths) assert.equal(await ask(p, ORIGIN), 429, `상한을 넘김 ${p}`);
  assert.deepEqual(asked, ['MISS 10.0.0.1', 'IDS 10.0.0.1']); // 사람(IP)마다 따로 센다
  assert.deepEqual([hits, kv.puts], [{ google: 0, naver: 0, kakao: 0 }, 0]);
});

test('wrangler.toml 이 셈 클래스를 붙이고 구글 상한은 한 달 1,000건 안이다', () => {
  const toml = readFileSync(join(SRC, 'worker/wrangler.toml'), 'utf8');
  assert.match(toml, /name = "QUOTA"\s+class_name = "QuotaCounter"/);
  assert.match(toml, /new_sqlite_classes = \["QuotaCounter"\]/);
  assert.ok(Number(toml.match(/^DAILY_GOOGLE_LIMIT = "(\d+)"/m)[1]) * 31 <= 1000);
  // 이 설정이 빠지면 overRate 는 그냥 통과시킨다
  for (const name of ['MISS_LIMIT', 'IDS_LIMIT']) assert.match(toml, new RegExp(`\\[\\[ratelimits\\]\\]\\s+name = "${name}"\\s+namespace_id = "\\d+"\\s+simple = \\{ limit = [1-9]\\d*, period = 60 \\}`), name);
});
