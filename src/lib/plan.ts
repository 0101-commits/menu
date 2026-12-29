// 「약속 장소 찾기」. 정한 곳 근처에서 정한 시각에 영업하는 가게를 고른다.

import type { Place, RatingsMap } from '../types';
import { groupOfPlace } from './categories';
import { distanceM } from './geo';
import { openStatus } from './hours';
import { summarize, type SourceMeans } from './rating';
import { SITUATIONS, hasSituation, type SituationKey } from './situations';
import { isMealTime } from './today-pick';

export interface PlanQuery {
  places: Place[];
  ratings: RatingsMap;
  means: SourceMeans;
  center: { lat: number; lng: number };
  radius: number;
  at: Date;
  situation: SituationKey | null;
}

/** 자리 조건으로 고를 수 있는 것(방문자 리뷰 키워드가 있는 상황만) */
export const PLAN_SITUATIONS = SITUATIONS.filter((s) => s.keyword);

export const isOpenAt = (place: Place, ratings: RatingsMap, at: Date): boolean => {
  const rating = ratings[place.placeId];
  const state = openStatus(rating?.hours, at, rating?.hoursDay).state;
  return state === 'open' || state === 'closing-soon';
};

/** 그 시각에 근처에서 영업하는 곳. 자리 조건은 아직 안 본다. */
function openNearby({ places, ratings, center, radius, at }: PlanQuery): Place[] {
  const meal = isMealTime(at);
  return places.filter((place) =>
    !place.closed
    && distanceM(center.lat, center.lng, place.lat, place.lng) <= radius
    && !(meal && groupOfPlace(place).key === 'cafe')
    && isOpenAt(place, ratings, at));
}

export interface PlanResult {
  places: Place[];
  /** 자리 조건을 뺐을 때의 곳 수 */
  withoutSituation: number;
  /** 다른 자리 조건으로 바꾸면 몇 곳인지. 0곳인 것은 뺀다. */
  alternatives: { key: SituationKey; label: string; count: number }[];
}

export function findPlan(query: PlanQuery): PlanResult {
  const { ratings, means, situation, at } = query;
  const base = openNearby(query);
  const matches = (key: SituationKey) => base.filter((place) => hasSituation(key, place, { ratings, now: at }));
  const places = (situation ? matches(situation) : base)
    .map((place) => ({ place, score: summarize(ratings[place.placeId], means).combined ?? -1 }))
    .sort((a, b) => b.score - a.score)
    .map(({ place }) => place);
  return {
    places,
    withoutSituation: base.length,
    alternatives: PLAN_SITUATIONS
      .filter((s) => s.key !== situation)
      .map((s) => ({ key: s.key, label: s.label, count: matches(s.key).length }))
      .filter((s) => s.count > 0),
  };
}

const DAY_MS = 86_400_000;
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

/** 한국 시각 기준으로 오늘부터 days 일 뒤의 minutes 분. */
export function planDate(now: Date, days: number, minutes: number): Date {
  const kst = new Date(now.getTime() + 9 * 3_600_000);
  const midnight = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - 9 * 3_600_000;
  return new Date(midnight + days * DAY_MS + minutes * 60_000);
}

/** 「오늘(수)」, 「12월 25일(금)」 */
export function dayLabel(now: Date, days: number): string {
  const kst = new Date(planDate(now, days, 0).getTime() + 9 * 3_600_000);
  const weekday = WEEKDAY[kst.getUTCDay()];
  if (days === 0) return `오늘(${weekday})`;
  if (days === 1) return `내일(${weekday})`;
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일(${weekday})`;
}

export const timeLabel = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
