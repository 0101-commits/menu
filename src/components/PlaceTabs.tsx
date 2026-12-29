// 가게 정보를 끝까지 올렸을 때 이름 아래에 서는 구역 탭. 어느 자리에서든 하나만 켜진다.
// 본문의 구역은 data-spot 으로 찾는다.

import { useEffect, useRef, useState } from 'react';

export interface Spot { key: string; label: string }

/** 본문 위 끝에서 이만큼 아래에 선이 있다고 보고, 그 선을 지난 마지막 구역을 지금 구역으로 친다. */
const LINE = 24;

/** 본문에 다시 손댄 것으로 치는 신호. focusin 은 키보드로 본문에 들어온 때다. */
const HANDS = ['pointerdown', 'wheel', 'keydown', 'focusin'];

/** 지금 켤 구역. 맨 아래까지 내렸으면 짧아서 선에 못 닿은 마지막 구역이다. */
export function currentSpot(spots: { key: string; top: number }[], atEnd: boolean): string {
  const passed = atEnd ? spots : spots.filter((spot) => spot.top <= LINE);
  return (passed[passed.length - 1] ?? spots[0])?.key ?? '';
}

/** 본문에 있는 구역들이 본문 위 끝에서 얼마나 떨어져 있는지. 화면에 놓인 차례대로. */
const spotsIn = (body: HTMLElement) => {
  const top = body.getBoundingClientRect().top;
  return [...body.querySelectorAll<HTMLElement>('[data-spot]')]
    .map((el) => ({ key: el.dataset.spot ?? '', top: el.getBoundingClientRect().top - top }));
};

export function PlaceTabs({ spots, body }: { spots: Spot[]; body: React.RefObject<HTMLElement> }) {
  const [on, setOn] = useState(spots[0]?.key);
  const strip = useRef<HTMLElement>(null);
  // 누른 탭은 본문에 다시 손댈 때까지 켜 둔다. 남은 내용이 짧으면 그 구역이 선까지 못 올라와 옆 탭이 켜진다.
  const held = useRef(false);

  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const read = () => {
      if (!held.current) setOn(currentSpot(spotsIn(el), el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1));
    };
    const free = () => { held.current = false; };
    read();
    el.addEventListener('scroll', read, { passive: true });
    for (const type of HANDS) el.addEventListener(type, free, { passive: true });
    return () => {
      el.removeEventListener('scroll', read);
      for (const type of HANDS) el.removeEventListener(type, free);
    };
  }, [body, spots.length]);

  // 좁은 화면에서는 탭 줄이 넘친다. 켜진 탭이 가려져 있으면 그만큼만 옆으로 옮긴다.
  useEffect(() => {
    const row = strip.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current]');
    if (!row || !tab) return;
    if (tab.offsetLeft < row.scrollLeft || tab.offsetLeft + tab.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollTo({ left: tab.offsetLeft - 20 });
    }
  }, [on]);

  const go = (key: string) => {
    const el = body.current;
    const spot = el && spotsIn(el).find((s) => s.key === key);
    if (!spot) return;
    held.current = true;
    setOn(key);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 첫 구역은 본문 위 여백까지 보이게 맨 위로 보낸다.
    el.scrollTo({ top: key === spots[0].key ? 0 : el.scrollTop + spot.top, behavior: calm ? 'auto' : 'smooth' });
  };

  return (
    <nav
      ref={strip}
      aria-label="가게 정보 구역"
      className="relative flex h-11 px-3 overflow-x-auto scrollbar-hide touch-pan-x border-b border-line-subtle"
    >
      {spots.map((spot) => (
        <button
          key={spot.key}
          type="button"
          onClick={() => go(spot.key)}
          aria-current={spot.key === on ? 'true' : undefined}
          className="group shrink-0 h-full px-2 text-[0.9375rem] font-medium text-fg-muted whitespace-nowrap aria-[current]:font-bold aria-[current]:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
        >
          <span className="flex items-center h-full border-b-2 border-transparent group-aria-[current]:border-fg">{spot.label}</span>
        </button>
      ))}
    </nav>
  );
}
