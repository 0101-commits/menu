// 지금 갈 곳 추천. 고르는 규칙은 lib/today-pick.ts 에 있다.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Place } from '../types';
import type { KeywordRates } from '../lib/highlights';
import { distanceM, haversine } from '../lib/geo';
import { seoulDay, seoulHour } from '../lib/hours';
import { eligiblePlaces, isMealTime, pickToday, type TodayPick } from '../lib/today-pick';
import { Page } from '../components/Page';
import { PlaceCard } from '../components/PlaceCard';
import { PRIMARY, SECONDARY } from '../components/ui';
import type { PageProps } from './types';

const RADIUS_M = [1000, 2000, 5000];
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];

interface Props extends PageProps {
  places: Place[];
  rates: KeywordRates;
  /** 현재 위치를 읽는다. 실패하면 안내 문구를 담은 오류를 던진다. */
  onLocate: () => Promise<{ lat: number; lng: number }>;
  /** 위치를 못 읽을 때 대신 쓸 기준(보고 있는 지도의 가운데) */
  mapCenter: { lat: number; lng: number } | null;
}

function momentLabel(now: Date): string {
  const hour = seoulHour(now);
  const part = hour < 6 ? '새벽' : hour < 11 ? '아침' : hour < 14 ? '점심' : hour < 17 ? '오후' : hour < 21 ? '저녁' : '밤';
  return `${DAYS[seoulDay(now)]}요일 ${part}`;
}

export function NowPage({ places, rates, onLocate, mapCenter, ratings, means, visits, showGoogle, onOpenPlace, onShowOnMap, ...page }: Props) {
  const [origin, setOrigin] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [picks, setPicks] = useState<TodayPick[]>([]);
  // 한 번 연 동안에는 같은 시각으로 고른다. 다시 고를 때 새로 읽는다.
  const [now, setNow] = useState(() => new Date());
  const center = useRef(mapCenter);

  const start = useCallback(() => {
    setNotice('');
    setOrigin(null);
    onLocate()
      .then((me) => setOrigin({ ...me, label: '현재 위치' }))
      .catch((error: Error) => {
        setNotice(error.message);
        if (center.current) setOrigin({ ...center.current, label: '보고 있는 지도' });
      });
  }, [onLocate]);
  // 화면을 열 때 한 번만 위치를 묻는다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(start, []);

  // 가까운 곳부터 본다. 3곳이 안 되면 넓힌다.
  const search = useCallback((at: Date) => {
    if (!origin) return { nearby: [] as Place[], radius: 0 };
    let nearby: Place[] = [];
    let radius = RADIUS_M[0];
    for (const r of RADIUS_M) {
      radius = r;
      nearby = eligiblePlaces({
        places: places.filter((p) => distanceM(origin.lat, origin.lng, p.lat, p.lng) <= r), ratings, visits, now: at,
      });
      if (nearby.length >= 3) break;
    }
    return { nearby, radius };
  }, [origin, places, ratings, visits]);
  const { nearby, radius } = useMemo(() => search(now), [search, now]);

  const draw = (from: Place[], at: Date, exclude?: ReadonlySet<string>) =>
    setPicks(pickToday({ places: from, ratings, means, visits, rates, origin, now: at, exclude }));
  /** 그사이 문을 닫은 곳이 나오지 않게 지금 시각으로 다시 찾아 고른다. */
  const drawOthers = () => {
    const at = new Date();
    setNow(at);
    draw(search(at).nearby, at, new Set(picks.map((p) => p.place.placeId)));
  };

  // 기준점이 정해졌을 때만 새로 뽑는다. 보는 중에 「가 봤어요」를 눌러도 추천이 바뀌지 않게.
  // 평점이 아직 안 와 뽑을 곳이 없으면 올 때까지 기다린다.
  const drawnFor = useRef<unknown>(null);
  useEffect(() => {
    if (!origin || drawnFor.current === origin || !nearby.length) return;
    drawnFor.current = origin;
    draw(nearby, now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, nearby]);

  return (
    <Page title="지금 갈 곳 추천" {...page}>
      <div className="flex-1 overflow-y-auto overscroll-contain pb-6">
        {!origin && !notice ? (
          <p className="m-0 flex items-center gap-2 px-5 py-6 text-fg-muted" role="status">
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />현재 위치를 찾고 있어요
          </p>
        ) : (
          <>
            {notice && (
              <div className="mx-5 mb-4 p-3.5 rounded-xl bg-surface-fill text-sm text-fg" role="status">
                <p className="m-0">{notice}</p>
                {origin && <p className="m-0 mt-1 text-fg-muted">지금은 보고 있는 지도의 중심을 기준으로 골랐어요.</p>}
                <button type="button" onClick={start} className="mt-1 min-h-11 font-bold text-fg underline underline-offset-4">현재 위치 다시 찾기</button>
              </div>
            )}
            {origin && (
              <h3 className="m-0 px-5 pb-2 text-[1.375rem] font-bold leading-snug tracking-tight">
                {momentLabel(now)}, {origin.label} {radius / 1000}km 안에<br />
                {nearby.length > 0
                  ? `영업 중인 ${isMealTime(now) ? '식사 장소' : '가게'} ${nearby.length}곳`
                  : `지금 영업 중인 ${isMealTime(now) ? '식사 장소' : '가게'}가 없어요`}
              </h3>
            )}
            <ul className="m-0 p-0 list-none">
              {picks.map(({ place, reason }) => (
                <PlaceCard
                  key={place.placeId} place={place} ratings={ratings[place.placeId]} means={means} showGoogle={showGoogle}
                  distanceKm={origin ? haversine(origin.lat, origin.lng, place.lat, place.lng) : undefined}
                  verdict={visits[place.placeId]?.verdict} visited={Boolean(visits[place.placeId])}
                  reason={reason} onDetail={(p) => onOpenPlace(p, picks.map((v) => v.place))}
                />
              ))}
            </ul>
            {picks.length > 0 ? (
              <div className="flex gap-2 px-5 pt-4">
                {nearby.length > picks.length && (
                  <button type="button" className={SECONDARY} onClick={drawOthers}>다른 {picks.length}곳 보기</button>
                )}
                <button type="button" className={PRIMARY} onClick={() => onShowOnMap(picks.map((p) => p.place))}>지도로 보기</button>
              </div>
            ) : origin && (
              <p className="m-0 px-5 text-sm text-fg-muted">지도를 다른 동네로 옮긴 뒤 다시 열거나, 「약속 장소 찾기」에서 시각을 바꿔 보세요.</p>
            )}
          </>
        )}
      </div>
    </Page>
  );
}
