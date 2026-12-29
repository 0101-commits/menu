# 맛핀 (Matpin)

네이버 지도 즐겨찾기에 저장해 둔 맛집 4,084곳을 지도와 목록에서 찾아보는 앱.

- **세 지도의 평점을 카드 한 줄에서 비교** — 네이버·카카오·구글. 외부 탭을 열지 않는다.
- **장소로 찾기** — "강남역", "강남역 일식" 처럼 치면 중심점이 잡히고 반경 안에서 고른다.
- **주변 발견** — 저장하지 않은 가게도 같은 화면에서 평점과 함께 본다.
- 영업 중·평점 4.0+·가격대 필터, 평점순·리뷰순·거리순 정렬
- 대분류 14종 필터(6개 색군으로 접을 수 있다), 행정구역 3단 선택
- 모바일 바텀시트 3단, 라이트·다크 모드
- 화면 상태가 URL 에 남는다. 새로고침·뒤로가기·링크 공유가 그대로 된다.

## 개발

```bash
npm install
npm run dev        # http://localhost:5173/
```

```bash
npm run test       # 규칙 검사 + 평점 Worker 몫 검사 + Vitest(필터·지도상태·URL·방문기록·UI)
npm run test:watch # 프런트 테스트 감시
npm run typecheck
npm run build
```

카카오 지도 SDK 는 **콘솔에 등록한 "도메인:포트" 에서만** 내려온다. 그 밖에서는 401
(`domain mismatched`) 이 오고 지도도 장소 검색도 안 된다. 그래서 dev 포트를 5173 으로
고정했다 — 포트가 밀려나면 조용히 깨지는 대신 시작에서 실패한다.

실측(2026-09-11): `http://localhost:5173` 등록됨 · **`https://0101-commits.github.io` 미등록**.
배포 전에 등록해야 한다. 방법은 [`docs/keys.html`](docs/keys.html).

## 데이터

`public/data/` 세 파일이 화면의 데이터 원천이다. 손으로 고치지 않고 생성한다.

| 파일 | 내용 | 만드는 것 |
|---|---|---|
| `places.json` | 장소 4,084건 (이름·좌표·지번·행정구역·외부 ID) | `scripts/build-places.mjs` |
| `ratings.json` | 평점·영업시간·메뉴·키워드 리뷰 | `scripts/build-ratings.mjs` |
| `meta.json` | 생성 시각·장소 수·소스별 보유율 | `scripts/build-meta.mjs` |

앱은 시작할 때 `places.json` 을 받고, 목록이 뜬 뒤에 `ratings.json` 을 받아 합친다.
평점 파일이 없어도 목록·지도·검색은 그대로 동작한다.

`data/ratings-state.json` 은 앱이 받지 않는 운영 기록이다 — 평점 칸마다 마지막으로 받은 시각(`n` 네이버 ·
`k` 카카오), 그 카카오 ID(`kid`), 카카오에서 사라짐 확인 횟수(`kg`). `public/` 밖이라 배포되지는 않지만
저장소가 공개라 누구나 볼 수 있다. 장소 ID 와 시각 말고는 넣지 않는다. `build-ratings.mjs` 가 매번 다시 쓰고
`restore-ratings.mjs` 가 이걸로 수집 시각을 되살린다(raw/ 는 커밋하지 않으므로). 잃었으면 이력이 있는
복제에서 `node scripts/bootstrap-ratings-state.mjs --force` 로 다시 만든다.
사라짐을 띄워서 두 번 확인한 카카오 ID 는 다음 매칭(`match.mjs`)이 지우고 다시 찾는다 — 못 찾으면
`places.json` 에서도 빠진다(한 번의 일시 404 로는 지우지 않는다).

### 전체 파이프라인

```bash
cp .env.example .env     # 키 채우기 — docs/keys.html
npm run sync
```

| 단계 | 스크립트 | 하는 일 | 키 |
|---|---|---|---|
| 수집 | `fetch-myplace.mjs` | 즐겨찾기 폴더 14개에서 전량 수집 | `NAVER_COOKIE` |
| 보강 | `enrich.mjs --only-new` | 신규 장소만 지번 주소·세부 업종 | — |
| 매칭 | `match.mjs` | 카카오·구글 place ID 를 붙인다 | `KAKAO_REST_KEY`, `GOOGLE_PLACES_KEY`(선택) |
| 생성 | `build-places.mjs` | 정규화·머지·게이트 후 `places.json` | — |
| 평점 | `ratings.mjs` | 네이버·카카오에서 점수 수집 (4,084곳 ≈ 75분) | — |
| 정리 | `build-ratings.mjs` | 게이트 후 `ratings.json` | — |
| 메타 | `build-meta.mjs` | 생성 시각·소스별 커버리지 `meta.json` | — |
| 검사 | `npm run test && npm run typecheck` | | |

게이트를 하나라도 통과하지 못하면 파일을 쓰지 않고 중단한다. 리포트는 `reports/` 에 남는다.

카카오·구글 ID 하나는 가게 하나에만 붙는다. 여러 가게가 같은 ID 를 나눠 가지면(같은 건물의 형제 가게 등)
`build-places.mjs` 가 이름이 그 외부 이름과 정확히 같은 곳만 남기고 나머지에서 뗀다 — 외부 이름을 모르면
모두 떼고 다음 매칭이 다시 찾는다. 게이트 「카카오 ID 중복 0」「구글 ID 중복 0」이 이것을 지킨다.

카카오 키만 있으면 되는 보강(장소 ID 매칭 + 카카오 평점·영업시간·메뉴)은
GitHub Actions 탭의 **데이터 보강 (카카오)** 를 손으로 돌리면 된다.
주간 동기화와 나눠 둔 이유는, 그쪽이 네이버 계정 쿠키로 시작하는데 그 단계가
Actions 러너 IP 에서 자주 막히기 때문이다.

개별 실행:

```bash
npm run match                              # ID 매칭만
npm run ratings -- --shard=1/4             # 평점 1/4 만 (CI 주간 롤링)
npm run ratings -- --retry-failed          # 파서 고친 뒤 실패분만
node scripts/build-places.mjs --from-existing   # 새 수집 없이 필드만 다시 계산
```

실측 기록과 주의사항:
[`docs/ratings-api.md`](docs/ratings-api.md) (평점 소스) ·
[`docs/myplace-api.md`](docs/myplace-api.md) (즐겨찾기 API)

## 평점을 다루는 규칙

세 소스는 같은 5점 만점이지만 표본 성격이 다르다. 네이버는 영수증·예약 인증이라 표본이 크고
후하게 나오고, 카카오는 표본이 작아 극단값 하나가 평균을 끌어내린다(실측: 리뷰 49건에 평균 3.0).

그래서 **원 점수와 리뷰 수를 항상 함께** 보여 주고, 정렬용 통합 점수만 베이지안 평균으로 보정한다.
표본이 작을수록 그 소스의 전체 평균 쪽으로 당겨져 순위를 흔들지 못한다. 규칙은
[`src/lib/rating.ts`](src/lib/rating.ts), 검사는 `npm run test`.

## 배포

주소는 **`https://matpin.pages.dev/`** (Cloudflare Pages). `main` 에 올라가면
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 이 내보낸다.

- 새 주소: Cloudflare Pages 프로젝트 `matpin`. 레포 Secrets `CLOUDFLARE_API_TOKEN`(계정 › Cloudflare Pages › 편집)으로 자동으로 올라간다(계정 ID 는 워크플로에 적혀 있다).
  토큰이 없으면 로컬에서 `npm run build && npx wrangler pages deploy dist --project-name matpin --branch main`.
- 옛 주소: GitHub Pages `https://0101-commits.github.io/menu/` 는 `redirect/` 만 올려 새 주소로 넘긴다(방문기록은 `#carry=` 로 따라가고 옛 서비스워커는 `redirect/sw.js` 가 걷어 낸다).

카카오 지도는 콘솔에 등록한 도메인에서만 뜬다. 새 주소를 바꾸면 `/setup.html` 로 먼저 확인한다.
설치가 안 되는 기기는 `/install.html` 이 원인을 보여 준다.
화면의 스크립트는 파일(`install.js`, `setup.js`)로만 둔다. HTML 안에 적으면 `_headers` 의 차단 설정에 막힌다(`scripts/csp-check.mjs` 가 빌드에서 본다).

### 온디맨드 평점 Worker

`worker/` 의 Cloudflare Worker 를 띄우면 두 가지가 켜진다.

- **주변 발견**의 미저장 가게 평점 (브라우저는 네이버·카카오 플레이스를 직접 못 부른다 — CORS)
- **구글 평점 칸**

없어도 앱은 그대로 돈다. 이 두 가지만 꺼진다.

**워커를 고치면 손으로 배포해야 한다. CI 는 워커를 배포하지 않는다** — 레포에
`CLOUDFLARE_API_TOKEN` 이 없고, 실행될 수 없는 워크플로는 부채이므로 만들지 않았다.

```bash
npm run worker:deploy        # = cd worker && wrangler deploy + 배포본 표식(커밋·날짜)
curl -H "Origin: https://matpin.pages.dev" https://<배포주소>/health
```

`/health` 의 `commit` 이 `git rev-parse --short HEAD` 와 다르거나 비어 있으면 옛 배포본(또는 표식 없이 올린
배포본)이 떠 있는 것이다(구글 칸이 안 뜨던 원인이 매번 이것이었다). `wrangler deploy` 를 직접 부르면
표식이 비므로 `npm run worker:deploy` 로 올린다. 처음 세팅은
[`worker/wrangler.toml`](worker/wrangler.toml) 머리말 주석.

| 라우트 | 하는 일 |
|---|---|
| `GET /?n=&k=&g=` | 한 곳을 그때그때 조회. 캐시에 없으면 실제로 부른다 |
| `GET /google?ids=a,b,c` | 이미 받아 둔 구글 값만 돌려준다. **구글 API 를 안 부른다(요금 0).** 한 번에 60개, 키는 구글 place ID |
| `GET /health` | 배포본 표식(커밋·날짜)·구글 키 유무·구글 호출 마지막 성공(`googleOkAt`)·실패(`googleErrAt`, `googleError`) 시각. 키 값은 안 준다 |

구글 키가 「붙어 있다」와 「먹힌다」는 다르다. 데이터 패널의 「구글 …」 줄은 `/health` 의 마지막 성공·실패
시각으로 정한다 — 마지막이 실패면 「구글 평점 갱신 실패 중, 마지막 성공 M월 D일」이 뜬다. GitHub 쪽 키는
`match.mjs` 가 `raw/google-status.json` 에 상태를 남기고, 동기화·보강 워크플로가 거절이면 `google-key` 이슈를
열고 다시 성공하면 닫는다(`scripts/lib/ci-report.mjs`). 키를 새로 만드는 일은 Google Cloud 콘솔에서 사람이 한다.

#### 구글 평점을 채우고 굴리는 법

값은 KV 에만 둔다(`g:{구글 place ID}`). 공개 레포에 넣지 않는다 — 구글 약관이
Places API 에서 캐시를 허용한 건 위경도뿐이다.

1. **매칭 검증 (게이트).** ID 가 엉뚱한 가게에 붙어 있으면 결과는 "평점 없음" 이 아니라
   **다른 가게의 평점**이다. 켜기 전에 표본 50곳을 재고, 오류율 5% 초과면 멈춘다.
   ```bash
   npm run google:verify -- --dry          # 표본만 뽑아 본다
   GOOGLE_PLACES_KEY=... npm run google:verify
   ```
   결과는 `reports/google-match-sample.md` (gitignore — 판정은 문서에 옮겨 적는다).
   평점 필드를 안 받으므로 Place Details **Pro**(월 5,000건 무료)로 과금된다.
   평점용 Enterprise 한도(월 1,000)를 쓰지 않는다.
2. **초기 시드.** `npm run google:fill -- --all --yes` → `raw/google-kv.json` →
   `cd worker && npx wrangler kv bulk put ../raw/google-kv.json --binding RATINGS --remote`.
   `raw/google.json` 은 **로컬 재개용 원장**이다(중단 후 재실행 시 건너뛰기용).
3. **갱신.** 값에 TTL은 없다(영구 보관). `/google?ids=`가 30일보다 낡은 값을 돌려줄 때,
   사용자가 기다리지 않도록 기존 값을 먼저 응답하고 그중 최대 `VIEW_REFRESH_MAX`건을 뒤에서 갱신한다.
   온디맨드 조회와 갱신은 `DAILY_GOOGLE_LIMIT` 하나를 나눠 써 월 1,000건 안으로 제한한다.
   하루 몫은 Durable Object 한 곳(`worker/quota.js`)이 세고, 셀 수 없으면 구글을 부르지 않는다
   (저장된 값은 계속 보이고 네이버·카카오도 이어진다). `/health` 의 `counter` 가 `true` 면 셈이 붙은 배포본이다.
   KV 읽기(`DAILY_KV_READS`)와 결과 보관(`DAILY_KV_WRITES`)도 하루 몫 안에서만 한다.
   Cloudflare 무료 계정의 Cron Trigger 5개 한도가 차 있어 예약 크론은 **현재 비활성**이다.
   `worker/index.js`의 `scheduled` 핸들러는 한도가 생길 때 다시 켤 수 있도록 보존한다.

옛 `google-refresh.yml` 은 삭제했다. 원장을 Actions 캐시(7일 축출)에서 복원하는데 크론은
30일 간격이라, 매달 빈 원장으로 시작해 **같은 앞쪽 1,000건에 반복 과금**하는 구조였다.

### Google 데이터 운영 정책

현재 결정은 **평점·리뷰 수를 KV에 TTL 없이 보관하고 수집 시각 `at`을 함께 표시**하는 것이다.
오래된 값은 실제 조회 시 일부만 갱신한다. 이는 개인용 도구의 비용·가용성을 우선한 결정이며,
Google Places 약관상 평점 콘텐츠의 장기 보관 위험이 사라진 것은 아니다.

다음 중 하나가 생기면 배포 전에 정책을 다시 검토한다.

- 불특정 다수에게 공개하거나 상업 서비스로 전환
- 계정·조직 단위 다중 사용자 기능 추가
- Google 약관 또는 과금 정책 변경
- 월 API 사용량이 무료 한도의 80%를 두 달 연속 초과

재검토 결과에 따라 Places UI Kit, 저장기간 축소, Google 칸 비활성 중 하나를 선택한다.

## 디자인

[SEED Design](https://seed-design.io) 을 쓴다. 색·간격·글자 크기의 단일 원천은
[`src/styles/bridge.css`](src/styles/bridge.css) 한 곳이다.

- SEED 의 브랜드 팔레트를 맛핀 핀 레드(`#c8362a`)로 덮는다. 브랜드 토큰이 전부 그 팔레트를
  가리키므로 팔레트만 갈면 전체가 따라온다.
- 컴포넌트는 `--matpin-*` 만 쓰고, `tailwind.config.js` 가 이를 `bg-primary` `text-fg-muted`
  같은 유틸로 노출한다. 컴포넌트에 색 리터럴을 쓰지 않는다.
- 네이버 초록·카카오 노랑·구글 파랑은 외부 서비스 식별색이라 토큰화 대상이 아니다.
- 마커 색군 6종(`src/lib/categories.ts`)은 데이터 인코딩이라 라이트·다크에서 같은 값을 쓴다.
  핀 레드는 "선택됨" 전용이라 색군에 빨강이 없다.

## 스택

Vite · React 18 · TypeScript · Tailwind CSS · SEED Design · 카카오 지도 SDK ·
Cloudflare Workers(선택) · GitHub Pages
