// 지도에서 어떤 가게에 이름표를 달지 정한다. 평점 높은 곳부터 자리를 주고 7곳에서 멈춘다.
// 이름표는 서로, 그리고 화면을 덮는 것(검색칸, 분류 줄, 시트, 버튼)과 겹치지 않는다. 나머지는 점이다.
// 캔버스와 상관없는 계산이라 따로 떼어 시험한다.

export const MAX_LABELS = 7;
export const LABEL_H = 30;
/** 점 가운데에서 이름표 아래까지(줄기 길이) */
export const STEM = 16;
/** 이름표가 달린 점의 반지름 */
export const PIN_R = 7;
const GAP = 6;

export interface Box { l: number; t: number; r: number; b: number }
export interface PinInput { x: number; y: number; labelWidth: number }
/** 이름표를 점에서 옆으로 민 거리. null 이면 이름표 없이 점만. */
export type Shift = number | null;
/** 밀어도 줄기가 이름표 안에 남는 여유 */
const EDGE = 12;

/** 좌표(점 가운데) 위에 서는 이름표와 줄기, 점을 함께 감싼 상자. */
export function labelBox(x: number, y: number, width: number, dx = 0): Box {
  return { l: Math.min(x - width / 2 + dx, x - PIN_R), t: y - STEM - LABEL_H, r: Math.max(x + width / 2 + dx, x + PIN_R), b: y + PIN_R };
}

export const overlaps = (a: Box, b: Box, gap = 0) =>
  a.l < b.r + gap && a.r + gap > b.l && a.t < b.b + gap && a.b + gap > b.t;

/**
 * items 는 먼저 세울 순서(평점 높은 순)여야 한다.
 * area 는 덮이지 않은 보이는 범위, avoid 는 그 안에서 피할 것.
 * 가운데가 안 되면 왼쪽, 오른쪽으로 밀어 보고, 그래도 안 되면 점이다.
 */
export function layoutPins(items: readonly PinInput[], area: Box, avoid: readonly Box[] = [], max = MAX_LABELS): Shift[] {
  const taken: Box[] = [...avoid];
  let labels = 0;
  return items.map(({ x, y, labelWidth }) => {
    if (labels >= max) return null;
    const limit = Math.max(0, labelWidth / 2 - EDGE);
    for (const want of [0, -limit, limit]) {
      // 화면 끝에 걸리면 안쪽으로 당긴다.
      const low = area.l - (x - labelWidth / 2);
      const high = area.r - (x + labelWidth / 2);
      const dx = Math.min(Math.max(want, low), high);
      if (Math.abs(dx) > limit) continue;
      const box = labelBox(x, y, labelWidth, dx);
      if (box.l < area.l || box.r > area.r || box.t < area.t || box.b > area.b) continue;
      if (taken.some((other) => overlaps(box, other, GAP))) continue;
      taken.push(box);
      labels += 1;
      return dx;
    }
    return null;
  });
}
