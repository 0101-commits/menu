export interface DataMeta {
  version: 1;
  generatedAt: string;
  /** 즐겨찾기를 네이버에서 마지막으로 받은 시각. 기록이 없으면 빠진다. */
  myplaceFetchedAt?: string;
  /** 평점을 마지막으로 다시 만든 시각. */
  ratingsAt?: string;
  places: {
    total: number;
    withKakaoId: number;
    withGoogleId: number;
    /** 네이버가 폐업으로 표시한 곳. 없으면 빠진다. */
    closed?: number;
    /** 네이버가 정보 변경으로 표시한 곳. 없으면 빠진다. */
    infoChanged?: number;
  };
  ratings: {
    total: number;
    withNaver: number;
    withKakao: number;
    withGoogle: number;
    withHours: number;
    withMenus: number;
  };
}

export type MetaState =
  | { status: 'loading'; data: null }
  | { status: 'ready'; data: DataMeta }
  | { status: 'error'; data: null };

export function formatMetaDate(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '기준일 알 수 없음';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(time));
}

export function coverage(value: number, total: number): string {
  if (total <= 0) return '0%';
  return `${((value / total) * 100).toFixed(1)}%`;
}

const STALE_DAYS = 14;

function seoulDay(time: number): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(time));
  return Date.parse(`${parts}T00:00:00Z`);
}

/** 즐겨찾기를 받은 지 며칠 지났는지(서울 날짜 기준). 기록이 없거나 오래되지 않았으면 null. */
export function favoritesStaleDays(meta: DataMeta, now: Date = new Date()): number | null {
  const fetched = meta.myplaceFetchedAt ? Date.parse(meta.myplaceFetchedAt) : NaN;
  if (!Number.isFinite(fetched)) return null;
  const days = Math.round((seoulDay(now.getTime()) - seoulDay(fetched)) / 86_400_000);
  return days > STALE_DAYS ? days : null;
}

export function formatMonthDay(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '날짜 알 수 없음';
  const [, month, day] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(time)).split('-');
  return `${Number(month)}월 ${Number(day)}일`;
}
