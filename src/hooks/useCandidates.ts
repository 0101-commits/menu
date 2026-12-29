import { useCallback, useState } from 'react';

const KEY = 'matpin-candidates';
export const MAX_CANDIDATES = 5;

function read(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(0, MAX_CANDIDATES) : [];
  } catch { return []; }
}

/** 약속 후보로 담은 가게. 이 기기에만 남는다. */
export function useCandidates() {
  const [ids, setIds] = useState<string[]>(read);
  /** 담겼으면 true, 가득 차서 못 담았으면 false */
  const toggle = useCallback((id: string): boolean => {
    const on = ids.includes(id);
    if (!on && ids.length >= MAX_CANDIDATES) return false;
    const next = on ? ids.filter((v) => v !== id) : [...ids, id];
    setIds(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* 프라이빗 모드 */ }
    return true;
  }, [ids]);
  return { ids, toggle };
}
