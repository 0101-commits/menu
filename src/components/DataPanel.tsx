import { useEffect, useRef, useState } from 'react';
import { Callout } from '@seed-design/react';
import { Database, Download, Upload, X, CheckCircle2, AlertTriangle, Smartphone } from 'lucide-react';
import { promptInstall, useInstallState } from '../lib/install';
import type { MetaState } from '../lib/meta';
import { coverage, favoritesStaleDays, formatMetaDate, formatMonthDay } from '../lib/meta';
import type { ImportSummary } from '../lib/visits';
import { fetchWorkerHealth, googleStatus, RATINGS_API, type WorkerHealth } from '../lib/worker';

interface Props {
  open: boolean;
  onClose: () => void;
  meta: MetaState;
  /** 지도와 저장 목록에서 보는 곳(폐업 제외) */
  openCount?: number;
  visitCount: number;
  onExport: () => void;
  onImport: (text: string) => ImportSummary;
}

function readTextFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('방문 기록 파일을 읽지 못했어요. 맛핀에서 저장한 파일인지 확인한 뒤 다시 선택해 주세요.'));
    reader.readAsText(file);
  });
}


type Notice = { kind: 'ok' | 'error'; text: string } | null;

const IS_IOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);

function InstallSection() {
  const state = useInstallState();
  const [declined, setDeclined] = useState(false);

  return (
    <section className="pt-4 border-t border-line-subtle" aria-labelledby="install-title">
      <h3 id="install-title" className="m-0 flex items-center gap-1.5 text-sm font-bold">
        <Smartphone className="w-4 h-4" aria-hidden="true" />앱으로 설치
      </h3>
      {state === 'standalone' && <p className="m-0 mt-1 text-xs text-fg-muted">설치한 앱으로 열려 있어요.</p>}
      {state === 'installed' && <p className="m-0 mt-1 text-xs text-fg-muted" role="status">설치했어요. 홈 화면의 맛핀 아이콘으로 여세요.</p>}
      {state === 'ready' && (
        <>
          <p className="m-0 mt-1 text-xs text-fg-muted">홈 화면에 아이콘이 생기고 주소창 없이 앱처럼 열려요.</p>
          <button
            type="button"
            onClick={() => { void promptInstall().then((outcome) => setDeclined(outcome === 'dismissed')); }}
            className="mt-3 w-full inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-[14px] bg-primary text-on-primary text-sm font-semibold hover:bg-primary-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Download className="w-4 h-4" aria-hidden="true" />지금 설치
          </button>
        </>
      )}
      {state === 'unavailable' && (
        <p className="m-0 mt-1 text-xs text-fg-muted">
          {IS_IOS
            ? '사파리 아래쪽 공유 버튼을 누른 뒤 「홈 화면에 추가」를 누르세요.'
            : declined
              ? '설치를 취소했어요. 페이지를 새로고침하면 다시 설치할 수 있어요.'
              : '지금은 바로 설치할 수 없어요. 화면을 한 번 누른 뒤 잠시 후 다시 눌러 보거나, 아래 「설치 점검하기」를 눌러 확인해 주세요.'}
        </p>
      )}
      {state === 'unavailable' && !IS_IOS && (
        <a
          href={`${import.meta.env.BASE_URL}install.html`}
          className="mt-3 inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-[14px] bg-surface border border-line text-sm font-semibold hover:bg-surface-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          설치 점검하기
        </a>
      )}
    </section>
  );
}

export function DataPanel({ open, onClose, meta, openCount, visitCount, onExport, onImport }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [health, setHealth] = useState<WorkerHealth | 'loading' | 'error'>(RATINGS_API ? 'loading' : 'error');

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { onClose(); return; }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href], textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previousFocus.current?.focus();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !RATINGS_API) return;
    let alive = true;
    setHealth('loading');
    void fetchWorkerHealth()
      .then((value) => { if (alive) setHealth(value); })
      .catch(() => { if (alive) setHealth('error'); });
    return () => { alive = false; };
  }, [open]);

  if (!open) return null;

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const summary = onImport(await readTextFile(file));
      setNotice({
        kind: 'ok',
        text: `가져왔어요. 새 기록 ${summary.imported}개, 갱신 ${summary.updated}개, 유지 ${summary.kept}개`,
      });
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : '방문 기록을 불러오지 못했어요. 맛핀에서 저장한 파일인지 확인한 뒤 다시 선택해 주세요.' });
    }
  };

  const data = meta.status === 'ready' ? meta.data : null;
  const staleDays = data ? favoritesStaleDays(data) : null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/40 grid place-items-center p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-panel-title"
        className="w-full max-w-md max-h-[calc(100svh-2rem)] overflow-y-auto overscroll-contain rounded-2xl bg-surface text-fg border border-line shadow-2xl"
      >
        <header className="sticky top-0 z-10 bg-surface flex items-center justify-between gap-3 px-4 py-3 border-b border-line-subtle">
          <h2 id="data-panel-title" className="m-0 flex items-center gap-2 text-base font-bold">
            <Database className="w-5 h-5 text-primary-fg" aria-hidden="true" />
            데이터와 방문 기록
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="데이터와 방문 기록 닫기"
            className="grid place-items-center w-11 h-11 -my-2 -mr-2 rounded-[14px] text-fg-muted hover:bg-surface-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="p-4 grid gap-4">
          <section aria-labelledby="data-status-title">
            <h3 id="data-status-title" className="m-0 mb-2 text-sm font-bold">데이터 상태</h3>
            {meta.status === 'loading' && <p className="m-0 text-sm text-fg-muted" role="status">정보를 불러오는 중이에요.</p>}
            {meta.status === 'error' && (
              <p className="m-0 text-sm text-[var(--matpin-closing)]" role="status">
                데이터 정보를 불러오지 못했어요. 목록과 지도는 그대로 쓸 수 있어요.
              </p>
            )}
            {data && staleDays !== null && data.myplaceFetchedAt && (
              <Callout.Root tone="warning" className="mb-3" role="status">
                <Callout.Content>
                  <Callout.Title>저장 목록을 {staleDays}일째 받지 못했어요</Callout.Title>
                  <Callout.Description>
                    네이버 로그인 쿠키가 만료됐을 수 있어요. 마지막 수집 {formatMonthDay(data.myplaceFetchedAt)}
                  </Callout.Description>
                </Callout.Content>
              </Callout.Root>
            )}
            {data && (
              <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-sm">
                <dt className="text-fg-muted">저장 목록 수집일</dt>
                <dd className="m-0 font-medium">{data.myplaceFetchedAt ? formatMetaDate(data.myplaceFetchedAt) : '기록 없음'}</dd>
                <dt className="text-fg-muted">평점 갱신일</dt><dd className="m-0 font-medium">{formatMetaDate(data.ratingsAt ?? data.generatedAt)}</dd>
                {openCount != null && openCount < data.places.total ? (
                  <>
                    <dt className="text-fg-muted">네이버에서 받은 곳(폐업 포함)</dt><dd className="m-0 tabular-nums">{data.places.total.toLocaleString()}곳</dd>
                    <dt className="text-fg-muted">저장 목록(폐업 제외)</dt><dd className="m-0 tabular-nums">{openCount.toLocaleString()}곳</dd>
                  </>
                ) : (
                  <><dt className="text-fg-muted">저장 목록</dt><dd className="m-0 tabular-nums">{data.places.total.toLocaleString()}곳</dd></>
                )}
                <dt className="text-fg-muted">네이버 평점 정보</dt><dd className="m-0 tabular-nums">{coverage(data.ratings.withNaver, data.places.total)}</dd>
                <dt className="text-fg-muted">카카오 평점 정보</dt><dd className="m-0 tabular-nums">{coverage(data.ratings.withKakao, data.places.total)}</dd>
                <dt className="text-fg-muted">구글 장소 연결</dt><dd className="m-0 tabular-nums">{coverage(data.places.withGoogleId, data.places.total)}</dd>
                <dt className="text-fg-muted">영업시간</dt><dd className="m-0 tabular-nums">{coverage(data.ratings.withHours, data.places.total)}</dd>
                <dt className="text-fg-muted">메뉴</dt><dd className="m-0 tabular-nums">{coverage(data.ratings.withMenus, data.places.total)}</dd>
                {(data.places.closed ?? 0) > 0 && (
                  <><dt className="text-fg-muted">네이버 폐업 표시</dt><dd className="m-0 tabular-nums">{data.places.closed!.toLocaleString()}곳</dd></>
                )}
                {(data.places.infoChanged ?? 0) > 0 && (
                  <><dt className="text-fg-muted">네이버 정보 변경 표시</dt><dd className="m-0 tabular-nums">{data.places.infoChanged!.toLocaleString()}곳</dd></>
                )}
              </dl>
            )}
            {data && openCount != null && openCount < data.places.total && (
              <p className="m-0 mt-2 text-xs text-fg-muted">
                뺀 {(data.places.total - openCount).toLocaleString()}곳에는 네이버 폐업 표시가 있는 곳과 평점을 받을 때 폐업으로 확인한 곳이 함께 들어 있어요.
              </p>
            )}
            <p className="m-0 mt-3 flex items-center gap-1.5 text-xs text-fg-muted" role="status">
              {health === 'loading' ? '평점 조회 기능 확인 중' : health === 'error' ? (
                <><AlertTriangle className="w-3.5 h-3.5 text-[var(--matpin-closing)]" aria-hidden="true" />평점 조회 기능 연결 안 됨</>
              ) : (() => {
                const g = googleStatus(health);
                return g.ok || !health.google
                  ? <><CheckCircle2 className="w-3.5 h-3.5 text-[var(--matpin-open)]" aria-hidden="true" />평점 조회 기능 연결됨, {g.text}</>
                  : <><AlertTriangle className="w-3.5 h-3.5 text-[var(--matpin-closing)]" aria-hidden="true" />평점 조회 기능 연결됨, {g.text}</>;
              })()}
            </p>
          </section>

          <section className="pt-4 border-t border-line-subtle" aria-labelledby="backup-title">
            <h3 id="backup-title" className="m-0 text-sm font-bold">방문 기록 파일로 저장</h3>
            <p className="m-0 mt-1 text-xs text-fg-muted">
              이 브라우저에 {visitCount.toLocaleString()}개 기록이 있어요. 파일을 불러오면 지금 기록과 합치고, 같은 가게는 더 최근 기록을 남겨요.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { onExport(); setNotice({ kind: 'ok', text: '방문 기록 파일을 저장했어요.' }); }}
                className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-[14px] bg-surface border border-line text-sm font-semibold hover:bg-surface-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <Download className="w-4 h-4" aria-hidden="true" />파일로 저장
              </button>
              <label className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-[14px] bg-primary text-on-primary text-sm font-semibold cursor-pointer hover:bg-primary-pressed focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
                <Upload className="w-4 h-4" aria-hidden="true" />파일 불러오기
                <input
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={(event) => { void importFile(event.target.files?.[0]); event.target.value = ''; }}
                />
              </label>
            </div>
            {notice && (
              <p
                className={`m-0 mt-3 text-xs ${notice.kind === 'ok' ? 'text-fg-muted' : 'text-[var(--matpin-closing)]'}`}
                role="status"
              >
                {notice.text}
              </p>
            )}
          </section>

          <InstallSection />
        </div>
      </section>
    </div>
  );
}
