import { describe, expect, it } from 'vitest';
import { SITUATIONS, filterBySituations, hasSavedAt, hasSituation, isLateNight, parseSituations, situationCounts, situationKeywordOf } from './situations';
import { place } from '../test/fixtures';
import type { RatingsMap } from '../types';

// 2026-12-11 은 금요일(5). 한국 시간 낮 12시.
const now = new Date('2026-12-11T03:00:00Z');
const kw = (...t: string[]) => ({ naver: { score: 4, visitors: 10, blogs: 0, keywords: t.map((x) => ({ t: x, n: 5 })) } });

const places = [
  place({ placeId: '1' }),
  place({ placeId: '2' }),
  place({ placeId: '3', savedAt: '2026-12-01T00:00:00.000Z' }),
  place({ placeId: '4', savedAt: '2026-10-01T00:00:00.000Z' }),
];
const ratings: RatingsMap = {
  '1': kw('혼밥하기 좋아요', '가성비가 좋아요'),
  '2': { ...kw('대화하기 좋아요', '특별한 메뉴가 있어요'), hours: ['11:00 ~ 23:00'], hoursDay: 5 },
  '3': { ...kw('혼밥하기 좋아요'), hours: ['11:00 ~ 21:00'], hoursDay: 5 },
};
const ctx = { ratings, now };

describe('situations', () => {
  it('키워드는 글자 그대로 맞는다 — 「특별한 메뉴」는 「특별한 날」이 아니다', () => {
    expect(SITUATIONS.filter((s) => s.keyword).map((s) => s.keyword)).toEqual([
      '혼밥하기 좋아요', '대화하기 좋아요', '단체모임 하기 좋아요', '특별한 날 가기 좋아요', '가성비가 좋아요',
    ]);
    expect(hasSituation('special', places[1], ctx)).toBe(false);
    expect(hasSituation('solo', places[0], ctx)).toBe(true);
  });

  it('늦게까지: 22시 이후·자정 넘김·24시 영업, 오늘 칸 기준', () => {
    expect(isLateNight(['11:00 ~ 22:00'], 5, now)).toBe(true);
    expect(isLateNight(['11:00 ~ 21:59'], 5, now)).toBe(false);
    expect(isLateNight(['18:00 ~ 02:00'], 5, now)).toBe(true);
    expect(isLateNight(['11:00 ~ 24:00'], 5, now)).toBe(true);
    expect(isLateNight([''], 5, now)).toBe(false);
    // 오늘(금)은 hoursDay=4 기준 1번 칸
    expect(isLateNight(['11:00 ~ 23:00', '11:00 ~ 20:00'], 4, now)).toBe(false);
    // 요일을 모르면 어느 날이든
    expect(isLateNight(['11:00 ~ 20:00', '11:00 ~ 23:00'], undefined, now)).toBe(true);
    expect(isLateNight(undefined, 5, now)).toBe(false);
  });

  it('새로 저장: 30일 이내만', () => {
    expect(hasSituation('recent', places[2], ctx)).toBe(true);
    expect(hasSituation('recent', places[3], ctx)).toBe(false);
    expect(hasSituation('recent', places[0], ctx)).toBe(false);
    expect(hasSavedAt(places)).toBe(true);
    expect(hasSavedAt([places[0]])).toBe(false);
  });

  it('여러 칩은 AND 로 걸리고, 고르지 않으면 그대로다', () => {
    expect(filterBySituations(places, [], ctx)).toBe(places);
    expect(filterBySituations(places, ['solo'], ctx).map((p) => p.placeId)).toEqual(['1', '3']);
    expect(filterBySituations(places, ['solo', 'recent'], ctx).map((p) => p.placeId)).toEqual(['3']);
    expect(filterBySituations(places, ['solo', 'late'], ctx)).toEqual([]);
  });

  it('칩 건수는 다른 칩을 그대로 둔 채 이 칩을 켰을 때의 수다', () => {
    const none = situationCounts(places, [], ctx);
    expect(none).toMatchObject({ solo: 2, talk: 1, value: 1, late: 1, recent: 1, special: 0 });
    const withSolo = situationCounts(places, ['solo'], ctx);
    expect(withSolo.solo).toBe(2);
    expect(withSolo.value).toBe(1);
    expect(withSolo.talk).toBe(0);
    expect(withSolo.recent).toBe(1);
  });

  it('URL 값에서 유효한 키만 남기고 정해진 순서로 돌려준다', () => {
    expect(parseSituations(['late', 'nope', 'solo'])).toEqual(['solo', 'late']);
    expect(parseSituations(undefined)).toEqual([]);
  });

  it('이유 줄용 키워드는 사용자가 켠 상황을 먼저 본다', () => {
    const both = { '1': kw('혼밥하기 좋아요', '가성비가 좋아요') };
    expect(situationKeywordOf(places[0], both)).toBe('혼밥하기 좋아요');
    expect(situationKeywordOf(places[0], both, ['value'])).toBe('가성비가 좋아요');
    expect(situationKeywordOf(places[3], both)).toBeNull();
  });
});
