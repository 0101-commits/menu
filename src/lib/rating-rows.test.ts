import { describe, expect, it } from 'vitest';
import { ratingRows } from './rating-rows';
import { summarize } from './rating';
import { means, place } from '../test/fixtures';

const naver = (score: number | null, scoreHidden?: boolean) => ({ naver: { score, visitors: 500, blogs: 0, scoreHidden } });

describe('지도별 평점 표기', () => {
  it('네이버가 숨긴 점수는 보여 주지 않고 비공개라고 적으며 종합 평점에도 넣지 않는다', () => {
    const [row] = ratingRows(place(), naver(4.9, true), false);
    expect(row).toMatchObject({ score: null, state: '비공개', note: '방문자 리뷰 500개' });
    expect(summarize(naver(4.9, true), means).combined).toBeNull();
  });
  it('점수가 아예 없는 곳은 비공개라고 적지 않는다', () => {
    expect(ratingRows(place(), naver(null, true), false)[0].state).toBe('평점 없음');
  });
  it('카카오맵에서 못 찾은 곳과 아직 안 본 곳을 구분한다', () => {
    expect(ratingRows(place(), undefined, false)[1].state).toBe('못 찾음');
    expect(ratingRows(place({ kakaoId: '9' }), undefined, false)[1].state).toBe('확인 전');
  });
});
