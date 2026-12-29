/** 지도 빈 곳을 눌렀을 때 주변으로 볼 반경. */
export function nearbyRadiusForLevel(level: number): number {
  if (level <= 2) return 30;
  if (level <= 3) return 60;
  if (level <= 4) return 120;
  if (level <= 5) return 250;
  if (level <= 6) return 500;
  return 800;
}

/**
 * 고른 가게를 「보이는 지도」 한가운데에 놓으려면 지도 중심을 몇 px 옮겨야 하는지.
 * 보이는 지도 = 위쪽 검색창과 칩(topInset), 아래쪽 시트(bottomInset), 왼쪽 패널(leftInset)을 뺀 영역.
 */
export function visibleCenterShift(
  mapHeight: number,
  { topInset = 0, bottomInset = 0, leftInset = 0 }: { topInset?: number; bottomInset?: number; leftInset?: number },
): { x: number; y: number } {
  // 시트를 끝까지 올려 남는 지도가 없으면 세로로는 옮기지 않는다.
  const y = mapHeight - topInset - bottomInset < 60 ? 0 : (bottomInset - topInset) / 2;
  return { x: leftInset ? -leftInset / 2 : 0, y };
}

export type MarkerTier = 'pin' | 'dotSmall';

/**
 * 지도 레벨별 모양. 숫자 묶음(클러스터) 대신 모든 가게를 제자리에 찍는다.
 * 동네가 보이는 배율까지는 아이콘과 이름표를 세우고, 도시 전체가 보이면 작은 점만 찍는다.
 */
export function markerTier(level: number): MarkerTier {
  return level <= 7 ? 'pin' : 'dotSmall';
}
