import { useCallback, useEffect, useRef, useState } from 'react';

/** 지도 위에 여는 화면. 한 번에 하나만 열린다. */
export type Overlay = 'menu' | 'filter' | 'data' | 'now' | 'plan' | 'trip' | 'mine';

const overlayOf = (state: unknown): Overlay | null =>
  (state && typeof state === 'object' && 'overlay' in state ? (state as { overlay?: Overlay }).overlay : null) ?? null;

/**
 * 메뉴와 화면을 방문 기록에 한 칸으로 쌓는다. 휴대폰의 뒤로 가기가 앱을 나가지 않고 연 것을 닫는다.
 * 화면에서 가게를 열면 그 위에 가게가 한 칸 더 쌓이므로, 가게를 닫으면 보던 화면으로 돌아온다.
 */
export function useOverlay() {
  // 새로고침해도 기록의 칸은 남으므로 화면도 다시 연다. 닫힌 채 시작하면 뒤로 가기가 한 번 헛돈다.
  const [overlay, setOverlay] = useState<Overlay | null>(() => overlayOf(window.history.state));
  /** 닫는 중. 빠르게 두 번 눌러도 앱 밖으로 나가지 않게 한다. */
  const closing = useRef(false);
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => { closing.current = false; setOverlay(overlayOf(event.state)); };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const open = useCallback((next: Overlay) => {
    const current = window.history.state;
    // 메뉴에서 화면으로 넘어갈 때는 덮어쓴다. 뒤로 한 번이면 지도다.
    if (overlayOf(current) && !current.pushed) window.history.replaceState({ ...current, overlay: next }, '');
    else window.history.pushState({ ...current, overlay: next, pushed: undefined }, '');
    setOverlay(next);
  }, []);

  const close = useCallback(() => {
    if (closing.current) return;
    const current = window.history.state;
    if (!overlayOf(current)) { setOverlay(null); return; }
    closing.current = true;
    // 화면 위에 가게까지 열려 있으면(PC) 두 칸을 함께 되돌린다. 하나만 되돌리면 화면 대신 가게가 닫힌다.
    window.history.go(current.pushed ? -2 : -1);
  }, []);

  return { overlay, open, close };
}
