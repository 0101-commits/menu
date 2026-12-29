// 평점 Worker(worker/)를 배포한다. 평소에는 main 에 병합하면 Cloudflare 가 시험(npm run ci:build)을 돌리고, 통과하면
// 이 스크립트(npm run ci:deploy)로 올린다. 손으로 부르는 것은 자동 배포가 멈췄을 때만. `wrangler deploy` 를 바로 부르지 않는다.
//
// 왜: /health 가 「지금 떠 있는 게 어느 코드인가」에 답하려면 배포본에 표식이 있어야 한다.
// 예전에는 worker/index.js 에 BUILT_AT = '2026-09-21' 을 손으로 박았는데, 그 뒤 네 번의 배포에서
// 아무도 안 바꿔 /health 로 배포본을 가릴 수 없었다. 여기서 git 커밋과 배포 날짜를 --var 로 넣는다
// (--var 는 wrangler.toml 의 [vars] 를 같은 이름만 덮고 나머지는 그대로 둔다).
//
// 사용:
//   npm run worker:deploy                 배포(main 과 똑같은 폴더에서만. 옛 사본이 운영을 덮지 않게)
//   npm run worker:deploy -- --dry-run    올리지 않고 묶기만(로그인 불필요)
//
// 배포 확인: curl -H "Origin: https://matpin.pages.dev" https://<배포주소>/health
//   → commit 이 `git rev-parse --short HEAD` 와 같아야 한다. 다르거나 비어 있으면 옛 배포본이다.

import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

/** 배포본 표식. 워커가 읽는 두 파일(worker/, shared/)에 커밋 안 한 변경이 있으면 -dirty 를 붙인다. */
export function deployVars({ sha, dirty, now = new Date() }) {
  // 값에 ':' 를 넣지 않는다 — --var 는 KEY:VALUE 꼴이라 시각(10:00)이 섞이면 읽기가 모호하다.
  const day = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10); // 한국 날짜
  return [`DEPLOY_SHA:${sha}${dirty ? '-dirty' : ''}`, `DEPLOY_AT:${day}`];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const ci = process.env.WORKERS_CI_COMMIT_SHA; // Cloudflare 자동 배포가 넣어 준다
  const sha = ci ? ci.slice(0, 7) : git('rev-parse', '--short', 'HEAD');
  const dirty = Boolean(git('status', '--porcelain', '--', 'worker', 'shared'));
  if (dirty) console.warn('worker/ 또는 shared/ 에 커밋하지 않은 변경이 있습니다. 표식에 -dirty 가 붙습니다.');

  if (!ci && !process.argv.includes('--dry-run')) {
    git('fetch', '-q', 'origin', 'main');
    if (dirty || git('rev-parse', 'HEAD') !== git('rev-parse', 'FETCH_HEAD')) {
      console.error('이 폴더가 main 과 다릅니다. main 에 병합하면 자동으로 배포됩니다.');
      process.exit(1);
    }
  }

  const vars = deployVars({ sha, dirty }).flatMap((v) => ['--var', v]);
  // 저장소에 정해 둔 도구(package-lock.json)만 쓴다. 없으면 그날의 것을 받지 않고 멈춘다(npm ci 를 먼저 한다).
  const args = ['--no', 'wrangler', 'deploy', ...vars, ...process.argv.slice(2)];
  console.log(`npx ${args.join(' ')}  (cwd: worker)`);
  const r = spawnSync('npx', args, { cwd: 'worker', stdio: 'inherit', shell: process.platform === 'win32' });
  process.exit(r.status ?? 1);
}
