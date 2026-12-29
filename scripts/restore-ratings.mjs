// 이미 만들어 둔 public/data/ratings.json 을 수집 원본(raw/ratings.json)으로 되살린다.
//
// raw/ 는 커밋하지 않는다(.gitignore). CI 는 매 실행이 빈 디렉터리에서 시작하므로
// 이게 없으면 주간 샤드가 1/4 만 수집하고 나머지 3/4 를 잃는다.
//
// 칸마다 언제 받은 값인지(at)는 커밋되는 상태 파일(data/ratings-state.json)에서 가져온다 — 그래야
// ratings.mjs 의 --refresh(30일)가 낡은 것만 다시 받는다. 예전에는 ratings.json 이 마지막으로 커밋된
// 날짜(git log)를 모든 칸에 찍었는데, CI 의 얕은 복제에서는 그게 HEAD 커밋 날짜라 전부 「방금 받은 값」이
// 되었다. 상태 파일에 없는 칸은 날짜를 찍지 않는다 → 다시 받는다(안전한 쪽).
//
// 보강 워크플로가 Actions 캐시로 이은 raw/ 가 있으면 공개본을 기준으로 깔고, 캐시는 공개본보다 새로 받은
// 칸에만 쓴다(규칙은 scripts/lib/ratings-state.mjs restore()).
//
// 사용: node scripts/restore-ratings.mjs

import { readJson, writeJson } from './lib/places-io.mjs';
import { restore, STATE_FILE } from './lib/ratings-state.mjs';

const IN = 'public/data/ratings.json';
const OUT = 'raw/ratings.json';

const published = readJson(IN, null);
if (!published) {
  console.log(`${IN} 이 없습니다 — 처음부터 수집합니다.`);
  process.exit(0);
}

// AI 요약·시간대별 방문은 카카오 값인데 따로 내보낸다(build-ratings.mjs). 되살릴 때 카카오 칸에 다시 합친다.
// 안 합치면 raw/ 캐시가 빈 실행마다 details.json 이 통째로 비고, 축소 게이트에 걸린다.
const details = readJson('public/data/details.json', {});
const state = readJson(STATE_FILE, {});
const cache = readJson(OUT, {});

const { store, restored, fromCache } = restore({ published, details, state, cache });
writeJson(OUT, store);

const dated = Object.keys(state).length;
console.log(
  `${IN} → ${OUT} · ${restored}건 되살림 (총 ${Object.keys(store).length}건)` +
    ` · 수집 시각 ${dated ? `${STATE_FILE} 의 ${dated}곳 기록` : '기록 없음 → 전량 재수집 대상'}` +
    (Object.keys(cache).length ? ` · 캐시 ${Object.keys(cache).length}건 중 공개본보다 새 칸 ${fromCache}개 사용` : ''),
);
