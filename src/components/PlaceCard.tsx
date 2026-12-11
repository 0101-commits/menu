// 목록의 한 칸.
//
// 예전 카드에는 이름·주소·세분류와 지도 링크 버튼 셋뿐이었다. 평점을 보려면
// 세 탭을 열어 눈으로 비교해야 했다. 이제 카드 안에서 끝난다.
//
// 카드를 통째로 버튼으로 감싸지 않는다. 안에 외부 링크가 들어가면 버튼 중첩이 된다.
// 제목 영역만 버튼이고 링크·상세는 형제로 둔다.

import { ChevronRight, Check } from 'lucide-react';
import { Badge } from '@seed-design/react';
import type { Place, Ratings } from '../types';
import { RatingRow } from './RatingRow';
import { colorOf } from '../lib/categories';
import { formatDistance } from '../lib/geo';
import { formatPrice, rankLabel, scoreLabel, summarize, type SourceMeans } from '../lib/rating';
import { openStatus } from '../lib/hours';
import { VERDICT_LABEL, type Verdict } from '../lib/visits';

interface Props {
  place: Place;
  ratings?: Ratings;
  /** km. 중심점이 있을 때만 */
  distanceKm?: number;
  selected: boolean;
  onSelect: (p: Place) => void;
  onDetail: (p: Place) => void;
  means: SourceMeans;
  /** 구글 칸을 세울지 (목록용 구글 데이터가 실제로 왔을 때만) */
  showGoogle: boolean;
  ratingsLoading: boolean;
  visited: boolean;
  /** 가 본 뒤의 평가. 있으면 체크 아이콘 대신 배지로 보인다. */
  verdict?: Verdict;
  /** 지도 마커에 붙은 번호(상위 20곳). 없으면 색 점만 보인다. */
  rank?: number;
}

const STATE_CLASS: Record<string, string> = {
  open: 'text-[var(--matpin-open)]',
  'closing-soon': 'text-[var(--matpin-closing)]',
  break: 'text-[var(--matpin-closing)]',
  closed: 'text-fg-subtle',
  dayoff: 'text-fg-subtle',
  unknown: 'text-fg-subtle',
};

export function PlaceCard({
  place, ratings, distanceKm, selected, onSelect, onDetail, means, showGoogle, ratingsLoading, visited, verdict,
  rank: mapNumber,
}: Props) {
  const status = openStatus(ratings?.hours, undefined, ratings?.hoursDay);
  const price = formatPrice(ratings?.kakao?.price);
  const sum = summarize(ratings, means);
  const rank = rankLabel(ratings?.kakao?.rank);
  // 우상단 배지가 이미 대분류를 말한다. 세분류가 같은 말이면 메타 줄에서 뺀다.
  const detail = place.mcidName && place.mcidName !== place.category ? place.mcidName : null;

  return (
    <li
      data-place={place.placeId}
      className={`rounded-xl border transition-colors ${
        selected ? 'border-primary bg-primary-weak' : 'border-line bg-surface hover:bg-surface-pressed'
      }`}
    >
      {/* 한 번 누르면 지도에서 고르고, 고른 카드를 다시 누르면 상세를 연다.
          예전에는 아래에 "자세히" 줄이 따로 있었는데, 그 줄 하나가 카드의 40px 였고
          390×844 에서는 목록 본문(111px)이 카드(173px)보다 작았다. */}
      <button
        type="button"
        onClick={() => (selected ? onDetail(place) : onSelect(place))}
        aria-pressed={selected}
        aria-label={selected ? `${place.name} 자세히 보기` : place.name}
        className="w-full text-left px-3.5 pt-2 pb-1.5 rounded-t-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
      >
        <span className="flex justify-between items-start gap-2">
          <span className="flex items-center gap-1.5 min-w-0">
            {/* 지도 마커와 같은 번호. 번호가 없으면 예전처럼 색 점만 찍는다. */}
            {mapNumber ? (
              <span
                className="grid place-items-center shrink-0 w-5 h-5 rounded-full text-[11px] font-bold text-white tabular-nums"
                style={{ background: colorOf(place.category) }}
                aria-label={`지도 ${mapNumber}번`}
              >
                {mapNumber}
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: colorOf(place.category) }}
              />
            )}
            <span className="font-bold text-fg text-base truncate">{place.name}</span>
            {verdict ? (
              <Badge variant="outline" tone={verdict === 'again' ? 'positive' : 'neutral'} className="shrink-0">
                {VERDICT_LABEL[verdict]}
              </Badge>
            ) : visited && (
              <Check className="w-3.5 h-3.5 shrink-0 text-[var(--matpin-open)]" aria-label="가본 곳" />
            )}
          </span>
          <span className="flex items-center gap-1 shrink-0">
            {distanceKm != null && (
              <span className="text-xs text-fg-subtle tabular-nums">{formatDistance(distanceKm)}</span>
            )}
            {/* 통합 점수. 아래 3사 칸이 "왜" 를 말하고, 이 배지가 "얼마나" 를 말한다. */}
            {sum.combined != null && (
              <span
                className="text-xs font-bold bg-surface-fill text-fg px-2 py-0.5 rounded-full tabular-nums"
                title={`${scoreLabel(sum)} ${sum.combined.toFixed(1)}`}
              >
                {sum.combined.toFixed(1)}
              </span>
            )}
            {/* 폐업 표시가 정보 변경 표시를 가린다. 둘 다 있으면 문 닫은 쪽이 더 중요하다. */}
            {(place.closed || place.infoChanged) && (
              <Badge variant="outline" tone={place.closed ? 'critical' : 'warning'} className="shrink-0">
                {place.closed ? '폐업' : '정보 변경'}
              </Badge>
            )}
            <span className="text-xs bg-surface-fill text-fg-muted px-2 py-0.5 rounded-full font-medium">
              {place.category}
            </span>
            <ChevronRight
              className={`w-3.5 h-3.5 shrink-0 ${selected ? 'text-primary-fg' : 'text-fg-subtle'}`}
              aria-hidden="true"
            />
          </span>
        </span>

        {/* 첫 항목은 항상 있는 값(동)이다. 앞에 옵션 항목을 두면 그게 비었을 때 줄이 가운뎃점으로 시작한다. */}
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-fg-muted">
          <span>{place.dong || place.sigungu}</span>
          {detail && (
            <>
              <span aria-hidden="true">·</span>
              <span>{detail}</span>
            </>
          )}
          {price && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums tracking-[0.22em]">{price}</span>
            </>
          )}
          {status.text && (
            <>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${STATE_CLASS[status.state]}`}>{status.text}</span>
            </>
          )}
          {sum.caution && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--matpin-closing)]">{sum.caution}</span>
            </>
          )}
        </span>

        {ratings?.closed && (
          <span className="mt-1.5 mr-1.5 inline-block text-xs font-medium text-[var(--matpin-closing)] bg-surface-fill px-2 py-0.5 rounded-full">
            폐업 추정
          </span>
        )}
        {rank && (
          <span className="mt-1.5 inline-block text-xs font-medium text-primary-fg bg-primary-weak px-2 py-0.5 rounded-full">
            {rank}
          </span>
        )}
      </button>

      <div className="px-3.5 pb-2 pt-1.5 border-t border-line-subtle mt-0.5">
        <RatingRow place={place} ratings={ratings} showGoogle={showGoogle} loading={ratingsLoading} />
      </div>
    </li>
  );
}
