// 가게 정보. 모바일에서는 바텀시트, 데스크톱에서는 목록 옆 패널 안에 들어간다.
//
// 절반 높이에서 먼저 보이는 순서: 이름, 종합 평점과 지도별 막대, 영업과 주소, 지도 앱 버튼,
// 가 봤어요와 약속 후보. 메뉴와 영업시간은 올려서 본다.

import { useEffect, useRef } from 'react';
import { X, Clock, UtensilsCrossed, Tag, Check, Plus, Sparkles, Users, ChevronLeft, ChevronRight } from 'lucide-react';
import { Callout, Chip } from '@seed-design/react';
import type { Place, PlaceDetails, Ratings } from '../types';
import { PlaceLinks } from './PlaceLinks';
import { STATE_CLASS } from './PlaceCard';
import { ICON_BUTTON, SECONDARY } from './ui';
import { formatDistance } from '../lib/geo';
import { agoLabel, formatCount, formatPrice, rankLabel, scoreLabel, summarize, type SourceMeans } from '../lib/rating';
import { ratingRows } from '../lib/rating-rows';
import { VERDICTS, VERDICT_LABEL, type Verdict } from '../lib/visits';
import { openStatus, todayIndex, seoulDay, seoulHour, splitBreak } from '../lib/hours';

interface Props {
  place: Place;
  ratings?: Ratings;
  details?: PlaceDetails;
  means: SourceMeans;
  googleEnabled: boolean;
  distanceKm?: number;
  /** 이 가게에서 다른 가게보다 특히 많이 꼽은 점. 없으면 줄을 두지 않는다. */
  highlight?: { t: string; n: number } | null;
  candidate: boolean;
  onToggleCandidate: (placeId: string) => void;
  onClose: () => void;
  visit?: { at: string; note?: string; verdict?: Verdict };
  onToggleVisit: (placeId: string) => void;
  onNote: (placeId: string, note: string) => void;
  /** 같은 평가를 다시 누르면 null 로 지운다. */
  onVerdict?: (placeId: string, verdict: Verdict | null) => void;
  /** 목록 안에서 이전·다음 가게로. 목록에 없는 가게(지도에서 바로 고른 것 등)면 없다. */
  nav?: { onPrev?: () => void; onNext?: () => void; position: string };
}

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
/** 이만큼 옆으로 밀어야 넘어간다. 세로 스크롤 중 손가락이 조금 비껴가는 것과 가르기 위함. */
const SWIPE_PX = 60;

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="pt-4 mt-4 border-t border-line-subtle">
      <h4 className="flex items-center gap-1.5 text-[0.9375rem] font-bold text-fg m-0 mb-2">
        <span aria-hidden="true" className="text-fg-muted">{icon}</span>
        {title}
      </h4>
      {children}
    </section>
  );
}

/**
 * 시간대별 방문 막대. 카카오가 주는 값은 일주일 평균(weekly_uv_average)이고 단위가 모호해서(방문자 수 추정),
 * 숫자 대신 가장 붐비는 때와의 비율만 그린다. 지금 시각 막대만 진하게.
 */
function BusyChart({ busy }: { busy: NonNullable<PlaceDetails['busy']> }) {
  const hour = seoulHour();
  const peak = busy.from + busy.v.indexOf(Math.max(...busy.v));
  const nowValue = busy.v[hour - busy.from];
  const summary = `가장 붐비는 때는 ${peak}시${nowValue != null ? `, 지금 ${hour}시는 그때의 ${nowValue}%` : ''}`;
  // 막대가 12개를 넘으면 시각 글자가 겹친다. 3시간마다만 적는다.
  const labelEvery = busy.v.length > 12 ? 3 : 1;
  return (
    <Section icon={<Users className="w-4 h-4" />} title="붐비는 시간대">
      {/* 막대는 눈으로 보는 용도. 같은 내용을 아래 글로도 적는다. */}
      <div aria-hidden="true" className="flex items-end gap-0.5 h-12">
        {busy.v.map((v, i) => (
          <span
            key={i}
            title={`${busy.from + i}시`}
            className={`flex-1 rounded-t-sm ${busy.from + i === hour ? 'bg-primary' : 'bg-line-strong'}`}
            style={{ height: `${v ? Math.max(v, 4) : 0}%` }}
          />
        ))}
      </div>
      <div aria-hidden="true" className="flex gap-0.5 mt-1 text-xs leading-none text-fg-muted tabular-nums">
        {busy.v.map((_, i) => (
          <span key={i} className="flex-1 text-center">{(busy.from + i) % labelEvery === 0 ? busy.from + i : ''}</span>
        ))}
      </div>
      <p className="m-0 mt-2 text-sm text-fg">{summary}</p>
      <p className="m-0 mt-0.5 text-xs text-fg-muted">카카오맵 방문 통계, 일주일 평균</p>
    </Section>
  );
}

export function PlaceSheet({
  place, ratings, details, means, googleEnabled, distanceKm, highlight, candidate, onToggleCandidate, onClose, visit, onToggleVisit, onNote, onVerdict, nav,
}: Props) {
  const menus = details?.menus ?? ratings?.menus;
  // 열거나 이전, 다음으로 넘기면 초점을 가게 이름으로 옮긴다. 지도에서 골랐을 때 화면이 튀지 않게 굴리지 않는다.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [place.placeId]);
  // 좌우로 밀어 목록의 이전·다음 가게로(카카오맵 6.28 「장소 패널 좌우 넘기기」).
  // 밀리는 동안 본문을 손가락을 따라 조금 움직여 넘어간다는 걸 보여 준다 — 매 움직임마다
  // 다시 그리지 않도록 상태 대신 ref 와 style 을 직접 만진다.
  const swipe = useRef<{ x: number; y: number; dx: number; axis: 'x' | 'y' | null } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    // 메모 칸 안에서 글자를 고르는 손짓은 넘기기가 아니다.
    const typing = (e.target as HTMLElement).closest('textarea, input');
    swipe.current = nav && e.touches.length === 1 && !typing
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, axis: null }
      : null;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const s = swipe.current;
    if (!s) return;
    const dx = e.touches[0].clientX - s.x;
    const dy = e.touches[0].clientY - s.y;
    // 처음 10px 로 방향을 정하고 그 뒤로는 바꾸지 않는다. 대각선이면 세로(스크롤)로 본다.
    if (!s.axis && Math.hypot(dx, dy) > 10) s.axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? 'x' : 'y';
    if (s.axis !== 'x') return;
    s.dx = dx;
    if (body.current) body.current.style.transform = `translateX(${dx * 0.4}px)`;
  };
  const onTouchEnd = () => {
    const s = swipe.current;
    onTouchCancel();
    if (s?.axis !== 'x' || Math.abs(s.dx) < SWIPE_PX) return;
    if (s.dx < 0) nav?.onNext?.();
    else nav?.onPrev?.();
  };
  // 시스템이 손가락을 가져가면(안드로이드 가장자리 뒤로 가기 등) 넘기지 않고 제자리로만.
  const onTouchCancel = () => {
    swipe.current = null;
    if (body.current) body.current.style.transform = '';
  };

  // 메모는 칸을 떠날 때(onBlur) 저장한다. 그런데 칸에 커서가 있는 채로 가게가 바뀌거나 상세가 닫히면
  // blur 없이 칸이 사라질 수 있다 — 쓰던 글을 들고 있다가 그때 저장한다.
  const draft = useRef<{ placeId: string; note: string } | null>(null);
  const saveNote = useRef(onNote);
  saveNote.current = onNote;
  useEffect(() => () => {
    const d = draft.current;
    draft.current = null;
    if (d) saveNote.current(d.placeId, d.note);
  }, [place.placeId]);

  const k = ratings?.kakao;
  const n = ratings?.naver;
  const sum = summarize(ratings, means);
  const status = openStatus(place.closed ? undefined : ratings?.hours, undefined, ratings?.hoursDay);
  const price = formatPrice(k?.price);
  const rank = rankLabel(k?.rank);

  const rows = ratingRows(place, ratings, googleEnabled);

  // 배열의 0번은 오늘이 아니라 수집한 날이다. 요일 이름은 수집 요일부터 붙이고,
  // 굵게 표시할 "오늘" 은 며칠 어긋났는지 계산해 찾는다.
  const now = new Date();
  const baseDay = ratings?.hoursDay ?? seoulDay(now);
  const todayCell = todayIndex(ratings?.hoursDay, now);

  return (
    <div
      className="flex flex-col h-full overflow-hidden touch-pan-y"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchCancel}
    >
      <header className="pl-4 pr-1 pb-2 shrink-0 flex items-start gap-1">
        <div className="flex-1 min-w-0 pt-1.5">
          <h3 ref={heading} tabIndex={-1} className="font-extrabold text-[1.625rem] leading-tight tracking-tight text-fg m-0 line-clamp-2 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{place.name}</h3>
          <p className="m-0 mt-0.5 text-sm text-fg-muted">
            {[place.mcidName || place.category, place.dong || place.sigungu, distanceKm != null && formatDistance(distanceKm), price].filter(Boolean).join(', ')}
          </p>
        </div>
        <div className="flex items-center shrink-0">
          {/* 밀어 넘기기는 손가락 전용이라 같은 일을 하는 버튼을 둔다(키보드, 마우스, 보조기술). */}
          {nav && (
            <>
              <button type="button" onClick={nav.onPrev} disabled={!nav.onPrev} aria-label={`이전 가게 (${nav.position})`} className={ICON_BUTTON}>
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button type="button" onClick={nav.onNext} disabled={!nav.onNext} aria-label={`다음 가게 (${nav.position})`} className={ICON_BUTTON}>
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}
          <button type="button" onClick={onClose} aria-label="가게 정보 닫기" className={ICON_BUTTON}>
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* 가게가 바뀌면 본문을 새로 띄운다 — 스크롤을 맨 위로, 메모 칸도 그 가게 것으로. */}
      <div key={place.placeId} ref={body} className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        {(place.closed || place.infoChanged) && (
          <Callout.Root tone="warning" className="mb-3" role="status">
            <Callout.Content>
              <Callout.Description>{place.closed
                ? '네이버에 폐업한 곳으로 표시돼 있어요. 가기 전에 네이버에서 확인해 보세요.'
                : '네이버에 정보가 바뀐 곳으로 표시돼 있어요. 주소와 영업시간을 네이버에서 확인해 보세요.'}</Callout.Description>
            </Callout.Content>
          </Callout.Root>
        )}

        {/* 종합 평점과 그 근거. 막대가 없는 곳은 점수 대신 이유를 적는다. */}
        <div className="flex items-center gap-4 py-2.5 border-y border-line-subtle">
          <p className="m-0 shrink-0 w-[4.75rem]">
            {sum.combined != null ? (
              <>
                <span className="block text-[2.5rem] font-extrabold leading-none text-primary-fg">{sum.combined.toFixed(1)}</span>
                <span className="block mt-1 text-xs text-fg-muted">
                  {/* 한 곳의 점수뿐이면 그 지도 이름을 적는다. 여러 곳을 합친 값처럼 보이지 않게. */}
                  {scoreLabel(sum)}{sum.confidence === 'low' && sum.totalReviews < 100 ? ', 리뷰 적음' : ''}
                </span>
              </>
            ) : <span className="block text-sm text-fg-muted">평점 없음</span>}
          </p>
          <ul className="flex-1 min-w-0 m-0 p-0 list-none grid gap-1" aria-label="지도별 평점">
            {rows.map((row) => (
              <li key={row.brand} className="grid grid-cols-[3.75rem_1fr_auto] items-center gap-x-2 text-sm">
                <span className="text-fg">{row.name}</span>
                <span aria-hidden="true" className="h-2 rounded-full bg-line-subtle overflow-hidden">
                  <span className="block h-full origin-left bg-primary" style={{ transform: `scaleX(${(row.score ?? 0) / 5})` }} />
                </span>
                <span className={`min-w-[2.25rem] text-right ${row.score != null ? 'font-semibold text-fg' : 'text-fg-muted'}`}>
                  {row.score?.toFixed(1) ?? (row.state === '비공개' ? '비공개' : '없음')}
                </span>
                {row.note && <span className="col-start-2 col-span-2 -mt-1 text-xs text-fg-muted">{row.note}</span>}
              </li>
            ))}
          </ul>
        </div>

        <dl className="m-0 py-2 grid grid-cols-[3.75rem_1fr] gap-x-2 gap-y-1 text-base">
          <dt className="text-fg-muted">영업</dt>
          <dd className={`m-0 font-bold ${status.text ? STATE_CLASS[status.state] : 'text-fg-muted'}`}>{status.text || '영업시간 모름'}</dd>
          <dt className="text-fg-muted">주소</dt>
          <dd className="m-0 font-semibold">{place.address || '모름'}</dd>
        </dl>

        <PlaceLinks place={place} />

        <div className="flex gap-2 mt-2">
          <button
            type="button"
            onClick={() => onToggleVisit(place.placeId)}
            aria-pressed={Boolean(visit)}
            className={SECONDARY}
          >
            <Check className="w-[1.125rem] h-[1.125rem]" aria-hidden="true" />
            {visit ? `${visitDate(visit.at)}에 가 봤어요` : '가 봤어요'}
          </button>
          <button type="button" onClick={() => onToggleCandidate(place.placeId)} aria-pressed={candidate} className={SECONDARY}>
            {candidate ? <Check className="w-[1.125rem] h-[1.125rem]" aria-hidden="true" /> : <Plus className="w-[1.125rem] h-[1.125rem]" aria-hidden="true" />}
            {candidate ? '후보에 담음' : '약속 후보 담기'}
          </button>
        </div>

        {/* 방문 기록은 이 브라우저에만 남는다. 네이버 즐겨찾기는 읽기만 하기 때문이다. */}
        {visit && (
          <div className="mt-3">
            {onVerdict && (
              <div role="group" aria-label="다녀온 뒤 평가" className="flex flex-wrap gap-1.5">
                {VERDICTS.map((v) => {
                  const on = visit.verdict === v;
                  return (
                    <Chip.Root
                      key={v}
                      size="large"
                      variant="outlineWeak"
                      data-checked={on || undefined}
                      aria-pressed={on}
                      onClick={() => onVerdict(place.placeId, on ? null : v)}
                    >
                      <Chip.Label data-checked={on || undefined}>{VERDICT_LABEL[v]}</Chip.Label>
                    </Chip.Root>
                  );
                })}
              </div>
            )}
            <label className="sr-only" htmlFor={`note-${place.placeId}`}>메모</label>
            <textarea
              id={`note-${place.placeId}`}
              defaultValue={visit.note ?? ''}
              onChange={(e) => { draft.current = { placeId: place.placeId, note: e.target.value }; }}
              onBlur={(e) => { draft.current = null; onNote(place.placeId, e.target.value); }}
              placeholder="메모: 다음에 시킬 메뉴, 함께 간 사람"
              rows={2}
              className="mt-2 w-full text-base rounded-xl p-3 bg-surface-fill text-fg border border-transparent resize-y focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
          </div>
        )}

        {highlight && (
          <p className="m-0 mt-4 text-[0.9375rem] text-fg">
            <span className="block text-xs text-fg-muted">다른 가게보다 특히 많이 꼽은 점</span>
            <span className="font-bold">{highlight.t}</span> <span className="tabular-nums">{highlight.n.toLocaleString()}명</span>
          </p>
        )}
        {rank && <p className="m-0 mt-2 text-sm text-fg-muted">카카오맵 {rank}</p>}

        <div className="mt-4">
          {(n?.blogs || k?.blogs) ? (
            <p className="m-0 mt-2 text-xs text-fg-muted tabular-nums">
              블로그 리뷰 {[n?.blogs && `네이버 ${formatCount(n.blogs)}개`, k?.blogs && `카카오맵 ${formatCount(k.blogs)}개`].filter(Boolean).join(', ')}
            </p>
          ) : null}
          {sum.caution && <p className="m-0 mt-2 text-xs text-[var(--matpin-closing)]">{sum.caution}</p>}
          {googleEnabled && ratings?.google && (
            /* 귀속 표시는 의무다(Places 정책). 자체 제작 'G' 배지는 로고도 텍스트도 아니라
               여기에 "Google Maps" 를 그대로 적고 그 지도로 가는 길을 함께 둔다.
               수집 시각을 같이 적는 이유: 값을 무기한 보관하고 오래된 것부터 갱신하므로,
               지금 보는 숫자가 며칠 전 것인지 사용자가 알아야 한다. */
            <p className="m-0 mt-2 text-xs text-fg-muted">
              평점 출처 Google Maps
              {ratings.google.at ? `, ${agoLabel(ratings.google.at)} 기준` : ''}
              {place.googlePlaceId && (
                <>
                  {', '}
                  <a
                    href={`https://www.google.com/maps/place/?q=place_id:${place.googlePlaceId}`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="underline hover:text-fg"
                  >
                    구글 지도에서 보기
                  </a>
                </>
              )}
            </p>
          )}
        </div>

        {details?.ai && (
          // 출처와 주의 문구 없이는 띄우지 않는다(기획 D2). 리뷰를 기계가 요약한 문장이다.
          <Section icon={<Sparkles className="w-4 h-4" />} title="한 줄 요약">
            <p className="m-0 text-sm font-semibold text-fg">{details.ai.title}</p>
            {details.ai.points.length ? (
              <ul className="m-0 mt-2 p-0 list-none flex flex-wrap gap-1.5">
                {details.ai.points.map((point) => (
                  <li key={point} className="text-sm bg-surface-fill text-fg px-2.5 py-1 rounded-full">{point}</li>
                ))}
              </ul>
            ) : null}
            <p className="m-0 mt-2 text-xs text-fg-muted">카카오맵의 AI 요약. 리뷰를 AI가 줄인 글이라 실제와 다를 수 있어요</p>
          </Section>
        )}

        {ratings?.hours?.length ? (
          <Section icon={<Clock className="w-4 h-4" />} title="영업시간">
            <ul className="m-0 p-0 list-none grid gap-1">
              {ratings.hours.map((h, i) => {
                const { span, breaks } = splitBreak(h.trim());
                return (
                  <li key={i} className="flex gap-3 text-sm">
                    <span className={`w-6 shrink-0 ${i === todayCell ? 'font-bold text-fg' : 'text-fg-muted'}`}>
                      {DAYS[(baseDay + i) % 7]}
                    </span>
                    <span className={`tabular-nums ${span ? (i === todayCell ? 'text-fg' : 'text-fg-muted') : 'text-fg-muted'}`}>
                      {span || '휴무'}
                      {breaks && <span className="text-fg-muted">, 브레이크타임 {breaks}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Section>
        ) : null}

        {details?.busy && <BusyChart busy={details.busy} />}

        {menus?.length ? (
          <Section icon={<UtensilsCrossed className="w-4 h-4" />} title="대표 메뉴">
            <ul className="m-0 p-0 list-none grid gap-1">
              {menus.map((m, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-fg truncate">{m.name}</span>
                  <span className="text-fg-muted tabular-nums shrink-0">
                    {m.price ? `${m.price.toLocaleString()}원` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {n?.keywords?.length ? (
          // 네이버가 별점 대신 쓰는 키워드 리뷰. 몇 명이 골랐는지까지 있어야 의미가 산다.
          <Section icon={<Tag className="w-4 h-4" />} title="방문자가 꼽은 점">
            <ul className="m-0 p-0 list-none flex flex-wrap gap-1.5">
              {n.keywords.map((w) => (
                <li
                  key={w.t}
                  className="flex items-baseline gap-1 text-sm bg-surface-fill text-fg px-2.5 py-1 rounded-full"
                >
                  {w.t}
                  <span className="text-fg-muted tabular-nums">{formatCount(w.n)}</span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

      </div>
    </div>
  );
}

/** 「12월 3일」. 올해가 아니면 연도를 붙인다. */
function visitDate(iso: string): string {
  const kst = new Date(Date.parse(iso) + 9 * 3_600_000);
  const day = `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일`;
  return kst.getUTCFullYear() === new Date().getFullYear() ? day : `${kst.getUTCFullYear()}년 ${day}`;
}
