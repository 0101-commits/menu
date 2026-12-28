import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DataPanel } from './DataPanel';

const meta = {
  status: 'ready' as const,
  data: {
    version: 1 as const,
    generatedAt: '2026-09-21T00:00:00.000Z',
    places: { total: 100, withKakaoId: 90, withGoogleId: 80 },
    ratings: { total: 95, withNaver: 90, withKakao: 70, withGoogle: 0, withHours: 60, withMenus: 50 },
  },
};

describe('DataPanel', () => {
  it('열렸을 때 데이터 상태와 방문기록 수를 읽을 수 있다', () => {
    render(<DataPanel open onClose={() => undefined} meta={meta} visitCount={3} onExport={() => undefined} onImport={() => ({ imported: 0, updated: 0, kept: 0, total: 0 })} />);
    expect(screen.getByRole('dialog', { name: '데이터와 방문 기록' })).toBeInTheDocument();
    expect(screen.getByText('100곳')).toBeInTheDocument();
    expect(screen.getByText(/3개 기록/)).toBeInTheDocument();
  });

  it('저장과 불러오기 결과를 알린다', async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();
    const onImport = vi.fn(() => ({ imported: 1, updated: 2, kept: 3, total: 6 }));
    render(<DataPanel open onClose={() => undefined} meta={meta} visitCount={0} onExport={onExport} onImport={onImport} />);

    await user.click(screen.getByRole('button', { name: '파일로 저장' }));
    expect(onExport).toHaveBeenCalledOnce();

    const input = screen.getByLabelText('파일 불러오기');
    await user.upload(input, new File(['{}'], 'visits.json', { type: 'application/json' }));
    expect(onImport).toHaveBeenCalledWith('{}');
    expect(await screen.findByText(/새 기록 1개, 갱신 2개, 유지 3개/)).toBeInTheDocument();
  });

  it('수집일과 평점 갱신일을 따로 보여 주고, 기록이 없으면 안내한다', () => {
    const recent = new Date(Date.now() - 86_400_000).toISOString();
    const { rerender } = render(<DataPanel open onClose={() => undefined} meta={{ ...meta, data: { ...meta.data, myplaceFetchedAt: recent } }} visitCount={0} onExport={() => undefined} onImport={() => ({ imported: 0, updated: 0, kept: 0, total: 0 })} />);
    expect(screen.getByText('저장 목록 수집일')).toBeInTheDocument();
    expect(screen.getByText('평점 갱신일')).toBeInTheDocument();
    expect(screen.queryByText(/일째 받지 못했어요/)).not.toBeInTheDocument();
    rerender(<DataPanel open onClose={() => undefined} meta={meta} visitCount={0} onExport={() => undefined} onImport={() => ({ imported: 0, updated: 0, kept: 0, total: 0 })} />);
    expect(screen.getByText('기록 없음')).toBeInTheDocument();
  });

  it('저장 목록이 14일보다 오래되면 경고를 띄운다', () => {
    const old = new Date(Date.now() - 20 * 86_400_000).toISOString();
    render(<DataPanel open onClose={() => undefined} meta={{ ...meta, data: { ...meta.data, myplaceFetchedAt: old } }} visitCount={0} onExport={() => undefined} onImport={() => ({ imported: 0, updated: 0, kept: 0, total: 0 })} />);
    expect(screen.getByText(/저장 목록을 20일째 받지 못했어요/)).toBeInTheDocument();
    expect(screen.getByText(/쿠키가 만료됐을 수 있어요/)).toBeInTheDocument();
  });

  it('폐업·정보 변경 건수는 0보다 클 때만 보여 준다', () => {
    const props = { open: true, onClose: () => undefined, visitCount: 0, onExport: () => undefined, onImport: () => ({ imported: 0, updated: 0, kept: 0, total: 0 }) };
    const { rerender } = render(<DataPanel {...props} meta={meta} />);
    expect(screen.queryByText('폐업 표시')).not.toBeInTheDocument();
    expect(screen.queryByText('네이버 정보 변경 표시')).not.toBeInTheDocument();
    rerender(<DataPanel {...props} meta={{ ...meta, data: { ...meta.data, places: { ...meta.data.places, closed: 3, infoChanged: 0 } } }} />);
    expect(screen.getByText('폐업 표시')).toBeInTheDocument();
    expect(screen.getByText('3곳')).toBeInTheDocument();
    expect(screen.queryByText('네이버 정보 변경 표시')).not.toBeInTheDocument();
  });

  it('폐업 표시는 화면에서 실제로 뺀 수를 적는다', () => {
    // 즐겨찾기 표시 3곳에 평점에서 확인한 2곳을 더해 5곳을 뺐다.
    render(<DataPanel open onClose={() => undefined} meta={{ ...meta, data: { ...meta.data, places: { ...meta.data.places, closed: 3 } } }} openCount={95} visitCount={0} onExport={() => undefined} onImport={() => ({ imported: 0, updated: 0, kept: 0, total: 0 })} />);
    expect(screen.getByText('폐업 표시').nextElementSibling).toHaveTextContent('5곳');
    expect(screen.getByText('95곳')).toBeInTheDocument();
  });
});
