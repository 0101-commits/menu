import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useOverlay } from './useOverlay';
import { writeUrl } from '../lib/url-state';

describe('useOverlay', () => {
  it('열면 기록이 한 칸 쌓이고, 닫으면 뒤로 가서 닫힌다', async () => {
    const before = window.history.length;
    const { result } = renderHook(() => useOverlay());
    act(() => result.current.open('menu'));
    act(() => result.current.open('now'));
    expect(window.history.length).toBe(before + 1);
    expect(result.current.overlay).toBe('now');
    act(() => result.current.close());
    await waitFor(() => expect(result.current.overlay).toBeNull());
  });

  it('화면을 연 채 지도가 움직여 주소가 바뀌어도 닫을 수 있다', async () => {
    const { result } = renderHook(() => useOverlay());
    act(() => result.current.open('mine'));
    act(() => writeUrl({ c: { lat: 37.5, lng: 127 }, z: 5 }));
    act(() => result.current.close());
    await waitFor(() => expect(result.current.overlay).toBeNull());
  });

  it('화면에서 가게를 열었다가 뒤로 가면 보던 화면이 남아 있다', async () => {
    const { result } = renderHook(() => useOverlay());
    act(() => result.current.open('now'));
    act(() => writeUrl({ place: '1' }, 'push'));
    act(() => window.history.back());
    await waitFor(() => expect(window.location.search).not.toContain('place'));
    expect(result.current.overlay).toBe('now');
  });
});
