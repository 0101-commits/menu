// 화면 상태를 URL 에 담는다.
//
// 예전에는 검색어·지역·선택한 가게가 전부 메모리에만 있어서 새로고침하면 사라지고
// 링크로 공유할 수도 없었다. 라우터 라이브러리를 넣을 만한 일이 아니라
// 파라미터 몇 개짜리 파서 하나로 끝낸다.
//
//   /?near=강남역&r=500&cat=일식,중식&sort=rating&open=1&min=4
//   /?place=1865051065
//   /?q=김밥

export type SortKey = 'distance' | 'rating' | 'reviews';

export interface AppState {
  /** 중심 장소 질의. "강남역" */
  near?: string;
  /**
   * 중심 좌표. near 와 함께 실어 두면 링크를 열 때 다시 지오코딩하지 않는다.
   * 같은 링크가 항상 같은 곳을 가리키고, 지도 SDK 가 늦거나 막혀도 범위가 복원된다.
   */
  ll?: { lat: number; lng: number };
  /** 반경(m) */
  r?: number;
  /** 대분류 필터 */
  cat?: string[];
  /** 자유 검색어 */
  q?: string;
  sort?: SortKey;
  /** 영업 중만 */
  open?: boolean;
  /** 최소 평점 */
  min?: number;
  /** 상황 칩(solo,talk,…). 모두 만족해야 한다. */
  sit?: string[];
  /** 안 가 본 곳만 */
  unvisited?: boolean;
  /** 「또 갈래」로 평가한 곳만 */
  again?: boolean;
  /** 선택한 가게의 네이버 placeId */
  place?: string;
  /** 전체에서 검색(지도 범위 무시) */
  all?: boolean;
  /** 발견 모드 */
  discover?: boolean;
  /**
   * 지도 중심. 검색 없이 지도만 끌어서 본 상태도 새로고침·공유로 복원하기 위한 것.
   * 이게 없어서, 당겨서 새로고침이 걸리면 보던 자리를 통째로 잃고 처음부터 찾아야 했다.
   */
  c?: { lat: number; lng: number };
  /** 지도 확대 단계(카카오 level). 중심만 복원하면 배율이 달라 다른 동네처럼 보인다. */
  z?: number;
  /**
   * 지도를 움직일 때 목록도 따라갈지. 기본은 따라간다(켬) — 주소에는 껐을 때만 `follow=0` 로 적는다.
   * 구글 지도의 "지도 이동 시 결과 업데이트" 체크박스와 같은 손잡이다.
   */
  follow?: boolean;
}

const SORTS: SortKey[] = ['distance', 'rating', 'reviews'];

export function readUrl(search: string = window.location.search): AppState {
  const p = new URLSearchParams(search);
  const num = (k: string) => {
    const v = Number(p.get(k));
    return Number.isFinite(v) && v > 0 ? v : undefined;
  };
  const sort = p.get('sort');
  const pair = (k: string) => {
    const v = (p.get(k) ?? '').split(',').map(Number);
    return v.length === 2 && Number.isFinite(v[0]) && Number.isFinite(v[1])
      ? { lat: v[0], lng: v[1] }
      : undefined;
  };
  const ll = (p.get('ll') ?? '').split(',').map(Number);
  return {
    near: p.get('near') || undefined,
    ll:
      ll.length === 2 && Number.isFinite(ll[0]) && Number.isFinite(ll[1])
        ? { lat: ll[0], lng: ll[1] }
        : undefined,
    r: num('r'),
    cat: p.get('cat')?.split(',').filter(Boolean),
    q: p.get('q') || undefined,
    sort: sort && (SORTS as string[]).includes(sort) ? (sort as SortKey) : undefined,
    open: p.get('open') === '1' || undefined,
    min: num('min'),
    sit: p.get('sit')?.split(',').filter(Boolean),
    unvisited: p.get('unvisited') === '1' || undefined,
    again: p.get('again') === '1' || undefined,
    place: p.get('place') || undefined,
    all: p.get('all') === '1' || undefined,
    discover: p.get('discover') === '1' || undefined,
    c: pair('c'),
    z: num('z'),
    // 없으면 켬. 껐을 때만 주소에 남긴다.
    follow: p.get('follow') === '0' ? false : undefined,
  };
}

export function toSearch(s: AppState): string {
  const p = new URLSearchParams();
  if (s.near) p.set('near', s.near);
  if (s.ll) p.set('ll', `${s.ll.lat.toFixed(6)},${s.ll.lng.toFixed(6)}`);
  if (s.r) p.set('r', String(s.r));
  if (s.cat?.length) p.set('cat', s.cat.join(','));
  if (s.q) p.set('q', s.q);
  if (s.sort && s.sort !== 'distance') p.set('sort', s.sort);
  if (s.open) p.set('open', '1');
  if (s.min) p.set('min', String(s.min));
  if (s.sit?.length) p.set('sit', s.sit.join(','));
  if (s.unvisited) p.set('unvisited', '1');
  if (s.again) p.set('again', '1');
  if (s.place) p.set('place', s.place);
  if (s.all) p.set('all', '1');
  if (s.discover) p.set('discover', '1');
  // 소수점 5자리면 약 1m 다. 더 적으면 주소가 길어지기만 한다.
  if (s.c) p.set('c', `${s.c.lat.toFixed(5)},${s.c.lng.toFixed(5)}`);
  if (s.z) p.set('z', String(s.z));
  if (s.follow === false) p.set('follow', '0');
  const q = p.toString();
  return q ? `?${q}` : window.location.pathname;
}

/**
 * 주소창을 갱신한다.
 * 검색어·필터는 replace(뒤로가기가 글자 하나마다 걸리면 못 쓴다),
 * 가게 선택은 push(뒤로가기로 목록에 돌아오는 게 자연스럽다).
 */
export function writeUrl(s: AppState, mode: 'push' | 'replace' = 'replace') {
  const url = toSearch(s);
  if (url === window.location.search || url === window.location.href) return;
  const overlay = window.history.state?.overlay;
  // pushed = 가게를 열며 쌓은 칸. overlay 와 함께 있으면 메뉴 화면 위에 연 가게다.
  if (mode === 'push') window.history.pushState({ ...s, overlay, pushed: true }, '', url);
  // 열어 둔 화면 표시(useOverlay)는 남긴다. 지우면 지도가 한 번 움직인 뒤 뒤로 가기로 화면이 안 닫힌다.
  else window.history.replaceState({ ...s, overlay, pushed: (s.place && window.history.state?.pushed) || undefined }, '', url);
}
