import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useOverlay } from './useOverlay';
import { writeUrl } from '../lib/url-state';

it('화면 위에 가게를 연 채 화면을 닫으면 둘 다 닫히고, 연타해도 더 나가지 않는다', async () => {
  window.history.pushState(null, '', '/?z=9');
  const { result } = renderHook(() => useOverlay());
  act(() => result.current.open('mine'));
  act(() => writeUrl({ place: '7' }, 'push'));
  expect(result.current.overlay).toBe('mine');
  act(() => { result.current.close(); result.current.close(); });
  await waitFor(() => expect(result.current.overlay).toBeNull());
  expect(window.location.search).toBe('?z=9');
});

it('화면을 연 채 새로고침하면 그 화면에서 다시 시작한다', async () => {
  const first = renderHook(() => useOverlay());
  act(() => first.result.current.open('trip'));
  first.unmount();
  const { result } = renderHook(() => useOverlay());
  expect(result.current.overlay).toBe('trip');
  act(() => result.current.close());
  await waitFor(() => expect(result.current.overlay).toBeNull());
});
