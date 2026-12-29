// 세 소스의 평점을 다루는 규칙.
//
// 왜 단순 평균이 아닌가: 같은 5점 만점이어도 표본 성격이 다르다.
// 네이버는 영수증·예약 인증이라 표본이 크고 후하게 나오고, 카카오는 표본이 작아
// 극단값 하나가 평균을 끌어내린다(실측: 리뷰 49건에 평균 3.0). 구글은 관광객 비중이 높다.
//
// 그래서 화면에는 항상 원 점수와 리뷰 수를 함께 보여 주고,
// 정렬용 통합 점수만 베이지안 평균으로 보정한다.
//
//   보정점수 = (n·r + m·C) / (n + m)
//     n = 그 소스의 리뷰 수, r = 그 소스의 평점
//     m = 소스별 사전 표본, C = 그 소스의 전체 평균
//
// 표본이 작을수록 전체 평균 쪽으로 당겨져 순위를 흔들지 못한다.

import type { Ratings, RatingsMap } from '../types';

export type SourceKey = 'naver' | 'kakao' | 'google';

/** 소스별 사전 표본. 표본이 작은 소스일수록 작게 잡아야 과하게 당기지 않는다. */
const PRIOR: Record<SourceKey, number> = { naver: 50, kakao: 20, google: 30 };

export interface SourceMeans {
  naver: number;
  kakao: number;
  google: number;
}

const DEFAULT_MEANS: SourceMeans = { naver: 4.3, kakao: 3.9, google: 4.2 };

/**
 * 소스별 원 점수와 표본 수를 꺼낸다. 없으면 undefined.
 *
 * 표본이 0 이면 점수가 있어도 없는 것으로 본다. 베이지안 보정식에서 n=0 이면
 * 보정값이 그 소스의 전체 평균(4.3)이 되어, 실제 2.0 점짜리 가게가 평점순 위로 올라오고
 * "평점 4.0+" 필터도 통과한다. 표본 수 파싱이 어긋난 경우에도 같은 일이 난다.
 */
export function rawOf(r: Ratings | undefined, key: SourceKey): { score: number; n: number } | undefined {
  if (!r) return undefined;
  if (key === 'naver') {
    const v = r.naver;
    // 네이버가 공개하지 않기로 한 점수는 합치지도, 보여 주지도 않는다. 화면에는 「비공개」라고 적는다.
    if (v?.scoreHidden) return undefined;
    return v && v.score != null && v.visitors > 0 ? { score: v.score, n: v.visitors } : undefined;
  }
  if (key === 'kakao') {
    const v = r.kakao;
    return v && v.score != null && v.count > 0 ? { score: v.score, n: v.count } : undefined;
  }
  const v = r.google;
  return v && v.score != null && v.count > 0 ? { score: v.score, n: v.count } : undefined;
}

/** 데이터 전체에서 소스별 평균을 구한다. 앱 시작 때 한 번만 부른다. */
export function computeMeans(map: RatingsMap): SourceMeans {
  const acc: Record<SourceKey, { sum: number; n: number }> = {
    naver: { sum: 0, n: 0 },
    kakao: { sum: 0, n: 0 },
    google: { sum: 0, n: 0 },
  };
  for (const r of Object.values(map)) {
    for (const key of ['naver', 'kakao', 'google'] as SourceKey[]) {
      const raw = rawOf(r, key);
      if (raw) {
        acc[key].sum += raw.score;
        acc[key].n += 1;
      }
    }
  }
  const mean = (k: SourceKey) => (acc[k].n > 0 ? acc[k].sum / acc[k].n : DEFAULT_MEANS[k]);
  return { naver: mean('naver'), kakao: mean('kakao'), google: mean('google') };
}

export const SOURCE_LABEL: Record<SourceKey, string> = { naver: '네이버', kakao: '카카오', google: '구글' };

export interface RatingSummary {
  /** 정렬·필터에 쓰는 보정 평균. 점수가 있는 소스가 하나도 없으면 null. */
  combined: number | null;
  /** 점수가 한 소스에서만 나왔으면 그 소스. 둘 이상이면 undefined. */
  only?: SourceKey;
  /** 소스 2개 이상이고 표본 합이 100 이상이면 high */
  confidence: 'high' | 'low';
  sourceCount: number;
  totalReviews: number;
  /** 원 점수들의 최대-최소. 소스 간 의견이 갈리는지 보여준다. */
  spread: number | null;
  /** 사용자에게 한 줄로 알릴 주의. 없으면 undefined. */
  caution?: string;
}

const EMPTY: RatingSummary = {
  combined: null, confidence: 'low', sourceCount: 0, totalReviews: 0, spread: null,
};

export function summarize(r: Ratings | undefined, means: SourceMeans = DEFAULT_MEANS): RatingSummary {
  if (!r) return EMPTY;

  const adjusted: number[] = [];
  const rawScores: number[] = [];
  const used: SourceKey[] = [];
  let totalReviews = 0;
  let smallSample: SourceKey | null = null;

  for (const key of ['naver', 'kakao', 'google'] as SourceKey[]) {
    const raw = rawOf(r, key);
    if (!raw) continue;
    const m = PRIOR[key];
    adjusted.push((raw.n * raw.score + m * means[key]) / (raw.n + m));
    rawScores.push(raw.score);
    used.push(key);
    totalReviews += raw.n;
    if (raw.n < 20 && smallSample === null) smallSample = key;
  }

  if (adjusted.length === 0) return EMPTY;

  const combined = adjusted.reduce((s, v) => s + v, 0) / adjusted.length;
  const spread = rawScores.length > 1 ? Math.max(...rawScores) - Math.min(...rawScores) : null;
  const confidence: 'high' | 'low' =
    adjusted.length >= 2 && totalReviews >= 100 ? 'high' : 'low';

  const caution =
    spread !== null && spread >= 0.8
      ? '지도마다 평점이 갈립니다'
      : smallSample
        ? `${SOURCE_LABEL[smallSample]} 리뷰가 적습니다`
        : undefined;

  return {
    combined,
    confidence,
    sourceCount: adjusted.length,
    totalReviews,
    spread,
    ...(used.length === 1 ? { only: used[0] } : {}),
    ...(caution ? { caution } : {}),
  };
}

/**
 * 점수 앞에 붙일 말. 한 소스에서만 나온 점수를 "통합" 이라 부르면 여러 곳을 합친 값으로 읽힌다.
 * 실제로 목록의 대부분이 네이버 하나짜리다.
 */
export function scoreLabel(sum: RatingSummary): string {
  return sum.only ? SOURCE_LABEL[sum.only] : '종합 평점';
}

/**
 * 카카오 랭킹 배지에 쓸 문구. 없으면 null.
 *
 * rank 객체는 있는데 text 가 빈 문자열인 가게가 많다(수집 시점에 노출 카드만 있고 문구가 없던 경우).
 * 그대로 그리면 글자 없는 알약이 남는다 — 실측으로 목록 161곳 중 67곳이 그랬다.
 */
export function rankLabel(rank: { text: string; n?: number } | undefined): string | null {
  if (!rank) return null;
  const text = rank.text?.trim() ?? '';
  const n = rank.n ? `${rank.n}위` : '';
  const label = [text, n].filter(Boolean).join(' ');
  return label || null;
}

/** 점수 표기. 소수 한 자리로 맞춰 자릿수가 흔들리지 않게 한다. */
export function formatScore(score: number | null | undefined): string {
  return score == null ? '—' : score.toFixed(1);
}

/** 리뷰 수 표기. 1,117 / 2.9만 */
export function formatCount(n: number | undefined): string {
  if (!n) return '0';
  return n >= 10000 ? `${(n / 10000).toFixed(1)}만` : n.toLocaleString();
}

/** ₩ 개수를 기호로. */
export function formatPrice(level: number | undefined): string | null {
  return level && level >= 1 && level <= 4 ? '₩'.repeat(level) : null;
}

/**
 * "3일 전" 처럼 읽는 시점 표기. 구글 값은 무기한 보관하고 오래된 것부터 갱신하므로,
 * 화면이 며칠 된 값인지 말해 주지 않으면 사용자는 오늘 값과 반년 전 값을 구분할 수 없다.
 */
export function agoLabel(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days <= 0) return '오늘';
  if (days === 1) return '어제';
  if (days < 30) return `${days}일 전`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}개월 전`;
  return `${Math.floor(days / 365)}년 전`;
}
