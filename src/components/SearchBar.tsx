import { Loader2, Menu, Search, X } from 'lucide-react';
import { ICON_BUTTON } from './ui';

interface Props {
  query: string;
  onQueryChange: (v: string) => void;
  onSubmit: () => void;
  onClear: () => void;
  onMenu: () => void;
  busy: boolean;
  /** 지도 위에 떠 있는지(휴대폰). 패널 안(PC)에서는 그림자 대신 바탕색으로 구분한다. */
  floating: boolean;
}

export function SearchBar({ query, onQueryChange, onSubmit, onClear, onMenu, busy, floating }: Props) {
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
        onSubmit();
      }}
      className={`flex items-center h-[3.25rem] px-1 rounded-full focus-within:outline focus-within:outline-2 focus-within:outline-primary ${
        floating ? 'bg-surface shadow-[0_3px_12px_rgba(22,30,42,.2)]' : 'bg-surface-fill'
      }`}
    >
      <button type="button" onClick={onMenu} aria-label="메뉴 열기" aria-haspopup="dialog" className={ICON_BUTTON}>
        <Menu className="w-[1.375rem] h-[1.375rem]" aria-hidden="true" />
      </button>
      <input
        id="place-search"
        type="search"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder="장소, 지역, 메뉴 검색"
        aria-label="장소, 지역, 메뉴 검색"
        enterKeyHint="search"
        className="flex-1 min-w-0 h-full bg-transparent text-base text-fg placeholder:text-fg-muted outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {query && (
        <button type="button" onClick={onClear} aria-label="검색어 지우기" className={ICON_BUTTON}>
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      )}
      <button type="submit" aria-label="검색" className={ICON_BUTTON}>
        {busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Search className="w-5 h-5" aria-hidden="true" />}
      </button>
    </form>
  );
}
