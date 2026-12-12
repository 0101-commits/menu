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
 */
export function settle(prev, r, now, extra = {}) {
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
