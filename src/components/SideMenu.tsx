import { useEffect, useRef } from 'react';
import { ALargeSmall, Bookmark, CalendarDays, Clock, Download, MapPinned, Moon, Smartphone, X } from 'lucide-react';
import type { Overlay } from '../hooks/useOverlay';
import { ICON_BUTTON } from './ui';

interface Props {
  onClose: () => void;
  onOpen: (page: Overlay) => void;
  total: number;
  /** 저장한 곳이 가장 많은 지역 둘. 「서울 1,914곳, 경기 1,022곳」 */
  regions: string;
  visitCount: number;
  checkCount: number;
  largeText: boolean;
  onLargeText: () => void;
  dark: boolean;
  onDark: () => void;
  /** 설치할 수 있을 때만 준다 */
  onInstall?: () => void;
  /** 저장 목록을 오래 못 받았을 때 */
  stale: boolean;
}

const ITEM = 'w-full flex items-center gap-3.5 min-h-[3.25rem] px-3 rounded-xl text-left hover:bg-surface-pressed transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary';

export function SideMenu({ onClose, onOpen, total, regions, visitCount, checkCount, largeText, onLargeText, dark, onDark, onInstall, stale }: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector('button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { close.current(); return; }
      if (event.key !== 'Tab') return;
      const items = [...(dialog.current?.querySelectorAll<HTMLElement>('button') ?? [])];
      const edge = event.shiftKey ? items[0] : items[items.length - 1];
      if (document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? items[items.length - 1] : items[0]).focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus(); };
  }, []);

  const Item = (Icon: typeof Clock, title: string, note: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className={ITEM}>
      <Icon className="w-[1.375rem] h-[1.375rem] shrink-0 text-fg-muted" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block text-base font-semibold text-fg">{title}</span>
        {note && <span className="block text-[0.8125rem] text-fg-muted">{note}</span>}
      </span>
    </button>
  );
  const Switch = (Icon: typeof Clock, title: string, on: boolean, onClick: () => void) => (
    <button type="button" role="switch" aria-checked={on} onClick={onClick} className={ITEM}>
      <Icon className="w-[1.375rem] h-[1.375rem] shrink-0 text-fg-muted" aria-hidden="true" />
      <span className="flex-1 text-base font-semibold text-fg">{title}</span>
      <span aria-hidden="true" className={`w-11 h-6 p-0.5 rounded-full transition-colors ${on ? 'bg-fg' : 'bg-line-strong'}`}>
        <span className={`block w-5 h-5 rounded-full bg-surface transition-transform ${on ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/40 matpin-fade" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="메뉴"
        className="h-full w-[min(20.5rem,calc(100vw-3.5rem))] overflow-y-auto overscroll-contain bg-surface rounded-r-3xl px-3 pb-6 matpin-slide"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
      >
        <div className="flex items-center justify-between pl-3">
          <h2 className="m-0 text-2xl font-extrabold tracking-tight text-primary-fg">맛핀</h2>
          <button type="button" onClick={onClose} aria-label="메뉴 닫기" className={ICON_BUTTON}><X className="w-5 h-5" /></button>
        </div>
        <h3 className="m-0 mt-3 px-3 text-sm font-medium text-fg-muted">갈 곳 찾기</h3>
        {Item(Clock, '지금 갈 곳 추천', '근처에서 영업 중인 3곳', () => onOpen('now'))}
        {Item(CalendarDays, '약속 장소 찾기', '장소와 시각을 넣고 비교', () => onOpen('plan'))}
        {Item(MapPinned, '여행지별로 보기', regions, () => onOpen('trip'))}
        <h3 className="m-0 mt-4 px-3 text-sm font-medium text-fg-muted">내 기록</h3>
        {Item(Bookmark, '저장 목록', [`${total.toLocaleString()}곳`, `가 본 곳 ${visitCount.toLocaleString()}곳`, checkCount > 0 && `확인 필요 ${checkCount}곳`].filter(Boolean).join(', '), () => onOpen('mine'))}
        <h3 className="m-0 mt-4 px-3 text-sm font-medium text-fg-muted">설정</h3>
        {Switch(ALargeSmall, '글자 크게', largeText, onLargeText)}
        {Switch(Moon, '다크 모드', dark, onDark)}
        {Item(Download, '파일로 저장', stale ? '저장 목록을 오래 받지 못했어요' : '방문 기록 저장, 데이터 상태', () => onOpen('data'))}
        {onInstall && Item(Smartphone, '앱으로 설치', '홈 화면에서 바로 열기', onInstall)}
      </div>
    </div>
  );
}
