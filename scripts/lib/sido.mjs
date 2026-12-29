// 시/도 이름을 다루는 한 곳.
//
// enrich.mjs(받은 지번이 시/도로 시작하는가)와 build-places.mjs(시/도 이름을 공식 명칭으로 맞춤)가
// 같은 표를 본다. 두 판정이 따로 있으면 enrich 는 통과시키고 build-places 는 버리는 주소가 생긴다 —
// 2026-12 에 「전남광주 …」로 시작하는 새 주소 3곳이 그렇게 places.json 에서 조용히 빠졌다
// (enrich 의 머리 검사는 앞 두 글자 「전남」에 걸려 통과, build-places 의 표에는 「전남광주」가 없었다).

// 시/도 축약·구표기를 현행 공식 명칭으로. 지역 필터 드롭다운이 중복되지 않게 하는 게 목적이다.
export const SIDO = {
  '서울':'서울특별시','부산':'부산광역시','대구':'대구광역시','인천':'인천광역시',
  '광주':'광주광역시','대전':'대전광역시','울산':'울산광역시',
  '세종':'세종특별자치시','세종시':'세종특별자치시',
  '경기':'경기도','강원':'강원특별자치도','강원도':'강원특별자치도',
  '충북':'충청북도','충남':'충청남도',
  '전북':'전북특별자치도','전라북도':'전북특별자치도','전남':'전라남도',
  '경북':'경상북도','경남':'경상남도',
  '제주':'제주특별자치도','제주도':'제주특별자치도',
};
export const SIDO_FULL = new Set(Object.values(SIDO));

// 광주·전남 통합 뒤 네이버가 새 시/도 이름(「전남광주」, 정식 명칭은 「…특별시」)으로 주는 주소.
// 새 시/도 하나로 두면 이미 있는 광주광역시·전라남도 가게와 이름이 둘로 갈려 지역 고르기에
// 두 이름이 함께 뜬다. 그래서 시군구를 보고 기존 두 이름으로 나눠 넣는다(지역 고르기 칸은 그대로).
const MERGED_GWANGJU_JEONNAM = /^전남광주(통합)?(특별시)?$/;
const GWANGJU_GU = new Set(['동구', '서구', '남구', '북구', '광산구']);
const JEONNAM_SIGUNGU = new Set([
  '목포시', '여수시', '순천시', '나주시', '광양시',
  '담양군', '곡성군', '구례군', '고흥군', '보성군', '화순군', '장흥군', '강진군', '해남군',
  '영암군', '무안군', '함평군', '영광군', '장성군', '완도군', '진도군', '신안군',
]);

function splitMerged(sigungu) {
  if (GWANGJU_GU.has(sigungu)) return '광주광역시';
  if (JEONNAM_SIGUNGU.has(sigungu)) return '전라남도';
  return null; // 모르는 시군구면 추측하지 않는다 — 「주소를 쓸 수 없음」으로 리포트에 남는다
}

/**
 * 주소 첫 토큰을 시/도 공식 명칭으로 바꾼다. 시/도로 시작하지 않으면 null.
 * null 이면 지역 필터가 깨지므로 쓰지 않는다.
 */
export function normalizeAddress(addr) {
  if (!addr) return null;
  const parts = String(addr).trim().replace(/\s+/g, ' ').split(' ');
  const head = parts[0];
  if (MERGED_GWANGJU_JEONNAM.test(head)) {
    const sido = splitMerged(parts[1]);
    if (!sido) return null;
    parts[0] = sido;
  } else if (SIDO[head]) parts[0] = SIDO[head];
  else if (!SIDO_FULL.has(head)) return null;
  return parts.join(' ');
}
