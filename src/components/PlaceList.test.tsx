import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PlaceList } from './PlaceList';
import { means, place } from '../test/fixtures';

const selected = place({ placeId: '1', id: 1, name: '선택 가게' });
const baseProps = {
  ratings: {}, means, showGoogle: false, ratingsLoading: false,
  selectedPlaceId: null, onDetail: () => undefined,
  origin: null, visited: new Set<string>(),
};

describe('PlaceList interaction', () => {
  it('빈 결과 원인과 회복 버튼을 제공한다', async () => {
    const user = userEvent.setup();
    const recover = vi.fn();
    render(<PlaceList {...baseProps} places={[]} emptyHint="필터가 모든 가게를 제외했습니다." emptyActions={[{ label: '필터 초기화', onClick: recover }]} />);
    expect(screen.getByRole('status')).toHaveTextContent('필터가 모든 가게를 제외했습니다.');
    await user.click(screen.getByRole('button', { name: '필터 초기화' }));
    expect(recover).toHaveBeenCalledOnce();
  });

  it('고른 가게를 목록에서 현재 항목으로 표시한다', () => {
    render(<PlaceList {...baseProps} places={[selected]} selectedPlaceId="1" />);
    expect(screen.getByRole('button', { name: /선택 가게/ })).toHaveAttribute('aria-current', 'true');
  });
});
