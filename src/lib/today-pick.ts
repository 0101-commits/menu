// 「오늘 뭐 먹지」 3곳 고르기.
//
// 현재 목록(필터를 통과한 곳)에서, 지금 영업 중이고(브레이크 제외) 폐업 표시가 없고,
// 안 가 본 곳(가 본 곳은 「또 갈래」만)인 곳을 통합 점수 상위 30%로 좁힌 뒤 무작위로 3곳.
// 이유 한 줄은 이 함수가 실제로 계산한 조건만 적는다.

import type { Place, RatingsMap } from '../types';
import { formatDistance, haversine } from './geo';
import { isOpenNow } from './hours';
import { summarize, type SourceMeans } from './rating';
import { situationKeywordOf, type SituationKey } from './situations';
import type { Visits } from './visits';

export const PICK_COUNT = 3;
const POOL_RATIO = 0.3;

export interface TodayPick {
  place: Place;
  /** 「영업 중, 안 가 본 곳, 1.2km」 같은 한 줄 */
  reason: string;
}

export interface TodayPickOptions {
  places: Place[];
  ratings: RatingsMap;
  means: SourceMeans;
  visits: Visits;
  /** 사용자의 현재 위치. 알 때만 거리를 이유에 쓴다. */
  userLocation?: { lat: number; lng: number } | null;
  /** 사용자가 켠 상황 칩. 이유 줄의 키워드를 고를 때 먼저 본다. */
  situations?: readonly SituationKey[];
  now?: Date;
  /** 0 이상 1 미만. 테스트에서 고정값을 넣는다. */
  rng?: () => number;
  count?: number;
}

/** 후보 조건만 통과시킨다(점수·무작위 전). */
export function eligiblePlaces({ places, ratings, visits, now = new Date() }: Pick<TodayPickOptions, 'places' | 'ratings' | 'visits' | 'now'>): Place[] {
  return places.filter((place) => {
    if (place.closed || ratings[place.placeId]?.closed) return false;
    const rating = ratings[place.placeId];
    if (!isOpenNow(rating?.hours, now, rating?.hoursDay)) return false;
    const visit = visits[place.placeId];
    return !visit || visit.verdict === 'again';
  });
}

export function pickToday(options: TodayPickOptions): TodayPick[] {
  const { ratings, means, visits, userLocation = null, situations = [], rng = Math.random, count = PICK_COUNT } = options;
  const now = options.now ?? new Date();

  const ranked = eligiblePlaces({ ...options, now })
    .map((place) => ({ place, score: summarize(ratings[place.placeId], means).combined ?? -1 }))
    .sort((a, b) => b.score - a.score)
    .map(({ place }) => place);

  const poolSize = Math.min(ranked.length, Math.max(count, Math.ceil(ranked.length * POOL_RATIO)));
  const pool = ranked.slice(0, poolSize);

  // 부분 피셔-예이츠. rng 가 같으면 결과도 같다.
  const picked: Place[] = [];
  while (picked.length < count && pool.length) {
    picked.push(pool.splice(Math.min(pool.length - 1, Math.floor(rng() * pool.length)), 1)[0]);
  }

  return picked.map((place) => {
    const parts = ['영업 중'];
    parts.push(visits[place.placeId] ? '또 갈래' : '안 가본 곳');
    if (userLocation) parts.push(formatDistance(haversine(userLocation.lat, userLocation.lng, place.lat, place.lng)));
    const keyword = situationKeywordOf(place, ratings, situations);
    if (keyword) parts.push(keyword);
    return { place, reason: parts.join(', ') };
  });
}
