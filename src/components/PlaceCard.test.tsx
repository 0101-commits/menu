import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PlaceCard } from './PlaceCard';
import { means, place } from '../test/fixtures';

const base = {
  ratings: undefined, selected: false, onSelect: () => undefined, onDetail: () => undefined,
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
    expect(screen.getByText('또 갈래')).toBeInTheDocument();
    rerender(<ul><PlaceCard {...base} place={place()} visited verdict="meh" /></ul>);
    expect(screen.getByText('별로')).toBeInTheDocument();
    rerender(<ul><PlaceCard {...base} place={place()} visited /></ul>);
    expect(screen.getByLabelText('가본 곳')).toBeInTheDocument();
  });
});
