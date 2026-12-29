import { describe, expect, it } from 'vitest';
import { countBy, shortSido, topNames } from './regions';
import { means, place, ratings } from '../test/fixtures';

describe('여행지별 묶음', () => {
  it('많은 순으로 묶고 지역을 못 읽은 곳은 뺀다', () => {
    const list = [place({ placeId: '1', sido: '부산광역시' }), place({ placeId: '2' }), place({ placeId: '3' }), place({ placeId: '4', sido: '' })];
    expect(countBy(list, 'sido').map((r) => [r.name, r.places.length])).toEqual([['서울특별시', 2], ['부산광역시', 1]]);
  });
  it('시도 이름을 줄인다', () => {
    expect(['서울특별시', '부산광역시', '경기도', '전라남도', '강원특별자치도', '제주특별자치도', '세종특별자치시', '전북특별자치도'].map(shortSido))
      .toEqual(['서울', '부산', '경기', '전남', '강원', '제주', '세종', '전북']);
  });
  it('평점이 있는 곳만 높은 순으로 이름을 적는다', () => {
    const text = topNames([place({ placeId: '2', name: '나' }), place({ placeId: '1', name: '가' }), place({ placeId: '99', name: '다' })], ratings, means);
    expect(text).toMatch(/^가 4\.\d, 나 3\.\d$/);
  });
});
