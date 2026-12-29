import { describe, expect, it } from 'vitest';
import { coverage, favoritesStaleDays, formatMetaDate, type DataMeta } from './meta';

describe('data meta formatting', () => {
  it('커버리지를 소수 한 자리로 표시한다', () => {
    expect(coverage(3613, 4084)).toBe('88.5%');
    expect(coverage(0, 0)).toBe('0%');
  });

  it('서울 기준 날짜로 표시한다', () => {
    expect(formatMetaDate('2026-09-20T18:00:00.000Z')).toContain('2026');
    expect(formatMetaDate('bad')).toBe('기준일 알 수 없음');
  });
});

describe('favoritesStaleDays', () => {
  const base: DataMeta = {
    version: 1,
    generatedAt: '2026-12-01T00:00:00.000Z',
    places: { total: 1, withKakaoId: 1, withGoogleId: 1 },
    ratings: { total: 1, withNaver: 1, withKakao: 1, withGoogle: 0, withHours: 0, withMenus: 0 },
  };
  const now = new Date('2026-12-20T03:00:00+09:00');
  const at = (day: string): DataMeta => ({ ...base, myplaceFetchedAt: `${day}T12:00:00+09:00` });

  it('14일까지는 경고하지 않고 15일부터 일수를 돌려준다', () => {
    expect(favoritesStaleDays(at('2026-12-07'), now)).toBeNull();
    expect(favoritesStaleDays(at('2026-12-05'), now)).toBe(15);
  });

  it('수집 기록이 없거나 깨졌으면 null', () => {
    expect(favoritesStaleDays(base, now)).toBeNull();
    expect(favoritesStaleDays({ ...base, myplaceFetchedAt: 'x' }, now)).toBeNull();
  });
});
