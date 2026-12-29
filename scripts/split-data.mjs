// 빌드 결과(dist)에 웹 첫 화면용 가벼운 평점 파일 ratings-lite.json 을 만든다. 메뉴는 하나만 남기고, 전체 메뉴는 상세를
// 열 때 받는 details.json 에 넣는다. ratings.json 은 그대로 둔다 — 아이폰 앱이 읽고, 평점 수집이 원본으로 되살려 쓴다.
// 남기는 하나 = 가격이 있는 첫 메뉴(오늘의 추천과 계획 화면이 쓴다), 없으면 첫 메뉴.
import { readFileSync, statSync, writeFileSync } from 'node:fs'

export function splitMenus(ratings, details) {
  const slim = {}
  const full = { ...details }
  for (const [id, r] of Object.entries(ratings)) {
    if (!(r.menus?.length > 1)) { slim[id] = r; continue }
    slim[id] = { ...r, menus: [r.menus.find((m) => m.price) ?? r.menus[0]] }
    full[id] = { ...full[id], menus: r.menus }
  }
  return { ratings: slim, details: full }
}

if (process.argv[2]) {
  const dir = `${process.argv[2]}/data`
  const read = (f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'))
  const before = statSync(`${dir}/ratings.json`).size
  const out = splitMenus(read('ratings.json'), read('details.json'))
  writeFileSync(`${dir}/ratings-lite.json`, JSON.stringify(out.ratings))
  writeFileSync(`${dir}/details.json`, JSON.stringify(out.details))
  console.log(`자료 나누기: ratings.json ${Math.round(before / 1024)}KB → ratings-lite.json ${Math.round(statSync(`${dir}/ratings-lite.json`).size / 1024)}KB`)
}
