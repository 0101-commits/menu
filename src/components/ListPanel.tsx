// 목록을 담는 껍데기. 화면 폭에 따라 두 가지로 산다.
//
//   ≥1024px  지도 왼쪽에 서는 패널
//   <1024px  지도 위로 올라오는 바텀시트. 세 단계로 멈춘다.
//
// 바텀시트가 이 개편의 핵심이다. 예전에는 w-80 짜리 사이드바가 절대배치로 서 있어서
// 390px 화면에서 지도의 80% 를 덮었다. 목록을 보려면 지도를 포기해야 했다.
//
// SEED 의 BottomSheet 를 쓰지 않는다. 그건 모달이라 열려 있는 동안 뒤를 못 만진다.
// 여기서는 시트를 연 채로 지도를 움직일 수 있어야 한다.
//
// 2026-09 개편
//   손잡이 44px + 헤더 64px = 108px 이 고정 UI 였다. 390×844 실측에서 half 스냅의
//   목록 본문이 111px 밖에 안 남아 카드(173px) 한 장도 못 들어갔다.
//   둘을 한 줄로 합쳐 56px 로 줄이고, 그 줄 전체가 드래그 손잡이가 된다 —
//   잡을 곳이 44px 막대 하나뿐이라 사람들이 목록 본문을 당기다 새로고침을 시켰다.
//
// 2026-12 가게 정보도 끌린다
//   가게 정보를 볼 때는 끌 곳이 없어(손잡이는 누르기만 됐다) 절반 높이에서 긴 내용을 읽어야 했다.
//   시트 안에서 끌리는 자리는 표시로 정한다. 부품끼리 함수를 주고받지 않는다.
//     data-grip        이름 줄. 어느 단계에서든 끌린다.
//     data-sheet-body  본문. 다 올리기 전에는 밀면 시트가 먼저 커지고, 다 올린 뒤에는 스크롤된다.
//     data-nodrag      시트를 끌지 않는 버튼.
//   목록 본문에는 표시를 달지 않는다. 절반에서 지도를 보며 목록을 넘기는 것이 이 앱의 기본이다.

import { useCallback, useEffect, useRef, useState } from 'react';

export type Snap = 'peek' | 'half' | 'full';

/** 스냅별 시트 높이. 숫자는 px 또는 뷰포트 높이 비율이다. */
const PEEK_PX = 92;
const HALF_RATIO = 0.52;
const FULL_RATIO = 0.92;

const HEIGHT: Record<Snap, string> = {
  peek: `${PEEK_PX}px`,
  half: `${HALF_RATIO * 100}svh`,
  full: `${FULL_RATIO * 100}svh`,
};

/**
 * 시트가 지금 화면 아래쪽 몇 px 를 덮고 있는지.
 * 지도가 마커를 "보이는 영역" 한가운데에 놓으려면 이 값이 필요하다.
 */
export function sheetInset(snap: Snap, viewportH: number): number {
  if (snap === 'peek') return PEEK_PX;
  return viewportH * (snap === 'half' ? HALF_RATIO : FULL_RATIO);
}

const ORDER: Snap[] = ['peek', 'half', 'full'];
/** 이만큼(px) 움직이기 전에는 누르는 것인지 끄는 것인지 정하지 않는다. */
const SLOP = 4;
/** 버튼과 링크는 손끝이 흔들려도 눌려야 한다. 아이폰이 스크롤을 시작하는 거리와 같다. */
const TAP_SLOP = 10;
/** 전체 맨 위에서 이만큼(px) 당겼으면, 그 손짓을 브라우저가 먼저 가져갔더라도 뗄 때 시트를 줄인다. */
const PULL = 48;
/** 손을 뗄 때 이보다 빠르면(px/ms) 튕긴 것이다. 화면 반 뼘을 0.4초에 미는 부드러운 손짓까지 든다. */
const FLICK = 0.3;

/**
 * 본문을 세로로 밀 때 시트가 움직이면 true, 본문이 스크롤되면 false.
 * @param atTop 본문이 맨 위까지 올라와 있는지
 * @param dy 손가락이 움직인 거리. 위로 밀면 음수다.
 */
export function sheetMoves(snap: Snap, atTop: boolean, dy: number): boolean {
  return snap !== 'full' || (atTop && dy > 0);
}

/**
 * 손을 뗄 때 멈출 단계. 튕기면 그 방향의 다음 단계, 아니면 가장 가까운 단계.
 * 가까운 쪽으로만 보내면 짧게 튕긴 손짓이 제자리로 돌아온다.
 * @param speed 시트가 커지는 빠르기(px/ms). 줄어들면 음수다.
 */
export function snapAt(height: number, speed: number, viewportH: number): Snap {
  const at = (s: Snap) => sheetInset(s, viewportH);
  if (speed > FLICK) return ORDER.find((s) => at(s) > height) ?? 'full';
  if (speed < -FLICK) return [...ORDER].reverse().find((s) => at(s) < height) ?? 'peek';
  return ORDER.reduce((best, s) => (Math.abs(at(s) - height) < Math.abs(at(best) - height) ? s : best));
}

interface Props {
  snap: Snap;
  onSnapChange: (s: Snap) => void;
  desktop: boolean;
  /** 손잡이 줄 안에 함께 서는 제목 영역. 그 줄 전체가 드래그 손잡이다. */
  title?: React.ReactNode;
  children: React.ReactNode;
}

/** 손가락 하나가 시트에 닿아 있는 동안의 기록. */
interface Press {
  id: number;
  x: number;
  y: number;
  /** 닿았을 때의 시트 높이. */
  height: number;
  /** 본문에서 시작했으면 그 본문. 이름 줄이나 손잡이면 null. */
  body: HTMLElement | null;
  /** 움직이지 않고 떼면 단계를 바꾸는 자리(목록 제목 줄). */
  tap: boolean;
  /** 이만큼 움직여야 끌기로 친다. */
  slop: number;
  /** 시트가 가져간 손짓인지. 한 번 정하면 뗄 때까지 그대로다. */
  taken: boolean;
  /** 마지막 0.1초의 자리. 뗄 때 빠르기를 잰다. */
  trail: { y: number; t: number }[];
}

export function ListPanel({ snap, onSnapChange, desktop, title, children }: Props) {
  const ref = useRef<HTMLElement>(null);
  const row = useRef<HTMLDivElement>(null);
  /** 끄는 동안의 시트 높이. 끌지 않으면 null 이고 단계 높이를 쓴다. */
  const [height, setHeight] = useState<number | null>(null);
  const press = useRef<Press | null>(null);
  /**
   * 전체 맨 위에서 시작한 손짓의 첫 자리. 사파리는 첫 움직임 한 번으로 스크롤할지 정해 버려서, 아주 천천히 당기거나
   * 버튼 위에서 당기면 본문만 고무줄처럼 늘어난다. 그런 손짓은 따라가지는 못해도 뗄 때 줄여 준다.
   */
  const pull = useRef<{ x: number; y: number; body: HTMLElement } | null>(null);
  /** 끌던 손을 뗀 때. 곧바로 따라오는 click 은 끌기의 끝이지 누르기가 아니다. */
  const dropped = useRef(-Infinity);

  // 듣는 함수를 끌던 중에 갈아 끼우면 움직임을 놓친다. 한 번만 달고, 지금 단계는 ref 로 읽는다.
  const now = useRef({ snap, onSnapChange });
  now.current = { snap, onSnapChange };
  const cycle = useCallback(() => now.current.onSnapChange(ORDER[(ORDER.indexOf(now.current.snap) + 1) % ORDER.length]), []);

  useEffect(() => {
    const el = ref.current;
    if (desktop || !el) return;

    /** 이 손짓을 시트가 가져갈지. 옆으로 밀거나(앞뒤 가게로 넘기기) 본문이 스크롤될 차례면 놓아준다. */
    const takes = (x: number, y: number): boolean => {
      const p = press.current;
      if (!p || p.taken) return Boolean(p);
      const dx = x - p.x;
      const dy = y - p.y;
      if (Math.hypot(dx, dy) < p.slop) return false;
      if (Math.abs(dx) > Math.abs(dy) || (p.body && !sheetMoves(now.current.snap, p.body.scrollTop < 1, dy))) {
        press.current = null;
        return false;
      }
      p.taken = true;
      p.y = y; // 여기서부터 따라간다. 망설인 거리만큼 시트가 튀지 않게.
      return true;
    };
    const heightAt = (p: Press, y: number) => Math.min(window.innerHeight * FULL_RATIO, Math.max(64, p.height - (y - p.y)));

    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p || e.pointerId !== p.id || !takes(e.clientX, e.clientY)) return;
      p.trail = [...p.trail.filter((s) => e.timeStamp - s.t < 100), { y: e.clientY, t: e.timeStamp }];
      setHeight(heightAt(p, e.clientY));
    };
    const end = (e: PointerEvent) => {
      const p = press.current;
      if (!p || e.pointerId !== p.id) return;
      press.current = null;
      if (e.type === 'pointerup') pull.current = null; // 끝까지 시트 차지였다. 취소면 브라우저가 가져간 것이라 남겨 둔다.
      if (!p.taken) {
        // 손잡이 막대(16px)만 누르게 두면 손가락으로 못 맞춘다. 목록에서는 제목 줄 전체가 누르는 자리다.
        if (p.tap && e.type === 'pointerup') cycle();
        return;
      }
      dropped.current = e.timeStamp;
      setHeight(null);
      // 놓는 순간의 좌표로 판정한다. 상태(height)로 보면 마지막 움직임이 아직 반영되기 전이라
      // 빠르게 튕긴 손짓이 안 움직인 것으로 읽힌다. 취소된 손짓에는 좌표가 없어 마지막 자리를 쓴다.
      const y = e.type === 'pointerup' ? e.clientY : p.trail[p.trail.length - 1]?.y ?? p.y;
      const from = p.trail.find((s) => e.timeStamp - s.t < 100);
      const speed = from ? (from.y - y) / Math.max(1, e.timeStamp - from.t) : 0;
      now.current.onSnapChange(snapAt(heightAt(p, y), speed, window.innerHeight));
    };
    // 시트가 가져간 손짓에서는 브라우저가 본문을 스크롤하지 못하게 한다. 첫 움직임에서 막아야 듣는다.
    const hold = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length > 1 || (pull.current?.body.scrollTop ?? 0) > 1) pull.current = null; // 키우는 중이거나 이미 넘겨 봤다
      if (t && takes(t.clientX, t.clientY) && e.cancelable) e.preventDefault();
    };

    const release = (e: TouchEvent) => {
      const s = pull.current;
      const t = e.changedTouches[0];
      pull.current = null;
      if (!s || !t || s.body.scrollTop > 1 || window.getSelection()?.isCollapsed === false) return;
      if (t.clientY - s.y >= PULL && t.clientY - s.y > Math.abs(t.clientX - s.x)) now.current.onSnapChange('half');
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    el.addEventListener('touchmove', hold, { passive: false });
    el.addEventListener('touchend', release, { passive: true });
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      el.removeEventListener('touchmove', hold);
      el.removeEventListener('touchend', release);
    };
  }, [desktop, cycle]);

  const onPointerDown = (e: React.PointerEvent) => {
    dropped.current = -Infinity;
    pull.current = null;
    const t = e.target as HTMLElement;
    if (!e.isPrimary || e.button !== 0 || t.closest('[data-nodrag], textarea, input')) return;
    const title = row.current?.contains(t) ?? false;
    const grip = title || Boolean(t.closest('[data-grip]'));
    const body = grip ? null : t.closest<HTMLElement>('[data-sheet-body]');
    // 마우스로 본문을 끄는 것은 글자 고르기다. 스크롤은 바퀴로 한다.
    if (!grip && (!body || e.pointerType === 'mouse')) return;
    if (body && snap === 'full' && body.scrollTop < 1) pull.current = { x: e.clientX, y: e.clientY, body };
    press.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY, height: ref.current?.getBoundingClientRect().height ?? 0,
      body, tap: title && !t.closest('button'), slop: t.closest('button, a') ? TAP_SLOP : SLOP, taken: false, trail: [],
    };
  };

  if (desktop) {
    return (
      <aside className="absolute left-4 top-4 bottom-4 z-20 w-96 flex flex-col bg-surface shadow-2xl rounded-xl overflow-hidden">
        {title}
        {children}
      </aside>
    );
  }

  return (
    <aside
      ref={ref}
      className="absolute left-0 right-0 bottom-0 z-20 flex flex-col bg-surface shadow-2xl rounded-t-2xl overflow-hidden"
      style={{
        height: height != null ? `${height}px` : HEIGHT[snap],
        transition: height != null ? 'none' : 'height .22s cubic-bezier(.32,.72,0,1)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
      onPointerDown={onPointerDown}
      onClickCapture={(e) => { if (e.timeStamp - dropped.current < 400) { e.preventDefault(); e.stopPropagation(); } }}
    >
      <div ref={row} className="shrink-0 touch-none cursor-grab active:cursor-grabbing">
        {/* 키보드, 보조기술, 손가락이 모두 쓰는 손잡이. 누르면 단계가 바뀌고 끌면 시트가 따라온다. */}
        <button
          type="button"
          onClick={cycle}
          aria-label={`목록 크기 바꾸기 (현재 ${snap === 'peek' ? '접힘' : snap === 'half' ? '절반' : '전체'})`}
          className="w-full grid place-items-center h-4 pt-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
        >
          <span aria-hidden="true" className="block w-10 h-1 rounded-full bg-line-strong" />
        </button>
        {title}
      </div>
      {children}
    </aside>
  );
}

/** 1024px 이상인지. 레이아웃 분기를 한 곳에서만 판단한다. */
export function useDesktop(): boolean {
  const [desktop, setDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setDesktop(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return desktop;
}
