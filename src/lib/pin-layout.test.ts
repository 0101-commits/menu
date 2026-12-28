import { describe, expect, it } from 'vitest';
import { MAX_LABELS, labelBox, layoutPins, overlaps } from './pin-layout';

const at = (x: number, y: number, labelWidth = 80) => ({ x, y, labelWidth });
const area = { l: 0, t: 100, r: 390, b: 600 };

describe('이름표 자리 잡기', () => {
  it('자리가 넉넉하면 모두 이름표를 단다', () => {
    expect(layoutPins([at(100, 200), at(100, 300)], area)).toEqual([0, 0]);
  });
  it('겹치면 앞 순서(평점 높은 곳)가 이기고, 옆으로도 자리가 없으면 점이 된다', () => {
    expect(layoutPins([at(100, 200), at(105, 203)], area)).toEqual([0, null]);
  });
  it('가운데가 겹치면 옆으로 밀고, 화면 끝에서는 안쪽으로 당긴다', () => {
    expect(layoutPins([at(100, 200), at(160, 210)], area)).toEqual([0, 28]);
    expect(layoutPins([at(20, 300), at(378, 300)], area)).toEqual([20, -28]);
  });
  it('검색칸, 시트, 화면 끝에 걸리면 달지 않는다', () => {
    expect(layoutPins([at(100, 130), at(100, 598), at(2, 300), at(389, 300)], area)).toEqual([null, null, null, null]);
    expect(layoutPins([at(300, 400)], area, [{ l: 200, t: 360, r: 390, b: 420 }])).toEqual([null]);
  });
  it('일곱 곳까지만 단다', () => {
    const many = Array.from({ length: 12 }, (_, i) => at(60 + (i % 3) * 120, 160 + Math.floor(i / 3) * 90));
    const shapes = layoutPins(many, area);
    expect(shapes.filter((s) => s !== null)).toHaveLength(MAX_LABELS);
    const boxes = many.flatMap((m, i) => shapes[i] === null ? [] : [labelBox(m.x, m.y, m.labelWidth, shapes[i]!)]);
    expect(boxes.every((a, i) => boxes.every((b, j) => i === j || !overlaps(a, b)))).toBe(true);
  });
});
