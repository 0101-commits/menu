import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CARRY_FROM, importCarried, mergeVisits, parseVisitsJson, serializeVisits, validateVisits, VISITS_KEY, type Visits } from './visits';

const oldVisit = { at: '2026-09-01T00:00:00.000Z', note: '기존 메모' };
const newVisit = { at: '2026-09-20T00:00:00.000Z' };

describe('visit file', () => {
  it('새 포맷을 내보내고 다시 읽는다', () => {
    const visits = { a: oldVisit };
    expect(parseVisitsJson(serializeVisits(visits, new Date('2026-09-21T00:00:00Z')))).toEqual(visits);
  });

  it('예전 원시 Record 포맷도 읽는다', () => {
    expect(parseVisitsJson(JSON.stringify({ a: oldVisit }))).toEqual({ a: oldVisit });
  });

  it('날짜와 메모 타입을 검증한다', () => {
    expect(() => validateVisits({ a: { at: 'not-a-date' } })).toThrow('올바르지 않습니다');
    expect(() => validateVisits({ a: { at: oldVisit.at, note: 3 } })).toThrow('메모 형식');
  });

  it('버전 1 파일(평가 없음)을 그대로 가져온다 — 회귀', () => {
    const v1 = JSON.stringify({ kind: 'matpin-visits', version: 1, exportedAt: '2026-09-21T00:00:00.000Z', visits: { a: oldVisit } });
    expect(parseVisitsJson(v1)).toEqual({ a: oldVisit });
  });

  it('버전 2 파일을 내보내고 평가까지 다시 읽는다', () => {
    const visits: Visits = { a: { ...oldVisit, verdict: 'again' }, b: { ...newVisit, verdict: 'meh' } };
    const text = serializeVisits(visits, new Date('2026-09-21T00:00:00Z'));
    expect(JSON.parse(text).version).toBe(2);
    expect(parseVisitsJson(text)).toEqual(visits);
  });

  it('알 수 없는 평가 값을 거부한다', () => {
    expect(() => validateVisits({ a: { at: oldVisit.at, verdict: 'great' } })).toThrow('평가 형식');
  });

  it('지원하지 않는 버전을 거부한다', () => {
    expect(() => parseVisitsJson(JSON.stringify({ kind: 'matpin-visits', version: 99, visits: {} })))
      .toThrow('지원하지 않는');
  });
});

describe('mergeVisits', () => {
  it('새 장소는 추가하고 최신 기록은 갱신한다', () => {
    const current: Visits = { a: oldVisit };
    const incoming: Visits = { a: newVisit, b: newVisit };
    const result = mergeVisits(current, incoming);
    expect(result.visits).toEqual({
      a: { at: newVisit.at, note: '기존 메모' },
      b: newVisit,
    });
    expect(result.summary).toEqual({ imported: 1, updated: 1, kept: 0, total: 2 });
  });

  it('새 기록에 평가가 없어도 기존 평가를 지우지 않는다', () => {
    const result = mergeVisits({ a: { ...oldVisit, verdict: 'again' } }, { a: newVisit });
    expect(result.visits.a.verdict).toBe('again');
  });

  it('오래된 가져오기는 현재 기록을 덮지 않는다', () => {
    const result = mergeVisits({ a: newVisit }, { a: oldVisit });
    expect(result.visits.a).toEqual(newVisit);
    expect(result.summary.kept).toBe(1);
  });

  it('같은 파일을 두 번 병합해도 결과가 달라지지 않는다', () => {
    const first = mergeVisits({}, { a: newVisit });
    const second = mergeVisits(first.visits, { a: newVisit });
    expect(second.visits).toEqual(first.visits);
    expect(second.summary).toEqual({ imported: 0, updated: 0, kept: 1, total: 1 });
  });
});

describe('옛 주소에서 넘어온 기록', () => {
  const setReferrer = (value: string) => Object.defineProperty(document, 'referrer', { value, configurable: true });
  const carry = (payload: unknown) => {
    window.history.replaceState(null, '', `/?p=1#carry=${encodeURIComponent(JSON.stringify(payload))}`);
  };
  beforeEach(() => setReferrer(CARRY_FROM));
  afterEach(() => setReferrer(''));

  it('방문기록을 합치고 화면 설정을 옮긴 뒤 주소창에서 지운다', () => {
    localStorage.setItem(VISITS_KEY, JSON.stringify({ a: oldVisit }));
    carry({ v: { a: newVisit, b: oldVisit }, s: 'dark' });
    const summary = importCarried();
    expect(summary).toMatchObject({ imported: 1, updated: 1 });
    expect(JSON.parse(localStorage.getItem(VISITS_KEY)!)).toMatchObject({ a: newVisit, b: oldVisit });
    expect(localStorage.getItem('matpin-color-scheme')).toBe('dark');
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?p=1');
  });

  it('손상된 값은 무시하고 기존 기록을 지키며 주소창만 정리한다', () => {
    localStorage.setItem(VISITS_KEY, JSON.stringify({ a: oldVisit }));
    window.history.replaceState(null, '', '/#carry=%7Bbroken');
    expect(importCarried()).toBeNull();
    expect(JSON.parse(localStorage.getItem(VISITS_KEY)!)).toEqual({ a: oldVisit });
    expect(window.location.hash).toBe('');
  });

  it('옛 주소가 아닌 곳에서 온 링크는 받지 않는다', () => {
    localStorage.setItem(VISITS_KEY, JSON.stringify({ a: oldVisit }));
    setReferrer('https://evil.example/');
    carry({ v: { a: { at: newVisit.at, note: '끼워 넣은 메모' } }, s: 'dark' });
    expect(importCarried()).toBeNull();
    expect(JSON.parse(localStorage.getItem(VISITS_KEY)!)).toEqual({ a: oldVisit });
    expect(window.location.hash).toBe('');
  });

  it('미래 시각 기록은 버린다', () => {
    localStorage.setItem(VISITS_KEY, JSON.stringify({ a: oldVisit }));
    carry({ v: { a: { at: '2099-01-01T00:00:00.000Z', note: '덮어쓰기' }, b: newVisit } });
    importCarried(new Date('2026-10-27T00:00:00Z'));
    expect(JSON.parse(localStorage.getItem(VISITS_KEY)!)).toEqual({ a: oldVisit, b: newVisit });
  });

  it('#carry= 가 없으면 아무것도 하지 않는다', () => {
    window.history.replaceState(null, '', '/#other');
    expect(importCarried()).toBeNull();
    expect(window.location.hash).toBe('#other');
  });
});
