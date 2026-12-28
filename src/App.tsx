// 앱 조립 계층.
// 데이터·검색·지도·URL·발견·레이아웃의 상태 수명은 src/hooks에 있고,
// 여기서는 지도/목록/상세가 같은 상태를 보도록 연결한다.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, MapPin } from 'lucide-react';
import { MapView, type MapFocus } from './components/MapView';
import { PlaceList } from './components/PlaceList';
import { PlaceSheet } from './components/PlaceSheet';
import { CategoryBar } from './components/CategoryBar';
import { FilterSheet } from './components/FilterSheet';
import { ListPanel } from './components/ListPanel';
import { SearchBar } from './components/SearchBar';
import { SideMenu } from './components/SideMenu';
import { Snackbar, type Snack } from './components/Snackbar';
import { DataPanel } from './components/DataPanel';
import { TEXT_BUTTON } from './components/ui';
import { MinePage } from './pages/MinePage';
import { NowPage } from './pages/NowPage';
import { PlanPage } from './pages/PlanPage';
import { TripPage } from './pages/TripPage';
import type { PageProps } from './pages/types';
import { haversine } from './lib/geo';
import { highlightOf, keywordRates } from './lib/highlights';
import { openStatus } from './lib/hours';
import { locate } from './lib/locate';
import { leadEmptyAction, type EmptyActionKey } from './lib/place-query';
import { readView, withPrefs, writePrefs, writeView } from './lib/prefs';
import { summarize } from './lib/rating';
import { countBy, shortSido } from './lib/regions';
import { GOOGLE_ENABLED } from './lib/worker';
import { readUrl } from './lib/url-state';
import type { Place } from './types';
import { matchShared, readShare } from './lib/share';
import { useVisits } from './lib/visits';
import { promptInstall, useInstallState } from './lib/install';
import { useAppData } from './hooks/useAppData';
import { MAX_CANDIDATES, useCandidates } from './hooks/useCandidates';
import { useDiscovery } from './hooks/useDiscovery';
import { useLayoutState } from './hooks/useLayoutState';
import { useMapState } from './hooks/useMapState';
import { useOverlay, type Overlay } from './hooks/useOverlay';
import { useSearchState } from './hooks/useSearchState';
import { useUrlSync } from './hooks/useUrlSync';
import { favoritesStaleDays } from './lib/meta';

export default function App() {
  const initial = useRef(withPrefs(readUrl())).current;
  const initialView = useRef(initial.c ? { c: initial.c, z: initial.z } : readView()).current;
  const { overlay, open: openOverlay, close: closeOverlay } = useOverlay();
  const layout = useLayoutState();
  const installState = useInstallState();
  const { visits, toggle, restore, setNote, setVerdict, exportJson, importJson } = useVisits();
  const visitedIds = useMemo(() => new Set(Object.keys(visits)), [visits]);
  const verdicts = useMemo(() => new Map(
    Object.entries(visits).flatMap(([id, visit]) => visit.verdict ? [[id, visit.verdict] as const] : []),
  ), [visits]);
  const againIds = useMemo(
    () => new Set([...verdicts].filter(([, verdict]) => verdict === 'again').map(([id]) => id)),
    [verdicts],
  );
  const candidates = useCandidates();
  const [snack, setSnack] = useState<Snack | null>(null);
  const closeSnack = useCallback(() => setSnack(null), []);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);

  const data = useAppData();
  const favoritesStale = data.metaState.status === 'ready' && favoritesStaleDays(data.metaState.data) !== null;
  // 폐업 표시는 즐겨찾기와 평점 양쪽에서 온다. 여기서 하나로 합친다.
  const allPlaces = useMemo(
    () => data.places.map((place) => !place.closed && data.ratings[place.placeId]?.closed ? { ...place, closed: true } : place),
    [data.places, data.ratings],
  );
  // 폐업한 곳은 지도, 검색, 추천에서 뺀다. 저장 목록의 「확인 필요」에서만 보인다.
  const openPlaces = useMemo(() => allPlaces.filter((place) => !place.closed), [allPlaces]);
  const scores = useMemo(() => new Map(openPlaces.flatMap((place) => {
    const score = summarize(data.ratings[place.placeId], data.means).combined;
    return score == null ? [] : [[place.placeId, score] as const];
  })), [openPlaces, data.ratings, data.means]);
  const rates = useMemo(() => keywordRates(data.ratings), [data.ratings]);
  const map = useMapState({
    initial,
    places: data.places,
    desktop: layout.desktop,
    snap: layout.snap,
    setSnap: layout.setSnap,
  });
  const search = useSearchState({
    initial,
    places: openPlaces,
    ratings: data.ratings,
    means: data.means,
    visiblePlaces: map.visiblePlaces,
    mapCenter: map.viewCenter,
    me,
    visitedIds,
    againIds,
  });
  const discovery = useDiscovery({
    initial: Boolean(initial.discover),
    near: search.near,
    mapCenter: map.mapCenter,
    radius: search.radius,
  });

  const skipRestoreRef = useRef(false);
  const closeDetail = useUrlSync({
    skipRestoreRef,
    initial,
    places: allPlaces,
    desktop: layout.desktop,
    setSnap: layout.setSnap,
    detailPlace: map.detailPlace,
    setDetailPlace: map.setDetailPlace,
    setSelectedPlace: map.setSelectedPlace,
    near: search.near,
    radius: search.radius,
    categories: search.categories,
    textFilter: search.textFilter,
    sort: search.savedSort,
    openOnly: search.openOnly,
    minScore: search.minScore,
    unvisitedOnly: search.unvisitedOnly,
    againOnly: search.againOnly,
    situations: search.situations,
    scope: search.scope,
    discover: discovery.discover,
    mapCenter: map.mapCenter,
    mapLevel: map.mapLevel,
    follow: map.follow,
    region: search.region,
  });

  /** 메뉴 화면에서 「지도로 보기」로 가져온 가게. 있는 동안 지도와 목록에 이 가게들만 보인다. */
  const [spotlight, setSpotlight] = useState<Place[] | null>(null);
  // 문 연 곳을 먼저 보인다. 묶음 안에서는 고른 정렬 그대로다. 영업시간을 아는 곳이 하나도 없으면 나누지 않는다.
  const openList = useMemo(() => {
    const source = spotlight ?? search.filtered;
    const open: Place[] = [];
    const rest: Place[] = [];
    let known = false;
    for (const place of source) {
      const info = data.ratings[place.placeId];
      const { state } = openStatus(info?.hours, undefined, info?.hoursDay);
      if (state !== 'unknown') known = true;
      (state === 'open' || state === 'closing-soon' ? open : rest).push(place);
    }
    return known ? { places: [...open, ...rest], open: open.length } : { places: source, open: null };
  }, [spotlight, search.filtered, data.ratings]);
  const listed = openList.places;

  // 상세를 열 때의 목록을 붙잡아 두고 그 안에서 이전·다음으로 넘긴다. 넘길 때마다 지도가 그 가게로
  // 옮겨 가 목록이 다시 정렬되는데, 지금 목록을 그대로 쓰면 순서가 흔들려 봤던 가게로 되돌아간다.
  const detailListRef = useRef<Place[]>([]);
  const detailId = map.detailPlace?.placeId;
  const detailList = useMemo(() => {
    if (!detailId) return (detailListRef.current = []);
    if (!detailListRef.current.some((place) => place.placeId === detailId)) detailListRef.current = listed;
    return detailListRef.current;
    // 목록이 바뀔 때가 아니라 상세 가게가 바뀔 때만 다시 붙잡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailId]);
  const detailIndex = detailList.findIndex((place) => place.placeId === detailId);
  const detailNav = detailIndex < 0 || detailList.length < 2 ? undefined : {
    onPrev: detailIndex > 0 ? () => map.handleDetail(detailList[detailIndex - 1]) : undefined,
    onNext: detailIndex < detailList.length - 1 ? () => map.handleDetail(detailList[detailIndex + 1]) : undefined,
    position: `${detailIndex + 1}/${detailList.length}`,
  };

  // 다른 앱에서 「공유」로 열렸으면(manifest share_target) 받은 글에서 저장한 가게를 찾아 연다.
  // 없으면 그 이름으로 검색하고 발견 모드를 켜 — 저장 안 한 가게도 지도에 뜨게 한다.
  const shared = useRef(readShare()).current;
  const sharedDone = useRef(false);
  useEffect(() => {
    if (!shared || sharedDone.current || !data.places.length) return;
    sharedDone.current = true;
    const hit = matchShared(shared, data.places);
    if (hit?.kind === 'place') map.handleDetail(hit.place);
    else if (hit?.kind === 'search') { void search.runSearch(hit.text); discovery.setDiscover(true); }
    else search.setSearchNotice('공유한 내용에서 가게 이름을 찾지 못했어요. 이름으로 검색해 주세요.');
    // 장소 목록이 처음 들어왔을 때 한 번만.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.places]);

  const requestDetailGoogle = data.requestDetailGoogle;
  useEffect(() => { requestDetailGoogle(map.detailPlace); }, [requestDetailGoogle, map.detailPlace]);
  const requestDetails = data.requestDetails;
  useEffect(() => { if (map.detailPlace) requestDetails(); }, [requestDetails, map.detailPlace]);

  const { savedSort: sort, categories, minScore, situations, openOnly } = search;
  // 받은 링크를 열기만 했을 때 그 조건이 내 것으로 저장되지 않게, 직접 바꾼 뒤부터 저장한다.
  const openedWith = useRef<string | null>(null);
  useEffect(() => {
    const prefs = { sort, cat: categories, min: minScore ?? undefined, sit: situations, open: openOnly };
    const text = JSON.stringify(prefs);
    openedWith.current ??= text;
    if (openedWith.current === text) return;
    openedWith.current = '';
    writePrefs(prefs);
  }, [sort, categories, minScore, situations, openOnly]);
  useEffect(() => {
    if (map.mapCenter && map.mapLevel) writeView(map.mapCenter, map.mapLevel);
  }, [map.mapCenter, map.mapLevel]);

  const [fitFocus, setFitFocus] = useState<MapFocus | null>(null);
  const showOnMap = useCallback((places: Place[]) => {
    if (!places.length) return;
    setSpotlight(places);
    setFitFocus({
      lat: places.reduce((sum, p) => sum + p.lat, 0) / places.length,
      lng: places.reduce((sum, p) => sum + p.lng, 0) / places.length,
      radius: 0, key: Date.now(), fit: places.map((p) => ({ lat: p.lat, lng: p.lng })),
    });
    layout.setSnap('peek');
    skipRestoreRef.current = true;
    closeOverlay();
    // layout.setSnap 은 useState 의 setter 라 바뀌지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeOverlay]);

  const readMe = useCallback(() => locate().then((point) => { setMe(point); return point; }), []);
  const goToMe = useCallback(async () => {
    const point = await readMe();
    setFitFocus({ ...point, radius: 0, key: Date.now(), fit: [point] });
  }, [readMe]);
  // 위치 권한을 이미 준 사람이 자리를 정하지 않고 열면 현재 위치에서 시작한다. 묻는 창은 띄우지 않는다.
  useEffect(() => {
    if (initialView.c || initial.place || initial.near) return;
    void navigator.permissions?.query({ name: 'geolocation' })
      .then((permission) => { if (permission.state === 'granted') return goToMe(); })
      .catch(() => undefined);
    // 처음 한 번만.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleVisit = useCallback((placeId: string) => {
    const before = visits[placeId];
    toggle(placeId);
    if (before) setSnack({ text: '방문 기록을 지웠어요', undo: () => restore(placeId, before), key: Date.now() });
  }, [visits, toggle, restore]);
  const toggleCandidate = (placeId: string) => {
    const had = candidates.ids.includes(placeId);
    const ok = candidates.toggle(placeId);
    setSnack({
      text: !ok ? `약속 후보는 ${MAX_CANDIDATES}곳까지 담을 수 있어요` : had ? '약속 후보에서 뺐어요' : '약속 후보에 담았어요. 메뉴의 「약속 장소 찾기」에서 비교해 보세요.',
      key: Date.now(),
    });
  };
  const candidatePlaces = useMemo(
    () => candidates.ids.flatMap((id) => openPlaces.find((place) => place.placeId === id) ?? []),
    [candidates.ids, openPlaces],
  );
  // 담아 둔 뒤 폐업했거나 즐겨찾기에서 지운 곳은 후보에서도 뺀다. 남겨 두면 보이지 않는 채 자리만 차지한다.
  const { ids: candidateIds, toggle: dropCandidate } = candidates;
  useEffect(() => {
    if (!openPlaces.length) return;
    const gone = candidateIds.find((id) => !openPlaces.some((place) => place.placeId === id));
    if (gone) dropCandidate(gone);
  }, [candidateIds, dropCandidate, openPlaces]);

  /** 메뉴의 화면을 연다. 보던 가게는 접는다. 두면 새 화면이 그 뒤에 가려진다. 뒤로 가면 다시 열린다. */
  const openPage = (next: Overlay) => {
    openOverlay(next);
    if (next === 'menu' || next === 'filter' || next === 'data') return;
    map.setDetailPlace(null);
    map.setSelectedPlace(null);
  };

  const spotlightIds = useMemo(() => spotlight && new Set(spotlight.map((p) => p.placeId)), [spotlight]);
  const filtering = search.activeFilters || Boolean(search.textFilter.trim());
  const filteredIds = useMemo(
    () => filtering ? new Set(search.allFiltered.map((place) => place.placeId)) : null,
    [filtering, search.allFiltered],
  );
  const menuRegions = useMemo(
    () => countBy(openPlaces, 'sido').slice(0, 2).map((r) => `${shortSido(r.name)} ${r.places.length.toLocaleString()}곳`).join(', '),
    [openPlaces],
  );

  const emptyHint = (() => {
    // 검색어로 못 찾은 것이면 검색어 이야기만 한다. 지도 이야기와 섞지 않는다.
    if (search.textFilter.trim() && search.emptyReason !== 'filters' && search.emptyReason !== 'near') {
      return `검색한 「${search.textFilter.trim()}」에 맞는 가게가 없어요. 다른 이름이나 메뉴로 검색해 보세요.`;
    }
    if (search.emptyReason === 'near') {
      const distance = search.radius >= 1000 ? `${search.radius / 1000}km` : `${search.radius}m`;
      return `${search.near?.label ?? '선택한 위치'} 반경 ${distance} 안에 저장한 곳이 없어요.`;
    }
    if (search.emptyReason === 'filters') return '고른 조건을 줄이면 더 나와요.';
    if (search.emptyReason === 'map') return '지도를 옮기거나 축소해 보세요.';
    if (search.emptyReason === 'search') return '다른 이름이나 메뉴로 검색해 보세요.';
    return undefined;
  })();

  const actionList: { key: EmptyActionKey; label: string; onClick: () => void }[] = [];
  if (search.near && search.radius < 2000) actionList.push({ key: 'widen', label: '더 넓게 찾기', onClick: search.widenRadius });
  if (search.activeFilters) actionList.push({ key: 'reset', label: '조건 모두 지우기', onClick: search.resetFilters });
  if (!search.near && search.scope === 'map') actionList.push({ key: 'scope', label: '전체에서 보기', onClick: () => search.setScope('all') });
  if (search.textFilter.trim()) actionList.push({ key: 'clear', label: '검색어 지우기', onClick: search.clearSearch });
  if (search.near) actionList.push({
    key: 'all',
    label: '전체에서 보기',
    onClick: () => { search.clearNear(); search.setScope('all'); },
  });
  // 원인을 푸는 버튼을 맨 앞에 둔다(조건 때문이면 「조건 모두 지우기」가 먼저).
  const ordered = leadEmptyAction(actionList, search.emptyReason);
  // 검색어로 못 찾았을 때는 검색어를 지우는 버튼이 먼저다.
  const byText = Boolean(search.textFilter.trim()) && search.emptyReason !== 'filters' && search.emptyReason !== 'near';
  const emptyActions = byText ? [...ordered].sort((x, y) => Number(y.label === '검색어 지우기') - Number(x.label === '검색어 지우기')) : ordered;

  const resetKey = [
    search.sort, search.textFilter, search.categories.join('|'), search.openOnly, search.minScore,
    search.unvisitedOnly, search.againOnly, search.situations.join('|'), search.region.sido, search.region.sigungu, search.region.dong,
    search.near?.label ?? '', search.radius, search.scope, discovery.discover,
  ].join(',');

  // 조건이나 검색을 바꾸면 가져온 가게 대신 다시 전체에서 찾는다.
  useEffect(() => { setSpotlight(null); }, [resetKey]);
  // 위치 검색이 바뀌면 그쪽 범위가 지도를 이끈다.
  useEffect(() => { setFitFocus(null); }, [search.focus]);

  // 찾은 가게가 지금 지도에 하나도 없으면 그 가게들이 보이는 곳으로 옮긴다.
  const [searchedAt, setSearchedAt] = useState(0);
  useEffect(() => {
    const found = search.allFiltered;
    if (!searchedAt || search.near || search.filtered.length || !found.length || found.length > 50) return;
    setFitFocus({ lat: found[0].lat, lng: found[0].lng, radius: 0, key: searchedAt, fit: found.map((p) => ({ lat: p.lat, lng: p.lng })) });
    // 검색을 누른 때에만. 지도를 미는 동안에는 끌고 가지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchedAt]);

  const filterCount = (search.minScore != null ? 1 : 0) + (search.unvisitedOnly ? 1 : 0) + (search.againOnly ? 1 : 0)
    + search.situations.length + (search.region.sido ? 1 : 0) + (discovery.discover ? 1 : 0) + (search.scope === 'all' ? 1 : 0);
  const sortLabel = search.sort === 'distance' ? '가까운 순' : search.sort === 'rating' ? '평점 높은 순' : '리뷰 많은 순';
  const distanceFrom = search.near?.label ?? (me ? '현재 위치' : '보던 지도의 가운데');
  const distanceTo = (place: Place) => search.distanceOrigin
    ? haversine(search.distanceOrigin.lat, search.distanceOrigin.lng, place.lat, place.lng) : undefined;

  const searchBar = (
    <SearchBar
      query={search.query}
      onQueryChange={search.handleQueryChange}
      onSubmit={() => { void search.runSearch().then(() => setSearchedAt(Date.now())); if (!layout.desktop) { if (map.detailPlace) { map.listSnap.current = 'half'; closeDetail(); } layout.setSnap('half'); } }}
      onClear={() => { search.handleQueryChange(''); search.clearSearch(); }}
      onMenu={() => openOverlay('menu')}
      onFilter={() => openOverlay('filter')}
      filterCount={filterCount}
      busy={search.geocoding}
      floating={!layout.desktop}
    />
  );
  const chips = (
    <CategoryBar
      selected={search.categories}
      onChange={search.setCategories}
      openOnly={search.openOnly}
      onOpenOnlyChange={search.setOpenOnly}
      floating={!layout.desktop}
    />
  );
  const detail = map.detailPlace && (
    <PlaceSheet
      place={map.detailPlace}
      ratings={data.ratings[map.detailPlace.placeId]}
      details={data.details[map.detailPlace.placeId]}
      means={data.means}
      googleEnabled={GOOGLE_ENABLED}
      distanceKm={search.origin ? distanceTo(map.detailPlace) : undefined}
      highlight={highlightOf(data.ratings[map.detailPlace.placeId], rates)}
      candidate={candidates.ids.includes(map.detailPlace.placeId)}
      onToggleCandidate={toggleCandidate}
      onClose={closeDetail}
      visit={visits[map.detailPlace.placeId]}
      onToggleVisit={toggleVisit}
      onNote={setNote}
      onVerdict={setVerdict}
      nav={detailNav}
    />
  );
  const page: PageProps = {
    desktop: layout.desktop, hidden: !layout.desktop && Boolean(map.detailPlace), onBack: closeOverlay,
    onOpenPlace: (place, list) => { detailListRef.current = list; map.handleDetail(place); }, onShowOnMap: showOnMap,
    ratings: data.ratings, means: data.means, visits, showGoogle: data.googleReady,
  };
  const closedCount = allPlaces.length - openPlaces.length;

  // 휴대폰에서 화면이 지도를 다 덮는 동안 뒤쪽은 초점도 화면 읽기도 닿지 않게 한다.
  const covered = !layout.desktop && !map.detailPlace && ['now', 'plan', 'trip', 'mine'].includes(overlay ?? '');

  return (
    <div className="h-[100svh] w-screen overflow-hidden relative bg-surface-sunken text-fg">
      <div className="contents" {...(covered ? { inert: '' } : {})}>
      <div className="absolute inset-0 isolate">
        {data.dataState === 'ready' && (
          <MapView
            places={openPlaces}
            visibleIds={spotlightIds ?? filteredIds}
            scores={scores}
            selectedPlace={map.selectedPlace}
            onSelect={(place) => { if (place) map.handleDetail(place); else if (map.detailPlace) closeDetail(); }}
            onBoundsChange={map.handleViewChange}
            focus={fitFocus ?? search.focus}
            discovered={discovery.discovered}
            discoveredRatings={discovery.discoveredRatings}
            onDiscoveredOpen={discovery.onDiscoveredOpen}
            discoverFailed={discovery.discoverFailed}
            discoverUnavailable={discovery.discoverUnavailable}
            me={me}
            onLocate={goToMe}
            topInset={layout.desktop ? 0 : map.detailPlace ? 74 : 132}
            bottomInset={layout.bottomInset}
            // 목록 w-[400px], 상세 left-[400px]+w-[380px] → 780 (아래 aside 와 같이 바꿀 것)
            leftInset={layout.desktop ? (map.detailPlace ? 780 : 400) : 0}
            initialView={initialView}
          />
        )}
      </div>

      {map.pendingDiffers && (
        <button
          type="button"
          onClick={map.applyPendingView}
          className="absolute z-30 left-1/2 -translate-x-1/2 flex items-center gap-1.5 bg-surface-raised text-fg shadow-[var(--matpin-shadow)] px-4 min-h-11 rounded-[14px] text-sm whitespace-nowrap font-semibold hover:bg-surface-pressed transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          style={{ top: layout.desktop ? 16 : 'calc(env(safe-area-inset-top) + 8.5rem)' }}
        >
          <MapPin className="w-4 h-4 text-primary-fg" aria-hidden="true" />
          이 지도에서 다시 찾기
          <span className="text-xs font-normal text-fg-muted tabular-nums">{map.pendingView?.length.toLocaleString()}곳</span>
        </button>
      )}

      {!layout.desktop && (
        <div className="absolute inset-x-0 top-0 z-10 pointer-events-none" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}>
          <div className="px-3 pointer-events-auto">{searchBar}</div>
          {/* 가게 정보를 볼 때는 지도가 좁으므로 칩을 접는다. */}
          {!map.detailPlace && <div className="pt-2 pointer-events-auto">{chips}</div>}
        </div>
      )}

      <ListPanel
        snap={layout.snap}
        onSnapChange={layout.setSnap}
        desktop={layout.desktop}
        title={!layout.desktop && map.detailPlace ? undefined : (
          <>
            {layout.desktop && <div className="shrink-0 px-3 pt-3">{searchBar}</div>}
            {layout.desktop && <div className="shrink-0">{chips}</div>}
            <header className="shrink-0 px-4 pb-1">
              <div className="flex items-center justify-between gap-2 min-h-11">
                <h1 className="m-0 text-xl font-extrabold tracking-tight text-fg truncate" aria-live="polite" aria-atomic="true">
                  {openList.open != null ? (spotlight ? '표시한 곳 중 문 연 곳' : search.near ? `${search.near.label} 근처 문 연 곳` : search.scope === 'all' ? '전체에서 문 연 곳' : '지금 문 연 곳') : spotlight ? '지도에 표시한' : search.near ? `${search.near.label} 근처` : search.scope === 'all' ? '저장한 곳 전체' : '이 지도에 저장한'} {(openList.open ?? listed.length).toLocaleString()}곳
                </h1>
                {spotlight ? (
                  <button type="button" data-nodrag className={`${TEXT_BUTTON} -mr-2 shrink-0`} onClick={() => setSpotlight(null)}>모두 보기</button>
                ) : (
                  <button type="button" data-nodrag className={`${TEXT_BUTTON} -mr-2 shrink-0`} onClick={() => openOverlay('filter')} aria-label={`정렬 바꾸기, 지금은 ${sortLabel}`}>{sortLabel}</button>
                )}
              </div>
              {(layout.desktop || layout.snap !== 'peek') && (
                <p className="m-0 -mt-1 pb-1 text-sm text-fg-muted">
                  {openList.open != null && `${spotlight ? '지도에 표시한' : search.near ? `${search.near.label} 근처` : search.scope === 'all' ? '저장한' : '이 지도의'} ${listed.length.toLocaleString()}곳, `}거리는 {distanceFrom}에서 잰 값
                </p>
              )}
            </header>
          </>
        )}
      >
        {!layout.desktop && detail ? detail : (
          <>
            {search.searchNotice && (
              <p className="shrink-0 m-0 px-4 py-2.5 text-sm text-[var(--matpin-closing)] bg-surface-fill" role="status" aria-live="polite">
                {search.searchNotice}
              </p>
            )}

            {!spotlight && search.outsideCount > 0 && (
              <p className="shrink-0 m-0 pl-4 pr-2 text-sm text-fg-muted bg-surface-fill flex items-center justify-between gap-2">
                <span>지도 밖에 {search.outsideCount.toLocaleString()}곳 더 있어요</span>
                <button type="button" onClick={() => search.setScope('all')} className={`${TEXT_BUTTON} shrink-0`}>전체에서 보기</button>
              </p>
            )}

            {data.dataState === 'loading' ? (
              <div className="flex-1 grid place-items-center" role="status">
                <Loader2 className="w-6 h-6 animate-spin motion-reduce:animate-none text-primary-fg" aria-hidden="true" />
                <span className="sr-only">맛집 목록을 불러오는 중</span>
              </div>
            ) : data.dataState === 'error' ? (
              <div className="flex-1 grid place-content-center justify-items-center gap-3 p-4 text-center" role="alert">
                <p className="text-sm text-fg-muted m-0">저장한 곳을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</p>
                <button type="button" className="min-h-11 px-4 rounded-[14px] bg-primary-weak text-sm font-bold text-fg" onClick={() => window.location.reload()}>다시 시도</button>
              </div>
            ) : (
              <PlaceList
                places={listed}
                divider={openList.open != null && openList.open < listed.length ? { at: openList.open, label: `지금 닫았거나 영업시간을 모르는 곳 ${(listed.length - openList.open).toLocaleString()}곳` } : undefined}
                ratings={data.ratings}
                means={data.means}
                showGoogle={data.googleReady}
                ratingsLoading={data.ratingsLoading}
                selectedPlaceId={map.selectedPlace?.placeId ?? null}
                autoScroll={layout.desktop}
                onRendered={data.requestGoogle}
                resetKey={resetKey}
                onDetail={map.handleDetail}
                origin={search.distanceOrigin}
                visited={visitedIds}
                verdicts={verdicts}
                emptyHint={emptyHint}
                emptyActions={emptyActions}
              />
            )}
          </>
        )}
      </ListPanel>
      </div>

      {layout.desktop && detail && (
        <aside aria-label="가게 정보" className="absolute left-[400px] top-0 bottom-0 z-20 w-[380px] flex flex-col bg-surface border-r border-line overflow-hidden pt-3">
          {detail}
        </aside>
      )}

      {overlay === 'now' && <NowPage {...page} places={openPlaces} rates={rates} onLocate={readMe} mapCenter={map.mapCenter} />}
      {overlay === 'plan' && <PlanPage {...page} places={openPlaces} candidates={candidatePlaces} onRemoveCandidate={toggleCandidate} mapCenter={map.mapCenter} />}
      {overlay === 'trip' && <TripPage {...page} places={openPlaces} onRendered={data.requestGoogle} />}
      {overlay === 'mine' && <MinePage {...page} places={allPlaces} closedCount={closedCount} me={me} onRendered={data.requestGoogle} />}

      {overlay === 'menu' && (
        <SideMenu
          onClose={closeOverlay}
          onOpen={openPage}
          total={openPlaces.length}
          regions={menuRegions}
          visitCount={visitedIds.size}
          checkCount={allPlaces.filter((place) => place.closed || place.infoChanged).length}
          largeText={layout.largeText}
          onLargeText={layout.toggleLargeText}
          dark={layout.colorScheme === 'dark'}
          onDark={layout.toggleColorScheme}
          onInstall={installState === 'ready' ? () => { void promptInstall(); } : undefined}
          stale={favoritesStale}
        />
      )}

      <FilterSheet
        open={overlay === 'filter'}
        onClose={closeOverlay}
        search={search}
        places={openPlaces}
        discover={discovery.discover}
        onDiscoverChange={discovery.setDiscover}
        follow={map.follow}
        onFollowChange={map.setFollow}
      />

      <DataPanel
        open={overlay === 'data'}
        onClose={closeOverlay}
        meta={data.metaState}
        openCount={data.dataState === 'ready' ? openPlaces.length : undefined}
        visitCount={visitedIds.size}
        onExport={exportJson}
        onImport={importJson}
      />

      <Snackbar snack={snack} onClose={closeSnack} />
    </div>
  );
}
