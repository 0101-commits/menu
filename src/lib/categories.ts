// 음식 묶음. 지도 핀, 목록 아이콘, 위쪽 칩이 모두 이 묶음을 쓴다.
//
// 즐겨찾기 폴더에서 온 대분류(14종)만으로는 라멘과 초밥이 모두 「일식」이라 아이콘이 맞지 않는다.
// 그래서 묶음은 대분류와 네이버 업종(mcidName)을 함께 보고 정한다(groupOfPlace).
//
// 색은 카카오 지도 타일(항상 밝음) 위에서 구분되고 핀 레드(#c8362a, 「선택됨」 전용)와 겹치지 않게 골랐다.
// 데이터 인코딩이므로 라이트와 다크에서 같은 값을 쓴다.

import type { Place } from '../types';

/** 즐겨찾기 폴더에서 온 대분류. 검색어에 적힌 음식 종류를 알아볼 때 쓴다. */
export const CATEGORIES = [
  '한식', '분식', '국물', '면', '중식', '아시아',
  '구이', '술집', '해산물', '일식', '양식', '카페', '디저트', '기타',
] as const;

export interface CategoryGroup {
  key: string;
  label: string;
  /** 아이콘과 점의 진한 색 */
  color: string;
  /** 아이콘 뒤의 옅은 바탕 */
  tint: string;
  /** 24×24 선 아이콘의 안쪽 SVG. 화면(FoodTile)과 지도 캔버스가 같이 쓴다. */
  icon: string;
  members: string[];
}

export const CATEGORY_GROUPS: CategoryGroup[] = [
  {
    key: 'korean', label: '한식', color: '#96480F', tint: '#FBE9DC', members: ['한식', '국물'],
    icon: '<path d="M3.5 11.5h17a8.5 8.5 0 0 1-5 7.7v1.3h-7v-1.3a8.5 8.5 0 0 1-5-7.7z"/><path d="M7 11.5a5 5 0 0 1 10 0"/>',
  },
  {
    key: 'noodle', label: '면 요리', color: '#755700', tint: '#FAF0CC', members: ['면'],
    icon: '<path d="M3.5 12.5h17a8.5 8.5 0 0 1-5 7.2v.8h-7v-.8a8.5 8.5 0 0 1-5-7.2z"/><path d="M8 12.5V5M11.5 12.5V4.5M5 6l15-3"/>',
  },
  {
    key: 'meat', label: '고기', color: '#A3302A', tint: '#FBE3E0', members: ['구이'],
    icon: '<path d="M12 3.5c.5 3.5 5.5 5 5.5 10a5.5 5.5 0 0 1-11 0c0-2 1-3.2 2-4.2.3 1.5 1 2.2 1.8 2.5C10 8.5 10.5 5.5 12 3.5z"/>',
  },
  {
    key: 'western', label: '양식', color: '#1E6A4B', tint: '#DFF1E8', members: ['양식'],
    icon: '<path d="M4 10.5a8 6 0 0 1 16 0zM4 14h16M5 17.5h14a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 17.5z"/>',
  },
  {
    key: 'cafe', label: '카페', color: '#6B4530', tint: '#F0E6DF', members: ['카페', '디저트'],
    icon: '<path d="M5 9h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM17 10.5h1.5a2.3 2.3 0 0 1 0 4.6H17M9 3.5v2.5M13 3.5v2.5"/>',
  },
  {
    key: 'japanese', label: '일식', color: '#17616B', tint: '#DCF0F1', members: ['일식'],
    icon: '<path d="M12 5l8 12.5a1.7 1.7 0 0 1-1.5 2.5h-13A1.7 1.7 0 0 1 4 17.5z"/><path d="M9 20v-5h6v5"/>',
  },
  {
    key: 'chinese', label: '중식과 아시아', color: '#56610F', tint: '#EDF1D3', members: ['중식', '아시아'],
    icon: '<path d="M3 16.5c0-5 4-9 9-9s9 4 9 9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 7.5v4M8.5 8.5l1 3.5M15.5 8.5l-1 3.5"/>',
  },
  {
    key: 'bar', label: '술집', color: '#5442A6', tint: '#EAE6FA', members: ['술집'],
    icon: '<path d="M6 4h12l-1 6a5 5 0 0 1-10 0zM12 15v5M8.5 20h7"/>',
  },
  {
    key: 'seafood', label: '해산물', color: '#1A5F92', tint: '#DEEDF9', members: ['해산물'],
    icon: '<path d="M3.5 12c3-5 9-6 13-1.5L20.5 7v10l-4-3.5C12.5 18 6.5 17 3.5 12z"/><path d="M8 11.5v.2"/>',
  },
  {
    key: 'snack', label: '분식', color: '#A02C60', tint: '#FCE4ED', members: ['분식'],
    icon: '<path d="M4 20L20 4"/><circle cx="8" cy="16" r="2.6"/><circle cx="12" cy="12" r="2.6"/><circle cx="16" cy="8" r="2.6"/>',
  },
];

/** 어느 묶음에도 없는 대분류("기타")는 중립색으로 둔다. */
export const OTHER_GROUP: CategoryGroup = {
  key: 'other', label: '기타', color: '#56606C', tint: '#E9ECEF', members: ['기타'],
  icon: '<path d="M7 3.5v6a2 2 0 0 0 4 0v-6M9 11.5v9M16 3.5c-1.6 1-2.5 3-2.5 5.5s1 3.5 2.5 3.5zM16 12.5v8"/>',
};

export const ALL_GROUPS: CategoryGroup[] = [...CATEGORY_GROUPS, OTHER_GROUP];

const BY_KEY = new Map(ALL_GROUPS.map((group) => [group.key, group]));
const BY_CATEGORY = new Map<string, CategoryGroup>();
for (const group of ALL_GROUPS) for (const member of group.members) BY_CATEGORY.set(member, group);

/** 대분류 「일식」을 네이버 업종으로 나눈다. 여기 없는 업종(일식당, 돈가스, 덮밥, 카레)은 일식 그대로다. */
const JAPANESE_BY_KIND: [RegExp, string][] = [
  [/라면|우동|소바/, 'noodle'],
  [/이자카야/, 'bar'],
  [/초밥|생선회|참치/, 'seafood'],
];

export function groupOf(category: string): CategoryGroup {
  return BY_CATEGORY.get(category) ?? OTHER_GROUP;
}

export function groupOfPlace(place: Pick<Place, 'category' | 'mcidName'>): CategoryGroup {
  if (place.category === '일식') {
    const hit = JAPANESE_BY_KIND.find(([pattern]) => pattern.test(place.mcidName ?? ''));
    if (hit) return BY_KEY.get(hit[1])!;
  }
  return groupOf(place.category);
}

/**
 * 고른 음식 종류를 묶음 key 로 맞춘다. 예전 주소(cat=한식,분식)와 검색어에서 읽은 대분류도 받는다.
 * 모르는 값은 버린다 — 남겨 두면 아무 가게도 안 걸린다.
 */
export function toGroupKeys(values: readonly string[]): string[] {
  const keys = values.flatMap((value) => {
    if (BY_KEY.has(value)) return [value];
    const group = BY_CATEGORY.get(value);
    return group ? [group.key] : [];
  });
  return [...new Set(keys)];
}
