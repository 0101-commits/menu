// 여러 화면이 같이 쓰는 모양. 누르는 것은 모두 44px 이상이다.
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

export const ICON_BUTTON = `grid place-items-center w-11 h-11 shrink-0 rounded-[14px] text-fg hover:bg-surface-pressed disabled:opacity-30 transition-colors ${FOCUS}`;

export const BUTTON = `flex-1 inline-flex items-center justify-center gap-1.5 min-h-[3.375rem] px-3 rounded-[14px] text-base font-bold whitespace-nowrap transition-colors ${FOCUS}`;
export const PRIMARY = `${BUTTON} bg-primary text-on-primary hover:bg-primary-pressed`;
export const SECONDARY = `${BUTTON} bg-primary-weak text-fg hover:bg-primary-weak-pressed`;

export const chip = (on: boolean) =>
  `shrink-0 inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-[14px] text-sm font-semibold border transition-colors ${FOCUS} ` +
  (on ? 'bg-fg text-fg-inverted border-transparent' : 'bg-surface text-fg border-line hover:bg-surface-pressed');

export const FIELD = `min-h-12 w-full min-w-0 rounded-xl px-3 bg-surface-fill text-fg text-base border border-transparent ${FOCUS}`;

export const TEXT_BUTTON = `min-h-11 min-w-11 px-2 rounded-lg text-sm font-semibold text-fg-muted hover:text-fg ${FOCUS}`;
