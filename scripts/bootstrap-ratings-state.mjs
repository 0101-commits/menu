// data/ratings-state.json(칸마다 마지막으로 받은 시각)의 시작값을 공개본 git 이력에서 만든다.
//
// 상태 파일은 build-ratings.mjs 가 매 실행 다시 쓴다. 이 스크립트는 그 파일이 처음 생길 때(또는 잃었을 때)
// 한 번만 쓴다. CI 는 얕은 복제라 이력을 못 보므로 이력이 있는 복제에서 손으로 돌려 커밋한다.
// 규칙(칸이 마지막으로 바뀐 커밋 날짜)은 scripts/lib/ratings-state.mjs stateFromHistory().
//
// 사용: node scripts/bootstrap-ratings-state.mjs [--force]

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readPlaces, args } from './lib/places-io.mjs';
import { serializeState, stateFromHistory, STATE_FILE } from './lib/ratings-state.mjs';

const A = args();
const FILE = 'public/data/ratings.json';

if (fs.existsSync(STATE_FILE) && !A.force) {
  console.error(`${STATE_FILE} 이 이미 있습니다. 다시 만들려면 --force`);
  process.exit(1);
}

const git = (...argv) => execFileSync('git', argv, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const log = git('log', '--reverse', '--format=%H %cI', '--', FILE).trim().split('\n').filter(Boolean);
if (!log.length) {
  console.error(`${FILE} 의 이력이 없습니다.`);
  process.exit(1);
}

const versions = log.map((line) => {
  const [sha, date] = line.split(' ');
  return { date, ratings: JSON.parse(git('show', `${sha}:${FILE}`)) };
});
// 커밋된 판만 본다. 작업 트리에서 다시 만든 공개본은 새로 받은 값이 아니므로 「지금」 날짜를 주면 안 된다.

const state = stateFromHistory(versions, readPlaces());
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(STATE_FILE, serializeState(state));
console.log(`${STATE_FILE} — ${Object.keys(state).length}곳 (이력 ${versions.length}판, ${versions[0].date.slice(0, 10)} ~ ${versions.at(-1).date.slice(0, 10)})`);
if (fs.existsSync('.git/shallow')) {
  console.log('얕은 복제입니다. 가장 오래된 판보다 앞선 변경은 그 판의 날짜로 잡힙니다(30일 넘게 지났으면 결과는 같습니다).');
}
