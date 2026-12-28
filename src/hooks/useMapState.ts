import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Place } from '../types';
import { listSignature } from '../lib/data';
import type { AppState } from '../lib/url-state';
import type { Snap } from '../components/ListPanel';

interface Options {
  initial: AppState;
  places: Place[];
  desktop: boolean;
  snap: Snap;
  setSnap: React.Dispatch<React.SetStateAction<Snap>>;
}

/** 열었던 목록 줄, 없으면 시트 손잡이(PC 는 검색칸)로. 이미 다른 곳에 초점이 있으면 두고 본다. */
function restoreFocus(from: { element: HTMLElement | null; placeId: string } | null) {
  const active = document.activeElement;
  if (active && active !== document.body && active.isConnected) return;
  const usable = (el: HTMLElement | null | undefined): el is HTMLElement =>
    Boolean(el && el !== document.body && el.isConnected && !el.closest('[hidden],[inert]'));
  const rows = from ? [...document.querySelectorAll<HTMLElement>(`li[data-place="${from.placeId.replace(/"/g, '')}"] > button`)] : [];
  const target = [from?.element, ...rows, document.querySelector<HTMLElement>('[data-sheet-handle]'), document.getElementById('place-search')].find(usable);
  target?.focus({ preventScroll: true });
  // 줄이 목록 밖이면 목록만 굴린다. 바깥 칸은 밀지 않는다.
  const list = target?.closest('ul');
  if (!target || !list) return;
  const offset = target.getBoundingClientRect().top - list.getBoundingClientRect().top;
  if (offset < 0 || offset + target.offsetHeight > list.clientHeight) list.scrollTop += offset;
}

export function useMapState({ initial, places, desktop, snap, setSnap }: Options) {
  // null은 지도가 아직 범위를 알려주지 않은 상태다. []와 합치면 목록 전탈락 회귀가 난다.
  const [visiblePlaces, setVisiblePlaces] = useState<Place[] | null>(null);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [mapLevel, setMapLevel] = useState<number | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [detailPlace, setDetailPlace] = useState<Place | null>(null);
  const [follow, setFollow] = useState(initial.follow !== false);
  const [pendingView, setPendingView] = useState<Place[] | null>(null);

  const detailOpen = useRef(false);
  /** 상세를 연 자리. 닫으면 초점을 여기로 돌려놓는다. */
  const opener = useRef<{ element: HTMLElement | null; placeId: string } | null>(null);
  /** 거리를 재는 기준. 덮이지 않고 보이는 지도의 가운데다. */
  const [viewCenter, setViewCenter] = useState<{ lat: number; lng: number } | null>(null);
  const handleDetail = useCallback((place: Place) => {
    if (!detailOpen.current) opener.current = { element: document.activeElement as HTMLElement | null, placeId: place.placeId };
    setSelectedPlace(place);
    setDetailPlace(place);
    // 아래 절반만 덮어 지도에서 고른 핀이 함께 보이게 한다. 이미 끝까지 올려 읽던 중이면 그대로 둔다.
    if (!desktop) setSnap((current) => current === 'full' && detailOpen.current ? 'full' : 'half');
  }, [desktop, setSnap]);

  // 상세를 닫으면 목록을 보던 높이로 되돌린다.
  const listSnap = useRef(snap);
  useEffect(() => {
    const wasOpen = detailOpen.current;
    detailOpen.current = Boolean(detailPlace);
    if (wasOpen && !detailPlace && !desktop) setSnap(listSnap.current);
    if (wasOpen && !detailPlace) requestAnimationFrame(() => restoreFocus(opener.current));
  }, [detailPlace, desktop, setSnap]);
  // 위 effect 다음에 둔다. 상세가 열리며 함께 바뀐 높이를 목록 높이로 잘못 기억하지 않는다.
  useEffect(() => { if (!detailOpen.current) listSnap.current = snap; }, [snap]);

  const restoredInitialPlace = useRef(false);
  useEffect(() => {
    if (restoredInitialPlace.current || !places.length) return;
    restoredInitialPlace.current = true;
    if (!initial.place) return;
    const hit = places.find((place) => place.placeId === initial.place);
    if (hit) handleDetail(hit);
  }, [initial.place, places, handleDetail]);

  const handleViewChange = useCallback((visible: Place[], center: { lat: number; lng: number }, level: number, view = center, held = false) => {
    setMapCenter(center);
    setMapLevel(level);
    // 가게를 고르느라 지도가 옮겨 간 것은 목록과 거리를 바꾸지 않는다.
    if (held) return;
    setViewCenter(view);
    if (follow) { setVisiblePlaces(visible); setPendingView(null); return; }
    setPendingView(visible);
  }, [follow]);

  const applyPendingView = useCallback(() => {
    if (pendingView) setVisiblePlaces(pendingView);
    setPendingView(null);
  }, [pendingView]);

  useEffect(() => {
    if (follow && pendingView) { setVisiblePlaces(pendingView); setPendingView(null); }
  }, [follow, pendingView]);

  const pendingDiffers = useMemo(
    () => Boolean(pendingView) && listSignature(pendingView!) !== listSignature(visiblePlaces ?? []),
    [pendingView, visiblePlaces],
  );

  return {
    visiblePlaces, setVisiblePlaces, viewCenter, mapCenter, mapLevel, selectedPlace, setSelectedPlace,
    detailPlace, setDetailPlace, follow, setFollow, pendingView, pendingDiffers,
    listSnap, handleDetail, handleViewChange, applyPendingView,
  };
}
