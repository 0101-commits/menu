import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DataPanel } from './DataPanel';
import { fetchWorkerHealth, googleStatus } from '../lib/worker';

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

  it('구글 호출이 실패 중이면 「연결됨」만 보이지 않고 실패와 마지막 성공 날짜를 보인다', async () => {
    // 키가 거절돼 갱신 성공이 0건이어도 화면은 「구글 사용 가능」이라고만 했다(2026-12).
    vi.mocked(fetchWorkerHealth).mockResolvedValue({
      ok: true, google: true, routes: [], builtAt: '', commit: '',
      googleOkAt: '2026-09-20T03:00:00.000Z', googleErrAt: '2026-12-11T03:00:00.000Z', googleError: 'HTTP 403',
    });
    open();
    expect(await screen.findByText(/구글 평점 갱신 실패 중/)).toBeInTheDocument();
    expect(screen.getByText(/마지막 성공 9월 20일/)).toBeInTheDocument();
    expect(screen.queryByText(/사용 가능/)).not.toBeInTheDocument();
  });
});

describe('googleStatus', () => {
  const base = { ok: true, routes: [], builtAt: '', commit: '' };
  it('키가 없으면 설정 안 됨', () => {
    expect(googleStatus({ ...base, google: false })).toEqual({ ok: false, text: '구글 설정 안 됨' });
  });
  it('기록이 없으면(옛 Worker) 키가 있다는 것만 말한다', () => {
    expect(googleStatus({ ...base, google: true })).toEqual({ ok: true, text: '구글 사용 가능' });
  });
  it('마지막이 성공이면 그 날짜', () => {
    expect(googleStatus({ ...base, google: true, googleOkAt: '2026-12-11T20:00:00Z', googleErrAt: '2026-12-01T00:00:00Z' }))
      .toEqual({ ok: true, text: '구글 사용 가능, 마지막 갱신 12월 12일' });
  });
  it('마지막이 실패면 실패 중 + 마지막 성공(없으면 없음)', () => {
    expect(googleStatus({ ...base, google: true, googleErrAt: '2026-12-11T00:00:00Z' }))
      .toEqual({ ok: false, text: '구글 평점 갱신 실패 중, 성공 기록 없음' });
  });
});
