import { useEffect, useState } from 'react';
import { sheetInset, useDesktop, type Snap } from '../components/ListPanel';

type ColorScheme = 'light' | 'dark';

function readColorScheme(): ColorScheme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-seed-user-color-scheme') === 'dark' ? 'dark' : 'light';
}

const LARGE_KEY = 'matpin-large-text';
function readLargeText(): boolean {
  try { return localStorage.getItem(LARGE_KEY) === '1'; } catch { return false; }
}

export function useLayoutState() {
  const desktop = useDesktop();
  const [snap, setSnap] = useState<Snap>('peek');
  const [viewportHeight, setViewportHeight] = useState(() => typeof window === 'undefined' ? 0 : window.innerHeight);
  const [colorScheme, setColorScheme] = useState<ColorScheme>(readColorScheme);
  const [largeText, setLargeText] = useState(readLargeText);

  useEffect(() => {
    const onResize = () => setViewportHeight(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const toggleColorScheme = () => {
    const next: ColorScheme = colorScheme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-seed-user-color-scheme', next);
    try { localStorage.setItem('matpin-color-scheme', next); } catch { /* 프라이빗 모드 */ }
    setColorScheme(next);
  };

  // 글자 크기는 모두 rem 이라 html 의 글자 크기만 키우면 함께 커진다.
  useEffect(() => { document.documentElement.classList.toggle('matpin-large', largeText); }, [largeText]);
  const toggleLargeText = () => {
    const next = !largeText;
    try { localStorage.setItem(LARGE_KEY, next ? '1' : '0'); } catch { /* 프라이빗 모드 */ }
    setLargeText(next);
  };

  return {
    desktop, snap, setSnap,
    bottomInset: desktop ? 0 : sheetInset(snap, viewportHeight),
    colorScheme, toggleColorScheme, largeText, toggleLargeText,
  };
}
