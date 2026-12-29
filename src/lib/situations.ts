// 상황 칩(혼밥·대화·모임…)의 판정.
//
// 키워드는 네이버 방문자 리뷰의 "상위 6개" 키워드에서 온다. 칩에 안 걸린 가게가 그 상황에
// 맞지 않는다는 뜻은 아니다 — 화면 문구도 "방문자 리뷰 상위 키워드 기준" 으로만 말한다.
// 문자열은 ratings.json 의 실제 값과 글자 그대로 같아야 한다(예: "단체모임 하기 좋아요").

import type { Place, RatingsMap } from '../types';
import { closesLate, todayIndex } from './hours';

export type SituationKey = 'solo' | 'talk' | 'group' | 'special' | 'value' | 'late' | 'recent';

export interface Situation {
  key: SituationKey;
  label: string;
  /** 네이버 키워드 리뷰 문항. 없으면 다른 데이터로 계산하는 칩이다. */
  keyword?: string;
}

export const SITUATIONS: readonly Situation[] = [
  { key: 'solo', label: '혼밥', keyword: '혼밥하기 좋아요' },
  { key: 'talk', label: '대화', keyword: '대화하기 좋아요' },
  { key: 'group', label: '모임', keyword: '단체모임 하기 좋아요' },
  { key: 'special', label: '특별한 날', keyword: '특별한 날 가기 좋아요' },
  { key: 'value', label: '가성비', keyword: '가성비가 좋아요' },
  { key: 'late', label: '늦게까지' },
  { key: 'recent', label: '새로 저장' },
];

const RECENT_DAYS = 30;

/** URL 에서 읽은 값을 걸러 유효한 키만 남긴다. */
export function parseSituations(values: readonly string[] | undefined): SituationKey[] {
  return SITUATIONS.filter((s) => values?.includes(s.key)).map((s) => s.key);
}

export interface SituationContext {
  ratings: RatingsMap;
  now?: Date;
}

/** 오늘 칸(오늘 요일을 모르면 어느 날이든)이 22시 이후까지 영업하는가. */
export function isLateNight(hours: string[] | undefined, hoursDay: number | undefined, now: Date): boolean {
  if (!hours?.length) return false;
  if (hoursDay == null) return hours.some(closesLate);
  const idx = todayIndex(hoursDay, now);
  return idx < hours.length ? closesLate(hours[idx]) : hours.some(closesLate);
}

export function isRecentlySaved(savedAt: string | undefined, now: Date): boolean {
  const time = savedAt ? Date.parse(savedAt) : NaN;
  if (!Number.isFinite(time)) return false;
  const age = now.getTime() - time;
  return age >= 0 && age <= RECENT_DAYS * 86_400_000;
}

export function hasSituation(key: SituationKey, place: Place, { ratings, now = new Date() }: SituationContext): boolean {
  const rating = ratings[place.placeId];
  if (key === 'late') return isLateNight(rating?.hours, rating?.hoursDay, now);
  if (key === 'recent') return isRecentlySaved(place.savedAt, now);
  const keyword = SITUATIONS.find((s) => s.key === key)?.keyword;
  return Boolean(keyword && rating?.naver?.keywords?.some((k) => k.t === keyword));
}

/** 고른 상황을 모두 만족하는 곳만(AND). 고른 게 없으면 그대로. */
export function filterBySituations(
  list: Place[], selected: readonly SituationKey[], context: SituationContext,
): Place[] {
  if (!selected.length) return list;
  const now = context.now ?? new Date();
  return list.filter((place) => selected.every((key) => hasSituation(key, place, { ...context, now })));
}

/**
 * 칩마다 "이 칩을 켜면 몇 곳인가". base 는 상황을 뺀 나머지 필터를 모두 통과한 목록이다.
 * 이미 켠 칩은 지금 결과 수와 같다.
 */
export function situationCounts(
  base: Place[], selected: readonly SituationKey[], context: SituationContext,
): Record<SituationKey, number> {
  const now = context.now ?? new Date();
  const ctx = { ...context, now };
  const kept = filterBySituations(base, selected, ctx);
  const counts = {} as Record<SituationKey, number>;
  for (const { key } of SITUATIONS) {
    counts[key] = selected.includes(key)
      ? kept.length
      : kept.reduce((n, place) => n + (hasSituation(key, place, ctx) ? 1 : 0), 0);
  }
  return counts;
}

/** 저장 시각이 하나라도 있는 데이터인가. 없으면 「새로 저장」 칩을 숨긴다. */
export function hasSavedAt(places: readonly Place[]): boolean {
  return places.some((place) => Boolean(place.savedAt));
}

/** 그 가게가 가진 상황 키워드 중 첫 번째. preferred(사용자가 켠 상황)를 먼저 본다. */
export function situationKeywordOf(
  place: Place, ratings: RatingsMap, preferred: readonly SituationKey[] = [],
): string | null {
  const keywords = ratings[place.placeId]?.naver?.keywords;
  if (!keywords?.length) return null;
  const withKeyword = SITUATIONS.filter((s) => s.keyword);
  const ordered = [
    ...withKeyword.filter((s) => preferred.includes(s.key)),
    ...withKeyword.filter((s) => !preferred.includes(s.key)),
  ];
  for (const s of ordered) if (keywords.some((k) => k.t === s.keyword)) return s.keyword!;
  return null;
}
