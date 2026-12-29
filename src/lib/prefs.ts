// 고른 조건을 이 기기에 기억한다. 다음에 열 때 정렬과 음식 종류를 다시 고르지 않게.
// 주소에 조건이 있으면(북마크, 뒤로 가기) 주소가 이긴다.

import type { AppState } from './url-state';

const KEY = 'matpin-filters';
type Saved = Pick<AppState, 'cat' | 'sort' | 'min' | 'sit' | 'open'>;
const FIELDS: (keyof Saved)[] = ['cat', 'sort', 'min', 'sit', 'open'];

const strings = (value: unknown) => Array.isArray(value) && value.every((v) => typeof v === 'string') ? value : undefined;

export function readPrefs(): Saved {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return {};
    const value = raw as Record<string, unknown>;
    return {
      cat: strings(value.cat),
      sit: strings(value.sit),
      sort: value.sort === 'rating' || value.sort === 'reviews' || value.sort === 'distance' ? value.sort : undefined,
      min: typeof value.min === 'number' ? value.min : undefined,
      open: value.open === true || undefined,
    };
  } catch { return {}; }
}

export function writePrefs(state: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 프라이빗 모드 */ }
}

export function withPrefs(url: AppState): AppState {
  // 가게나 검색어가 적힌 주소는 받은 링크다. 내 조건을 섞으면 보낸 것이 안 보인다.
  if (url.place || url.q || url.near) return url;
  if (FIELDS.some((field) => url[field] !== undefined)) return url;
  return { ...url, ...readPrefs() };
}

const VIEW_KEY = 'matpin-view';
type View = Pick<AppState, 'c' | 'z'>;

/** 마지막으로 보던 지도 자리. 다음에 열면 그 자리에서 시작한다. */
export function readView(): View {
  try {
    const value = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null') as { lat?: unknown; lng?: unknown; z?: unknown } | null;
    if (!Number.isFinite(value?.lat) || !Number.isFinite(value?.lng) || !Number.isFinite(value?.z)) return {};
    return { c: { lat: value!.lat as number, lng: value!.lng as number }, z: value!.z as number };
  } catch { return {}; }
}

export function writeView(c: { lat: number; lng: number }, z: number) {
  try { localStorage.setItem(VIEW_KEY, JSON.stringify({ ...c, z })); } catch { /* 프라이빗 모드 */ }
}
