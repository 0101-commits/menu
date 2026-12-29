// 「특히 많이 꼽은 점」.
//
// 키워드 수만 보면 어느 가게나 「음식이 맛있어요」가 1위다. 그래서 그 가게에서 꼽은 비율을
// 같은 키워드가 있는 가게들의 평균 비율과 견주어, 평균보다 1.2배 이상 많이 꼽은 것만 고른다.
// 방문자 리뷰가 100개보다 적으면 몇 명만으로도 비율이 뛰므로 뺀다.

import type { Ratings, RatingsMap } from '../types';

export const MIN_VISITORS = 100;
export const MIN_LIFT = 1.2;

export type KeywordRates = ReadonlyMap<string, number>;

export function keywordRates(ratings: RatingsMap): KeywordRates {
  const acc = new Map<string, { sum: number; n: number }>();
  for (const rating of Object.values(ratings)) {
    const naver = rating.naver;
    if (!naver || naver.visitors < MIN_VISITORS) continue;
    for (const keyword of naver.keywords ?? []) {
      const cur = acc.get(keyword.t) ?? { sum: 0, n: 0 };
      cur.sum += keyword.n / naver.visitors;
      cur.n += 1;
      acc.set(keyword.t, cur);
    }
  }
  return new Map([...acc].map(([text, { sum, n }]) => [text, sum / n]));
}

export function highlightOf(rating: Ratings | undefined, rates: KeywordRates): { t: string; n: number } | null {
  const naver = rating?.naver;
  if (!naver || naver.visitors < MIN_VISITORS) return null;
  let best: { t: string; n: number } | null = null;
  let bestLift = MIN_LIFT;
  for (const keyword of naver.keywords ?? []) {
    const average = rates.get(keyword.t);
    if (!average) continue;
    const lift = keyword.n / naver.visitors / average;
    if (lift >= bestLift) { best = keyword; bestLift = lift; }
  }
  return best;
}
