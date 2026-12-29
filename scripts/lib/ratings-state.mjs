// 평점 수집 원본(raw/ratings.json)을 다루는 규칙 한 곳.
//
// ratings.mjs(수집) · restore-ratings.mjs(되살리기) · build-ratings.mjs(내보내기)가 같이 쓰고,
// scripts/selftest.mjs 가 실제 사례로 검사한다.

const ms = (iso) => (iso ? Date.parse(iso) : NaN);

// 같은 실행 안에서 두 번 물어(주간 샤드 + 결측분) 같은 사라짐을 두 번 세지 않는다.
const GONE_GAP_MS = 12 * 3600 * 1000;

/**
 * 한 소스(네이버·카카오)를 한 번 물은 결과 r 를 직전 칸 prev 에 합친다.
 *
 * 예전에는 실패해도 칸을 { error, at: now } 로 덮었다. 그러면 직전 정상 평점이 사라지고(내보낼 때
 * error 칸은 통째로 빠진다), 실패한 날이 수집 시각으로 찍혀 다음 실행이 「신선함」으로 보고 다시 묻지
 * 않았다(2026-10-20 장흥식당 네이버 4.4 · 방문 789 가 12월까지 빔).
 *
 *   성공(값 · 점수 없음 · 사라짐) → 새 값, at = now. 지난 실패 표시는 없어진다.
 *   실패(error · parseError)     → 직전 정상 칸을 그대로 두고 lastError · lastErrorAt 만 단다.
 *                                  at 은 그대로라 낡으면 다음 실행이 다시 묻는다.
 *                                  직전 칸이 없으면 실패만 남기고 at 은 달지 않는다(다음 실행이 다시 묻는다).
 *
 * extra 는 성공 칸에만 붙는 값(카카오 칸의 id — 어느 카카오 ID 로 받은 값인지).
 * 사라짐은 goneCount 로 확인 횟수를 센다. 12시간 넘게 띄운 확인만 한 번으로 친다.
 *
 * 직전 칸이 다른 카카오 ID 로 받은 것이면 없는 것으로 본다. 옛 ID 의 사라짐 횟수를 새 ID 에 이어 세면
 * 다시 매칭한 새 ID 가 한 번의 404 로 지워지고, 실패 때 옛 ID 의 값(다른 가게)을 직전 값으로 남기게 된다.
 */
export function settle(prevIn, r, now, extra = {}) {
  const otherId = extra.id != null && prevIn?.id != null && String(prevIn.id) !== String(extra.id);
  const prev = otherId ? undefined : prevIn;
  const failed = Boolean(r?.error || r?.parseError);
  if (!failed) {
    const next = { ...r, ...extra, at: now };
    if (r?.gone) {
      const again = prev?.gone && ms(now) - ms(prev.at) >= GONE_GAP_MS;
      next.goneCount = prev?.gone ? (prev.goneCount ?? 1) + (again ? 1 : 0) : 1;
    }
    return next;
  }
  const why = r.error ? String(r.error) : `parseError: ${String(r.parseError).slice(0, 80)}`;
  if (prev && !prev.error && !prev.parseError) return { ...prev, lastError: why, lastErrorAt: now };
  return { ...r, errorAt: now };
}

const MISSING_MODES = ['hours', 'menus', 'score', 'entry', 'naver', 'kakao'];

/**
 * --missing 모드(쉼표로 여럿)에서 이 장소의 어느 소스를 다시 물을지. 판단 기준은 이미 내보낸
 * public/data/ratings.json 의 항목 entry — 지금 화면에 보이는 상태다.
 *
 *   hours · menus · score · entry  그 칸이 비면 두 소스 다(예전 규칙)
 *   naver                          네이버 칸이 없는 곳(폐업 표시 제외). 실패로 칸이 빠진 곳이
 *                                  주간 샤드(4주에 한 번)를 기다리지 않게 한다
 *   kakao                          카카오 ID 가 있는데 카카오 칸이 없는 곳(사라진 가게는 사라짐을 다시 확인한다)
 */
export function missingWants(modes, entry, place) {
  const want = { naver: false, kakao: false };
  for (const mode of modes) {
    if (!MISSING_MODES.includes(mode)) {
      throw new Error(`--missing 값이 이상합니다: ${mode} (${MISSING_MODES.join(' | ')}, 쉼표로 여럿)`);
    }
    let both = false;
    if (mode === 'hours') both = !entry?.hours?.length;
    else if (mode === 'menus') both = !entry?.menus?.length;
    else if (mode === 'score') both = !(entry?.naver?.score ?? entry?.kakao?.score);
    // 새로 저장한 곳. 주간 샤드에만 맡기면 그 주에 1/4 만 받고 나머지는 최대 4주 뒤에 받는다(2026-12-12).
    else if (mode === 'entry') both = !entry;
    else if (mode === 'naver') want.naver ||= !entry?.naver && !entry?.closed && !place.closed;
    else if (mode === 'kakao') want.kakao ||= Boolean(place.kakaoId) && !entry?.kakao;
    if (both) { want.naver = true; want.kakao = true; }
  }
  if (!place.kakaoId) want.kakao = false;
  return want;
}

/** 카카오 칸이 지금 장소의 카카오 ID 로 받은 값인지. 칸에 id 가 없으면(옛 수집분) 지금 ID 로 본다. */
export function kakaoBelongs(k, place) {
  return Boolean(place?.kakaoId) && (!k?.id || String(k.id) === String(place.kakaoId));
}

// ---------- 항목별 수집 시각(커밋되는 상태 파일) ----------
//
// raw/ 는 커밋하지 않는다. 그래서 공개본에서 되살릴 때 「이 값을 언제 받았는지」를 알 길이 없어,
// 예전에는 ratings.json 이 마지막으로 커밋된 날짜(git log)를 모든 칸에 찍었다. CI 는 얕은 복제라
// 그 날짜가 사실상 HEAD 커밋 날짜였고, 4,000곳이 「방금 받은 값」이 되어 월간 카카오 갱신이 거의 0건이 될 수
// 있었다(menu-03). 항목·소스별 마지막 성공 시각을 여기에 남겨 커밋하고 복원 때 쓴다.
// 공개(public/)할 필요가 없는 운영 기록이라 data/ 에 둔다.
//
//   { "<네이버 place ID>": { n: 네이버 at, k: 카카오 at, kid: 그 카카오 ID, kg: 카카오 사라짐 확인 횟수 } }
export const STATE_FILE = 'data/ratings-state.json';

/** 분 단위 ISO(UTC). 30일 주기와 캐시 비교에는 이것으로 충분하고, 파일이 작아진다. */
export const stamp = (iso) => `${new Date(iso).toISOString().slice(0, 16)}Z`;

const valid = (iso) => typeof iso === 'string' && Number.isFinite(Date.parse(iso));

/** 수집 원본 → 상태. 장소 목록에 있는 곳의, 실제로 받은(at 있는) 칸만. */
export function stateFromRaw(raw, places) {
  const out = {};
  for (const p of places) {
    const v = raw[p.placeId];
    if (!v) continue;
    const st = {};
    if (valid(v.naver?.at) && !v.naver.error && !v.naver.parseError) st.n = stamp(v.naver.at);
    const k = v.kakao;
    if (valid(k?.at) && !k.error && kakaoBelongs(k, p)) {
      st.k = stamp(k.at);
      st.kid = String(p.kakaoId);
      if (k.gone) st.kg = k.goneCount ?? 1;
    }
    if (Object.keys(st).length) out[p.placeId] = st;
  }
  return out;
}

/** 한 줄에 한 곳, 키 순서 고정. 매주 커밋되므로 바뀐 곳만 diff 에 보이게 한다. */
export function serializeState(state) {
  const keys = Object.keys(state).sort((a, b) => (a.length - b.length) || (a < b ? -1 : a > b ? 1 : 0));
  return `{\n${keys.map((k) => `${JSON.stringify(k)}:${JSON.stringify(state[k])}`).join(',\n')}\n}\n`;
}

/**
 * 공개본(public/data/ratings.json) + 상태 + raw 캐시 → 수집 원본(raw/ratings.json).
 *
 * 기준은 공개본이다. raw 캐시(보강 워크플로가 Actions 캐시로 잇는 지난 실행분)는 공개본보다 「새로」 받은
 * 칸에만 쓴다. 예전에는 캐시에 있는 곳이면 공개본을 아예 안 봐서, 그 사이 동기화가 새로 받아 공개한 값을
 * 다음 보강이 옛 캐시로 되돌렸다(menu-04). 공개본 칸의 날짜를 모르면 공개본을 믿는다.
 * 카카오 AI 요약·시간대별 방문(details)은 따로 내보내므로 카카오 칸에 다시 합친다.
 */
export function restore({ published = {}, details = {}, state = {}, cache = {} }) {
  const store = {};
  let restored = 0;
  let fromCache = 0;
  const withDetails = (sid, k) => (k && details[sid] && !k.ai && !k.busy ? { ...k, ...details[sid] } : k);

  for (const [sid, entry] of Object.entries(published)) {
    const st = state[sid] ?? {};
    const { naver, kakao, ...rest } = entry;
    const out = { ...rest };
    if (naver) out.naver = { ...naver, ...(st.n ? { at: st.n } : {}) };
    if (kakao) out.kakao = { ...withDetails(sid, kakao), ...(st.k ? { at: st.k } : {}), ...(st.kid ? { id: st.kid } : {}) };
    // 사라짐은 공개본에 칸이 없다. 확인 횟수를 이어 세려면 상태에서 되살려야 한다.
    else if (st.kg) out.kakao = { gone: true, goneCount: st.kg, ...(st.k ? { at: st.k } : {}), ...(st.kid ? { id: st.kid } : {}) };
    store[sid] = out;
    restored++;
  }
  // 공개본에 항목이 통째로 없는데 사라짐 기록만 있는 곳(카카오만 있던 가게)
  for (const [sid, st] of Object.entries(state)) {
    if (store[sid] || !st.kg) continue;
    store[sid] = { kakao: { gone: true, goneCount: st.kg, ...(st.k ? { at: st.k } : {}), ...(st.kid ? { id: st.kid } : {}) } };
  }

  for (const [sid, cached] of Object.entries(cache)) {
    const cur = store[sid];
    if (!cur) { store[sid] = cached; continue; } // 공개본에 없는 것(이번 실행 진행분·실패 기록)은 그대로
    for (const src of ['naver', 'kakao']) {
      const c = cached[src];
      if (!valid(c?.at)) continue;
      const base = cur[src];
      const newer = !base || (valid(base.at) && Date.parse(c.at) > Date.parse(base.at));
      if (!newer) continue;
      cur[src] = src === 'kakao' ? withDetails(sid, c) : c;
      fromCache++;
    }
  }
  return { store, restored, fromCache };
}

/**
 * 상태 파일이 없을 때 한 번 쓰는 시작값. 공개본 이력(오래된 것 → 새 것)에서 칸이 마지막으로 바뀐
 * 커밋 날짜를 그 칸의 수집 시각으로 본다. 다시 받았는데 값이 같았던 경우는 더 오래된 날짜가 잡히므로
 * 「조금 일찍 다시 받는」 쪽으로만 틀린다.
 */
export function stateFromHistory(versions, places) {
  const last = {};
  let prev = {};
  for (const { date, ratings } of versions) {
    for (const [sid, e] of Object.entries(ratings)) {
      const was = prev[sid] ?? {};
      const cur = (last[sid] ??= {});
      for (const [src, key] of [['naver', 'n'], ['kakao', 'k']]) {
        if (!e[src]) { delete cur[key]; continue; }
        if (!cur[key] || JSON.stringify(e[src]) !== JSON.stringify(was[src])) cur[key] = stamp(date);
      }
    }
    prev = ratings;
  }
  const latest = versions.at(-1)?.ratings ?? {};
  const out = {};
  for (const p of places) {
    const st = last[p.placeId];
    if (!st || !latest[p.placeId]) continue;
    const o = {};
    if (st.n && latest[p.placeId].naver) o.n = st.n;
    if (st.k && latest[p.placeId].kakao && p.kakaoId) { o.k = st.k; o.kid = String(p.kakaoId); }
    if (Object.keys(o).length) out[p.placeId] = o;
  }
  return out;
}

/** 카카오 사라짐(404)을 몇 번 확인하면 매칭을 지우는가. 한 번의 일시 404 로 지우지 않는다. */
export const KAKAO_GONE_CLEAR = 2;

/**
 * 이 장소의 카카오 ID 가 카카오에서 사라졌다고 볼 수 있는가(상태 파일의 kg = 띄운 확인 횟수).
 * 예전에는 사라진 가게의 kakaoId 가 그대로 남아 다시 매칭되지 않았다(12곳, 2026-12).
 */
export function kakaoVanished(st, place) {
  if (!place?.kakaoId || (st?.kg ?? 0) < KAKAO_GONE_CLEAR) return false;
  return String(st.kid ?? place.kakaoId) === String(place.kakaoId);
}
