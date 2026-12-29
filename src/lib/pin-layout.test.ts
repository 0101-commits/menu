import { describe, expect, it } from 'vitest';
import { layoutPins } from './pin-layout';

const at = (x: number, y: number, labelWidth = 80) => ({ x, y, labelWidth });

describe('핀 자리 잡기', () => {
  it('자리가 넉넉하면 모두 이름표를 단다', () => {
    expect(layoutPins([at(100, 100), at(100, 200)])).toEqual(['right', 'right']);
  });
  it('겹치면 앞 순서(점수 높은 곳)가 이기고 나머지는 점이 된다', () => {
    expect(layoutPins([at(100, 100), at(110, 105)])).toEqual(['right', 'dot']);
  });
  it('오른쪽이 막히면 왼쪽에, 양쪽이 막히면 아이콘만 세운다', () => {
    expect(layoutPins([at(300, 100), at(260, 100)])).toEqual(['right', 'left']);
    expect(layoutPins([at(100, 100), at(300, 100), at(240, 100)])).toEqual(['right', 'right', 'icon']);
  });
});
