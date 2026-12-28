// 검색창 아래 분류 줄. 휴대폰은 전체와 자주 쓰는 셋에 「더」를 두고, PC 는 모두 편다.

import { useEffect, useRef, useState } from 'react';
import { ALL_GROUPS } from '../lib/categories';
import { FoodIcon } from './FoodTile';
import { chip } from './ui';

interface Props {
  selected: string[];
  onChange: (next: string[]) => void;
  openOnly: boolean;
  onOpenOnlyChange: (v: boolean) => void;
  floating: boolean;
}

const QUICK = ['korean', 'japanese', 'cafe'];
const CELL = 'min-w-0 h-12 rounded-2xl text-base font-semibold truncate focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary';

export function CategoryBar({ selected, onChange, openOnly, onOpenOnlyChange, floating }: Props) {
  const [more, setMore] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = (key: string) =>
    onChange(selected.includes(key) ? selected.filter((v) => v !== key) : [...selected, key]);

  useEffect(() => {
    if (!more) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMore(false); };
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setMore(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown); };
  }, [more]);

  const openChip = (
    <button type="button" onClick={() => onOpenOnlyChange(!openOnly)} aria-pressed={openOnly} className={chip(openOnly)}>영업 중</button>
  );
  const groupChip = (group: (typeof ALL_GROUPS)[number]) => {
    const on = selected.includes(group.key);
    return (
      <button key={group.key} type="button" onClick={() => toggle(group.key)} aria-pressed={on} className={chip(on)}>
        <FoodIcon icon={group.icon} color={on ? 'currentColor' : group.color} size={17} />
        {group.label}
      </button>
    );
  };

  if (!floating) {
    return (
      <div role="group" aria-label="빠른 조건" className="flex flex-wrap gap-1.5 px-4 pt-2">
        {openChip}
        {ALL_GROUPS.map(groupChip)}
      </div>
    );
  }

  const rest = ALL_GROUPS.filter((group) => !QUICK.includes(group.key));
  const hidden = rest.filter((group) => selected.includes(group.key)).length + (openOnly ? 1 : 0);
  const cell = (on: boolean) => `${CELL} ${on ? 'bg-fg text-fg-inverted' : 'text-fg'}`;
  return (
    <div ref={root} className="px-3">
      <div role="group" aria-label="빠른 조건" className="grid grid-cols-5 bg-surface rounded-2xl shadow-[var(--matpin-shadow)]">
        <button type="button" onClick={() => onChange([])} aria-pressed={!selected.length} className={cell(!selected.length)}>전체</button>
        {QUICK.flatMap((key) => ALL_GROUPS.find((group) => group.key === key) ?? []).map((group) => (
          <button key={group.key} type="button" onClick={() => toggle(group.key)} aria-pressed={selected.includes(group.key)} className={cell(selected.includes(group.key))}>
            {group.label}
          </button>
        ))}
        <button type="button" onClick={() => setMore(!more)} aria-expanded={more} aria-label={hidden ? `분류 더 보기, ${hidden}개 켜짐` : '분류 더 보기'} className={cell(hidden > 0)}>
          {hidden > 0 ? `더 ${hidden}` : '더'}
        </button>
      </div>
      {more && (
        <div role="group" aria-label="분류 더 보기" className="mt-1.5 flex flex-wrap gap-1.5 p-3 bg-surface rounded-2xl shadow-[var(--matpin-shadow)]">
          {openChip}
          {rest.map(groupChip)}
        </div>
      )}
    </div>
  );
}
