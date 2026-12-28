import type { MutableRefObject, RefObject } from 'react';
import type { KakaoNS } from '../../lib/kakao';
import type { MarkerImages } from './markerImages';
import type { DotLayer } from './dotLayer';

/* Kakao Maps SDK는 공식 TS 타입을 제공하지 않아 SDK 객체 경계에서만 unknown 대신 any를 허용한다. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type KakaoObject = any;

export interface MapRuntime {
  mapEl: RefObject<HTMLDivElement>;
  kakaoRef: MutableRefObject<KakaoNS | null>;
  mapRef: MutableRefObject<KakaoObject | null>;
  imagesRef: MutableRefObject<MarkerImages | null>;
  dotLayerRef: MutableRefObject<DotLayer | null>;
  circleRef: MutableRefObject<KakaoObject | null>;
  suppressClick: MutableRefObject<boolean>;
  /** 가게를 고르느라 지도를 옮긴 뒤. 손으로 옮기거나 다른 곳으로 보낼 때까지 목록을 그대로 둔다. */
  holdView: MutableRefObject<boolean>;
}
