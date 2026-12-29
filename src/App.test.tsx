import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPlace = vi.hoisted(() => ({
  id: 1, name: '테스트 식당', category: '한식', folder: '한식', mcidName: '한식',
  placeId: '1', lat: 37.5, lng: 127, address: '서울특별시 강남구 역삼동',
  naverUrl: 'https://m.place.naver.com/restaurant/1', sido: '서울특별시', sigungu: '강남구', dong: '역삼동',
}));

vi.mock('./components/MapView', () => ({ MapView: () => <div data-testid="map">지도</div> }));
vi.mock('./lib/data', () => ({
  loadPlaces: vi.fn(async () => [mockPlace]),
  loadRatings: vi.fn(async () => ({ '1': { naver: { score: 4.5, visitors: 10, blogs: 0 } } })),
  loadDetails: vi.fn(async () => ({})),
  loadMeta: vi.fn(async () => ({
    version: 1,
    generatedAt: '2026-09-21T00:00:00.000Z',
    places: { total: 1, withKakaoId: 0, withGoogleId: 0 },
    ratings: { total: 1, withNaver: 1, withKakao: 0, withGoogle: 0, withHours: 0, withMenus: 0 },
  })),
  listSignature: (items: { placeId: string }[]) => items.map((item) => item.placeId).join(','),
}));

import App from './App';

describe('App integration', () => {
  beforeEach(() => window.history.replaceState({}, '', '/menu/'));

  it('메뉴에서 파일로 저장 화면을 연다', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText('테스트 식당')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '메뉴 열기' }));
    await user.click(screen.getByRole('button', { name: /파일로 저장/ }));
    expect(screen.getByRole('dialog', { name: '데이터와 방문 기록' })).toBeInTheDocument();
  });

  it('검색 결과 0건에서 검색어를 지워 회복한다', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText('테스트 식당')).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: '장소, 지역, 메뉴 검색' }), '없는가게');
    await waitFor(() => expect(screen.queryByText('테스트 식당')).not.toBeInTheDocument(), { timeout: 1500 });
    // 입력칸의 지우기와 빈 목록의 회복 버튼, 둘 다 같은 일을 한다.
    await user.click(screen.getAllByRole('button', { name: '검색어 지우기' })[0]);
    await waitFor(() => expect(screen.getByText('테스트 식당')).toBeInTheDocument());
  });

  it('가게를 한 번 누르면 가게 정보가 바로 열린다', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /테스트 식당/ }));
    expect(await screen.findByRole('button', { name: '가게 정보 닫기' })).toBeInTheDocument();
    expect(screen.queryByText(/예약|길 ?찾기/)).not.toBeInTheDocument();
  });

  it('폰에서 가게 정보를 끝까지 올리면 구역 탭이 선다', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /테스트 식당/ }));
    expect(await screen.findByRole('button', { name: '가게 정보 닫기' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: '가게 정보 구역' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '목록 크기 바꾸기 (현재 절반)' }));
    expect(screen.getByRole('button', { name: '목록 크기 바꾸기 (현재 전체)' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '가게 정보 구역' })).toBeInTheDocument();
  });

  it('위치를 쓸 수 없으면 지금 갈 곳 추천이 까닭과 다시 찾기를 보인다', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText('테스트 식당')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '메뉴 열기' }));
    await user.click(screen.getByRole('button', { name: /지금 갈 곳 추천/ }));
    expect(await screen.findByRole('button', { name: '현재 위치 다시 찾기' })).toBeInTheDocument();
  });
});
