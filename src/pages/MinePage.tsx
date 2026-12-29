// 저장 목록. 저장한 곳 전부와 가 본 기록, 폐업이나 정보 변경으로 확인이 필요한 곳을 모아 본다.

import { useMemo, useState } from 'react';
import type { Place } from '../types';
import { buildIndex, searchPlaces } from '../lib/search';
import { Page } from '../components/Page';
import { PlaceList } from '../components/PlaceList';
import { FIELD, chip } from '../components/ui';
import type { PageProps } from './types';

type Tab = 'all' | 'visited' | 'again' | 'check';

/** places 는 폐업한 곳까지 넣은 전체다. 지도와 추천에서 뺀 곳은 여기 「확인 필요」에서만 보인다. */
export function MinePage({ places, onRendered, ratings, means, visits, showGoogle, onOpenPlace, ...page }: Omit<PageProps, 'onShowOnMap'> & { places: Place[]; onRendered: (places: Place[]) => void }) {
  const [tab, setTab] = useState<Tab>('all');
  const [text, setText] = useState('');

  const tabs = useMemo(() => {
    const recent = [...places].filter((p) => !p.closed).sort((a, b) => (b.savedAt ?? '').localeCompare(a.savedAt ?? ''));
    const visited = places.filter((p) => visits[p.placeId]).sort((a, b) => visits[b.placeId].at.localeCompare(visits[a.placeId].at));
    return {
      all: recent,
      visited,
      again: visited.filter((p) => visits[p.placeId].verdict === 'again'),
      check: [...places.filter((p) => p.closed), ...places.filter((p) => p.infoChanged && !p.closed)],
    } satisfies Record<Tab, Place[]>;
  }, [places, visits]);
  const index = useMemo(() => buildIndex(places), [places]);
  const list = useMemo(() => {
    if (!text.trim()) return tabs[tab];
    const hit = new Set(searchPlaces(index, text).map((p) => p.placeId));
    return tabs[tab].filter((p) => hit.has(p.placeId));
  }, [tabs, tab, text, index]);
  const visitedIds = useMemo(() => new Set(Object.keys(visits)), [visits]);
  const verdicts = useMemo(() => new Map(Object.entries(visits).flatMap(([id, v]) => v.verdict ? [[id, v.verdict] as const] : [])), [visits]);

  const hint = text.trim() ? '다른 이름이나 메뉴로 찾아보세요.'
    : tab === 'visited' ? '가게 정보에서 「가 봤어요」를 누르면 여기에 모여요.'
      : tab === 'again' ? '가 본 곳을 「또 갈래요」로 평가하면 여기에 모여요.'
        : undefined;

  return (
    <Page title="저장 목록" {...page}>
      <div className="shrink-0 px-5 pb-2 grid gap-2">
        <input className={FIELD} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="저장한 곳에서 찾기" aria-label="저장한 곳에서 찾기" />
        <div role="group" aria-label="목록 나누기" className="flex gap-2 overflow-x-auto scrollbar-hide -mx-5 px-5">
          {([['all', '전체'], ['visited', '가 본 곳'], ['again', '또 갈래요'], ['check', '확인 필요']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={tab === key} className={chip(tab === key)} onClick={() => setTab(key)}>
              {label}<span className="tabular-nums opacity-70">{tabs[key].length.toLocaleString()}</span>
            </button>
          ))}
        </div>
        {tab === 'check' && (
          <p className="m-0 text-sm text-fg-muted">네이버에 폐업이나 정보 변경으로 표시된 곳이에요. 폐업한 곳은 지도와 추천에 나오지 않아요.</p>
        )}
      </div>
      <PlaceList
        places={list} ratings={ratings} means={means} showGoogle={showGoogle} ratingsLoading={false} selectedPlaceId={null}
        onDetail={(p) => onOpenPlace(p, list)} origin={null} visited={visitedIds} verdicts={verdicts} resetKey={`${tab}|${text}`} emptyHint={hint} onRendered={onRendered}
      />
    </Page>
  );
}
