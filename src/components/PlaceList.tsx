// 카드 목록.
//
// "전체" 를 켜면 4,000 곳이 한 번에 들어온다. 전부 그리면 스크롤이 끊기므로
// 화면에 닿는 만큼만 그리고 바닥에 닿으면 늘린다. 라이브러리를 넣을 일은 아니다.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Place, RatingsMap } from '../types';
import { PlaceCard } from './PlaceCard';
import { haversine } from '../lib/geo';
import { listSignature } from '../lib/data';
import type { SourceMeans } from '../lib/rating';
import type { Verdict } from '../lib/visits';

const PAGE = 40;

interface Props {
  places: Place[];
  ratings: RatingsMap;
  means: SourceMeans;
  showGoogle: boolean;
  ratingsLoading: boolean;
  selectedPlaceId: string | null;
  onDetail: (p: Place) => void;
  /** 거리 표시의 기준점. 없으면 거리를 안 보여준다. */
  origin: { lat: number; lng: number } | null;
  emptyHint?: string;
  /** 결과가 0건일 때 사용자가 바로 회복할 수 있는 동작. */
  emptyActions?: { label: string; onClick: () => void }[];
  /** 가본 곳 placeId 모음 */
  visited: Set<string>;
  /** placeId → 평가. 평가한 곳만 들어 있다. */
  verdicts?: ReadonlyMap<string, Verdict>;
  /** 고른 가게로 목록을 스크롤할지(데스크톱). 모바일은 가게 정보가 목록을 덮으므로 필요 없다. */
  autoScroll?: boolean;
  /**
   * 지금 실제로 그린 카드들. 구글 평점을 "본 것만" 받아오는 쪽이 이걸 듣는다 —
   * 목록은 한 번에 40장만 그리므로, 여기서 알려주지 않으면 앱은 무엇이 화면에 있는지 모른다.
   */
  onRendered?: (places: Place[]) => void;
  /**
   * 목록을 처음부터 다시 보게 만드는 값. 검색어·필터·정렬처럼 **사용자가 바꾼 것** 만 여기 담는다.
   *
   * 지도를 미는 것으로는 되감지 않는다. 지도를 40px 만 밀어도 가장자리 가게가 들고 나면서
   * 목록 내용은 매번 달라지는데, 그때마다 맨 위로 돌아가면 "지도를 한 번 미는 대가로
   * 보던 자리를 잃는" 상태가 된다(실측으로 scrollTop 600 → 0).
   */
  resetKey?: string;
}

export function PlaceList({
  places, ratings, means, showGoogle, ratingsLoading,
  selectedPlaceId, onDetail, origin, emptyHint, emptyActions = [], visited, verdicts,
  autoScroll = false, onRendered, resetKey = '',
}: Props) {
  const [limit, setLimit] = useState(PAGE);
  const sentinel = useRef<HTMLLIElement>(null);
  const scroller = useRef<HTMLUListElement>(null);

  const signature = useMemo(() => listSignature(places), [places]);

  // 사용자가 조건을 바꿨을 때만 처음부터 다시 본다(위 resetKey 주석 참고).
  useEffect(() => {
    setLimit(PAGE);
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [resetKey]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setLimit((n) => n + PAGE); },
      { root: scroller.current, rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
    // [places.length] 로 두면 개수가 같은 채 정렬만 바뀌었을 때 다시 붙지 않는다.
    // 위 effect 가 limit 을 되돌려 sentinel 이 새 DOM 노드로 다시 생기는데
    // 그 노드는 한 번도 observe 되지 않아 "더 보기" 가 조용히 멎는다.
  }, [signature]);

  // PC 에서 고른 가게를 목록 가운데로. 지도에서 고르면 목록 어디에 있는지 보이게.
  useEffect(() => {
    if (!autoScroll || !selectedPlaceId) return;
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>(`[data-place="${CSS.escape(selectedPlaceId)}"]`);
    if (!box || !el) return;
    // scrollIntoView 는 바깥 패널까지 밀어 검색창을 화면 밖으로 보낸다. 목록만 움직인다.
    const offset = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTo?.({ top: box.scrollTop + offset - (box.clientHeight - el.offsetHeight) / 2, behavior: 'smooth' });
  }, [autoScroll, selectedPlaceId, limit, signature]);

  const shown = places.slice(0, limit);

  // 그린 것을 알린다. 렌더 중에 부르면 안 되므로 effect 로 미룬다.
  const renderedKey = `${signature}|${limit}`;
  const renderedRef = useRef(shown);
  renderedRef.current = shown;
  useEffect(() => { onRendered?.(renderedRef.current); }, [renderedKey, onRendered]);

  if (places.length === 0) {
    return (
        <div className="flex-1 grid place-items-center p-6 text-center" role="status" aria-live="polite">
          <div>
            <img src={`${import.meta.env.BASE_URL}illust/empty.svg`} alt="" width={128} height={96} className="mx-auto mb-3" />
            <p className="text-sm text-fg-muted m-0">조건에 맞는 곳이 없어요</p>
            {emptyHint && <p className="text-xs text-fg-muted m-0 mt-1">{emptyHint}</p>}
            {emptyActions.length > 0 && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {emptyActions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.onClick}
                    className="min-h-11 px-4 rounded-full border border-line bg-surface text-sm font-semibold text-fg hover:bg-surface-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
    );
  }

  return (
    <ul ref={scroller} className="flex-1 overflow-y-auto overscroll-contain m-0 p-0 list-none">
      {shown.map((place) => (
        <PlaceCard
          key={place.placeId}
          place={place}
          ratings={ratings[place.placeId]}
          distanceKm={origin ? haversine(origin.lat, origin.lng, place.lat, place.lng) : undefined}
          selected={selectedPlaceId === place.placeId}
          onDetail={onDetail}
          means={means}
          showGoogle={showGoogle}
          ratingsLoading={ratingsLoading}
          visited={visited.has(place.placeId)}
          verdict={verdicts?.get(place.placeId)}
        />
      ))}
      {limit < places.length && (
        <li ref={sentinel} className="grid place-items-center py-4 text-xs text-fg-muted">
          {places.length - limit}곳 더
        </li>
      )}
    </ul>
  );
}
