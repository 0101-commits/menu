import type { Place } from '../../types';
import type { KakaoNS } from '../../lib/kakao';
import { markerTier, type MarkerTier } from '../../lib/map-geometry';
import { LABEL_H, PIN_R, STEM, labelBox, layoutPins, overlaps, type Box } from '../../lib/pin-layout';
import type { KakaoObject } from './types';

/** 화면 밖으로 미리 칠해 두는 폭(px). 이만큼 끌기 전에는 다시 칠하지 않는다. */
const MARGIN = 256;
/** 점 반지름과 흰 테두리 두께 */
const DOT: Record<MarkerTier, { r: number; line: number }> = {
  pin: { r: 5.5, line: 1.5 },
  dotSmall: { r: 4, line: 1 },
};
/** 손가락은 점보다 굵다. 점 바깥으로 이만큼까지는 그 점을 누른 것으로 본다. */
const TOUCH_SLOP = 10;
const NAME_MAX = 9;
const PAD = 9;
const SCORE_GAP = 5;

/** 지도 위를 덮는 검색창과 분류 줄, 시트, 왼쪽 칸의 크기(px). 이름표는 이 밖에만 단다. */
export interface Insets { top: number; bottom: number; left: number }

/** 색과 글꼴은 :root 토큰(bridge.css)에서 한 번 읽는다. */
function readTheme() {
  const css = getComputedStyle(document.documentElement);
  const get = (name: string, fallback: string) => css.getPropertyValue(`--matpin-${name}`).trim() || fallback;
  return {
    ink: get('map-ink', 'black'), go: get('map-go', 'green'), paper: get('map-paper', 'white'),
    shadow: get('map-shadow', 'gray'), font: `800 15px ${get('font', 'sans-serif')}`,
  };
}

export interface DotLayer {
  /** 지도에 남길 가게. null 이면 전부다. */
  setVisible(placeIds: ReadonlySet<string> | null): void;
  /** 종합 평점. 가게 목록보다 늦게 도착하므로 나중에 넣는다. 이름표에 적고, 겹칠 때 누가 이길지도 정한다. */
  setScores(scores: ReadonlyMap<string, number>): void;
  /** 고른 가게처럼 따로 올린 핀. 캔버스에서는 빼야 두 번 그려지지 않는다. */
  setHidden(placeIds: Set<string>): void;
  /** 화면을 덮는 것의 크기. 바뀌면 이름표를 다시 고른다. */
  setInsets(insets: Insets): void;
  /**
   * 그 좌표에 그려진 가게. 핀과 이름표는 그 하나, 점은 손가락 여유 안의 것을 가까운 순으로.
   * direct = 점·핀을 정확히 눌렀다(여럿이 걸려도 첫째를 고르면 된다).
   */
  hitTest(latLng: KakaoObject): { places: Place[]; direct: boolean };
}

/**
 * 저장한 가게 전부를 캔버스 한 장에 그린다. 숫자 묶음 없이, 보이는 범위에서 평점 높은 7곳만 이름표로 나머지는 점으로.
 *
 * 카카오 마커 4,084개를 DOM 으로 올리면 확대 한 단계마다 위치 계산이 수천 번 돌아 CPU 4배 감속에서
 * 1~2초씩 멈췄다(숫자 묶음 클러스터는 다시 묶느라 7~15초로 더 느렸다). 캔버스는 화면 근처 것만
 * 다시 칠하면 되고, 끄는 동안에는 지도 판과 함께 그냥 따라 움직인다.
 * 그리는 층은 graphicsLayer — 카카오 마커·말풍선(overlayLayer)보다 아래라 고른 핀이 점에 안 덮인다.
 */
export function createDotLayer(kakao: KakaoNS, map: KakaoObject, container: HTMLElement, places: Place[]): DotLayer {
  const items = places
    .map((place) => {
      // 카카오 판 좌표는 레벨마다 WCONG 좌표의 1차식이다. WCONG 을 한 번만 구해 두고, 칠할 때는
      // 화면 기준점 둘로 식을 세워 곱셈으로 옮긴다 — SDK 좌표 변환을 가게마다 부르면 칠하기 한 번이
      // CPU 4배 감속에서 100~500ms 걸렸다. (화면 근처 오차 0.5px 이하, 400km 밖은 5px — 어차피 안 그린다)
      const latLng = new kakao.maps.LatLng(place.lat, place.lng);
      const coords = latLng.toCoords();
      return { place, latLng, cx: coords.getX() as number, cy: coords.getY() as number, score: undefined as number | undefined, name: place.name.length > NAME_MAX ? `${place.name.slice(0, NAME_MAX)}…` : place.name, nameWidth: 0, labelWidth: 0, x: 0, y: 0, dx: 0, shape: null as 'dot' | 'label' | 'covered' | null };
    });
  const canvas = document.createElement('canvas');
  canvas.style.position = 'absolute';
  canvas.style.pointerEvents = 'none';
  const ctx = canvas.getContext('2d');
  let visible: ReadonlySet<string> | null = null;
  let hidden = new Set<string>();
  let dirty = true;
  let frame = 0;
  let painted = { level: -1, left: 0, top: 0, width: 0, height: 0, refX: 0, refY: 0 };

  let insets: Insets = { top: 0, bottom: 0, left: 0 };
  const theme = readTheme();

  const drawPin = (c: CanvasRenderingContext2D, item: (typeof items)[number]) => {
    const { x, y } = item;
    const top = y - STEM - LABEL_H;
    c.save();
    c.fillStyle = theme.ink;
    c.fillRect(x - 1, y - STEM, 2, STEM);
    c.shadowColor = theme.shadow;
    c.shadowBlur = 5;
    c.shadowOffsetY = 1.5;
    c.fillStyle = theme.paper;
    c.beginPath();
    c.roundRect(x - item.labelWidth / 2 + item.dx, top, item.labelWidth, LABEL_H, 9);
    c.fill();
    c.beginPath();
    c.arc(x, y, PIN_R, 0, Math.PI * 2);
    c.fill();
    c.shadowColor = 'transparent';
    c.fillStyle = theme.go;
    c.beginPath();
    c.arc(x, y, PIN_R - 2, 0, Math.PI * 2);
    c.fill();
    c.font = theme.font;
    c.textBaseline = 'middle';
    const start = x - item.labelWidth / 2 + item.dx + PAD;
    c.fillStyle = theme.ink;
    c.fillText(item.name, start, top + LABEL_H / 2 + 0.5);
    c.fillStyle = theme.go;
    c.fillText(item.score!.toFixed(1), start + item.nameWidth + SCORE_GAP, top + LABEL_H / 2 + 0.5);
    c.restore();
  };

  const paint = (projection: KakaoObject, left: number, top: number, width: number, height: number, level: number) => {
    if (!ctx) return;
    // 화소 수 상한 12M(아이폰 캔버스 한도 16.7M 아래). 큰 모니터 2배 화면에서 수십 MB 를 잡지 않게.
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(12e6 / (width * height)));
    canvas.style.visibility = '';
    const pxW = Math.round(width * dpr);
    const pxH = Math.round(height * dpr);
    // 크기가 같으면 버퍼를 다시 잡지 않고 지우기만 한다(수백만 화소를 매번 새로 잡으면 그것만으로 느리다).
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    canvas.style.left = `${left}px`;
    canvas.style.top = `${top}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = theme.paper;
    // WCONG → 판 좌표 식. 기준점 = 화면 왼쪽 위 · 오른쪽 아래 모서리.
    const a = projection.coordsFromPoint(new kakao.maps.Point(left + MARGIN, top + MARGIN));
    const b = projection.coordsFromPoint(new kakao.maps.Point(left + width - MARGIN, top + height - MARGIN));
    const pa = projection.pointFromCoords(a);
    const pb = projection.pointFromCoords(b);
    const ca = a.toCoords();
    const cb = b.toCoords();
    const sx = (pb.x - pa.x) / (cb.getX() - ca.getX());
    const sy = (pb.y - pa.y) / (cb.getY() - ca.getY());
    const ox = pa.x - sx * ca.getX() - left;
    const oy = pa.y - sy * ca.getY() - top;
    const tier = markerTier(level);
    const shown: typeof items = [];
    for (const item of items) {
      item.shape = null;
      if (hidden.has(item.place.placeId)) continue;
      if (visible && !visible.has(item.place.placeId)) continue;
      const x = sx * item.cx + ox;
      const y = sy * item.cy + oy;
      if (x < -16 || y < -16 || x > width + 16 || y > height + 16) continue;
      item.x = x;
      item.y = y;
      item.shape = 'dot';
      shown.push(item);
    }

    // 이름표는 덮이지 않은 화면 안에서만 고른다. 판은 화면보다 MARGIN 만큼 크다.
    const area: Box = {
      l: MARGIN + insets.left + 4, t: MARGIN + insets.top + 4,
      r: width - MARGIN - 4, b: height - MARGIN - insets.bottom - 4,
    };
    // 오른쪽 아래의 현재 위치 버튼 자리
    const avoid: Box[] = [{ l: width - MARGIN - 68, t: height - MARGIN - insets.bottom - 72, r: width - MARGIN, b: area.b }];
    ctx.font = theme.font;
    const measure = (item: (typeof items)[number]) => {
      if (item.nameWidth) return;
      item.nameWidth = ctx.measureText(item.name).width;
      item.labelWidth = item.nameWidth + ctx.measureText((item.score ?? 0).toFixed(1)).width + SCORE_GAP + PAD * 2;
    };
    // 따로 올린 고른 가게의 이름표 자리는 비워 둔다.
    for (const item of items) {
      if (!hidden.has(item.place.placeId)) continue;
      measure(item);
      avoid.push(labelBox(sx * item.cx + ox, sy * item.cy + oy, item.labelWidth));
    }
    // 칠할 때마다 순서가 같아야 이름표가 깜빡이지 않는다. 점수가 같으면 번호로 정한다.
    const ranked = shown
      .filter((item) => item.score != null && item.x >= area.l && item.x <= area.r && item.y >= area.t && item.y <= area.b)
      .sort((p, q) => q.score! - p.score! || p.place.id - q.place.id);
    ranked.forEach(measure);
    const shapes = layoutPins(ranked, area, avoid);
    ranked.forEach((item, i) => { item.dx = shapes[i] ?? 0; item.shape = shapes[i] === null ? 'dot' : 'label'; });
    const labelled = ranked.filter((item) => item.shape === 'label');
    const taken = labelled.map((item) => labelBox(item.x, item.y, item.labelWidth, item.dx));

    // 점을 먼저, 이름표를 나중에. 이름표에 가리는 점은 그리지 않는다.
    const { r, line } = DOT[tier];
    ctx.fillStyle = theme.go;
    ctx.lineWidth = line;
    for (const item of shown) {
      if (item.shape !== 'dot') continue;
      // 이름표에 가려 안 그린 점은 눌리지도 않는다. 그 자리는 이름표를 누른 것이다.
      if (taken.some((box) => overlaps(box, { l: item.x - r, t: item.y - r, r: item.x + r, b: item.y + r }))) { item.shape = 'covered'; continue; }
      ctx.beginPath();
      ctx.arc(item.x, item.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (let i = labelled.length - 1; i >= 0; i--) drawPin(ctx, labelled[i]);
    const ref = items.length ? projection.pointFromCoords(items[0].latLng) : { x: 0, y: 0 };
    painted = { level, left, top, width, height, refX: ref.x, refY: ref.y };
    dirty = false;
  };

  class Layer extends (kakao.maps.AbstractOverlay as { new (): KakaoObject }) {
    onAdd() {
      // graphicsLayer 는 문서에 없는 이름이다(SDK 4.5.29 기준 존재). 없어지면 마커 층에라도 깐다.
      const panels = this.getPanels();
      const panel: HTMLElement = panels.graphicsLayer ?? panels.overlayLayer;
      panel.insertBefore(canvas, panel.firstChild);
    }

    onRemove() {
      canvas.remove();
    }

    // 지도가 움직이거나 확대될 때마다 SDK 가 부른다(확대 한 번에도 여러 번). 한 프레임에 한 번만 칠한다.
    draw() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; this.update(); });
    }

    // 칠해 둔 판이 아직 화면을 덮고 있으면 아무것도 안 한다.
    update() {
      const projection = this.getProjection();
      if (!projection) return;
      const width = container.clientWidth;
      const height = container.clientHeight;
      const center = projection.pointFromCoords(map.getCenter());
      const left = center.x - width / 2;
      const top = center.y - height / 2;
      const level = map.getLevel();
      // 확대·setCenter 뒤에는 판 좌표의 원점이 바뀐다. 기준 가게 하나의 판 좌표로 알아챈다.
      const ref = items.length ? projection.pointFromCoords(items[0].latLng) : { x: 0, y: 0 };
      const covered = !dirty
        && level === painted.level
        && Math.abs(ref.x - painted.refX) < 0.5
        && Math.abs(ref.y - painted.refY) < 0.5
        && left >= painted.left && top >= painted.top
        && left + width <= painted.left + painted.width
        && top + height <= painted.top + painted.height;
      if (covered) return;
      paint(projection, left - MARGIN, top - MARGIN, width + MARGIN * 2, height + MARGIN * 2, level);
    }
  }

  const layer = new Layer();
  layer.setMap(map);
  const redraw = () => { dirty = true; layer.draw(); };
  // SDK 는 손으로 끌 때 draw 를 부르지 않는다(애니메이션 이동·확대 끝에만). 중심이 바뀔 때마다 살펴본다 —
  // 칠해 둔 여백 안이면 update 가 바로 돌아가므로 프레임당 좌표 변환 두 번이면 끝난다.
  kakao.maps.event.addListener(map, 'center_changed', () => layer.draw());
  // 휠·버튼 확대 애니메이션 동안 SDK 는 자기 도형만 키운다. 캔버스는 옛 자리에 남아 어긋나 보이므로
  // 잠깐 숨기고, 새 레벨로 칠할 때 다시 보인다. idle 은 혹시 칠하기가 건너뛰어졌을 때의 안전망.
  kakao.maps.event.addListener(map, 'zoom_start', () => { canvas.style.visibility = 'hidden'; });
  // 멈출 때마다 지금 화면에서 평점 높은 곳을 다시 고른다.
  kakao.maps.event.addListener(map, 'idle', () => redraw());
  // 누른 자리를 맞춰 보기 전에, 미뤄 둔 칠하기가 있으면 먼저 끝낸다(확대 직후 판 좌표가 바뀌었을 수 있다).
  const flush = () => {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    layer.update();
  };

  // 글꼴이 늦게 오면 잰 폭이 틀리다. 다시 잰다.
  void document.fonts?.ready.then(() => { for (const item of items) item.nameWidth = 0; redraw(); });

  return {
    setInsets(next) {
      if (next.top === insets.top && next.bottom === insets.bottom && next.left === insets.left) return;
      insets = next;
      redraw();
    },
    setVisible(next) {
      // 지도를 멈출 때마다 같은 묶음이 다시 들어온다. 바뀐 게 없으면 다시 칠하지 않는다.
      if (next === visible || (next && visible && next.size === visible.size && [...next].every((id) => visible!.has(id)))) return;
      visible = next;
      redraw();
    },
    setScores(scores) {
      let changed = false;
      for (const item of items) {
        const score = scores.get(item.place.placeId);
        if (score === item.score) continue;
        item.score = score;
        item.nameWidth = 0;
        changed = true;
      }
      if (changed) redraw();
    },
    setHidden(next) {
      // 지도를 멈출 때마다 같은 묶음이 다시 들어온다. 바뀐 게 없으면 다시 칠하지 않는다.
      if (next.size === hidden.size && [...next].every((id) => hidden.has(id))) return;
      hidden = next;
      redraw();
    },
    hitTest(latLng) {
      flush();
      const projection = layer.getProjection();
      if (!projection) return { places: [], direct: false };
      const point = projection.pointFromCoords(latLng);
      const x = point.x - painted.left;
      const y = point.y - painted.top;
      // 이름표가 점보다 위에 그려져 있으므로 먼저 본다. 서로 겹치지 않게 세웠으니 하나뿐이다.
      for (const item of items) {
        if (item.shape !== 'label') continue;
        const box = labelBox(item.x, item.y, item.labelWidth, item.dx);
        if (x >= box.l - 4 && x <= box.r + 4 && y >= box.t - 7 && y <= box.b + 6) {
          return { places: [item.place], direct: true };
        }
      }
      const { r } = DOT[markerTier(painted.level)];
      const reach = r + TOUCH_SLOP;
      const near: { place: Place; d: number }[] = [];
      for (const item of items) {
        if (item.shape !== 'dot') continue;
        const d = (x - item.x) ** 2 + (y - item.y) ** 2;
        if (d <= reach * reach) near.push({ place: item.place, d });
      }
      near.sort((a, b) => a.d - b.d);
      return { places: near.map((n) => n.place), direct: near.length > 0 && near[0].d <= r * r };
    },
  };
}
