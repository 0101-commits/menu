// 견본 자료를 저장소의 public/data 에서 뽑는다. 쓰는 법: node ios/tools/fixtures.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../../public/data/', import.meta.url);
const out = new URL('../Core/Sources/MatpinCore/Fixtures/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, root), 'utf8'));
const places = read('places');
const ratings = read('ratings');
const details = read('details');

// 가운데(성남 서현)에서 가까운 40곳 + 규칙 확인용(폐업, 점수 비공개, 브레이크타임, 휴무)
const center = { lat: 37.3849, lng: 127.1232 };
const dist = (p) => (p.lat - center.lat) ** 2 + (p.lng - center.lng) ** 2;
const near = [...places].sort((a, b) => dist(a) - dist(b)).slice(0, 40);
const pick = (test, n) => places.filter((p) => test(p, ratings[p.placeId])).slice(0, n);
const chosen = new Map();
for (const p of [
  ...near,
  ...pick((p) => p.closed, 2),
  ...pick((p) => p.infoChanged, 1),
  ...pick((p, r) => r?.naver?.scoreHidden && r.naver.score != null, 2),
  ...pick((p, r) => r?.hours?.some((h) => h.includes('브레이크') && h.includes(',')), 2),
  ...pick((p, r) => r?.hours?.includes(''), 2),
]) chosen.set(p.placeId, p);

const list = [...chosen.values()];
const only = (map) => Object.fromEntries(list.filter((p) => map[p.placeId]).map((p) => [p.placeId, map[p.placeId]]));
const write = (name, value) => writeFileSync(new URL(`${name}.json`, out), JSON.stringify(value));
write('places', list);
write('ratings', only(ratings));
write('details', only(details));
write('meta', read('meta'));
console.log(`가게 ${list.length}곳`);
