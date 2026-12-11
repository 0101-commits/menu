// 「오늘 뭐 먹지」. 조건에 맞는 3곳과 고른 이유를 모달 시트로 보여 준다.
// 고르는 규칙과 이유 문구는 src/lib/today-pick.ts 가 정한다. 여기서는 그리기만 한다.

import type { CSSProperties } from 'react';
import { ActionButton, BottomSheet } from '@seed-design/react';
import { X } from 'lucide-react';
import type { Place, RatingsMap } from '../types';
import { colorOf } from '../lib/categories';
import { scoreLabel, summarize, type SourceMeans } from '../lib/rating';
import type { TodayPick } from '../lib/today-pick';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  picks: TodayPick[];
  ratings: RatingsMap;
  means: SourceMeans;
  onReroll: () => void;
  onShowMap: () => void;
  onOpenPlace: (place: Place) => void;
}

export function TodayPickSheet({ open, onOpenChange, picks, ratings, means, onReroll, onShowMap, onOpenPlace }: Props) {
  return (
    <BottomSheet.Root open={open} onOpenChange={onOpenChange}>
      {/* SEED 기본 z-index(2)는 모바일 목록 시트(z-30) 아래에 깔린다. 데이터 패널(z-100)과 같은 층으로 올린다. */}
      <BottomSheet.Positioner style={{ '--sheet-z-index': 100 } as CSSProperties}>
        <BottomSheet.Backdrop />
        <BottomSheet.Content>
          <BottomSheet.Header>
            <BottomSheet.Title>오늘 뭐 먹지</BottomSheet.Title>
          </BottomSheet.Header>
          <BottomSheet.Body>
            {picks.length === 0 ? (
              <p className="m-0 py-6 text-center text-sm text-fg-muted" role="status">
                지금 영업 중인 곳이 없어요. 필터를 넓혀 보세요.
              </p>
            ) : (
              <ul className="m-0 p-0 list-none flex flex-col gap-2 pb-2">
                {picks.map(({ place, reason }) => {
                  const sum = summarize(ratings[place.placeId], means);
                  return (
                    <li key={place.placeId}>
                      <button
                        type="button"
                        onClick={() => onOpenPlace(place)}
                        className="w-full text-left rounded-xl border border-line bg-surface px-3.5 py-2.5 hover:bg-surface-pressed transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ background: colorOf(place.category) }} />
                            <span className="font-bold text-fg text-base truncate">{place.name}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            {sum.combined != null && (
                              <span
                                className="text-xs font-bold bg-surface-fill text-fg px-2 py-0.5 rounded-full tabular-nums"
                                title={`${scoreLabel(sum)} ${sum.combined.toFixed(1)}`}
                              >
                                {sum.combined.toFixed(1)}
                              </span>
                            )}
                            <span className="text-xs bg-surface-fill text-fg-muted px-2 py-0.5 rounded-full font-medium">{place.category}</span>
                          </span>
                        </span>
                        <span className="mt-1 block text-xs text-fg-muted">{reason}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </BottomSheet.Body>
          {picks.length > 0 && (
            <BottomSheet.Footer>
              <div className="flex gap-2">
                <ActionButton variant="neutralWeak" size="large" onClick={onReroll} style={{ flex: 1 }}>다시 뽑기</ActionButton>
                <ActionButton variant="brandSolid" size="large" onClick={onShowMap} style={{ flex: 1 }}>지도에서 보기</ActionButton>
              </div>
            </BottomSheet.Footer>
          )}
          <BottomSheet.CloseButton aria-label="닫기">
            <X className="w-5 h-5" aria-hidden="true" />
          </BottomSheet.CloseButton>
        </BottomSheet.Content>
      </BottomSheet.Positioner>
    </BottomSheet.Root>
  );
}
