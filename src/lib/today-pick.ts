// 「지금 갈 곳 추천」 3곳 고르기.
//
// 지금 영업 중이고(브레이크타임 제외) 폐업 표시가 없고, 안 가 본 곳(가 본 곳은 「또 갈래요」만)인 곳을
// 종합 평점 상위 30%로 좁힌 뒤 무작위로 3곳. 식사 시간에는 카페를 빼고, 음식 종류는 겹치지 않게 한다.
// 이유 한 줄은 이 함수가 실제로 계산한 것만, 가게마다 다른 내용으로 적는다.

import type { Place, RatingsMap } from '../types';
import { groupOfPlace } from './categories';
import { formatDistance, haversine } from './geo';
import { highlightOf, type KeywordRates } from './highlights';
import { isOpenNow, seoulHour } from './hours';
import { summarize, type SourceMeans } from './rating';
import type { Visits } from './visits';

export const PICK_COUNT = 3;
const POOL_RATIO = 0.3;

export interface TodayPick {
  place: Place;
  /** 「양이 많아요 855명」 같은 한 줄. 적을 근거가 없으면 빈 문자열이다. */
  reason: string;
}

export interface TodayPickOptions {
  places: Place[];
  ratings: RatingsMap;
  means: SourceMeans;
  visits: Visits;
  rates?: KeywordRates;
  /** 거리를 재는 기준점. 알 때만 거리를 이유에 쓴다. */
  origin?: { lat: number; lng: number } | null;
  now?: Date;
  /** 0 이상 1 미만. 테스트에서 고정값을 넣는다. */
  rng?: () => number;
  count?: number;
  /** 방금 보여 준 곳. 다른 후보가 있으면 뺀다. */
  exclude?: ReadonlySet<string>;
}

/** 점심(11~14시)과 저녁(17~20시). 이때는 카페와 디저트를 추천하지 않는다. */
export function isMealTime(now: Date): boolean {
  const hour = seoulHour(now);
  return (hour >= 11 && hour < 14) || (hour >= 17 && hour < 21);
}

/** 후보 조건만 통과시킨다(점수와 무작위 전). */
export function eligiblePlaces({ places, ratings, visits, now = new Date() }: Pick<TodayPickOptions, 'places' | 'ratings' | 'visits' | 'now'>): Place[] {
  const meal = isMealTime(now);
  return places.filter((place) => {
    const rating = ratings[place.placeId];
    if (place.closed || rating?.closed) return false;
    if (meal && groupOfPlace(place).key === 'cafe') return false;
    if (!isOpenNow(rating?.hours, now, rating?.hoursDay)) return false;
    const visit = visits[place.placeId];
    return !visit || visit.verdict === 'again';
  });
}

export function pickToday(options: TodayPickOptions): TodayPick[] {
  const { ratings, means, rng = Math.random, count = PICK_COUNT, exclude } = options;
  const now = options.now ?? new Date();

  const all = eligiblePlaces({ ...options, now });
  const fresh = exclude ? all.filter((place) => !exclude.has(place.placeId)) : all;
  const ranked = (fresh.length >= Math.min(count, all.length) ? fresh : all)
    .map((place) => ({ place, score: summarize(ratings[place.placeId], means).combined ?? -1 }))
    .sort((a, b) => b.score - a.score)
    .map(({ place }) => place);

  const poolSize = Math.min(ranked.length, Math.max(count, Math.ceil(ranked.length * POOL_RATIO)));
  const pool = shuffled(ranked.slice(0, poolSize), rng);

  // 음식 종류가 다른 곳을 먼저 채운다. 상위 30% 안에서 모자라면 나머지 후보까지 보고,
  // 그래도 종류가 모자랄 때만 같은 종류를 허락한다 — 갈 곳이 있는데 덜 보여 주는 것보다 낫다.
  const picked: Place[] = [];
  const kinds = new Set<string>();
  for (const place of [...pool, ...ranked.slice(poolSize)]) {
    if (picked.length >= count) break;
    const kind = groupOfPlace(place).key;
    if (kinds.has(kind)) continue;
    kinds.add(kind);
    picked.push(place);
  }
  for (const place of pool) {
    if (picked.length >= count) break;
    if (!picked.includes(place)) picked.push(place);
  }

  return withReasons(picked, options);
}

/** 피셔-예이츠. rng 가 같으면 결과도 같다. */
function shuffled(list: Place[], rng: () => number): Place[] {
  const rest = [...list];
  const out: Place[] = [];
  while (rest.length) out.push(rest.splice(Math.min(rest.length - 1, Math.floor(rng() * rest.length)), 1)[0]);
  return out;
}

function withReasons(places: Place[], { ratings, visits, rates, origin }: TodayPickOptions): TodayPick[] {
  const distance = (place: Place) => origin ? haversine(origin.lat, origin.lng, place.lat, place.lng) : null;
  const nearest = origin && places.length > 1
    ? [...places].sort((a, b) => distance(a)! - distance(b)!)[0]
    : null;
  const used = new Set<string>();
  return places.map((place) => {
    const facts: string[] = [];
    if (visits[place.placeId]?.verdict === 'again') facts.push('「또 갈래요」로 남긴 곳');
    const keyword = rates ? highlightOf(ratings[place.placeId], rates) : null;
    if (keyword) facts.push(`${keyword.t} ${keyword.n.toLocaleString()}명`);
    if (place === nearest) facts.push(`${places.length}곳 중 가장 가까움, ${formatDistance(distance(place)!)}`);
    const menu = ratings[place.placeId]?.menus?.find((m) => m.price);
    if (menu) facts.push(`${menu.name} ${menu.price!.toLocaleString()}원`);
    // 숫자를 뺀 말이 같으면 같은 이유로 본다(「혼밥하기 좋아요」가 두 번 나오지 않게).
    const reason = facts.find((fact) => !used.has(fact.replace(/[\d,]+/g, ''))) ?? '';
    if (reason) used.add(reason.replace(/[\d,]+/g, ''));
    return { place, reason };
  });
}
