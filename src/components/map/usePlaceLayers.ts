import { useCallback, useEffect, useRef } from 'react';
import type { Place } from '../../types';
import { levelForRadius } from '../../lib/geo';
import { visibleCenterShift } from '../../lib/map-geometry';
import type { KakaoObject, MapRuntime } from './types';
import type { MapFocus } from '../MapView';

interface Options {
  runtime: MapRuntime;
  status: 'loading' | 'ready' | 'error';
  /** 지도에 남길 가게. null 이면 전부다. */
  visibleIds: ReadonlySet<string> | null;
  scores: ReadonlyMap<string, number>;
  selectedPlace: Place | null;
  /** 지도 위를 덮는 검색창과 칩, 시트, 왼쪽 패널의 크기(px) */
  topInset: number;
  bottomInset: number;
  leftInset: number;
  focus: MapFocus | null;
  onClearTransient: () => void;
}

/** 고른 가게의 이름표. 검은 바탕이고 좌표가 아래 점의 한가운데에 오게 CSS 로 맞춘다. */
function selectedPin(place: Place, score: number | undefined): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'matpin-selected';
  const label = document.createElement('div');
  label.className = 'matpin-selected-name';
  const name = document.createElement('span');
  name.textContent = place.name;
  label.append(name);
  if (score != null) {
    const value = document.createElement('em');
    value.textContent = score.toFixed(1);
    label.append(value);
  }
  root.append(label);
  return root;
}

export function usePlaceLayers(options: Options) {
  const { runtime, status, visibleIds, scores, selectedPlace, topInset, bottomInset, leftInset, focus } = options;
  const overlay = useRef<KakaoObject | null>(null);

  useEffect(() => {
    if (status === 'ready') runtime.dotLayerRef.current?.setVisible(visibleIds);
  }, [visibleIds, status, runtime]);

  useEffect(() => {
    if (status === 'ready') runtime.dotLayerRef.current?.setInsets({ top: topInset, bottom: bottomInset, left: leftInset });
  }, [topInset, bottomInset, leftInset, status, runtime]);

  useEffect(() => {
    if (status === 'ready') runtime.dotLayerRef.current?.setScores(scores);
  }, [scores, status, runtime]);

  const centerOn = useCallback((position: KakaoObject) => {
    const kakao = runtime.kakaoRef.current;
    const map = runtime.mapRef.current;
    const element = runtime.mapEl.current;
    if (!kakao || !map || !element) return;
    map.setCenter(position);
    const shift = visibleCenterShift(element.getBoundingClientRect().height, { topInset, bottomInset, leftInset });
    const projection = map.getProjection?.();
    if (!projection || (!shift.x && !shift.y)) return;
    const point = projection.containerPointFromCoords(position);
    map.setCenter(projection.coordsFromContainerPoint(new kakao.maps.Point(point.x + shift.x, point.y + shift.y)));
  }, [runtime, topInset, bottomInset, leftInset]);

  useEffect(() => {
    const kakao = runtime.kakaoRef.current;
    const map = runtime.mapRef.current;
    if (!kakao || !map || status !== 'ready') return;
    overlay.current?.setMap(null);
    overlay.current = null;
    runtime.dotLayerRef.current?.setHidden(new Set(selectedPlace ? [selectedPlace.placeId] : []));
    if (!selectedPlace) return;
    options.onClearTransient();
    const position = new kakao.maps.LatLng(selectedPlace.lat, selectedPlace.lng);
    overlay.current = new kakao.maps.CustomOverlay({
      position, content: selectedPin(selectedPlace, scores.get(selectedPlace.placeId)), xAnchor: 0, yAnchor: 0, zIndex: 20, clickable: true,
    });
    overlay.current.setMap(map);
    // 가게가 바뀔 때만 핀을 다시 만든다. 지도 이동은 아래 effect 가 맡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPlace, status]);

  // 고른 가게가 바뀌거나 시트 높이가 바뀌면 보이는 지도 한가운데로 옮긴다.
  useEffect(() => {
    const kakao = runtime.kakaoRef.current;
    if (!kakao || !selectedPlace || status !== 'ready') return;
    runtime.holdView.current = true;
    centerOn(new kakao.maps.LatLng(selectedPlace.lat, selectedPlace.lng));
  }, [selectedPlace, status, runtime, centerOn]);

  useEffect(() => {
    const kakao = runtime.kakaoRef.current;
    const map = runtime.mapRef.current;
    if (!kakao || !map || !focus) return;
    runtime.holdView.current = false;
    runtime.circleRef.current?.setMap(null);
    runtime.circleRef.current = null;
    const center = new kakao.maps.LatLng(focus.lat, focus.lng);
    // 검색창, 시트, 왼쪽 패널에 덮이는 만큼 여백을 둔다.
    const pad = [topInset + 40, 40, bottomInset + 40, leftInset + 40] as const;
    if (focus.fit?.length === 1) {
      map.setLevel(4);
      centerOn(center);
    } else if (focus.fit?.length) {
      const bounds = new kakao.maps.LatLngBounds();
      for (const point of focus.fit) bounds.extend(new kakao.maps.LatLng(point.lat, point.lng));
      map.setBounds(bounds, ...pad);
    } else if (focus.radius > 0) {
      const circle = new kakao.maps.Circle({
        center,
        radius: focus.radius,
        strokeWeight: 2,
        strokeColor: '#5B6470',
        strokeOpacity: 0.7,
        strokeStyle: 'shortdash',
        fillColor: '#5B6470',
        fillOpacity: 0.05,
      });
      circle.setMap(map);
      runtime.circleRef.current = circle;
      const bounds = circle.getBounds?.();
      if (bounds) map.setBounds(bounds, ...pad.map((v) => v - 30));
      else { map.setLevel(levelForRadius(focus.radius)); centerOn(center); }
    } else {
      centerOn(center);
    }
    // 여백은 맞출 때 한 번 읽을 뿐이다. 시트 높이가 바뀔 때마다 다시 맞추지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, runtime, status]);
}
