import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataPanel } from './DataPanel';
import { fetchWorkerHealth } from '../lib/worker';

vi.mock('../lib/worker', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/worker')>()),
  RATINGS_API: 'https://ratings.example/',
  fetchWorkerHealth: vi.fn(),
}));

const meta = {
  status: 'ready' as const,
  data: {
    version: 1 as const,
    generatedAt: '2026-12-12T00:00:00.000Z',
    places: { total: 100, withKakaoId: 90, withGoogleId: 80 },
    ratings: { total: 95, withNaver: 90, withKakao: 70, withGoogle: 0, withHours: 60, withMenus: 50 },
  },
};

const open = () => render(
  <DataPanel open onClose={() => undefined} meta={meta} visitCount={0} onExport={() => undefined} onImport={() => ({ imported: 0, updated: 0, kept: 0, total: 0 })} />,
);

describe('DataPanel — 평점 조회 기능 상태', () => {
  it('Worker 배포 표식(builtAt)을 날짜처럼 보이지 않는다', async () => {
    // 9-21 에 손으로 박은 값이 그 뒤 배포에도 남아 「… · 2026-09-21」로 보여 평점이 9월 기준처럼 읽혔다.
    vi.mocked(fetchWorkerHealth).mockResolvedValue({
      ok: true, google: false, routes: ['/', '/google', '/health'], builtAt: '2026-09-21', commit: 'abc1234',
    });
    open();
    expect(await screen.findByText(/평점 조회 기능 연결됨/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-09-21/)).not.toBeInTheDocument();
    expect(screen.queryByText(/abc1234/)).not.toBeInTheDocument();
  });
});
