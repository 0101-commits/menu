// 여행지별로 보기. 시도 → 시군구 → 그 동네의 저장한 곳.

import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Place } from '../types';
import { countBy, shortSido, topNames } from '../lib/regions';
import { summarize } from '../lib/rating';
import { Page } from '../components/Page';
import { PlaceList } from '../components/PlaceList';
import { PRIMARY } from '../components/ui';
import type { PageProps } from './types';

interface Props extends PageProps { places: Place[]; onRendered: (places: Place[]) => void }

export function TripPage({ places, onRendered, ratings, means, visits, showGoogle, onOpenPlace, onShowOnMap, onBack, ...page }: Props) {
  const [sido, setSido] = useState('');
  const [sigungu, setSigungu] = useState('');

  const inSido = useMemo(() => sido ? places.filter((p) => p.sido === sido) : places, [places, sido]);
  const list = useMemo(() => {
    const score = (p: Place) => summarize(ratings[p.placeId], means).combined ?? -1;
    return inSido.filter((p) => !sigungu || p.sigungu === sigungu).map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s).map(({ p }) => p);
  }, [inSido, sigungu, ratings, means]);
  const groups = useMemo(() => countBy(inSido, sido ? 'sigungu' : 'sido').map((g) => ({
    ...g, top: sido ? topNames(g.places, ratings, means) : '',
  })), [inSido, sido, ratings, means]);

  const back = sigungu ? () => setSigungu('') : sido ? () => setSido('') : onBack;
  const shown = sigungu ? list : inSido;
  const visited = useMemo(() => new Set(Object.keys(visits)), [visits]);
  const verdicts = useMemo(() => new Map(Object.entries(visits).flatMap(([id, v]) => v.verdict ? [[id, v.verdict] as const] : [])), [visits]);

  return (
    <Page title="여행지별로 보기" onBack={back} {...page}>
      <h3 className="shrink-0 m-0 px-5 pb-3 text-[1.375rem] font-bold tracking-tight">
        {sido ? `${shortSido(sido)}${sigungu ? ` ${sigungu}` : ''}에 저장한 ${shown.length.toLocaleString()}곳` : '어디로 가세요?'}
      </h3>
      {/* 세종처럼 시군구가 없는 곳은 바로 가게를 보인다. */}
      {sigungu || (sido && !groups.length) ? (
        <PlaceList
          places={list} ratings={ratings} means={means} showGoogle={showGoogle} ratingsLoading={false} selectedPlaceId={null}
          onDetail={(p) => onOpenPlace(p, list)} origin={null} visited={visited} verdicts={verdicts} resetKey={`${sido}|${sigungu}`} onRendered={onRendered}
        />
      ) : (
        <ul className="flex-1 overflow-y-auto overscroll-contain m-0 p-0 list-none">
          {groups.map((g) => (
            <li key={g.name} className="border-b border-line-subtle last:border-0">
              <button
                type="button"
                onClick={() => (sido ? setSigungu(g.name) : setSido(g.name))}
                className="w-full flex items-center gap-3 min-h-14 px-5 py-2 text-left hover:bg-surface-pressed transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-base font-bold text-fg">{sido ? g.name : shortSido(g.name)}</span>
                  {g.top && <span className="block text-sm text-fg-muted truncate">{g.top}</span>}
                </span>
                <span className="shrink-0 text-fg-muted tabular-nums">{g.places.length.toLocaleString()}곳</span>
                <ChevronRight className="w-4 h-4 shrink-0 text-fg-muted" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {sido && (
        <div className="shrink-0 flex px-5 py-3 border-t border-line-subtle" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          <button type="button" className={PRIMARY} onClick={() => onShowOnMap(shown)}>지도로 보기</button>
        </div>
      )}
    </Page>
  );
}
