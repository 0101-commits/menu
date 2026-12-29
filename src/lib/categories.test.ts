import { describe, expect, it } from 'vitest';
import { groupOfPlace, toGroupKeys } from './categories';

const key = (category: string, mcidName = '') => groupOfPlace({ category, mcidName }).key;

describe('음식 묶음', () => {
  it('일식은 업종을 보고 나눈다', () => {
    expect(key('일식', '일본식라면')).toBe('noodle');
    expect(key('일식', '우동,소바')).toBe('noodle');
    expect(key('일식', '이자카야')).toBe('bar');
    expect(key('일식', '초밥,롤')).toBe('seafood');
    expect(key('일식', '돈가스')).toBe('japanese');
    expect(key('일식', '일식당')).toBe('japanese');
  });
  it('중식은 면 요리가 아니다', () => {
    expect(key('중식', '중식당')).toBe('chinese');
  });
  it('모르는 대분류는 기타', () => {
    expect(key('없는분류')).toBe('other');
  });
  it('예전 주소의 대분류와 새 묶음 key 를 함께 받고 모르는 값은 버린다', () => {
    expect(toGroupKeys(['한식', '국물', 'cafe', '디저트', '없음'])).toEqual(['korean', 'cafe']);
  });
});
