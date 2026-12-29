import type { KakaoNS } from '../../lib/kakao';
import type { KakaoObject } from './types';

// 저장한 가게는 dotLayer 캔버스가, 고른 가게는 usePlaceLayers 의 핀이 그린다.
// 여기 이미지는 카카오 마커로 따로 띄우는 것(주변 둘러보기에서 찾은 저장 안 한 가게)만.
function discoveredSvg() {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">' +
    '<circle cx="8" cy="8" r="6" fill="#fff" stroke="#6b7280" stroke-width="2" stroke-dasharray="2.6 2"/></svg>',
  )}`;
}

export interface MarkerImages {
  discovered: KakaoObject;
}

export function buildMarkerImages(kakao: KakaoNS): MarkerImages {
  return {
    discovered: new kakao.maps.MarkerImage(discoveredSvg(), new kakao.maps.Size(16, 16), {
      offset: new kakao.maps.Point(8, 8),
    }),
  };
}
