// public/data의 최신성·커버리지 요약을 만든다.
// 원시 키나 응답은 넣지 않고 사용자가 데이터 상태를 판단하는 최소 집계만 공개한다.

import { readFile, writeFile } from 'node:fs/promises';

const places = JSON.parse(await readFile('public/data/places.json', 'utf8'));
const ratings = JSON.parse(await readFile('public/data/ratings.json', 'utf8'));
const values = Object.values(ratings);

// 즐겨찾기 수집 시각: 이번 실행에서 받았으면 raw 기록, 아니면(보강만 돌릴 때) 이전 meta 값을 그대로 이어받는다.
const validIso = (value) => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null);
const readOr = async (file) => readFile(file, 'utf8').catch(() => null);
const fetchedNow = validIso((await readOr('raw/myplace-fetched-at.txt'))?.trim());
const previous = JSON.parse((await readOr('public/data/meta.json')) ?? 'null');
const fetchedBefore = validIso(previous?.myplaceFetchedAt);
const myplaceFetchedAt = [fetchedNow, fetchedBefore].filter(Boolean).sort().at(-1) ?? null;
// 평점 갱신 시각도 같은 방식이다. ratings.mjs 가 실제로 받았을 때만 raw 기록을 남긴다.
// 이전 meta 에 ratingsAt 이 없으면(12-11 전) 그때는 생성 시각이 곧 평점 시각이었다.
// 보강은 raw/ 를 캐시에서 되살리므로 지난 실행의 기록이 남아 있을 수 있다 — 그래서 더 늦은 쪽을 쓴다.
const ratingsNow = validIso((await readOr('raw/ratings-collected-at.txt'))?.trim());
const ratingsBefore = validIso(previous?.ratingsAt ?? previous?.generatedAt);
const ratingsAt = [ratingsNow, ratingsBefore].filter(Boolean).sort().at(-1) ?? null;
const generatedAt = new Date().toISOString();

const meta = {
  version: 1,
  generatedAt,
  ...(myplaceFetchedAt ? { myplaceFetchedAt } : {}),
  ...(ratingsAt ? { ratingsAt } : {}),
  places: {
    total: places.length,
    withKakaoId: places.filter((place) => Boolean(place.kakaoId)).length,
    withGoogleId: places.filter((place) => Boolean(place.googlePlaceId)).length,
    // 네이버가 폐업·정보 변경으로 표시한 곳. 0이면 필드를 싣지 않는다.
    ...(places.some((place) => place.closed) ? { closed: places.filter((place) => place.closed).length } : {}),
    ...(places.some((place) => place.infoChanged) ? { infoChanged: places.filter((place) => place.infoChanged).length } : {}),
  },
  ratings: {
    total: values.length,
    withNaver: values.filter((rating) => Boolean(rating.naver)).length,
    withKakao: values.filter((rating) => Boolean(rating.kakao)).length,
    // 구글 값은 약관상 공개 ratings.json에 넣지 않는다. 0은 의도된 값이다.
    withGoogle: values.filter((rating) => Boolean(rating.google)).length,
    withHours: values.filter((rating) => Boolean(rating.hours?.length)).length,
    withMenus: values.filter((rating) => Boolean(rating.menus?.length)).length,
  },
};

if (meta.places.total <= 0) throw new Error('meta gate: places가 비었습니다.');
if (meta.ratings.total > meta.places.total) throw new Error('meta gate: ratings가 places보다 많습니다.');

await writeFile('public/data/meta.json', `${JSON.stringify(meta, null, 2)}\n`);
console.log(`meta: 장소 ${meta.places.total} · 평점 ${meta.ratings.total}`);
