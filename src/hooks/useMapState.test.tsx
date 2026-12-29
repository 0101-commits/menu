import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useState } from 'react';
import { useMapState } from './useMapState';
import { place } from '../test/fixtures';
import type { Snap } from '../components/ListPanel';

const first = place({ placeId: '1', id: 1 });

function useHarness(desktop = false, initialPlace?: string) {
  const [snap, setSnap] = useState<Snap>('peek');
  const map = useMapState({
    initial: { place: initialPlace }, places: [first], desktop, snap, setSnap,
  });
  return { ...map, snap, setSnap };
}

describe('useMapState', () => {
  it('URL의 place를 선택과 상세로 복원한다', async () => {
    const { result } = renderHook(() => useHarness(false, '1'));
    await waitFor(() => expect(result.current.detailPlace?.placeId).toBe('1'));
    expect(result.current.selectedPlace?.placeId).toBe('1');
  });

  it('초기 URL 상세를 닫아도 다시 열리지 않는다', async () => {
    const { result } = renderHook(() => useHarness(false, '1'));
    await waitFor(() => expect(result.current.detailPlace?.placeId).toBe('1'));
    act(() => result.current.setDetailPlace(null));
    expect(result.current.detailPlace).toBeNull();
  });

  it('모바일에서 핀을 한 번 누르면 화면 절반 높이로 상세를 연다', () => {
    const { result } = renderHook(() => useHarness(false));
    act(() => result.current.handleDetail(first));
    expect(result.current.selectedPlace).toEqual(first);
    expect(result.current.detailPlace).toEqual(first);
    expect(result.current.snap).toBe('half');
  });

  it('데스크톱도 한 번에 상세를 연다', () => {
    const { result } = renderHook(() => useHarness(true));
    act(() => result.current.handleDetail(first));
    expect(result.current.detailPlace).toEqual(first);
  });

  it.each(['peek', 'full'] as const)('상세를 닫으면 목록을 보던 높이(%s)로 돌아간다', (before) => {
    const { result } = renderHook(() => useHarness(false));
    act(() => result.current.setSnap(before));
    act(() => result.current.handleDetail(first));
    act(() => result.current.setSnap('full'));
    act(() => result.current.setDetailPlace(null));
    expect(result.current.snap).toBe(before);
  });
});
