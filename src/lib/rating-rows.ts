// 지도 앱별 별점을 화면에 적을 말로 바꾼다. 목록(한 줄)과 가게 정보(세 줄)가 같은 말을 쓴다.
// 값이 없는 까닭은 서로 다른 상태라 구분해 적는다.

import type { Brand } from '../components/BrandDot';
import type { Place, Ratings } from '../types';
import { formatCount, rawOf } from './rating';

export interface RatingRow {
  brand: Brand;
  name: string;
  score: number | null;
  /** 점수가 없을 때 그 자리에 적는 말 */
  state: string;
  /** 리뷰 수나 덧붙일 설명 */
  note: string;
}

export function ratingRows(place: Place, ratings: Ratings | undefined, showGoogle: boolean): RatingRow[] {
  const { naver, kakao, google } = ratings ?? {};
  const rows: RatingRow[] = [
    {
      brand: 'naver', name: '네이버', score: rawOf(ratings, 'naver')?.score ?? null,
      // 점수가 있는데 네이버가 숨긴 곳만 「비공개」다. 점수가 아예 안 온 곳은 까닭을 모르므로 그렇게 적지 않는다.
      state: !naver ? '확인 전' : naver.scoreHidden && naver.score != null ? '비공개' : '평점 없음',
      note: naver ? `방문자 리뷰 ${formatCount(naver.visitors)}개` : '',
    },
    {
      brand: 'kakao', name: '카카오맵', score: rawOf(ratings, 'kakao')?.score ?? null,
      state: kakao ? '평점 없음' : place.kakaoId ? '확인 전' : '못 찾음',
      note: kakao?.count ? `평가 ${formatCount(kakao.count)}개` : '',
    },
  ];
  if (showGoogle) {
    rows.push({
      brand: 'google', name: '구글 지도', score: rawOf(ratings, 'google')?.score ?? null,
      state: google ? '평점 없음' : place.googlePlaceId ? '확인 전' : '못 찾음',
      note: google?.count ? `리뷰 ${formatCount(google.count)}개` : '',
    });
  }
  return rows;
}
