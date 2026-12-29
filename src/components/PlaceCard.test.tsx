import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PlaceCard } from './PlaceCard';
import { means, place } from '../test/fixtures';

const base = {
  ratings: undefined, selected: false, onDetail: () => undefined,
  means, showGoogle: false, ratingsLoading: false, visited: false,
};

describe('PlaceCard 상태 배지', () => {
  it('폐업은 폐업만, 정보 변경은 정보 변경만 보인다', () => {
    const { rerender } = render(<ul><PlaceCard {...base} place={place({ closed: true, infoChanged: true })} /></ul>);
    expect(screen.getByText('폐업')).toBeInTheDocument();
    expect(screen.queryByText('정보 변경')).not.toBeInTheDocument();
    rerender(<ul><PlaceCard {...base} place={place({ infoChanged: true })} /></ul>);
    expect(screen.getByText('정보 변경')).toBeInTheDocument();
    rerender(<ul><PlaceCard {...base} place={place()} /></ul>);
    expect(screen.queryByText('폐업')).not.toBeInTheDocument();
  });

  it('평가가 있으면 평가 배지를, 없으면 가 본 곳 체크를 보인다', () => {
    const { rerender } = render(<ul><PlaceCard {...base} place={place()} visited verdict="again" /></ul>);
    expect(screen.getByText('또 갈래요')).toBeInTheDocument();
    rerender(<ul><PlaceCard {...base} place={place()} visited verdict="meh" /></ul>);
    expect(screen.getByText('별로였어요')).toBeInTheDocument();
    rerender(<ul><PlaceCard {...base} place={place()} visited /></ul>);
    expect(screen.getByLabelText('가 본 곳')).toBeInTheDocument();
  });
});

describe('PlaceCard 누르기와 별점', () => {
  it('한 번 누르면 바로 가게 정보를 연다', async () => {
    const onDetail = vi.fn();
    const target = place({ name: '첫 가게' });
    render(<ul><PlaceCard {...base} place={target} onDetail={onDetail} /></ul>);
    await userEvent.setup().click(screen.getByRole('button', { name: /첫 가게/ }));
    expect(onDetail).toHaveBeenCalledExactlyOnceWith(target);
  });

  it('숨긴 네이버 점수는 비공개라고 적고 숫자를 보이지 않는다', () => {
    render(<ul><PlaceCard {...base} place={place()} ratings={{ naver: { score: 4.9, visitors: 300, blogs: 0, scoreHidden: true }, kakao: { score: 4.1, count: 50, blogs: 0 } }} /></ul>);
    expect(screen.getByText('네이버 비공개, 카카오맵 4.1')).toBeInTheDocument();
    expect(screen.queryByText(/4\.9/)).not.toBeInTheDocument();
  });
});
