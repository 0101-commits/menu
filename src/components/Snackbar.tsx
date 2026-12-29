import { useEffect } from 'react';

export interface Snack { text: string; undo?: () => void; key: number }

/** 방금 한 일을 알리고 되돌릴 기회를 준다. 되돌릴 수 있으면 더 오래 둔다. */
export function Snackbar({ snack, onClose }: { snack: Snack | null; onClose: () => void }) {
  useEffect(() => {
    if (!snack) return;
    const timer = setTimeout(onClose, snack.undo ? 7000 : 3500);
    return () => clearTimeout(timer);
  }, [snack, onClose]);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-[110] flex justify-center px-4" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
      {snack && (
        <div key={snack.key} className="pointer-events-auto flex items-center gap-2 w-full max-w-md min-h-[3.25rem] pl-4 pr-2 rounded-2xl bg-fg text-fg-inverted shadow-xl matpin-fade">
          <p className="flex-1 m-0 text-[0.9375rem]">{snack.text}</p>
          {snack.undo && (
            <button type="button" onClick={() => { snack.undo!(); onClose(); }} className="min-h-11 px-3 rounded-xl text-[0.9375rem] font-bold underline underline-offset-4 focus-visible:outline focus-visible:outline-2">되돌리기</button>
          )}
        </div>
      )}
    </div>
  );
}
