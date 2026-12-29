// 지도에 어떤 가게를 아이콘 핀과 이름표로 세우고 어떤 가게를 점으로 둘지 정한다.
//
// 점수 높은 곳부터 자리를 준다. 이름표까지 안 겹치면 이름표, 아이콘만 들어가면 아이콘, 둘 다 안 되면 점이다.
// 캔버스와 상관없는 계산이라 따로 떼어 시험한다.

export const PIN_R = 17;
export const LABEL_H = 24;
/** 화면 하나에 너무 많이 세우면 지도가 안 보인다. */
const MAX_ICONS = 90;
const CELL = 72;

export interface PinInput { x: number; y: number; labelWidth: number }
export type PinShape = 'dot' | 'icon' | 'right' | 'left';

interface Box { l: number; t: number; r: number; b: number }

/** 이름표 상자. 핀 원에 붙어 오른쪽이나 왼쪽으로 뻗는다. */
export function labelBox(x: number, y: number, width: number, side: 'right' | 'left'): Box {
  const t = y - LABEL_H / 2;
  return side === 'right'
    ? { l: x + PIN_R - 4, t, r: x + PIN_R - 4 + width, b: t + LABEL_H }
    : { l: x - PIN_R + 4 - width, t, r: x - PIN_R + 4, b: t + LABEL_H };
}

/** items 는 먼저 세울 순서(점수 높은 순)여야 한다. */
export function layoutPins(items: readonly PinInput[]): PinShape[] {
  const grid = new Map<string, Box[]>();
  const cells = (box: Box) => {
    const out: string[] = [];
    for (let cx = Math.floor(box.l / CELL); cx <= Math.floor(box.r / CELL); cx++) {
      for (let cy = Math.floor(box.t / CELL); cy <= Math.floor(box.b / CELL); cy++) out.push(`${cx}:${cy}`);
    }
    return out;
  };
  const free = (box: Box) => cells(box).every((cell) =>
    (grid.get(cell) ?? []).every((o) => box.r <= o.l || box.l >= o.r || box.b <= o.t || box.t >= o.b));
  const put = (box: Box) => {
    for (const cell of cells(box)) grid.set(cell, [...(grid.get(cell) ?? []), box]);
  };

  let icons = 0;
  return items.map(({ x, y, labelWidth }) => {
    if (icons >= MAX_ICONS) return 'dot';
    const icon = { l: x - PIN_R - 2, t: y - PIN_R - 2, r: x + PIN_R + 2, b: y + PIN_R + 2 };
    if (!free(icon)) return 'dot';
    icons += 1;
    for (const side of ['right', 'left'] as const) {
      const label = labelBox(x, y, labelWidth, side);
      if (free(label)) { put(icon); put(label); return side; }
    }
    put(icon);
    return 'icon';
  });
}
