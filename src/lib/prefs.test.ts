import { describe, expect, it } from 'vitest';
import { readPrefs, withPrefs, writePrefs } from './prefs';

describe('고른 조건 기억', () => {
  it('저장한 조건을 다시 읽는다', () => {
    writePrefs({ cat: ['cafe'], sort: 'rating', open: true });
    expect(withPrefs({ z: 4 })).toMatchObject({ z: 4, cat: ['cafe'], sort: 'rating', open: true });
  });
  it('받은 링크에는 내 조건을 섞지 않는다', () => {
    writePrefs({ min: 4 });
    expect(withPrefs({ q: '김밥' })).toEqual({ q: '김밥' });
    expect(withPrefs({ place: '1' })).toEqual({ place: '1' });
  });
  it('주소에 조건이 있으면 주소만 쓴다', () => {
    writePrefs({ cat: ['cafe'], open: true });
    expect(withPrefs({ cat: ['bar'] })).toEqual({ cat: ['bar'] });
  });
  it('저장 값이 깨졌으면 무시한다', () => {
    localStorage.setItem('matpin-filters', '{"cat":"cafe","sort":"엉뚱","min":"4"}');
    expect(Object.values(readPrefs()).every((v) => v === undefined)).toBe(true);
    localStorage.setItem('matpin-filters', '{');
    expect(readPrefs()).toEqual({});
  });
});
