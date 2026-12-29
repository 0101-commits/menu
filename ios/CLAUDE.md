# 맛핀 iOS (맥의 Claude 가 이어받는 규칙)

- SwiftUI, iOS 17+. WebView 금지. `.xcodeproj` 는 올리지 않는다(`./setup.sh` 가 만든다).
- 서버, 웹 코드(`src/`, `worker/`, `scripts/`)는 고치지 않는다. 앱은 공개 JSON 을 읽기만 한다.
- 규칙 셈은 `Core/Sources/MatpinCore` 에 두고 XCTest 로 확인한다(`cd Core && swift test`). Core 에는 MapKit, SwiftUI 를 넣지 않는다.
- 웹 규칙 원본: `src/lib/{rating,rating-rows,hours,place-query,search,categories}.ts`. 바뀌면 Core 를 같이 고친다.
  - `hours[0]` 은 수집한 날이다. `hoursDay` 만큼 밀어 읽는다.
  - `scoreHidden` 점수는 셈에 넣지 않는다. 「비공개」는 점수가 있는데 숨긴 때만 쓴다.
  - null 점수, 표본 0 은 0점이 아니라 없는 값이다.
- 받은 JSON 은 원본 바이트 그대로 캐시한다. 풀어서 다시 쓰지 않는다.
- 견본 자료: `node ios/tools/fixtures.mjs`. 화면 촬영: `tools/shots.sh` (`-demo YES -screen map|list|place|settings`).
- 화면 글은 우리말, 가운뎃점 대신 쉼표, 밝은 화면만, 누르는 곳 44pt 이상.

## 화면 표

| 웹 원본 | 상태 | Swift / 할 일 |
|---|---|---|
| `components/MapView.tsx` | 1단계 끝 | `App/MapScreen.swift` (보이는 영역만 묶어 표시) |
| `components/ListPanel.tsx`, `PlaceCard.tsx`, `SearchBar.tsx`, `CategoryBar.tsx` | 1단계 끝 | `App/ListScreen.swift`, `App/Theme.swift`(FilterChips) |
| `components/PlaceSheet.tsx` | 일부 | `App/PlaceView.swift`. 남음: 붐비는 시간 그래프, 특히 많이 꼽은 점(`lib/highlights.ts`), 블로그 리뷰 수 |
| 구글 평점(`lib/worker.ts`) | 남음 | Worker 주소가 빌드 값(`VITE_RATINGS_API`)이라 앱은 부르지 않는다. 자료에 값이 있을 때만 줄을 보인다 |
| `components/FilterSheet.tsx`, `RegionPicker.tsx`, `lib/situations.ts` | 남음 | 지역, 최소 평점, 상황 칩 |
| 방문 기록, 메모(`lib/visits.ts`) | 남음 | 서버나 브라우저 저장 규칙을 먼저 읽는다 |
| `pages/MinePage, NowPage, PlanPage, TripPage, ShortlistPage` | 남음 | 내 기록, 지금, 식사 약속, 여행, 후보 |
