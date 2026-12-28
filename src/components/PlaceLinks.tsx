import type { Place } from '../types';
import { PRIMARY, SECONDARY } from './ui';

// 네이버·카카오·구글 지도로 보내는 버튼 묶음.
//
// 카카오는 place ID 를 알면 상세 페이지로 바로 보낸다. 매칭이 안 된 곳만 검색 URL 로 떨어진다.
// (예전에는 항상 검색 URL 이었다. REST 키를 번들에 넣지 않으려는 이유였는데,
//  이제 ID 를 빌드 타임에 붙이므로 키 없이도 딥링크가 된다.)

function kakaoUrl(place: Place) {
  return place.kakaoId
    ? `https://place.map.kakao.com/${place.kakaoId}`
    : `https://map.kakao.com/?q=${encodeURIComponent(`${place.name} ${place.address}`)}`;
}

function googleUrl(place: Place) {
  return place.googlePlaceId
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.name)}&query_place_id=${place.googlePlaceId}`
    : `https://www.google.com/maps/search/${encodeURIComponent(place.name)}/@${place.lat},${place.lng},17z`;
}

/** 가장 큰 버튼은 네이버. 저장한 곳이 네이버 즐겨찾기라 상세 정보가 가장 많다. */
export function PlaceLinks({ place }: { place: Place }) {
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <div className="grid grid-cols-2 gap-2">
      <a href={place.naverUrl} target="_blank" rel="noopener noreferrer" onClick={stop} className={`${PRIMARY} col-span-2`}>
        네이버 지도에서 열기
      </a>
      <a href={kakaoUrl(place)} target="_blank" rel="noopener noreferrer" onClick={stop} className={SECONDARY}>카카오맵</a>
      <a href={googleUrl(place)} target="_blank" rel="noopener noreferrer" onClick={stop} className={SECONDARY}>구글 지도</a>
    </div>
  );
}
