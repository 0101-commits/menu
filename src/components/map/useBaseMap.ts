import { useEffect, useMemo, useRef, useState } from 'react';
import type { Place } from '../../types';
import { loadKakao, type KakaoNS } from '../../lib/kakao';
import { distanceM } from '../../lib/geo';
import { nearbyRadiusForLevel } from '../../lib/map-geometry';
import { buildMarkerImages, type MarkerImages } from './markerImages';
import { createDotLayer, type DotLayer } from './dotLayer';
import type { KakaoObject, MapRuntime } from './types';

interface Options {
  places: Place[];
  initialView?: { c?: { lat: number; lng: number }; z?: number };
  onSelect: (place: Place | null) => void;
  onBoundsChange: (visible: Place[], center: { lat: number; lng: number }, level: number, view?: { lat: number; lng: number }, held?: boolean) => void;
  /** 지도를 덮는 것의 크기(px) */
  insets: { top: number; bottom: number; left: number };
  onClearDiscovery: () => void;
  /** 지도에 남긴 가게. 가린 가게는 「이 근처」 목록에도 넣지 않는다. */
  visibleIds: ReadonlySet<string> | null;
}

export function useBaseMap({ places, initialView, onSelect, onBoundsChange, onClearDiscovery, visibleIds, insets }: Options) {
  const mapEl = useRef<HTMLDivElement>(null);
  const kakaoRef = useRef<KakaoNS | null>(null);
  const mapRef = useRef<KakaoObject | null>(null);
  const imagesRef = useRef<MarkerImages | null>(null);
  const dotLayerRef = useRef<DotLayer | null>(null);
  const circleRef = useRef<KakaoObject | null>(null);
  const suppressClick = useRef(false);
  const holdView = useRef(false);
  const initialRef = useRef(initialView);
  const callbacks = useRef({ onSelect, onBoundsChange, places, onClearDiscovery, visibleIds, insets });
  callbacks.current = { onSelect, onBoundsChange, places, onClearDiscovery, visibleIds, insets };

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [nearby, setNearby] = useState<Place[] | null>(null);

  const runtime = useMemo<MapRuntime>(() => ({
    mapEl, kakaoRef, mapRef, imagesRef, dotLayerRef, circleRef, suppressClick, holdView,
  }), []);

  useEffect(() => {
    let cancelled = false;
    void loadKakao()
      .then((kakao) => {
        if (cancelled || !mapEl.current || mapRef.current) return;
        kakaoRef.current = kakao;
        imagesRef.current = buildMarkerImages(kakao);
        const first = places[0];
        const view = initialRef.current;
        const map = new kakao.maps.Map(mapEl.current, {
          center: new kakao.maps.LatLng(
            view?.c?.lat ?? first?.lat ?? 37.5665,
            view?.c?.lng ?? first?.lng ?? 126.978,
          ),
          level: view?.z ?? 7,
        });
        mapRef.current = map;
        // PC 에서는 왼쪽 목록이 카카오 표지와 축척을 덮는다. 가리면 안 되는 표지라 오른쪽 아래로 옮긴다.
        if (window.matchMedia('(min-width: 1100px)').matches) map.setCopyrightPosition(kakao.maps.CopyrightPosition.BOTTOMRIGHT, true);
        // 숫자 묶음(클러스터)은 쓰지 않는다. 축소해도 가게마다 제자리에 점으로 찍혀야
        // "어디에 몰려 있는지" 가 보인다(네이버 지도 방식).
        const dots = createDotLayer(kakao, map, mapEl.current, places);
        dotLayerRef.current = dots;

        kakao.maps.event.addListener(map, 'click', (event: KakaoObject) => {
          if (suppressClick.current) { suppressClick.current = false; return; }
          callbacks.current.onClearDiscovery();
          // 점을 정확히 눌렀거나 하나만 걸리면 그 가게, 촘촘한 곳에서 여럿이 애매하게 걸리면 고르게 목록으로.
          const hit = dots.hitTest(event.latLng);
          if (hit.direct || hit.places.length === 1) { setNearby(null); callbacks.current.onSelect(hit.places[0]); return; }
          if (hit.places.length) { setNearby(hit.places.slice(0, 12)); return; }
          const lat = event.latLng.getLat();
          const lng = event.latLng.getLng();
          const radius = nearbyRadiusForLevel(map.getLevel());
          const hits = callbacks.current.places.filter((place) =>
            (callbacks.current.visibleIds?.has(place.placeId) ?? true) && distanceM(lat, lng, place.lat, place.lng) < radius);
          if (hits.length) { setNearby(hits.slice(0, 12)); return; }
          setNearby(null);
          callbacks.current.onSelect(null);
        });

        // 캔버스 점은 마우스를 올려도 손 모양이 안 된다. 데스크톱에서 누를 수 있다는 걸 보여 준다.
        let hovering = false;
        kakao.maps.event.addListener(map, 'mousemove', (event: KakaoObject) => {
          const over = dots.hitTest(event.latLng).places.length > 0;
          if (over !== hovering) { hovering = over; map.setCursor(over ? 'pointer' : ''); }
        });
        // SDK 는 setCursor 값을 끄는 동안에도 쓴다. 점 위에서 끌기 시작하면 손 모양이 남으므로 되돌린다.
        kakao.maps.event.addListener(map, 'dragstart', () => {
          if (hovering) { hovering = false; map.setCursor(''); }
        });

        // 손으로 옮기거나 확대하면 다시 목록이 지도를 따라간다.
        const release = () => { holdView.current = false; };
        kakao.maps.event.addListener(map, 'dragstart', release);
        kakao.maps.event.addListener(map, 'zoom_start', release);

        /** 검색칸, 시트, 왼쪽 칸에 덮이지 않은 지도의 가운데. */
        const visibleCenter = () => {
          const element = mapEl.current;
          const projection = map.getProjection?.();
          if (!element || !projection) return undefined;
          const { top, bottom, left } = callbacks.current.insets;
          const height = element.clientHeight;
          const y = height - top - bottom < 60 ? height / 2 : (top + height - bottom) / 2;
          const point = projection.coordsFromContainerPoint(new kakao.maps.Point((left + element.clientWidth) / 2, y));
          return { lat: point.getLat(), lng: point.getLng() };
        };
        let reported = false;
        const reportBounds = () => {
          const bounds = map.getBounds();
          const center = map.getCenter();
          // 가게마다 LatLng 를 만들어 contain 에 넣으면 멈출 때마다 4,084개를 새로 만든다. 숫자로 비교한다.
          const sw = bounds.getSouthWest();
          const ne = bounds.getNorthEast();
          const [south, west, north, east] = [sw.getLat(), sw.getLng(), ne.getLat(), ne.getLng()];
          callbacks.current.onBoundsChange(
            callbacks.current.places.filter((place) =>
              place.lat >= south && place.lat <= north && place.lng >= west && place.lng <= east),
            { lat: center.getLat(), lng: center.getLng() },
            map.getLevel(),
            visibleCenter(),
            // 첫 목록은 언제나 만든다.
            reported && holdView.current,
          );
          reported = true;
        };
        kakao.maps.event.addListener(map, 'idle', reportBounds);
        setTimeout(reportBounds, 300);
        setStatus('ready');
      })
      .catch(() => { if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; };
  }, [places]);

  return { runtime, status, nearby, setNearby };
}
