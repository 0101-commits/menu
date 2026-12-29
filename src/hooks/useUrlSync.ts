import { useCallback, useEffect, useRef } from 'react';
import type { Place } from '../types';
import type { AppState, SortKey } from '../lib/url-state';
import { readUrl, writeUrl } from '../lib/url-state';
import type { Near } from './useSearchState';
import type { RegionFilter } from '../lib/place-query';
import type { Snap } from '../components/ListPanel';

interface Options {
  initial: AppState;
  places: Place[];
  desktop: boolean;
  setSnap: React.Dispatch<React.SetStateAction<Snap>>;
  detailPlace: Place | null;
  setDetailPlace: React.Dispatch<React.SetStateAction<Place | null>>;
  setSelectedPlace: React.Dispatch<React.SetStateAction<Place | null>>;
  near: Near | null;
  radius: number;
  categories: string[];
  textFilter: string;
  sort: SortKey;
  openOnly: boolean;
  minScore: number | null;
  unvisitedOnly: boolean;
  againOnly: boolean;
  situations: string[];
  scope: 'map' | 'all';
  discover: boolean;
  mapCenter: { lat: number; lng: number } | null;
  mapLevel: number | null;
  follow: boolean;
  region: RegionFilter;
  /** 켜 두면 다음 뒤로 가기에서 주소의 가게를 다시 열지 않는다(「지도로 보기」). */
  skipRestoreRef: React.MutableRefObject<boolean>;
}

export function useUrlSync({
  initial, places, desktop, setSnap, detailPlace, setDetailPlace, setSelectedPlace,
  near, radius, categories, textFilter, sort, openOnly, minScore, unvisitedOnly, againOnly, situations, scope, discover,
  mapCenter, mapLevel, follow, region, skipRestoreRef,
}: Options) {
  const lastPlaceRef = useRef<string | undefined>(initial.place);
  const closingRef = useRef(false);
  const latestRef = useRef<AppState>(initial);

  useEffect(() => {
    const place = detailPlace?.placeId;
    // 주소에 적힌 가게는 장소 목록이 와야 열린다. 그 전에 쓰면 주소에서 가게가 지워지고 기록이 한 칸 더 쌓인다.
    if (!place && initial.place && lastPlaceRef.current === initial.place && !places.length) return;
    // 닫힌 상태에서 열 때만 쌓는다. 열린 채 다른 가게로 바뀌면(좌우 넘기기·지도에서 다른 가게) 덮어쓴다 —
    // 넘길 때마다 쌓으면 닫기(= 뒤로 가기)가 닫히지 않고 직전 가게로 돌아간다.
    const opened = Boolean(place) && !lastPlaceRef.current;
    lastPlaceRef.current = place;
    const state = {
      near: near?.label,
      ll: near ? { lat: near.lat, lng: near.lng } : undefined,
      r: near ? radius : undefined,
      cat: categories,
      q: textFilter || undefined,
      sort,
      open: openOnly,
      min: minScore ?? undefined,
      unvisited: unvisitedOnly || undefined,
      again: againOnly || undefined,
      sit: situations.length ? situations : undefined,
      place,
      all: scope === 'all' || undefined,
      discover: discover || undefined,
      c: mapCenter ?? undefined,
      z: mapLevel ?? undefined,
      follow: follow ? undefined : false,
    };
    latestRef.current = state;
    writeUrl(state, opened ? 'push' : 'replace');
    // initial 과 places 는 처음 여는 동안만 본다.
    // region은 아직 URL 스키마에 없지만 변경 시 현재 URL을 다시 정규화한다.
    void region;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, radius, categories, textFilter, sort, openOnly, minScore, unvisitedOnly, againOnly, situations, detailPlace,
    scope, discover, mapCenter, mapLevel, follow, region]);

  useEffect(() => {
    const onPopState = () => {
      closingRef.current = false;
      const state = readUrl();
      const hit = state.place && !skipRestoreRef.current ? places.find((place) => place.placeId === state.place) ?? null : null;
      skipRestoreRef.current = false;
      lastPlaceRef.current = hit?.placeId;
      setDetailPlace(hit);
      if (hit) {
        setSelectedPlace(hit);
        if (!desktop) setSnap('half');
      } else setSelectedPlace(null);
      // 되돌아간 주소에는 그사이 바꾼 조건이 없다. 가게만 주소를 따르고 조건은 지금 것으로 다시 적는다.
      // 그러지 않으면 필터를 닫은 뒤 새로고침했을 때 방금 고른 조건이 사라진다.
      writeUrl({ ...latestRef.current, place: hit?.placeId }, 'replace');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [places, desktop, setSnap, setDetailPlace, setSelectedPlace, skipRestoreRef]);

  return useCallback(() => {
    if (closingRef.current) return;
    if (window.history.state?.pushed) { closingRef.current = true; window.history.back(); return; }
    setDetailPlace(null);
    setSelectedPlace(null);
  }, [setDetailPlace, setSelectedPlace]);
}
