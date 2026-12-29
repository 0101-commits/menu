import { describe, expect, it } from 'vitest';
import { highlightOf, keywordRates } from './highlights';
import type { RatingsMap } from '../types';

const r = (visitors: number, keywords: { t: string; n: number }[]) => ({ naver: { score: 4.5, visitors, blogs: 0, keywords } });
const ratings: RatingsMap = {
  a: r(1000, [{ t: '맛있어요', n: 500 }, { t: '혼밥', n: 300 }]),
  b: r(1000, [{ t: '맛있어요', n: 500 }, { t: '혼밥', n: 100 }]),
  small: r(50, [{ t: '혼밥', n: 50 }]),
};
const rates = keywordRates(ratings);

describe('특히 많이 꼽은 점', () => {
  it('수가 많은 키워드가 아니라 평균보다 많이 꼽은 키워드를 고른다', () => {
    expect(highlightOf(ratings.a, rates)).toEqual({ t: '혼밥', n: 300 });
  });
  it('평균보다 1.2배 이상 꼽은 것이 없으면 null', () => {
    expect(highlightOf(ratings.b, rates)).toBeNull();
  });
  it('방문자 리뷰가 100개보다 적으면 평균에도 결과에도 넣지 않는다', () => {
    expect(rates.get('혼밥')).toBeCloseTo(0.2);
    expect(highlightOf(ratings.small, rates)).toBeNull();
    expect(highlightOf(undefined, rates)).toBeNull();
  });
});
