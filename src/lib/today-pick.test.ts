import { describe, expect, it } from 'vitest';
import { eligiblePlaces, pickToday } from './today-pick';
import { means, place } from '../test/fixtures';
import type { Place, RatingsMap } from '../types';
import type { Visits } from './visits';

// 2026-12-11 금요일 한국 시간 낮 12시.
const now = new Date('2026-12-11T03:00:00Z');
const OPEN = { hours: ['10:00 ~ 22:00'], hoursDay: 5 };
const CLOSED_NOW = { hours: ['17:00 ~ 22:00'], hoursDay: 5 };
const BREAK = { hours: ['10:00 ~ 22:00 (브레이크 11:00 ~ 15:00)'], hoursDay: 5 };

const mk = (id: string, _score: number, extra: Partial<Place> = {}) => place({ placeId: id, id: Number(id), lat: 37.5 + Number(id) / 1000, ...extra });
const list: Place[] = [
  mk('1', 4.9), mk('2', 4.8), mk('3', 4.7), mk('4', 4.6), mk('5', 4.5),
  mk('6', 4.4, { closed: true }), mk('7', 4.95), mk('8', 4.3), mk('9', 4.2), mk('10', 4.1),
];
const scoreOf: Record<string, number> = { 1: 4.9, 2: 4.8, 3: 4.7, 4: 4.6, 5: 4.5, 6: 4.4, 7: 4.95, 8: 4.3, 9: 4.2, 10: 4.1 };
const ratings: RatingsMap = Object.fromEntries(list.map((p) => [p.placeId, {
  naver: { score: scoreOf[p.placeId], visitors: 500, blogs: 0, keywords: p.placeId === '1' ? [{ t: '혼밥하기 좋아요', n: 120 }] : [] },
  ...OPEN,
}]));
// 7: 방문했고 평가는 별로 / 8: 지금 닫음 / 9: 브레이크 / 2: 방문 + 또 갈래
ratings['8'] = { ...ratings['8'], ...CLOSED_NOW };
ratings['9'] = { ...ratings['9'], ...BREAK };
const visits: Visits = {
  '7': { at: '2026-11-01T00:00:00.000Z', verdict: 'meh' },
  '2': { at: '2026-11-01T00:00:00.000Z', verdict: 'again' },
  '10': { at: '2026-11-01T00:00:00.000Z' },
};

// 평균 10% 를 꼽는 키워드. 1번 가게는 24% 라 두 배 넘게 꼽혔다.
const rates = new Map([['혼밥하기 좋아요', 0.1]]);

// 결정적 난수.
const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const run = (seed: number, extra = {}) => pickToday({ places: list, ratings, means, visits, now, rng: seeded(seed), ...extra });

describe('pickToday', () => {
  it('후보: 영업 중이고 폐업 아니며, 가 본 곳은 또 갈래요만', () => {
    expect(eligiblePlaces({ places: list, ratings, visits, now }).map((p) => p.placeId).sort())
      .toEqual(['1', '2', '3', '4', '5']);
  });

  it('어떤 시드에서도 뽑힌 곳은 모두 영업 중이고 폐업·가 본 곳(또 갈래 제외)이 아니다', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const picks = run(seed);
      expect(picks).toHaveLength(3);
      for (const { place: p } of picks) {
        expect(['6', '7', '8', '9', '10']).not.toContain(p.placeId);
        expect(p.closed).toBeUndefined();
      }
      expect(new Set(picks.map((x) => x.place.placeId)).size).toBe(3);
    }
  });

  it('같은 시드면 같은 결과, 시드가 다르면 달라질 수 있다', () => {
    expect(run(7).map((p) => p.place.placeId)).toEqual(run(7).map((p) => p.place.placeId));
    const variants = new Set(Array.from({ length: 30 }, (_, i) => run(i + 1).map((p) => p.place.placeId).join()));
    expect(variants.size).toBeGreaterThan(1);
  });

  it('후보가 3곳 이하이면 전부, 없으면 빈 배열', () => {
    expect(pickToday({ places: list.slice(0, 2), ratings, means, visits, now })).toHaveLength(2); // 1번(안 가 본 곳)과 2번(또 갈래)
    expect(pickToday({ places: [list[5], list[7]], ratings, means, visits, now })).toEqual([]);
  });

  it('점수 상위 30% 풀에서만 뽑는다 — 후보가 많으면 낮은 점수는 안 나온다', () => {
    const many: Place[] = Array.from({ length: 20 }, (_, i) => mk(String(100 + i), 0));
    const r: RatingsMap = Object.fromEntries(many.map((p, i) => [p.placeId, { naver: { score: 5 - i * 0.1, visitors: 500, blogs: 0 }, ...OPEN }]));
    for (let seed = 1; seed <= 30; seed++) {
      const ids = pickToday({ places: many, ratings: r, means, visits: {}, now, rng: seeded(seed) }).map((p) => p.place.placeId);
      // 상위 30% = 6곳 (100~105)
      for (const id of ids) expect(Number(id) - 100).toBeLessThan(6);
    }
  });

  it('이유 줄은 실제로 계산한 조건만 적는다', () => {
    const only1 = pickToday({ places: [list[0]], ratings, means, visits, rates, now });
    expect(only1[0].reason).toBe('혼밥하기 좋아요 120명');
    const again = pickToday({ places: [list[1]], ratings, means, visits, now });
    expect(again[0].reason).toBe('「또 갈래요」로 남긴 곳');
    const none = pickToday({ places: [list[2]], ratings, means, visits, now });
    expect(none[0].reason).toBe('');
    const near = pickToday({ places: [list[2], list[4]], ratings, means, visits, now, origin: { lat: 37.5, lng: 127 } });
    expect(near.map((p) => p.reason).sort()).toEqual(['', expect.stringMatching(/^2곳 중 가장 가까움, \d+m$/)]);
  });

  it('같은 이유를 두 가게에 쓰지 않는다', () => {
    const both: RatingsMap = {
      1: { ...ratings['1'] },
      3: { ...ratings['1'], menus: [{ name: '국밥', price: 9000 }] },
    };
    const picks = pickToday({ places: [list[0], list[2]], ratings: both, means, visits, rates, now, rng: () => 0 });
    expect(picks.map((p) => p.reason)).toEqual(['혼밥하기 좋아요 120명', '국밥 9,000원']);
  });

  it('음식 종류가 겹치지 않게 고르고, 식사 시간에는 카페를 뺀다', () => {
    const kinds = ['한식', '한식', '한식', '한식', '카페', '양식', '구이'];
    const mixed = kinds.map((category, i) => mk(String(200 + i), 0, { category }));
    const r: RatingsMap = Object.fromEntries(mixed.map((p, i) => [p.placeId, { naver: { score: 4.9 - i * 0.1, visitors: 500, blogs: 0 }, ...OPEN }]));
    for (let seed = 1; seed <= 20; seed++) {
      const got = pickToday({ places: mixed, ratings: r, means, visits: {}, now, rng: seeded(seed) }).map((p) => p.place.category).sort();
      expect(got).toEqual(['구이', '양식', '한식']);
    }
    const afternoon = new Date('2026-12-11T06:00:00Z'); // 15시
    expect(eligiblePlaces({ places: mixed, ratings: r, visits: {}, now: afternoon })).toHaveLength(7);
  });

  it('방금 보여 준 곳은 다른 후보가 충분하면 뺀다', () => {
    const first = run(3).map((p) => p.place.placeId);
    const many = Array.from({ length: 12 }, (_, i) => mk(String(300 + i), 0));
    const r: RatingsMap = Object.fromEntries(many.map((p) => [p.placeId, { ...OPEN }]));
    const a = pickToday({ places: many, ratings: r, means, visits: {}, now, rng: seeded(1) }).map((p) => p.place.placeId);
    const b = pickToday({ places: many, ratings: r, means, visits: {}, now, rng: seeded(1), exclude: new Set(a) }).map((p) => p.place.placeId);
    expect(b.some((id) => a.includes(id))).toBe(false);
    expect(run(3, { exclude: new Set(first) })).toHaveLength(3);
  });
});
