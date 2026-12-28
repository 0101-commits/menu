import { Loader2, Menu, Search, SlidersHorizontal, X } from 'lucide-react';
import { ICON_BUTTON } from './ui';

interface Props {
  query: string;
  onQueryChange: (v: string) => void;
  onSubmit: () => void;
  onClear: () => void;
  onMenu: () => void;
  onFilter: () => void;
  /** 필터 안에서 켜 둔 조건 수 */
  filterCount: number;
  busy: boolean;
  /** 지도 위에 떠 있는지(휴대폰). 패널 안(PC)에서는 그림자 대신 바탕색으로 구분한다. */
  floating: boolean;
}

export function SearchBar({ query, onQueryChange, onSubmit, onClear, onMenu, onFilter, filterCount, busy, floating }: Props) {
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
        onSubmit();
      }}
      className={`flex items-center h-[3.375rem] px-1 rounded-2xl focus-within:outline focus-within:outline-2 focus-within:outline-primary ${
        floating ? 'bg-surface shadow-[var(--matpin-shadow)]' : 'bg-surface-fill'
      }`}
    >
      <button type="submit" aria-label="검색" className={ICON_BUTTON}>
        {busy ? <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Search className="w-[1.375rem] h-[1.375rem]" aria-hidden="true" />}
      </button>
      <input
        id="place-search"
        type="search"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder="가게나 동네 찾기"
        aria-label="장소, 지역, 메뉴 검색"
        enterKeyHint="search"
        className="flex-1 min-w-0 h-11 bg-transparent text-[1.0625rem] text-fg placeholder:text-fg-muted outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {query && (
        <button type="button" onClick={onClear} aria-label="검색어 지우기" className={ICON_BUTTON}>
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      )}
      <button type="button" onClick={onFilter} aria-haspopup="dialog" aria-label={filterCount ? `필터, ${filterCount}개 켜짐` : '필터'} className={`${ICON_BUTTON} relative`}>
        <SlidersHorizontal className="w-5 h-5" aria-hidden="true" />
        {filterCount > 0 && <span aria-hidden="true" className="absolute top-0.5 right-0.5 min-w-5 h-5 px-1 rounded-full bg-primary text-on-primary text-xs font-bold grid place-items-center">{filterCount}</span>}
      </button>
      <button type="button" onClick={onMenu} aria-label="메뉴 열기" aria-haspopup="dialog" className={ICON_BUTTON}>
        <Menu className="w-6 h-6" aria-hidden="true" />
      </button>
    </form>
  );
}
