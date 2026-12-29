import type { ReactNode } from 'react';
import type { Place } from '../types';
import type { useSearchState } from '../hooks/useSearchState';
import { RegionPicker } from './RegionPicker';
import { Sheet } from './Sheet';
import { PRIMARY, SECONDARY, chip } from './ui';

const RADII = [300, 500, 1000, 2000];

interface Props {
  open: boolean;
  onClose: () => void;
  search: ReturnType<typeof useSearchState>;
  places: Place[];
  discover: boolean;
  onDiscoverChange: (v: boolean) => void;
  follow: boolean;
  onFollowChange: (v: boolean) => void;
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="py-3 border-b border-line-subtle last:border-0">
      <h3 className="m-0 mb-2 text-sm font-bold text-fg">{title}</h3>
      <div role="group" aria-label={title} className="flex flex-wrap gap-2">{children}</div>
      {note && <p className="m-0 mt-2 text-xs text-fg-muted">{note}</p>}
    </section>
  );
}

export function FilterSheet({ open, onClose, search, places, discover, onDiscoverChange, follow, onFollowChange }: Props) {
  const Toggle = (label: string, on: boolean, onClick: () => void, disabled = false) => (
    <button key={label} type="button" aria-pressed={on} disabled={disabled} onClick={onClick} className={`${chip(on)} disabled:opacity-40`}>{label}</button>
  );
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="필터"
      footer={(
        <div className="flex gap-2">
          <button type="button" className={SECONDARY} onClick={() => { search.resetFilters(); onDiscoverChange(false); }}>모두 지우기</button>
          <button type="button" className={PRIMARY} onClick={onClose}>{search.filtered.length.toLocaleString()}곳 보기</button>
        </div>
      )}
    >
      <Group title="정렬">
        {search.canSortDistance && Toggle('가까운 순', search.sort === 'distance', () => search.setSort('distance'))}
        {Toggle('평점 높은 순', search.sort === 'rating', () => search.setSort('rating'))}
        {Toggle('리뷰 많은 순', search.sort === 'reviews', () => search.setSort('reviews'))}
      </Group>
      <Group title="검색 범위">
        {search.near ? RADII.map((r) =>
          Toggle(`${search.near!.label}에서 ${r >= 1000 ? `${r / 1000}km` : `${r}m`}`, search.radius === r, () => search.setRadius(r))) : (
          <>
            {Toggle('보고 있는 지도', search.scope === 'map', () => search.setScope('map'))}
            {Toggle(`전체 ${places.length.toLocaleString()}곳`, search.scope === 'all', () => search.setScope('all'))}
          </>
        )}
      </Group>
      <Group title="조건">
        {Toggle('영업 중', search.openOnly, () => search.setOpenOnly(!search.openOnly), !search.hasHours)}
        {Toggle('종합 평점 4.0 이상', search.minScore === 4, () => search.setMinScore(search.minScore === 4 ? null : 4))}
        {Toggle('안 가 본 곳', search.unvisitedOnly, () => search.setUnvisitedOnly(!search.unvisitedOnly))}
        {Toggle('또 갈래요', search.againOnly, () => search.setAgainOnly(!search.againOnly))}
      </Group>
      <Group title="상황" note="혼밥, 대화, 모임, 특별한 날, 가성비는 네이버 방문자 리뷰에서 많이 꼽은 키워드로 골라요.">
        {search.situationChips.map((c) =>
          Toggle(`${c.label} ${c.count.toLocaleString()}`, c.on, () => search.toggleSituation(c.key), !c.on && c.count === 0))}
      </Group>
      <section className="pt-3">
        <h3 className="m-0 mb-2 text-sm font-bold text-fg">지역</h3>
        <div className="-mx-3"><RegionPicker places={places} {...search.region} onChange={search.setRegion} /></div>
      </section>
      <Group title="지도">
        {Toggle('주변 둘러보기', discover, () => onDiscoverChange(!discover))}
        {Toggle('지도 이동 시 목록 갱신', follow, () => onFollowChange(!follow))}
      </Group>
      <p className="m-0 pb-2 text-xs text-fg-muted">「주변 둘러보기」를 켜면 저장하지 않은 음식점도 지도에 점선 원으로 보여요.</p>
    </Sheet>
  );
}
