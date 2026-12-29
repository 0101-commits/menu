// 검색창 아래 칩 줄. 가장 자주 쓰는 「영업 중」과 음식 종류만 두고, 나머지 조건은 필터로 연다.

import { SlidersHorizontal } from 'lucide-react';
import { ALL_GROUPS } from '../lib/categories';
import { FoodIcon } from './FoodTile';
import { chip } from './ui';

interface Props {
  selected: string[];
  onChange: (next: string[]) => void;
  openOnly: boolean;
  onOpenOnlyChange: (v: boolean) => void;
  /** 필터 안에서 켜 둔 조건 수 */
  filterCount: number;
  onFilter: () => void;
  floating: boolean;
}

export function CategoryBar({ selected, onChange, openOnly, onOpenOnlyChange, filterCount, onFilter, floating }: Props) {
  const shape = (on: boolean) => `${chip(on)} ${floating ? 'border-transparent shadow-[0_2px_6px_rgba(22,30,42,.16)]' : ''}`;
  const toggle = (key: string) =>
    onChange(selected.includes(key) ? selected.filter((v) => v !== key) : [...selected, key]);
  return (
    <div role="group" aria-label="빠른 조건" className="flex items-center gap-2 px-3 py-1.5 overflow-x-auto scrollbar-hide">
      <button
        type="button"
        onClick={onFilter}
        aria-haspopup="dialog"
        aria-label={filterCount ? `필터, ${filterCount}개 켜짐` : '필터'}
        className={shape(filterCount > 0)}
      >
        <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
        {filterCount > 0 && <span className="tabular-nums">{filterCount}</span>}
      </button>
      <button type="button" onClick={() => onOpenOnlyChange(!openOnly)} aria-pressed={openOnly} className={shape(openOnly)}>
        <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[var(--matpin-open)]" />영업 중
      </button>
      {ALL_GROUPS.map((group) => {
        const on = selected.includes(group.key);
        return (
          <button key={group.key} type="button" onClick={() => toggle(group.key)} aria-pressed={on} className={shape(on)}>
            <FoodIcon icon={group.icon} color={on ? 'currentColor' : group.color} size={17} />
            {group.label}
          </button>
        );
      })}
    </div>
  );
}
