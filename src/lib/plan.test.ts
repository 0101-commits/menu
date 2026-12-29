import { describe, expect, it } from 'vitest';
import { dayLabel, findPlan, isOpenAt, planDate } from './plan';
import { means, place } from '../test/fixtures';
import type { RatingsMap } from '../types';

// 2026-12-23 수요일 한국 시간 12:20
const now = new Date('2026-12-23T03:20:00Z');
const week = (day: string) => ['11:00 ~ 22:00', '11:00 ~ 22:00', day, '11:00 ~ 22:00', '11:00 ~ 22:00', '11:00 ~ 22:00', '11:00 ~ 22:00'];
const talk = [{ t: '대화하기 좋아요', n: 30 }];
const naver = (score: number, keywords = talk) => ({ score, visitors: 500, blogs: 0, keywords });
const places = [
  place({ placeId: '1' }), place({ placeId: '2' }), place({ placeId: '3' }),
  place({ placeId: '4', closed: true }), place({ placeId: '5', category: '카페' }),
  place({ placeId: '6', lat: 37.6 }),
];
// hoursDay 3 = 수요일에 수집. 두 칸 뒤가 금요일이다.
const ratings: RatingsMap = {
  1: { naver: naver(4.2), hours: week('11:00 ~ 22:00'), hoursDay: 3 },
  2: { naver: naver(4.8), hours: week(''), hoursDay: 3 },
  3: { naver: naver(4.6, []), hours: week('17:00 ~ 02:00'), hoursDay: 3 },
  4: { naver: naver(4.9), hours: week('11:00 ~ 22:00'), hoursDay: 3 },
  5: { naver: naver(4.9), hours: week('11:00 ~ 22:00'), hoursDay: 3 },
  6: { naver: naver(4.9), hours: week('11:00 ~ 22:00'), hoursDay: 3 },
};
const query = { places, ratings, means, center: { lat: 37.5, lng: 127 }, radius: 1000 };
const friday = planDate(now, 2, 19 * 60);

describe('약속 장소 찾기', () => {
  it('날짜는 한국 시각으로 만든다', () => {
    expect(friday.toISOString()).toBe('2026-12-25T10:00:00.000Z');
    expect(dayLabel(now, 0)).toBe('오늘(수)');
    expect(dayLabel(now, 2)).toBe('12월 25일(금)');
    // 한국은 이미 다음 날인데 UTC 로는 전날인 시각
    expect(planDate(new Date('2026-12-22T16:00:00Z'), 0, 0).toISOString()).toBe('2026-12-22T15:00:00.000Z');
  });
  it('약속 날의 요일 칸으로 영업을 본다', () => {
    expect(isOpenAt(places[1], ratings, planDate(now, 0, 19 * 60))).toBe(true);
    expect(isOpenAt(places[1], ratings, friday)).toBe(false);
  });
  it('영업시간이 7일보다 짧아 그날 칸이 없으면 영업한다고 하지 않는다', () => {
    const short: RatingsMap = { 1: { hours: ['11:00 ~ 22:00'], hoursDay: 3 } };
    expect(isOpenAt(places[0], short, friday)).toBe(false);
  });
  it('폐업, 식사 시간의 카페, 먼 곳, 쉬는 곳을 빼고 평점순으로 준다', () => {
    expect(findPlan({ ...query, at: friday, situation: null }).places.map((p) => p.placeId)).toEqual(['3', '1']);
  });
  it('조건에 맞는 곳이 없으면 바꿀 수 있는 조건과 곳 수를 준다', () => {
    const result = findPlan({ ...query, at: friday, situation: 'group' });
    expect(result.places).toEqual([]);
    expect(result.withoutSituation).toBe(2);
    expect(result.alternatives).toEqual([{ key: 'talk', label: '대화', count: 1 }]);
  });
});
