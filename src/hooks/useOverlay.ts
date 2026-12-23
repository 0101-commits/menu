import { useCallback, useEffect, useState } from 'react';

/** 지도 위에 여는 화면. 한 번에 하나만 열린다. */
export type Overlay = 'menu' | 'filter' | 'data' | 'now' | 'plan' | 'trip' | 'mine';

const overlayOf = (state: unknown): Overlay | null =>
  (state && typeof state === 'object' && 'overlay' in state ? (state as { overlay?: Overlay }).overlay : null) ?? null;

/**
 * 메뉴와 화면을 방문 기록에 한 칸으로 쌓는다. 휴대폰의 뒤로 가기가 앱을 나가지 않고 연 것을 닫는다.
 * 화면에서 가게를 열면 그 위에 가게가 한 칸 더 쌓이므로, 가게를 닫으면 보던 화면으로 돌아온다.
 */
export function useOverlay() {
  // 새로고침하면 화면은 닫힌 채 시작한다. 기록에 남은 표시도 지워 뒤로 가기가 헛돌지 않게 한다.
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  useEffect(() => {
    if (overlayOf(window.history.state)) window.history.replaceState({ ...window.history.state, overlay: undefined }, '');
    const onPopState = (event: PopStateEvent) => setOverlay(overlayOf(event.state));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const open = useCallback((next: Overlay) => {
    const state = { ...window.history.state, overlay: next };
    // 메뉴에서 화면으로 넘어갈 때는 덮어쓴다. 뒤로 한 번이면 지도다.
    if (overlayOf(window.history.state)) window.history.replaceState(state, '');
    else window.history.pushState(state, '');
    setOverlay(next);
  }, []);

  const close = useCallback(() => {
    if (overlayOf(window.history.state)) window.history.back();
    else setOverlay(null);
  }, []);

  return { overlay, open, close };
}
