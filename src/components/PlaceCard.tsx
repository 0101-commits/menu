// 목록의 가게 한 줄. 한 번 누르면 가게 정보가 열린다.

import { Badge } from '@seed-design/react';
import { Check } from 'lucide-react';
import type { Place, Ratings } from '../types';
import { formatDistance } from '../lib/geo';
import { openStatus } from '../lib/hours';
import { scoreLabel, summarize, type SourceMeans } from '../lib/rating';
import { ratingRows } from '../lib/rating-rows';
import { VERDICT_LABEL, type Verdict } from '../lib/visits';
import { FoodTile } from './FoodTile';

interface Props {
  place: Place;
  ratings: Ratings | undefined;
  distanceKm?: number;
  selected?: boolean;
  onDetail: (place: Place) => void;
  means: SourceMeans;
  showGoogle: boolean;
  ratingsLoading?: boolean;
  visited?: boolean;
  /** 가 본 뒤의 평가. 있으면 체크 아이콘 대신 배지로 보인다. */
  verdict?: Verdict;
  /** 추천한 까닭 한 줄 */
  reason?: string;
  /** 줄 아래에 붙일 버튼 */
  action?: React.ReactNode;
}

export const STATE_CLASS: Record<string, string> = {
  open: 'text-[var(--matpin-open)]',
  'closing-soon': 'text-[var(--matpin-closing)]',
  break: 'text-[var(--matpin-closing)]',
  closed: 'text-fg-muted',
  dayoff: 'text-fg-muted',
  unknown: 'text-fg-muted',
};

export function PlaceCard({
  place, ratings, distanceKm, selected = false, onDetail, means, showGoogle, ratingsLoading = false, visited = false, verdict, reason, action,
}: Props) {
  const status = openStatus(place.closed ? undefined : ratings?.hours, undefined, ratings?.hoursDay);
  const sum = summarize(ratings, means);
  const rows = ratingRows(place, ratings, showGoogle)
    .filter((row) => row.score != null || row.state === '비공개')
    .map((row) => `${row.name} ${row.score?.toFixed(1) ?? row.state}`);

  return (
    <li data-place={place.placeId} className="border-b border-line-subtle last:border-0">
      <button
        type="button"
        onClick={() => onDetail(place)}
        aria-current={selected || undefined}
        className={`w-full text-left flex gap-3 px-5 py-3 transition-colors hover:bg-surface-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
          selected ? 'bg-surface-fill' : ''
        }`}
      >
        <FoodTile place={place} />
        <span className="flex-1 min-w-0 grid gap-0.5">
          <span className="flex items-baseline justify-between gap-2">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-fg text-[1.0625rem] leading-snug truncate">{place.name}</span>
              {verdict ? (
                <Badge variant="outline" tone={verdict === 'again' ? 'positive' : 'neutral'} className="shrink-0">
                  {VERDICT_LABEL[verdict]}
                </Badge>
              ) : visited && (
                <Check className="w-4 h-4 shrink-0 text-[var(--matpin-open)]" aria-label="가 본 곳" />
              )}
              {/* 폐업 표시가 정보 변경 표시를 가린다. 둘 다 있으면 문 닫은 쪽이 더 중요하다. */}
              {(place.closed || place.infoChanged) && (
                <Badge variant="outline" tone={place.closed ? 'critical' : 'warning'} className="shrink-0">
                  {place.closed ? '폐업' : '정보 변경'}
                </Badge>
              )}
            </span>
            {ratingsLoading ? (
              <span aria-hidden="true" className="h-4 w-7 rounded bg-surface-fill animate-pulse" />
            ) : sum.combined != null && (
              <span className="shrink-0 font-bold text-fg text-[1.0625rem] tabular-nums">
                <span className="sr-only">{scoreLabel(sum)} </span>{sum.combined.toFixed(1)}
              </span>
            )}
          </span>
          <span className="text-sm text-fg-muted truncate">
            {[place.mcidName || place.category, distanceKm != null ? formatDistance(distanceKm) : place.dong || place.sigungu].filter(Boolean).join(', ')}
            {status.text && <>, <span className={`font-medium ${STATE_CLASS[status.state]}`}>{status.text}</span></>}
          </span>
          {!ratingsLoading && (
            <span className="text-[0.8125rem] text-fg-muted truncate tabular-nums">{rows.length ? rows.join(', ') : '평점 없음'}</span>
          )}
          {reason && <span className="text-sm font-bold text-fg">{reason}</span>}
        </span>
      </button>
      {action}
    </li>
  );
}
