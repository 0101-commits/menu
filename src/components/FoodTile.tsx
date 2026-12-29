import { groupOfPlace } from '../lib/categories';
import type { Place } from '../types';

/** 음식 종류 아이콘. 지도 핀과 같은 그림이라 목록과 지도가 바로 이어진다. */
export function FoodTile({ place, size = 44 }: { place: Pick<Place, 'category' | 'mcidName'>; size?: number }) {
  const group = groupOfPlace(place);
  return (
    <span
      aria-hidden="true"
      className="grid place-items-center shrink-0"
      style={{ width: size, height: size, borderRadius: size * 0.3, background: group.tint }}
    >
      <FoodIcon color={group.color} icon={group.icon} size={Math.round(size * 0.56)} />
    </span>
  );
}

export function FoodIcon({ color, icon, size }: { color: string; icon: string; size: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      // 아이콘은 lib/categories.ts 에 적힌 고정 문자열이다. 외부 데이터가 섞이지 않는다.
      dangerouslySetInnerHTML={{ __html: icon }}
    />
  );
}
