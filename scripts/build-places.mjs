// 수집분(raw/myplace-*.json)을 정규화·머지해 public/data/places.json 을 다시 쓴다.
//
// 필드 출처
//   name, lat, lng, category(=폴더명)  ← 즐겨찾기 API. 매 회차 갱신된다.
//   address(지번), mcidName(세분류)    ← 기존 값을 유지하고, 신규 장소만
//                                        raw/enriched-*.json 에서 가져온다.
//                                        즐겨찾기 API 의 주소는 도로명이라 지역 필터에 못 쓴다.
//   sido/sigungu/dong                  ← address 에서 파싱 (scripts/lib/region.mjs)
//   kakaoId, googlePlaceId             ← raw/match.json (scripts/match.mjs), 없으면 기존 값 유지
//                                        (match.mjs 가 지운 표시 kakaoCleared 가 있으면 기존 값도 뺀다)
//                                        한 외부 ID 는 한 가게에만 — 여럿이 나눠 가지면 이름이 그 외부 이름과
//                                        정확히 같은 곳만 남긴다(match-rules.mjs sharedIdLosers)
//
// 머지 키는 네이버 place ID(sid). 기존 id 연번은 유지하고 신규만 max+1 부터 잇는다.
//
// 사용:
//   node scripts/build-places.mjs              수집분 기준으로 재생성
//   node scripts/build-places.mjs --dry        파일을 쓰지 않고 게이트만
//   node scripts/build-places.mjs --from-existing
//       새 수집 없이 현재 places 를 다시 처리한다. 필드가 추가됐을 때 쓴다.
//   node scripts/build-places.mjs --from-existing --no-report
//       리포트를 쓰지 않는다. 동기화가 매칭 결과만 다시 합칠 때 쓴다 — 같은 날짜 리포트를
//       「추가 0건」으로 덮어 그날 새로 저장한 곳 목록이 커밋 본문에서 사라지던 것을 막는다.

import fs from 'node:fs';
import path from 'node:path';
import { cleanText } from './lib/places-io.mjs';
import { parseRegion } from './lib/region.mjs';
import { normalizeAddress, SIDO_FULL } from './lib/sido.mjs';
import { readPlaces, readJson, writeJson, args } from './lib/places-io.mjs';
import { sharedIdLosers } from './lib/match-rules.mjs';

const A = args();
const DRY = Boolean(A.dry);
const FROM_EXISTING = Boolean(A['from-existing']);
const RAW_DIR = 'raw';
const OUT = 'public/data/places.json';
const REPORT_DIR = 'reports';

const CATEGORIES = ['한식','술집','카페','구이','양식','디저트','일식','중식','국물','해산물','분식','면','기타','아시아'];

function latest(re) {
  const f = fs.readdirSync(RAW_DIR).filter((n) => re.test(n)).sort();
  if (!f.length) throw new Error(`${RAW_DIR}에 ${re} 입력 파일이 없습니다`);
  return path.join(RAW_DIR, f[f.length - 1]);
}

const round7 = (n) => Math.round(n * 1e7) / 1e7;
const toIso = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : undefined);

// ---------- 입력 ----------
const existing = readPlaces();
const oldBySid = new Map(existing.filter((o) => o.placeId).map((o) => [o.placeId, o]));

// 매칭 결과. 없어도 진행한다(카카오·구글 칸이 비는 것뿐).
const match = readJson('raw/match.json', {});
if (Object.keys(match).length) console.log(`매칭분 raw/match.json — ${Object.keys(match).length}건`);

let base;
let rawFile = '(없음 · --from-existing)';
let droppedNonPlace = 0;
let enr = new Map();

if (FROM_EXISTING) {
  // 기존 장소를 수집분과 같은 모양으로 흉내 낸다. 이후 파이프라인이 동일하게 돈다.
  base = existing.map((o) => ({
    sid: o.placeId, name: o.name, py: o.lat, px: o.lng,
    addr: o.address, mcidRaw: o.mcidName, type: 'place', folder: o.folder ?? o.category,
    available: o.closed ? false : undefined, mismatch: o.infoChanged ? true : undefined, creationTime: o.savedAt,
  }));
} else {
  rawFile = latest(/^myplace-.*\.json$/);
  const raw = JSON.parse(fs.readFileSync(rawFile, 'utf8'));
  base = raw.places.filter((p) => p.type === 'place' && p.sid);
  droppedNonPlace = raw.places.length - base.length;
  try {
    const enrFile = latest(/^enriched-.*\.json$/);
    enr = new Map(JSON.parse(fs.readFileSync(enrFile, 'utf8')).places.map((p) => [p.sid, p]));
    console.log(`보강분 ${enrFile} — ${enr.size}건`);
  } catch {
    console.log('보강분 없음 — 기존 값만으로 진행합니다');
  }
}

// 이름은 리포트와 커밋 글에도 들어간다. 여기서 한 줄로 맞춘다(옛 raw 와 기존 값 포함).
for (const b of base) b.name = cleanText(b.name);

console.log(`입력 ${rawFile} — 장소 ${base.length}건${droppedNonPlace ? ` (장소 아님 ${droppedNonPlace}건 제외)` : ''}`);
console.log(`기존 ${existing.length}건`);

// ---------- 정규화 ----------
const problems = { noAddress: [], noCoord: [], badCategory: [], gone: [] };
const normalized = [];

for (const b of base) {
  const prev = oldBySid.get(b.sid);
  const e = enr.get(b.sid) ?? {};

  if (e.gone) { problems.gone.push({ sid: b.sid, name: b.name }); continue; }
  if (!CATEGORIES.includes(b.folder)) { problems.badCategory.push({ sid: b.sid, folder: b.folder }); continue; }

  // 지번 우선순위: 신규 보강분 → 기존 값 → (최후) 즐겨찾기의 도로명
  const address =
    normalizeAddress(e.jibun) ??
    normalizeAddress(prev?.address) ??
    normalizeAddress(e.road) ??
    normalizeAddress(b.addr);
  if (!address) {
    problems.noAddress.push({ sid: b.sid, name: b.name, raw: e.jibun ?? prev?.address ?? b.addr });
    continue;
  }
  if (b.py == null || b.px == null) { problems.noCoord.push({ sid: b.sid, name: b.name }); continue; }

  const m = match[b.sid] ?? {};
  const region = parseRegion(address);
  // match.mjs 가 일부러 지운 ID(카카오에서 사라진 가게)는 기존 값으로 되살리지 않는다.
  // 「새 결과가 없으면 기존 값 유지」 규칙만 있으면 지운 것을 표현할 방법이 없다.
  const cleared = (id, old) => id != null && old != null && String(id) === String(old);
  const kakaoCleared = cleared(m.kakaoCleared, prev?.kakaoId);

  normalized.push({
    sid: b.sid,
    name: b.name.trim(),
    category: b.folder,
    folder: b.folder,
    mcidName: cleanText(e.category ?? prev?.mcidName ?? b.mcidRaw ?? ''),
    lat: round7(b.py),
    lng: round7(b.px),
    address,
    ...region,
    naverUrl: `https://map.naver.com/v5/entry/place/${b.sid}`,
    // 매칭은 새 결과 우선, 없으면 기존 값 유지. 신뢰도 낮은 건 match.mjs 가 아예 안 넣는다.
    kakaoId: m.kakaoId ?? (kakaoCleared ? undefined : prev?.kakaoId),
    googlePlaceId: m.googlePlaceId ?? prev?.googlePlaceId,
    matchConfidence: m.confidence ?? (kakaoCleared ? undefined : prev?.matchConfidence),
    // 수집분에 키가 있으면 그 값이 최신이다. 없으면(옛 raw) 기존 값을 유지한다.
    closed: b.available === undefined ? prev?.closed : b.available === false,
    infoChanged: b.mismatch === undefined ? prev?.infoChanged : b.mismatch === true,
    savedAt: toIso(b.creationTime) ?? prev?.savedAt,
  });
}

// ---------- 외부 ID 하나 = 가게 하나 ----------
// 같은 카카오·구글 ID 가 여러 가게에 붙으면 다른 가게의 평점이 보인다. 이름이 그 외부 이름과 정확히 같은
// 곳만 남기고 나머지에서 뗀다(규칙은 scripts/lib/match-rules.mjs sharedIdLosers). 외부 이름은 이번(또는 캐시된)
// 매칭 기록에서만 알 수 있다 — 모르면 모두 떼고, 다음 매칭이 다시 찾아 이름을 남긴다.
const SHARED = [
  { field: 'kakaoId', nameKey: 'kakaoName', label: '카카오', also: ['matchConfidence'] },
  { field: 'googlePlaceId', nameKey: 'googleName', label: '구글', also: [] },
];
const sharedIds = [];
for (const { field, nameKey, label, also } of SHARED) {
  const groups = new Map();
  for (const p of normalized) {
    if (!p[field]) continue;
    const id = String(p[field]);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(p);
  }
  for (const [id, members] of groups) {
    if (members.length < 2) continue;
    // 먼저 저장한 곳(기존 연번이 작은 곳)이 앞. 새로 저장한 곳은 뒤.
    const order = (p) => oldBySid.get(p.sid)?.id ?? Infinity;
    members.sort((a, b) => order(a) - order(b));
    const extName = members.map((p) => match[p.sid]).find((m) => m && String(m[field]) === id && m[nameKey])?.[nameKey] ?? null;
    const losers = sharedIdLosers(members.map((p) => ({ key: p.sid, name: p.name })), extName);
    for (const p of members) {
      if (!losers.has(p.sid)) continue;
      p[field] = undefined;
      for (const k of also) p[k] = undefined;
    }
    sharedIds.push({ label, id, extName, kept: members.filter((p) => !losers.has(p.sid)).map((p) => p.name), dropped: members.filter((p) => losers.has(p.sid)).map((p) => p.name) });
  }
}
const dupCount = (field) => {
  const ids = normalized.map((p) => p[field]).filter(Boolean).map(String);
  return ids.length - new Set(ids).size;
};
if (sharedIds.length) {
  console.log(`여러 가게가 나눠 가진 외부 ID ${sharedIds.length}건 — 이름이 정확히 같은 곳만 남기고 뗐습니다`);
  for (const s of sharedIds) console.log(`  ${s.label} ${s.id} (${s.extName ?? '외부 이름 모름'}): 남김 ${s.kept.join(', ') || '없음'} · 뗌 ${s.dropped.join(', ')}`);
}

// ---------- 머지 ----------
const freshBySid = new Map(normalized.map((p) => [p.sid, p]));
let maxId = Math.max(0, ...existing.map((o) => o.id ?? 0));

const added = [], updated = [], unchanged = [];
for (const p of normalized) {
  const prev = oldBySid.get(p.sid);
  if (!prev) { p.id = ++maxId; added.push(p); continue; }
  p.id = prev.id;
  const diffs = ['name', 'category', 'mcidName', 'address', 'kakaoId', 'googlePlaceId'].filter((k) => prev[k] !== p[k]);
  if (Math.abs(prev.lat - p.lat) > 1e-6) diffs.push('lat');
  if (Math.abs(prev.lng - p.lng) > 1e-6) diffs.push('lng');
  if (diffs.length) updated.push({ ...p, diffs, prev }); else unchanged.push(p);
}
const removed = existing.filter((o) => !o.placeId || !freshBySid.has(o.placeId));

const final = normalized.slice().sort((a, b) => a.id - b.id);

// ---------- 게이트 ----------
const sidoSeen = [...new Set(final.map((p) => p.sido))];
const outOfRange = final.filter((p) => !(p.lat > 33 && p.lat < 39 && p.lng > 124 && p.lng < 132));
const noDong = final.filter((p) => !p.dong);
// 동을 못 뽑는 건 도로명만 있는 주소라 0 을 요구할 수 없다. 1% 를 상한으로 둔다.
const dongRate = 1 - noDong.length / (final.length || 1);

const gates = [
  ['수집 건수 ≥ 기존 × 0.9', final.length >= existing.length * 0.9, `${final.length} vs ${Math.ceil(existing.length * 0.9)}`],
  ['place ID 중복 0', new Set(final.map((p) => p.sid)).size === final.length, `유니크 ${new Set(final.map((p) => p.sid)).size}`],
  // 외부 ID 하나에 가게 둘 이상이면 다른 가게의 평점이 보인다. 위에서 떼므로 늘 0 이어야 한다.
  ['카카오 ID 중복 0', dupCount('kakaoId') === 0, `중복 ${dupCount('kakaoId')}건 · 이번에 뗀 묶음 ${sharedIds.filter((s) => s.label === '카카오').length}`],
  ['구글 ID 중복 0', dupCount('googlePlaceId') === 0, `중복 ${dupCount('googlePlaceId')}건 · 이번에 뗀 묶음 ${sharedIds.filter((s) => s.label === '구글').length}`],
  ['좌표 결손 0', final.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)), ''],
  ['좌표 범위 lat 33~39 / lng 124~132', outOfRange.length === 0, outOfRange.map((p) => `${p.name}(${p.lat},${p.lng})`).join(', ')],
  ['category 14종 내', final.every((p) => CATEGORIES.includes(p.category)), ''],
  ['시/도 표기 정규화', sidoSeen.every((s) => SIDO_FULL.has(s)), sidoSeen.filter((s) => !SIDO_FULL.has(s)).join(', ')],
  ['mcidName 결손 0', final.every((p) => p.mcidName), `빈 값 ${final.filter((p) => !p.mcidName).length}건`],
  ['시군구 결손 0(세종 제외)', final.every((p) => p.sigungu || p.sido === '세종특별자치시'), ''],
  ['동 확보율 ≥ 99%', dongRate >= 0.99, `${(dongRate * 100).toFixed(2)}% · 미확보 ${noDong.length}건`],
];

console.log('\n게이트');
for (const [name, pass, detail] of gates) console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
const failed = gates.filter(([, pass]) => !pass);

const matched = final.filter((p) => p.kakaoId).length;
console.log(`\n추가 ${added.length} / 변경 ${updated.length} / 유지 ${unchanged.length} / 삭제 ${removed.length} → 최종 ${final.length}건`);
console.log(`카카오 매칭 ${matched}건 (${((matched / final.length) * 100).toFixed(1)}%) · 구글 매칭 ${final.filter((p) => p.googlePlaceId).length}건`);
console.log(`네이버 폐업 표시 ${final.filter((p) => p.closed).length}건 · 정보 변경 ${final.filter((p) => p.infoChanged).length}건 · 저장 시각 ${final.filter((p) => p.savedAt).length}건`);
console.log(`제외: 폐업 ${problems.gone.length} / 주소 불가 ${problems.noAddress.length} / 좌표 없음 ${problems.noCoord.length} / 분류 밖 ${problems.badCategory.length}`);

// ---------- 리포트 ----------
fs.mkdirSync(REPORT_DIR, { recursive: true });
const stamp = new Date().toISOString().slice(0, 10);
const byCat = {};
for (const p of final) byCat[p.category] = (byCat[p.category] ?? 0) + 1;
const diffField = (k) => updated.filter((u) => u.diffs.includes(k));

const writeReport = A['no-report'] ? () => {} : (file, text) => fs.writeFileSync(file, text);
writeReport(path.join(REPORT_DIR, `diff-${stamp}.md`), [
  `# places 동기화 리포트 — ${stamp}`, '',
  `수집: \`${rawFile}\``, '',
  '## 요약', '', '| | 건수 |', '|---|---:|',
  `| 추가 | ${added.length} |`, `| 변경 | ${updated.length} |`, `| 유지 | ${unchanged.length} |`,
  `| 삭제 | ${removed.length} |`, `| **최종** | **${final.length}** |`,
  `| 카카오 매칭 | ${matched} |`, `| 구글 매칭 | ${final.filter((p) => p.googlePlaceId).length} |`,
  `| 네이버 폐업 표시(available=false) | ${final.filter((p) => p.closed).length} |`,
  `| 네이버 정보 변경 표시 | ${final.filter((p) => p.infoChanged).length} |`, '',
  '## 게이트', '', '| 항목 | 결과 | 비고 |', '|---|---|---|',
  ...gates.map(([n, p, d]) => `| ${n} | ${p ? 'PASS' : 'FAIL'} | ${d || '—'} |`), '',
  '## 대분류별 최종 분포', '', '| 대분류 | 건수 |', '|---|---:|',
  ...CATEGORIES.map((c) => `| ${c} | ${byCat[c] ?? 0} |`), `| **합계** | **${final.length}** |`, '',
  '## 변경 내역 요약', '', '| 필드 | 변경 건수 |', '|---|---:|',
  ...['name', 'category', 'mcidName', 'address', 'kakaoId', 'googlePlaceId', 'lat', 'lng'].map((k) => `| ${k} | ${diffField(k).length} |`), '',
  `## 추가된 장소 (${added.length})`, '',
  ...added.map((p) => `- ${p.name} · ${p.category} · ${p.mcidName} — ${p.address}`), '',
  `## 분류가 바뀐 장소 (${diffField('category').length})`, '',
  ...diffField('category').map((u) => `- ${u.name}: ${u.prev.category} → ${u.category}`), '',
  `## 삭제된 장소 (${removed.length})`, '',
  ...removed.map((o) => `- ${o.name} (${o.category})`), '',
  `## 동을 못 뽑은 주소 (${noDong.length})`, '',
  ...noDong.map((p) => `- ${p.name} — \`${p.address}\``), '',
  '## 제외된 항목', '',
  `### 폐업·삭제 (${problems.gone.length})`, '',
  ...problems.gone.map((p) => `- ${p.name} (${p.sid})`), '',
  `### 주소를 쓸 수 없음 (${problems.noAddress.length})`, '',
  ...problems.noAddress.map((p) => `- ${p.name} — \`${p.raw ?? '(없음)'}\``), '',
  `## 여러 가게가 나눠 가진 외부 ID (${sharedIds.length})`, '',
  '이름이 그 외부 이름과 정확히 같은 곳만 남기고 나머지에서 뗐습니다. 뗀 곳은 다음 매칭이 다시 찾습니다.', '',
  ...sharedIds.map((s) => `- ${s.label} ${s.id} (${s.extName ?? '외부 이름 모름'}): 남김 ${s.kept.join(', ') || '없음'} · 뗌 ${s.dropped.join(', ')}`), '',
].join('\n'));
console.log(A['no-report'] ? '리포트 생략(--no-report)' : `리포트 → ${REPORT_DIR}/diff-${stamp}.md`);

// ---------- 출력 ----------
if (failed.length) { console.error(`\n게이트 ${failed.length}건 실패 — places.json 을 쓰지 않았습니다.`); process.exit(1); }
if (DRY) { console.log('\n--dry 이므로 places.json 을 쓰지 않았습니다.'); process.exit(0); }

// 앱이 읽는 모양으로만 내보낸다. sid 는 placeId 로 이름을 맞춘다.
const out = final.map((p) => {
  const o = {
    id: p.id, name: p.name, category: p.category, folder: p.folder, mcidName: p.mcidName,
    placeId: p.sid, lat: p.lat, lng: p.lng, address: p.address,
    sido: p.sido, sigungu: p.sigungu, dong: p.dong, naverUrl: p.naverUrl,
  };
  if (p.kakaoId) o.kakaoId = p.kakaoId;
  if (p.googlePlaceId) o.googlePlaceId = p.googlePlaceId;
  if (p.matchConfidence) o.matchConfidence = p.matchConfidence;
  if (p.closed) o.closed = true;
  if (p.infoChanged) o.infoChanged = true;
  if (p.savedAt) o.savedAt = p.savedAt.slice(0, 10); // 공개 파일에는 날짜까지만 싣는다
  return o;
});

writeJson(OUT, out);
const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
console.log(`\n${OUT} — ${out.length}건 · ${kb}KB 기록 완료`);
