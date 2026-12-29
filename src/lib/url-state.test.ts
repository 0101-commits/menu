import { describe, expect, it } from 'vitest';
import { readUrl, toSearch } from './url-state';

describe('url-state 방문 필터', () => {
  it('안 가 본 곳과 또 갈래를 주소에 담고 다시 읽는다', () => {
    expect(readUrl(toSearch({ unvisited: true }))).toMatchObject({ unvisited: true, again: undefined });
    expect(readUrl(toSearch({ again: true }))).toMatchObject({ again: true, unvisited: undefined });
  });

  it('꺼져 있으면 주소에 남기지 않는다', () => {
    expect(toSearch({ cat: ['한식'] })).not.toMatch(/unvisited|again/);
  });

  it('상황 칩을 쉼표로 담고 다시 읽는다', () => {
    expect(toSearch({ sit: ['solo', 'late'] })).toContain('sit=solo%2Clate');
    expect(readUrl('?sit=solo,late').sit).toEqual(['solo', 'late']);
    expect(toSearch({ sit: [] })).not.toContain('sit');
  });
});
