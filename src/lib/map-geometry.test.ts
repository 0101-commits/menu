import { describe, expect, it } from 'vitest';
import { markerTier, nearbyRadiusForLevel, visibleCenterShift } from './map-geometry';

describe('map geometry', () => {
  it.each([[2, 30], [3, 60], [4, 120], [5, 250], [6, 500], [7, 800]])(
    '지도 레벨 %i의 주변 반경은 %im', (level, radius) => {
      expect(nearbyRadiusForLevel(level)).toBe(radius);
    },
  );

  it('고른 가게를 위쪽 검색창과 아래쪽 시트 사이 한가운데에 놓는다', () => {
    // 높이 800, 위 100, 아래 400 → 보이는 띠 100~400 의 가운데 250. 중심(400)보다 150 위.
    expect(visibleCenterShift(800, { topInset: 100, bottomInset: 400 })).toEqual({ x: 0, y: 150 });
  });

  it('왼쪽 패널이 있으면 그 오른쪽 지도의 가운데에 놓는다', () => {
    expect(visibleCenterShift(800, { leftInset: 416 })).toEqual({ x: -208, y: 0 });
  });

  it('남는 지도가 거의 없으면 세로로는 옮기지 않는다', () => {
    expect(visibleCenterShift(800, { topInset: 100, bottomInset: 680 })).toEqual({ x: 0, y: 0 });
  });

  it.each([[1, 'pin'], [7, 'pin'], [8, 'dotSmall'], [14, 'dotSmall']])(
    '지도 레벨 %i의 핀 모양은 %s', (level, tier) => {
      expect(markerTier(level)).toBe(tier);
    },
  );
});
