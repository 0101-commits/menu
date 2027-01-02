// 저장소와 자동 작업이 지켜야 할 규칙. 밖으로 나가는 호출은 없다.
//
//   node --test scripts/repo-rules.test.mjs

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { splitMenus } from './split-data.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = process.env.REPO_SRC || ROOT; // 다른 판의 소스를 같은 시험으로 돌려 볼 때
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const workflow = (name) => read(`.github/workflows/${name}.yml`);
const temp = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), 'matpin-rules-'));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

const place = (over) => ({
  sid: '1', name: '가게', px: 127.03, py: 37.49, addr: '서울특별시 강남구 역삼동 1-1', mcidRaw: '한식', type: 'place', folder: '한식',
  creationTime: '2026-12-01T03:04:05.000Z', ...over,
});

/** 임시 폴더에서 장소 파일을 만들어 본다. 진짜 데이터는 건드리지 않는다. */
function build(places) {
  return temp((dir) => {
    mkdirSync(join(dir, 'raw'));
    mkdirSync(join(dir, 'public/data'), { recursive: true });
    writeFileSync(join(dir, 'raw/myplace-2026-12-01.json'), JSON.stringify({ places }));
    writeFileSync(join(dir, 'public/data/places.json'), '[]');
    const run = (...a) => spawnSync(process.execPath, [join(SRC, 'scripts/build-places.mjs'), ...a], { cwd: dir, encoding: 'utf8' });
    const r = run();
    assert.equal(r.status, 0, r.stderr);
    const first = JSON.parse(readFileSync(join(dir, 'public/data/places.json'), 'utf8'));
    const file = readdirSync(join(dir, 'reports')).find((f) => f.startsWith('diff-'));
    const report = readFileSync(join(dir, 'reports', file), 'utf8');
    assert.equal(run('--from-existing', '--no-report').status, 0);
    return { first, report, again: JSON.parse(readFileSync(join(dir, 'public/data/places.json'), 'utf8')) };
  });
}

test('가게 이름과 업종은 한 줄로 저장되고 리포트에서도 줄을 늘리지 않는다', () => {
  const { first, report } = build([place({ name: ' 한 줄\r\n둘째\u0007 줄\u2028끝 ', mcidRaw: '한식\n덮밥' })]);
  assert.equal(first[0].name, '한 줄 둘째 줄 끝');
  assert.equal(first[0].mcidName, '한식 덮밥');
  assert.ok(!report.split(/\r?\n/).some((l) => l.startsWith('둘째')));
});

test('공개 파일의 저장 시각은 날짜까지만 싣고, 다시 만들어도 그대로다', () => {
  const { first, again } = build([place()]);
  assert.equal(first[0].savedAt, '2026-12-01');
  assert.deepEqual(again, first);
});

test('수집할 때 이름·주소·업종을 한 줄로 바꾼다', async () => {
  const src = read('scripts/fetch-myplace.mjs');
  for (const f of ['name', 'address', 'mcidName']) assert.match(src, new RegExp(`cleanText\\(b\\.${f}\\)`));
  const { cleanText } = await import('./lib/places-io.mjs');
  assert.equal(cleanText('a\n\tb  c\u0000'), 'a b c');
  assert.equal(cleanText(undefined), undefined);
});

test('즐겨찾기 동기화: 리포트 내용은 단계 출력에 싣지 않고, 값은 환경 변수로 넘긴다', () => {
  const yml = workflow('sync-myplace');
  assert.doesNotMatch(yml, /<<\w*EOF/);
  assert.doesNotMatch(yml, /cat "\$\{\{/);
  assert.doesNotMatch(yml, /\[ "\$\{\{ inputs/);
  assert.equal(yml.match(/REPORT_FILE: \$\{\{ steps\.report\.outputs\.file \}\}/g)?.length, 2);
});

/** 이 스크립트가 (이어 부르는 것까지) 외부 설치 파일을 쓰는지. */
function externals(file, seen = new Set()) {
  if (seen.has(file)) return [];
  seen.add(file);
  const out = [];
  for (const [, spec] of readFileSync(file, 'utf8').matchAll(/^(?:import\s+(?:[^'";]*?\sfrom\s+)?|export\s[^'";=]*?\sfrom\s+)['"]([^'"]+)['"]/gm)) {
    if (spec.startsWith('.')) out.push(...externals(resolve(dirname(file), spec), seen));
    else if (!spec.startsWith('node:')) out.push(`${file}: ${spec}`);
  }
  return out;
}

test('쿠키·키를 쓰는 단계는 외부 설치 파일보다 먼저 돌고, 그 전 스크립트는 설치 없이 돈다', () => {
  for (const name of ['sync-myplace', 'enrich', 'google-seed']) {
    const yml = workflow(name).split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    const at = yml.indexOf('npm ci');
    const before = at < 0 ? yml : yml.slice(0, at);
    const after = at < 0 ? '' : yml.slice(at);
    assert.doesNotMatch(after, /secrets\.(NAVER_COOKIE|KAKAO_REST_KEY|GOOGLE_PLACES_KEY)/, name);
    assert.match(before, /secrets\./, name);
    const scripts = [...before.matchAll(/node (scripts\/[\w-]+\.mjs)/g)].map((m) => m[1]);
    if (before.includes('npm run build:meta')) scripts.push('scripts/build-meta.mjs');
    assert.ok(scripts.length, name);
    for (const s of new Set(scripts)) assert.deepEqual(externals(join(SRC, s)), [], `${name} ${s}`);
  }
});

test('배포: 설치·빌드 작업에는 배포 키와 쓰기 권한이 없다', () => {
  const yml = workflow('deploy').replace(/\r\n/g, '\n');
  const head = yml.slice(0, yml.indexOf('\njobs:'));
  assert.doesNotMatch(head, /: write/);
  const jobs = yml.slice(yml.indexOf('\njobs:')).split(/\n(?= {2}[\w-]+:\n)/).slice(1);
  const install = jobs.filter((j) => /npm ci(?! --ignore-scripts)/.test(j));
  assert.equal(install.length, 1);
  assert.doesNotMatch(install[0], /secrets\.|: write/);
  for (const j of jobs.filter((x) => /: write/.test(x))) assert.match(j, /actions\/deploy-pages@/);
});

test('배포 도구는 딸린 부품까지 저장소에 정해 둔 것만 쓴다', () => {
  // 버전만 적으면 딸린 부품은 배포하는 날의 것을 받는다. 그 도구가 배포 키를 읽는다.
  const { devDependencies } = JSON.parse(read('package.json'));
  assert.match(devDependencies.wrangler, /^\d+\.\d+\.\d+$/);
  const { packages } = JSON.parse(read('package-lock.json'));
  assert.equal(packages['node_modules/wrangler'].version, devDependencies.wrangler);
  assert.deepEqual(Object.keys(packages).filter((k) => k && !packages[k].integrity), []);
  const uses = { deploy: workflow('deploy'), 'deploy-worker': read('scripts/deploy-worker.mjs') };
  for (const [name, src] of Object.entries(uses)) {
    const code = src.split('\n').filter((l) => !/^\s*(#|\/\/)/.test(l)).join('\n');
    assert.doesNotMatch(code, /wrangler@|npx (--yes|-y)|'--yes'/, name);
    assert.match(code, /npx --no wrangler|'--no', 'wrangler'/, name);
  }
});

test('배포본 자료: 첫 화면 메뉴는 하나, 전체 메뉴는 상세로 옮긴다', () => {
  const a = { name: '가' }, b = { name: '나', price: 9000 };
  const src = { 1: { score: 4, menus: [a, b] }, 2: { menus: [a] }, 3: { score: 3 }, 4: { menus: [a, a] } };
  const out = splitMenus(src, { 1: { busy: 1 }, 9: { ai: 1 } });
  assert.deepEqual(out.ratings, { 1: { score: 4, menus: [b] }, 2: { menus: [a] }, 3: { score: 3 }, 4: { menus: [a] } });
  assert.deepEqual(out.details, { 1: { busy: 1, menus: [a, b] }, 4: { menus: [a, a] }, 9: { ai: 1 } });
  assert.equal(src[1].menus.length, 2);
});

const checkCsp = (dir) => spawnSync(process.execPath, [join(SRC, 'scripts/csp-check.mjs'), dir], { encoding: 'utf8' });
test('화면 스크립트는 차단 설정에 막히지 않는다(첫 화면 말고 다른 화면도 본다)', () => {
  for (const n of ['install', 'setup']) {
    const html = read(`public/${n}.html`);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/, n);
    assert.ok(existsSync(join(SRC, `public/${n}.js`)), n);
  }
  temp((dir) => {
    cpSync(join(SRC, 'public/_headers'), join(dir, '_headers'));
    writeFileSync(join(dir, 'index.html'), '<p></p>');
    writeFileSync(join(dir, 'other.html'), '<script src="./a.js"></script>');
    assert.equal(checkCsp(dir).status, 0);
    writeFileSync(join(dir, 'other.html'), '<script>1</script>');
    assert.equal(checkCsp(dir).status, 1);
  });
});

test('도구가 남긴 파일은 저장소에 올리지 않는다', () => {
  const blocked = ['.wrangler/cache/x.json', 'worker/.wrangler/cache/x.json', '.omc/x.json', '.claude/projects/x.json', '.playwright-mcp/x.png', 'x.log'];
  for (const f of blocked) {
    const r = spawnSync('git', ['-C', ROOT, 'check-ignore', '-q', '--no-index', f]);
    assert.equal(r.status, 0, `.gitignore 가 막지 않음: ${f}`);
  }
  const tracked = execFileSync('git', ['-C', ROOT, 'ls-files'], { encoding: 'utf8', maxBuffer: 1 << 24 }).split('\n');
  assert.deepEqual(tracked.filter((f) => /(^|\/)(\.wrangler|\.omc|\.playwright[^/]*)\/|(^|\/)\.claude\/projects\/|\.log$/.test(f)), []);
});
