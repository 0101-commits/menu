// 약속 장소 찾기. 장소와 시각, 자리 조건을 넣으면 그 시각에 영업하는 곳을 골라 나란히 견준다.

import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Place } from '../types';
import { formatDistance, haversine } from '../lib/geo';
import { openStatus, splitBreak, todayIndex } from '../lib/hours';
import { geocodePlace } from '../lib/kakao';
import { PLAN_SITUATIONS, dayLabel, findPlan, isOpenAt, planDate, timeLabel } from '../lib/plan';
import { summarize } from '../lib/rating';
import type { SituationKey } from '../lib/situations';
import { FoodTile } from '../components/FoodTile';
import { Page } from '../components/Page';
import { PlaceCard } from '../components/PlaceCard';
import { FIELD, PRIMARY, SECONDARY, TEXT_BUTTON, chip } from '../components/ui';
import type { PageProps } from './types';

const TIMES = Array.from({ length: 28 }, (_, i) => 10 * 60 + i * 30);
const COMPARE = 3;

interface Props extends PageProps {
  places: Place[];
  /** 가게 정보에서 「약속 후보 담기」로 담은 곳 */
  candidates: Place[];
  onRemoveCandidate: (placeId: string) => void;
  mapCenter: { lat: number; lng: number } | null;
}

interface Query { label: string; center: { lat: number; lng: number }; day: number; minutes: number; situation: SituationKey | null; radius: number }

export function PlanPage({ places, candidates, onRemoveCandidate, mapCenter, ratings, means, visits, showGoogle, onOpenPlace, onShowOnMap, ...page }: Props) {
  const [now] = useState(() => new Date());
  const [where, setWhere] = useState('');
  const [day, setDay] = useState(0);
  const [minutes, setMinutes] = useState(19 * 60);
  const [situation, setSituation] = useState<SituationKey | null>(null);
  const [query, setQuery] = useState<Query | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  /** 표에 넣을 곳. null 이면 담은 후보와 평점 높은 곳으로 채운다. */
  const [chosen, setChosen] = useState<string[] | null>(null);

  const search = async () => {
    setNotice('');
    const text = where.trim();
    let center = mapCenter;
    let label = '보고 있는 지도';
    if (text) {
      setBusy(true);
      try {
        const [hit] = await geocodePlace(text);
        if (!hit) { setNotice(`「${text}」 위치를 찾지 못했어요. 역이나 동네 이름으로 다시 적어 주세요.`); return; }
        center = { lat: hit.lat, lng: hit.lng };
        label = text;
      } catch {
        setNotice('위치를 찾는 중에 연결이 끊겼어요. 잠시 뒤 다시 눌러 주세요.');
        return;
      } finally { setBusy(false); }
    }
    if (!center) { setNotice('어디서 만날지 적어 주세요.'); return; }
    setChosen(null);
    setQuery({ label, center, day, minutes, situation, radius: 1000 });
  };
  const change = (patch: Partial<Query>) => {
    if (!query) return;
    if ('situation' in patch) setSituation(patch.situation ?? null);
    setChosen(null);
    setQuery({ ...query, ...patch });
  };

  const at = useMemo(() => query && planDate(now, query.day, query.minutes), [now, query]);
  const result = useMemo(
    () => query && at ? findPlan({ places, ratings, means, center: query.center, radius: query.radius, at, situation: query.situation }) : null,
    [query, at, places, ratings, means],
  );
  const pool = useMemo(() => {
    const found = result?.places ?? [];
    return [...candidates, ...found.filter((p) => !candidates.some((c) => c.placeId === p.placeId))];
  }, [candidates, result]);
  const table = chosen
    ? chosen.flatMap((id) => pool.find((p) => p.placeId === id) ?? [])
    : pool.slice(0, COMPARE);
  const rest = pool.filter((p) => !table.includes(p));
  /** 자리가 다 찼으면 마지막 칸을 바꾼다. */
  const putInTable = (place: Place) =>
    setChosen([...table.map((p) => p.placeId).slice(0, COMPARE - 1), place.placeId]);

  const keyword = PLAN_SITUATIONS.find((s) => s.key === query?.situation);
  const distanceOf = (p: Place) => query ? haversine(query.center.lat, query.center.lng, p.lat, p.lng) : null;
  const hoursOf = (p: Place): string => {
    const r = ratings[p.placeId];
    if (!r?.hours?.length) return '모름';
    const cell = r.hours[todayIndex(r.hoursDay, at ?? now)];
    if (cell === undefined) return '모름';
    const { span } = splitBreak(cell.trim());
    if (!span) return '휴무';
    const close = span.match(/~\s*(\d{1,2}:\d{2})/)?.[1] ?? span;
    if (at && !isOpenAt(p, ratings, at)) return openStatus(r.hours, at, r.hoursDay).state === 'break' ? '브레이크타임' : '영업 안 함';
    return `${close}까지`;
  };
  const rowsOf: { label: string; text: (p: Place) => string; value?: (p: Place) => number | null; low?: boolean }[] = [
    { label: '평점', text: (p) => summarize(ratings[p.placeId], means).combined?.toFixed(1) ?? '없음', value: (p) => summarize(ratings[p.placeId], means).combined },
    ...(query ? [{ label: '거리', text: (p: Place) => formatDistance(distanceOf(p)!), value: distanceOf, low: true }] : []),
    { label: query ? `${timeLabel(query.minutes)} 영업` : '오늘 영업', text: hoursOf },
    ...(keyword ? [{
      label: `${keyword.label} 꼽음`,
      text: (p: Place) => { const n = ratings[p.placeId]?.naver?.keywords?.find((k) => k.t === keyword.keyword)?.n; return n ? `${n.toLocaleString()}명` : '없음'; },
      value: (p: Place) => ratings[p.placeId]?.naver?.keywords?.find((k) => k.t === keyword.keyword)?.n ?? null,
    }] : []),
    { label: '첫 메뉴', text: (p) => { const m = ratings[p.placeId]?.menus?.find((v) => v.price); return m ? `${m.price!.toLocaleString()}원` : '모름'; } },
  ];
  const best = (row: (typeof rowsOf)[number]) => {
    if (!row.value || table.length < 2) return null;
    const values = table.map(row.value).filter((v): v is number => v != null);
    if (!values.length) return null;
    return row.low ? Math.min(...values) : Math.max(...values);
  };

  return (
    <Page title="약속 장소 찾기" {...page}>
      <div className="flex-1 overflow-y-auto overscroll-contain pb-8">
        <form className="px-5 grid gap-3" onSubmit={(e) => { e.preventDefault(); void search(); }}>
          <label className="grid gap-1 text-sm font-medium text-fg-muted">
            어디서
            <input className={FIELD} value={where} onChange={(e) => setWhere(e.target.value)} placeholder="성수역 (비워 두면 보고 있는 지도)" enterKeyHint="search" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-sm font-medium text-fg-muted">
              날짜
              <select className={FIELD} value={day} onChange={(e) => setDay(Number(e.target.value))}>
                {Array.from({ length: 14 }, (_, i) => <option key={i} value={i}>{dayLabel(now, i)}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium text-fg-muted">
              시각
              <select className={FIELD} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                {TIMES.map((t) => <option key={t} value={t}>{timeLabel(t)}</option>)}
              </select>
            </label>
          </div>
          <div role="group" aria-label="어떤 자리" className="flex flex-wrap gap-2">
            {PLAN_SITUATIONS.map((s) => (
              <button key={s.key} type="button" aria-pressed={situation === s.key} className={chip(situation === s.key)} onClick={() => setSituation(situation === s.key ? null : s.key)}>{s.label}</button>
            ))}
          </div>
          {notice && <p className="m-0 text-sm text-[var(--matpin-closing)]" role="alert">{notice}</p>}
          <button type="submit" disabled={busy} className={PRIMARY}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}찾기
          </button>
        </form>

        {query && result && (
          <div className="px-5 pt-6" aria-live="polite">
            <h3 className="m-0 text-[1.375rem] font-bold leading-snug tracking-tight">
              {query.label} {query.radius / 1000}km 안, {dayLabel(now, query.day)} {timeLabel(query.minutes)}에<br />
              {result.places.length > 0
                ? `${keyword ? `「${keyword.label}」로 꼽힌` : '영업하는'} ${result.places.length}곳`
                : keyword && result.withoutSituation > 0 ? `「${keyword.label}」로 꼽힌 곳이 없어요` : '영업하는 곳이 없어요'}
            </h3>
            {result.places.length === 0 && (
              <div className="mt-3 grid gap-2">
                {result.alternatives.map((alt) => (
                  <button key={alt.key} type="button" onClick={() => change({ situation: alt.key })} className="flex justify-between items-center min-h-12 border-b border-line-subtle text-left font-semibold">
                    「{alt.label}」로 바꾸기<span className="font-normal text-fg-muted">{alt.count}곳</span>
                  </button>
                ))}
                {query.situation && result.withoutSituation > 0 && (
                  <button type="button" className={PRIMARY} onClick={() => change({ situation: null })}>자리 조건 빼고 {result.withoutSituation}곳 보기</button>
                )}
                {query.radius < 3000 && (
                  <button type="button" className={SECONDARY} onClick={() => change({ radius: 3000 })}>3km까지 넓히기</button>
                )}
              </div>
            )}
          </div>
        )}

        {table.length > 0 && (
          <div className="px-5 pt-5">
            {!query && <h3 className="m-0 mb-2 text-[1.0625rem] font-bold">담은 후보 {candidates.length}곳</h3>}
            <table className="w-full table-fixed border-collapse text-sm">
              <thead>
                <tr>
                  <th className="w-[4.75rem]"><span className="sr-only">항목</span></th>
                  {table.map((p) => (
                    <th key={p.placeId} scope="col" className="align-top p-1 font-normal">
                      <button type="button" onClick={() => onOpenPlace(p, table)} className="w-full grid justify-items-center gap-1 rounded-xl p-1 hover:bg-surface-pressed">
                        <FoodTile place={p} size={40} />
                        <span className="font-bold text-fg leading-tight line-clamp-2 break-keep">{p.name}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rowsOf.map((row) => {
                  const top = best(row);
                  return (
                    <tr key={row.label} className="border-t border-line-subtle">
                      <th scope="row" className="py-2.5 text-left font-normal text-fg-muted">{row.label}</th>
                      {table.map((p) => (
                        <td key={p.placeId} className={`py-2.5 px-1 text-center tabular-nums break-keep ${top != null && row.value!(p) === top ? 'font-extrabold text-fg' : 'text-fg-muted'}`}>{row.text(p)}</td>
                      ))}
                    </tr>
                  );
                })}
                <tr className="border-t border-line-subtle">
                  <th><span className="sr-only">빼기</span></th>
                  {table.map((p) => {
                    const saved = candidates.some((c) => c.placeId === p.placeId);
                    return (
                      <td key={p.placeId} className="text-center">
                        <button type="button" className={TEXT_BUTTON} aria-label={`${p.name} ${saved ? '후보에서 빼기' : '표에서 빼기'}`} onClick={() => {
                          setChosen(table.map((v) => v.placeId).filter((id) => id !== p.placeId));
                          if (saved) onRemoveCandidate(p.placeId);
                        }}>빼기</button>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
            {table.length > 1 && <p className="m-0 mt-1 text-xs text-fg-muted">가장 나은 값은 굵게 표시했어요.</p>}
            <div className="flex pt-3">
              <button type="button" className={PRIMARY} onClick={() => onShowOnMap(table)}>지도로 보기</button>
            </div>
          </div>
        )}

        {rest.length > 0 && (
          <section className="pt-6">
            <h3 className="m-0 px-5 text-[1.0625rem] font-bold">다른 곳 고르기</h3>
            <ul className="m-0 p-0 list-none">
              {rest.slice(0, 20).map((p) => (
                <PlaceCard
                  key={p.placeId} place={p} ratings={ratings[p.placeId]} means={means} showGoogle={showGoogle}
                  distanceKm={distanceOf(p) ?? undefined} visited={Boolean(visits[p.placeId])} verdict={visits[p.placeId]?.verdict} onDetail={(v) => onOpenPlace(v, pool)}
                  action={<button type="button" className={`${TEXT_BUTTON} ml-[4.25rem] mb-1`} onClick={() => putInTable(p)} aria-label={`${p.name} 표에 넣기`}>표에 넣기</button>}
                />
              ))}
            </ul>
          </section>
        )}
      </div>
    </Page>
  );
}
