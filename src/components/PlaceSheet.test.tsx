import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlaceSheet } from './PlaceSheet';
import { currentSpot } from './PlaceTabs';
import { summarize } from '../lib/rating';
import { means, place } from '../test/fixtures';

const base = {
  place: place({ name: '첫 가게' }), means, googleEnabled: false, candidate: false,
  onToggleCandidate: () => undefined, onClose: () => undefined, onToggleVisit: () => undefined, onNote: () => undefined,
  nav: { onNext: () => undefined, position: '1/3' },
};
const ratings = {
  naver: { score: 4.5, visitors: 120, blogs: 3, keywords: [{ t: '음식이 맛있어요', n: 80 }] },
  hours: ['10:00 ~ 22:00', '휴무'], hoursDay: 1,
  menus: [{ name: '국밥', price: 9000 }],
};

describe('지금 켤 구역 하나', () => {
  const spots = [{ key: 'sum', top: -400 }, { key: 'hours', top: 10 }, { key: 'menu', top: 200 }];
  it('선을 지난 마지막 구역', () => expect(currentSpot(spots, false)).toBe('hours'));
  it('맨 아래까지 내리면 마지막 구역', () => expect(currentSpot(spots, true)).toBe('menu'));
  it('아무 구역도 선에 안 닿았으면 첫 구역', () => expect(currentSpot([{ key: 'sum', top: 30 }], false)).toBe('sum'));
});

describe('폰 가게 정보 머리', () => {
  const scrollTo = vi.fn();
  beforeEach(() => { Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scrollTo }); });
  const tabs = () => screen.queryByRole('navigation', { name: '가게 정보 구역' });

  it('PC 에는 구역 탭이 없다', () => {
    render(<PlaceSheet {...base} ratings={ratings} />);
    expect(tabs()).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '첫 가게' })).toBeInTheDocument();
  });

  it('절반에서는 이름 줄에 넘기기와 닫기가 함께 서고 구역 탭은 없다', () => {
    render(<PlaceSheet {...base} ratings={ratings} snap="half" />);
    const row = screen.getByRole('heading', { name: '첫 가게' }).closest('header')!;
    expect(row).toHaveAttribute('data-grip');
    expect(within(row).getByRole('button', { name: '다음 가게 (1/3)' })).toBeEnabled();
    expect(within(row).getByRole('button', { name: '가게 정보 닫기' })).toBeInTheDocument();
    expect(within(row).getByText(summarize(ratings, means).combined!.toFixed(1))).toBeInTheDocument();
    expect(tabs()).not.toBeInTheDocument();
  });

  it('가격대는 PC 에서는 이름 아래, 폰에서는 영업 상태 옆에 한 번만 적는다', () => {
    const priced = { ...ratings, kakao: { score: 4, count: 30, blogs: 0, price: 2 } };
    const { rerender } = render(<PlaceSheet {...base} ratings={priced} />);
    expect(screen.getByText('₩₩').closest('header')).not.toBeNull();
    rerender(<PlaceSheet {...base} ratings={priced} snap="half" />);
    expect(screen.getByText('₩₩').closest('header')).toBeNull();
    expect(screen.getByText(/^가격대/)).toBeInTheDocument();
  });

  it('끝까지 올리면 있는 구역만 탭으로 서고 하나만 켜진다', () => {
    render(<PlaceSheet {...base} ratings={ratings} snap="full" />);
    const names = within(tabs()!).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['요약', '영업시간', '메뉴', '방문자 평', '위치']); // 붐비는 시간 자료가 없다
    expect(tabs()!.querySelectorAll('[aria-current]')).toHaveLength(1);
  });

  it('탭을 누르면 그 구역으로 가고 누른 탭만 켜진다', async () => {
    render(<PlaceSheet {...base} ratings={ratings} snap="full" />);
    await userEvent.setup().click(within(tabs()!).getByRole('button', { name: '메뉴' }));
    expect(scrollTo).toHaveBeenCalled();
    const on = tabs()!.querySelectorAll('[aria-current]');
    expect([...on].map((b) => b.textContent)).toEqual(['메뉴']);
  });

  it('누른 탭은 키보드로 본문에 들어가면 놓는다', async () => {
    const { container } = render(<PlaceSheet {...base} ratings={ratings} snap="full" />);
    await userEvent.setup().click(within(tabs()!).getByRole('button', { name: '영업시간' }));
    const body = container.querySelector('[data-sheet-body]')!;
    fireEvent.focusIn(body.querySelector('button, a')!);
    fireEvent.scroll(body); // jsdom 은 자리를 재지 않아 모든 구역이 선에 닿은 것으로 나온다. 그러면 마지막 구역이다.
    expect(tabs()!.querySelector('[aria-current]')).toHaveTextContent('위치');
  });

  it('다 올리기 전에는 본문에서 브라우저 스크롤을 끄고, 손가락 둘로 키우기만 둔다', () => {
    const { container, rerender } = render(<PlaceSheet {...base} ratings={ratings} snap="half" />);
    const body = container.querySelector('[data-sheet-body]')!;
    expect(body).toHaveClass('touch-pinch-zoom');
    rerender(<PlaceSheet {...base} ratings={ratings} snap="full" />);
    expect(body).not.toHaveClass('touch-pinch-zoom');
    rerender(<PlaceSheet {...base} ratings={ratings} />);
    expect(body).not.toHaveClass('touch-pinch-zoom');
  });

  it('탭은 본문에 있는 구역하고만 짝을 이룬다', () => {
    const { container } = render(<PlaceSheet {...base} ratings={ratings} snap="full" />);
    const spots = [...container.querySelectorAll('[data-spot]')].map((s) => s.getAttribute('data-spot'));
    expect(spots).toEqual(['sum', 'hours', 'menu', 'voice', 'place']);
  });
});
