import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ICON_BUTTON } from './ui';

/**
 * 메뉴에서 여는 화면. 휴대폰에서는 전체를 덮고, PC 에서는 왼쪽 목록 자리에 선다.
 * hidden 이면 가려 두기만 한다. 여기서 연 가게를 닫으면 입력과 결과가 그대로 있어야 하기 때문이다.
 */
export function Page({ title, onBack, desktop, hidden, children }: {
  title: string; onBack: () => void; desktop: boolean; hidden: boolean; children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <section
      aria-label={title}
      hidden={hidden}
      className={`${hidden ? '' : 'flex'} flex-col bg-surface text-fg ${
        desktop ? 'absolute left-4 top-4 bottom-4 z-30 w-96 rounded-2xl shadow-2xl overflow-hidden' : 'fixed inset-0 z-40'
      }`}
      style={desktop ? undefined : { paddingTop: 'env(safe-area-inset-top)' }}
    >
      <header className="shrink-0 flex items-center gap-1 h-14 px-1.5">
        <button type="button" onClick={onBack} aria-label="지도로 돌아가기" className={ICON_BUTTON}>
          <ArrowLeft className="w-[1.375rem] h-[1.375rem]" aria-hidden="true" />
        </button>
        <h2 ref={heading} tabIndex={-1} className="m-0 text-[1.0625rem] font-bold outline-none">{title}</h2>
      </header>
      {children}
    </section>
  );
}
