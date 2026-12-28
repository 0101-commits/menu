import type { CSSProperties, ReactNode } from 'react';
import { BottomSheet } from '@seed-design/react';
import { X } from 'lucide-react';

/** 화면을 덮고 뒤를 못 만지게 하는 시트(필터). 지도와 함께 쓰는 목록 시트는 ListPanel 이다. */
export function Sheet({ open, onClose, title, footer, children }: {
  open: boolean; onClose: () => void; title: string; footer?: ReactNode; children: ReactNode;
}) {
  return (
    <BottomSheet.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      {/* SEED 기본 z-index(2)는 목록 시트(z-20) 아래에 깔린다. */}
      <BottomSheet.Positioner style={{ '--sheet-z-index': 100 } as CSSProperties}>
        <BottomSheet.Backdrop />
        <BottomSheet.Content style={{ width: '100%', minWidth: 0, maxHeight: '88svh', display: 'flex', flexDirection: 'column' }}>
          <BottomSheet.Header><BottomSheet.Title>{title}</BottomSheet.Title></BottomSheet.Header>
          <BottomSheet.Body style={{ minHeight: 0, flex: '1 1 auto', overflowY: 'auto', overscrollBehavior: 'contain' }}>{children}</BottomSheet.Body>
          {footer && <BottomSheet.Footer>{footer}</BottomSheet.Footer>}
          <BottomSheet.CloseButton aria-label="닫기" style={{ width: 44, height: 44 }}><X className="w-5 h-5" aria-hidden="true" /></BottomSheet.CloseButton>
        </BottomSheet.Content>
      </BottomSheet.Positioner>
    </BottomSheet.Root>
  );
}
