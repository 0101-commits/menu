import type { Place, RatingsMap } from '../types';
import { summarize, type SourceMeans } from './rating';

export interface RegionCount { name: string; places: Place[] }

/** 지역 이름으로 묶어 많은 순으로. 주소에서 지역을 못 읽은 곳은 뺀다. */
export function countBy(places: Place[], field: 'sido' | 'sigungu'): RegionCount[] {
  const map = new Map<string, Place[]>();
  for (const place of places) {
    const name = place[field];
    if (!name) continue;
    const list = map.get(name);
    if (list) list.push(place); else map.set(name, [place]);
  }
  return [...map].map(([name, list]) => ({ name, places: list }))
    .sort((a, b) => b.places.length - a.places.length || a.name.localeCompare(b.name, 'ko'));
}

/** 「서울특별시」 → 「서울」, 「전라남도」 → 「전남」 */
export function shortSido(name: string): string {
  const long: Record<string, string> = { 충청북도: '충북', 충청남도: '충남', 전라북도: '전북', 전라남도: '전남', 경상북도: '경북', 경상남도: '경남' };
  return long[name] ?? name.replace(/(특별자치시|특별자치도|특별시|광역시|도)$/, '');
}

/** 평점 높은 곳 이름 두 개. 「류센소 본점 4.9, 모루과자점 4.8」 */
export function topNames(places: Place[], ratings: RatingsMap, means: SourceMeans, count = 2): string {
  return places
    .flatMap((place) => { const score = summarize(ratings[place.placeId], means).combined; return score == null ? [] : [{ name: place.name, score }]; })
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ name, score }) => `${name} ${score.toFixed(1)}`)
    .join(', ');
}
