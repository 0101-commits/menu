// 눈으로 못 잡는 규칙들만 확인한다. 프레임워크 없이 node 로 바로 돈다.
//
//   node scripts/selftest.mjs
//
// 여기 있는 것들은 전부 "틀려도 화면은 멀쩡해 보이는" 종류다.
// 주소 파싱이 한 칸 밀리거나, 자정을 넘긴 영업시간을 닫힌 걸로 보거나,
// 표본 20 짜리 평점이 표본 5,000 짜리를 제치는 식이다.
//
// 타입은 Node 24 가 그대로 벗겨 읽는다(별도 빌드 불필요).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseRegion } from './lib/region.mjs';
import { normalizeAddress, SIDO_FULL } from './lib/sido.mjs';
import { parseNaver, parseKakao } from '../shared/parse-place.mjs';
import { judge, norm, distanceM, nameMatch, verifyVerdict, sharedIdLosers } from './lib/match-rules.mjs';
import { deployVars } from './deploy-worker.mjs';
import { fetchReason, failureReport, SYNC_STAGES, googleAuthInfo, googleKeyIssue } from './lib/ci-report.mjs';
import { spawnSync } from 'node:child_process';
import { settle, missingWants, restore, stateFromRaw, serializeState, stateFromHistory, STATE_FILE, kakaoVanished } from './lib/ratings-state.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import workerMod from '../worker/index.js';
import { QuotaCounter } from '../worker/quota.js';

// src/lib 의 .ts 를 그대로 읽는다. Node 22.18+ 부터 타입을 벗겨 실행한다.
// 그보다 낮으면 ERR_UNKNOWN_FILE_EXTENSION 만 뜨고 원인이 안 보인다.
//
// import 선언은 끌어올려지므로 정적 import 로 두면 이 검사보다 먼저 실행된다.
// 그래서 .ts 만 동적으로 불러온다.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(
    `Node ${process.versions.node} 에서는 이 검사를 돌릴 수 없습니다.
` +
    '  .ts 를 직접 읽으므로 Node 22.18 이상이 필요합니다 (개발·CI 기준은 24).',
  );
  process.exit(1);
}

const { openStatus, isOpenNow, todayIndex } = await import('../src/lib/hours.ts');
const { summarize, computeMeans, formatCount, formatPrice } = await import('../src/lib/rating.ts');
const { parseQuery, toChoseong, isChoseongQuery, buildIndex, searchPlaces } = await import('../src/lib/search.ts');
const { readUrl, toSearch } = await import('../src/lib/url-state.ts');
const { groupOf } = await import('../src/lib/categories.ts');

let passed = 0;
const pending = [];
const fail = (name, e) => {
  console.error(`FAIL  ${name}\n      ${e.message}`);
  process.exitCode = 1;
};
const it = (name, fn) => {
  try {
    const r = fn();
    // async 검사는 끝에서 한꺼번에 기다린다.
    if (r && typeof r.then === 'function') { pending.push(r.then(() => { passed++; }, (e) => fail(name, e))); return; }
    passed++;
  } catch (e) {
    fail(name, e);
  }
};

// ---------- 주소 → 행정구역 ----------
it('시 아래 구가 한 번 더 있는 주소에서 동이 밀리지 않는다', () => {
  assert.deepEqual(parseRegion('경기도 수원시 팔달구 신풍동 83-2 건물 전체'), {
    sido: '경기도', sigungu: '수원시 팔달구', dong: '신풍동',
  });
  assert.deepEqual(parseRegion('경기도 고양시 일산동구 장항동 750'), {
    sido: '경기도', sigungu: '고양시 일산동구', dong: '장항동',
  });
});

it('일반 2단 주소', () => {
  assert.deepEqual(parseRegion('서울특별시 강남구 역삼동 619-30'), {
    sido: '서울특별시', sigungu: '강남구', dong: '역삼동',
  });
});

it('세종은 시군구가 없다', () => {
  assert.deepEqual(parseRegion('세종특별자치시 나성동 829'), {
    sido: '세종특별자치시', sigungu: '', dong: '나성동',
  });
});

it('읍·면·가도 동 자리로 인정한다', () => {
  assert.equal(parseRegion('충청남도 아산시 배방읍 북수리 1').dong, '배방읍');
  assert.equal(parseRegion('경기도 수원시 팔달구 팔달로3가 29-2').dong, '팔달로3가');
});

it('지번 없이 도로명만 있으면 동을 비운다', () => {
  // 드롭다운에 "서방로159번길" 이 끼는 것보다 없는 편이 낫다.
  assert.equal(parseRegion('광주광역시 북구 서방로159번길 47').dong, '');
});

// ---------- 시/도 이름 ----------
it('「전남광주」 새 주소를 시군구로 기존 광주광역시·전라남도에 나눠 넣는다', () => {
  // 2026-12-11·12 동기화에서 「주소를 쓸 수 없음」으로 빠진 실제 세 곳(돌집·보광옥·대잎손만두).
  assert.equal(normalizeAddress('전남광주 목포시 복만동 2-6'), '전라남도 목포시 복만동 2-6');
  assert.equal(normalizeAddress('전남광주 동구 충장로5가 69-1'), '광주광역시 동구 충장로5가 69-1');
  assert.equal(normalizeAddress('전남광주 담양군 담양읍 담주리 5-2'), '전라남도 담양군 담양읍 담주리 5-2');
  // 정식 명칭으로 와도 같다.
  assert.equal(normalizeAddress('전남광주특별시 광산구 월계동 1'), '광주광역시 광산구 월계동 1');
  assert.deepEqual(parseRegion(normalizeAddress('전남광주 동구 충장로5가 69-1')), {
    sido: '광주광역시', sigungu: '동구', dong: '충장로5가',
  });
});

it('모르는 시군구·시/도가 아닌 머리는 추측하지 않는다', () => {
  assert.equal(normalizeAddress('전남광주 없는구 어느동 1'), null);
  assert.equal(normalizeAddress('서방로159번길 47'), null);
  assert.equal(normalizeAddress(''), null);
  // 기존 축약은 그대로 바꾼다.
  assert.equal(normalizeAddress('전남 목포시 복만동 2-6'), '전라남도 목포시 복만동 2-6');
  assert.equal(normalizeAddress('서울  강남구 역삼동 1'), '서울특별시 강남구 역삼동 1');
  assert.equal(normalizeAddress('경기도 성남시 분당구 서현동 1'), '경기도 성남시 분당구 서현동 1');
});

it('바꾼 시/도는 지역 고르기에 이미 있는 이름이다(새 이름을 만들지 않는다)', () => {
  for (const a of ['전남광주 목포시 1', '전남광주 북구 1', '광주 북구 1', '전남 여수시 1']) {
    assert.ok(SIDO_FULL.has(normalizeAddress(a).split(' ')[0]), a);
  }
});

it('enrich 와 build-places 가 같은 시/도 표를 쓴다', () => {
  // 두 곳이 따로 표를 두면 한쪽만 통과하는 주소가 또 생긴다.
  for (const f of ['enrich.mjs', 'build-places.mjs']) {
    const src = fs.readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
    assert.match(src, /from '\.\/lib\/sido\.mjs'/, f);
    assert.doesNotMatch(src, /const SIDO(_HEAD|_FULL)?\s*=/, f);
  }
});

// ---------- 영업시간 ----------
// 검사 기계의 시간대와 무관하게 "한국 시각 h시 m분" 을 만든다(CI 는 UTC).
// 2026-01-01 은 목요일, 2026-01-02 는 금요일이다.
const kst = (day, h, m = 0) => new Date(Date.UTC(2026, 0, day, h - 9, m));
const at = (h, m = 0) => kst(1, h, m);

it('영업 중과 마감 임박을 나눈다', () => {
  const hours = ['11:00 ~ 22:00', '', '', '', '', '', ''];
  assert.equal(openStatus(hours, at(15)).state, 'open');
  assert.equal(openStatus(hours, at(21, 30)).state, 'closing-soon');
  assert.equal(openStatus(hours, at(23)).state, 'closed');
  assert.equal(openStatus(hours, at(9)).state, 'closed');
});

it('자정을 넘긴 영업을 닫힌 걸로 보지 않는다', () => {
  // 18:00 ~ 02:00 인 가게를 새벽 1시에 보면 열려 있어야 한다.
  const hours = ['18:00 ~ 02:00', '', '', '', '', '', ''];
  assert.equal(openStatus(hours, at(23)).state, 'open');
  assert.equal(isOpenNow(hours, at(1)), true);
});

it('수집한 요일과 보는 요일이 다르면 칸을 민다', () => {
  // 카카오 배열은 "수집한 날부터 7일" 이다. 화요일(2)에 받은 배열을 금요일(5)에 보면
  // 세 칸 뒤(인덱스 3)가 그날이다. 이걸 안 밀면 금요일에 화요일 영업시간을 적용한다.
  const hours = ['00:00 ~ 01:00', '', '', '11:00 ~ 22:00', '', '', ''];
  const friday = kst(2, 15); // 한국 시각 2026-01-02(금) 15:00
  assert.equal(openStatus(hours, friday, 2).state, 'open');   // 인덱스 3 = 11:00~22:00
  assert.equal(openStatus(hours, friday, 5).state, 'closed'); // 인덱스 0 = 00:00~01:00
  assert.equal(todayIndex(2, friday), 3);
  assert.equal(todayIndex(undefined, friday), 0); // 모르면 예전대로 0 번
  assert.equal(todayIndex(5, friday), 0); // 같은 요일이면 그대로
});

it('오늘이 빈 문자열이면 휴무', () => {
  assert.equal(openStatus(['', '11:00 ~ 22:00'], at(15)).state, 'dayoff');
});

it('판정은 보는 사람 시간대가 아니라 한국 시각으로 한다', () => {
  // 한국 시각 15:00 은 UTC 06:00 이다. 어느 시간대에서 돌려도 "영업 중" 이어야 한다.
  const hours = ['11:00 ~ 22:00', '', '', '', '', '', ''];
  assert.equal(openStatus(hours, new Date('2026-01-01T06:00:00Z')).state, 'open');
  // 한국 시각 02:00(= 전날 17:00 UTC)에는 닫혀 있다.
  assert.equal(openStatus(hours, new Date('2025-12-31T17:00:00Z')).state, 'closed');
});

it('영업시간이 없으면 모른다고 한다', () => {
  assert.equal(openStatus(undefined, at(15)).state, 'unknown');
  assert.equal(isOpenNow(undefined, at(15)), false);
});

it('쉬는 시간 안이면 영업 중이 아니다', () => {
  // 10-14 실측: 백나예김밥 14:23 에 맛핀은 「영업 중」, 카카오는 「브레이크타임 · 15:00 오픈」.
  const hours = ['07:00 ~ 19:00 (브레이크 14:00 ~ 15:00)', '', '', '', '', '', ''];
  const s = openStatus(hours, at(14, 23));
  assert.equal(s.state, 'break');
  assert.equal(s.text, '브레이크타임, 15:00에 다시 열어요');
  assert.equal(isOpenNow(hours, at(14, 23)), false);
});

it('쉬는 시간 경계: 시작 시각은 쉼, 끝 시각은 영업, 한 시간 전은 곧 쉼', () => {
  const hours = ['07:00 ~ 19:00 (브레이크 14:00 ~ 15:00)', '', '', '', '', '', ''];
  assert.equal(openStatus(hours, at(14)).state, 'break');
  assert.equal(openStatus(hours, at(15)).state, 'open');
  assert.equal(openStatus(hours, at(13, 30)).text, '곧 브레이크타임, 14:00부터');
  assert.equal(isOpenNow(hours, at(13, 30)), true); // 아직은 열려 있다
  assert.equal(openStatus(hours, at(12)).state, 'open');
});

it('네이버 꼴 쉬는 시간과 자정 넘김 영업을 같이 읽는다', () => {
  const hours = ['11:30~02:00 (브레이크 15:00~17:00)', '', '', '', '', '', ''];
  assert.equal(openStatus(hours, at(16)).state, 'break');
  assert.equal(openStatus(hours, at(23)).state, 'open');
  assert.equal(isOpenNow(hours, at(1)), true); // 새벽 1시는 어젯밤 영업의 연장
});

it('쉬는 시간이 마감에 닿거나 넘으면 다시 연다고 하지 않는다', () => {
  const hours = ['11:00 ~ 15:00 (브레이크 14:30 ~ 16:00)', '', '', '', '', '', ''];
  assert.equal(openStatus(hours, at(14, 45)).text, '영업 종료');
  const late = ['17:00 ~ 24:00 (브레이크 23:00 ~ 24:00)', '', '', '', '', '', ''];
  assert.equal(openStatus(late, at(23, 30)).state, 'closed');
});

// ---------- 통합 평점 ----------
const means = { naver: 4.3, kakao: 3.9, google: 4.2 };

it('표본이 작은 소스는 순위를 흔들지 못한다', () => {
  const big = summarize({ naver: { score: 4.5, visitors: 5000, blogs: 0 } }, means);
  const tiny = summarize({ kakao: { score: 5.0, count: 3, blogs: 0 } }, means);
  // 리뷰 3개짜리 5.0 이 리뷰 5,000개짜리 4.5 보다 위로 오면 안 된다.
  assert.ok(big.combined > tiny.combined, `${big.combined} > ${tiny.combined}`);
});

it('소스가 하나뿐이면 신뢰도가 낮다', () => {
  const one = summarize({ naver: { score: 4.5, visitors: 5000, blogs: 0 } }, means);
  assert.equal(one.sourceCount, 1);
  assert.equal(one.confidence, 'low');
});

it('소스 둘에 표본이 충분하면 신뢰도가 높다', () => {
  const two = summarize(
    { naver: { score: 4.5, visitors: 900, blogs: 0 }, kakao: { score: 4.2, count: 120, blogs: 0 } },
    means,
  );
  assert.equal(two.confidence, 'high');
  assert.equal(two.sourceCount, 2);
});

it('소스 간 차이가 크면 경고한다', () => {
  const split = summarize(
    { naver: { score: 4.8, visitors: 900, blogs: 0 }, kakao: { score: 3.2, count: 400, blogs: 0 } },
    means,
  );
  assert.equal(split.caution, '지도마다 평점이 갈립니다');
});

it('표본 0 인 소스는 통합 점수에 끼지 않는다', () => {
  // n=0 이면 보정식이 (0·score + 50·4.3)/50 = 4.3 을 내놓는다.
  // 실제 2.0 짜리가 평점순 위로 올라가고 "평점 4.0+" 도 통과하게 된다.
  const zero = summarize({ naver: { score: 2.0, visitors: 0, blogs: 0 } }, means);
  assert.equal(zero.combined, null);
  assert.equal(zero.sourceCount, 0);
});

it('점수가 없으면 통합도 없다', () => {
  const none = summarize({ naver: { score: null, visitors: 120, blogs: 4 } }, means);
  assert.equal(none.combined, null);
  assert.equal(none.sourceCount, 0);
});

it('소스별 평균을 데이터에서 구한다', () => {
  const m = computeMeans({
    a: { naver: { score: 4.0, visitors: 10, blogs: 0 } },
    b: { naver: { score: 5.0, visitors: 10, blogs: 0 } },
  });
  assert.equal(m.naver, 4.5);
});

it('수와 가격 표기', () => {
  assert.equal(formatCount(1117), '1,117');
  assert.equal(formatCount(29000), '2.9만');
  assert.equal(formatPrice(3), '₩₩₩');
  assert.equal(formatPrice(undefined), null);
});

// ---------- 검색 ----------
it('질의에서 카테고리를 떼어 낸다', () => {
  assert.deepEqual(parseQuery('강남역 일식'), { categories: ['일식'], text: '강남역' });
  // 같은 분류를 두 번 쳐도 두 번째가 자유 검색어로 새면 안 된다.
  assert.deepEqual(parseQuery('일식 일식'), { categories: ['일식'], text: '' });
  assert.deepEqual(parseQuery('성수동 커피'), { categories: ['카페'], text: '성수동' });
  assert.deepEqual(parseQuery('자매수산'), { categories: [], text: '자매수산' });
});

it('초성 검색', () => {
  assert.equal(toChoseong('김밥천국'), 'ㄱㅂㅊㄱ');
  assert.equal(isChoseongQuery('ㄱㅂ'), true);
  assert.equal(isChoseongQuery('김밥'), false);
  assert.equal(isChoseongQuery('ㄱ'), false); // 한 글자는 너무 넓다
});

const places = [
  { placeId: '1', name: '백나예김밥', mcidName: '김밥', address: '경기도 성남시 분당구 서현동 255-2', dong: '서현동', category: '분식' },
  { placeId: '2', name: '맛짱분식', mcidName: '종합분식', address: '경기도 성남시 분당구 서현동 248-4', dong: '서현동', category: '분식' },
  { placeId: '3', name: '자매수산', mcidName: '회', address: '서울특별시 강남구 역삼동 619-30', dong: '역삼동', category: '해산물' },
];

it('이름·세분류·동으로 찾고 이름 접두가 위로 온다', () => {
  const idx = buildIndex(places);
  assert.deepEqual(searchPlaces(idx, '김밥').map((p) => p.placeId), ['1']);
  assert.deepEqual(searchPlaces(idx, '분식').map((p) => p.placeId), ['2']);
  assert.equal(searchPlaces(idx, '역삼동')[0].placeId, '3');
  assert.deepEqual(searchPlaces(idx, '없는가게'), []);
});

it('초성으로도 찾는다', () => {
  const idx = buildIndex(places);
  assert.equal(searchPlaces(idx, 'ㅈㅁㅅㅅ')[0].placeId, '3');
});

// ---------- URL 상태 ----------
it('URL 을 왕복해도 상태가 그대로다', () => {
  const state = {
    near: '강남역', ll: { lat: 37.497942, lng: 127.027621 }, r: 500,
    cat: ['일식', '중식'], q: '우동', sort: 'rating', open: true, min: 4,
    place: '1865051065', all: true, discover: true,
  };
  const back = readUrl(toSearch(state));
  assert.equal(back.near, '강남역');
  assert.equal(back.r, 500);
  assert.deepEqual(back.cat, ['일식', '중식']);
  assert.equal(back.sort, 'rating');
  assert.equal(back.open, true);
  assert.equal(back.min, 4);
  assert.equal(back.place, '1865051065');
  assert.equal(back.all, true);
  assert.equal(back.discover, true);
  assert.ok(Math.abs(back.ll.lat - 37.497942) < 1e-6);
  assert.ok(Math.abs(back.ll.lng - 127.027621) < 1e-6);
});

it('빈 상태는 빈 쿼리', () => {
  assert.equal(readUrl('').near, undefined);
  assert.equal(readUrl('?sort=엉뚱한값').sort, undefined);
});

// ---------- 카테고리 색군 ----------
it('14 종이 모두 색군을 갖는다', () => {
  const cats = ['한식','술집','카페','구이','양식','디저트','일식','중식','국물','해산물','분식','면','기타','아시아'];
  for (const c of cats) assert.ok(/^#[0-9A-Fa-f]{6}$/.test(groupOf(c).color), c);
  assert.equal(groupOf('일식').key, 'japanese');
  assert.equal(groupOf('구이').key, 'meat');
  assert.equal(groupOf('없는분류').key, 'other');
});

// ---------- 매칭 판정 ----------
// 오매칭이 가장 나쁜 실패다. 실제로 부딪힌 사례를 그대로 박아 둔다.
const m = (name, cand, dist) => judge({ name }, cand, dist);

it('구글의 덧붙은 외국어·업종어를 넘어 같은 가게로 본다', () => {
  // 구글 한국 등록명은 상호 뒤에 외국어나 업종어가 붙는다. 정확히 일치를 요구하면 전부 떨어진다.
  assert.equal(m('기태만두', '기태만두Gitae饺子', 4), 'high');
  assert.equal(m('보슬보슬', '보슬보슬 역삼본점(restaurants ㅣ 餐馆 )', 5), 'high');
  assert.equal(m('코야코', '코야코 떡볶이', 4), 'high');
  assert.equal(m('덕복희집 떡볶이 수제튀김', '덕복희집 The Oriental Bistro DeokBoKi', 6), 'medium');
});

it('우리 쪽 지점 표기도 넘어간다', () => {
  assert.equal(m('백나예김밥 효자촌서현점', '백나예김밥', 13), 'high');
  assert.equal(m('이공김밥안암본점', '이공김밥', 6), 'high');
  assert.equal(m('수진분식 성남중앙지하쇼핑몰점', '수진분식', 21), 'high');
});

it('이름이 통째로 지워지지 않는다', () => {
  // 예전 정규식이 "보슬보슬역삼본점" 을 빈 문자열로 만들어 매칭이 조용히 실패했다.
  assert.ok(norm('보슬보슬 역삼본점').length > 0);
  assert.ok(norm('또보겠지떡볶이 해피토스점').length > 3);
  assert.ok(norm('이공김밥안암본점').length > 3);
});

it('같은 상호 다른 지점을 붙이지 않는다', () => {
  // 여기서 틀리면 다른 가게의 평점이 조용히 붙는다.
  assert.equal(m('스타벅스 강남점', '스타벅스 역삼점', 40), null);
  assert.equal(m('김밥천국 A점', '김밥천국 B점', 200), null);
  assert.equal(m('맛있는집', '맛있는집', 500), null); // 이름이 같아도 멀면 안 된다
  assert.equal(m('WWW.떡볶이.COM', '떡볶이닷컴', 1), null); // 겹치는 앞부분이 없다
});

// ---------- 평점 파서 ----------
it('네이버: 점수와 키워드 리뷰를 집는다', () => {
  const html =
    '{"PlaceDetailBase:123":{"visitorReviewsTotal":1117,"visitorReviewsScore":4.53,"cafeBlogReviewsTotal":173}}' +
    '{"__typename":"VisitorReviewStatsAnalysisVoteKeywordDetail","code":"food_good","displayName":"음식이 맛있어요","count":987}' +
    '{"__typename":"VisitorReviewStatsAnalysisVoteKeywordDetail","code":"fresh","displayName":"재료가 신선해요","count":588}';
  const r = parseNaver(html, '123');
  assert.equal(r.score, 4.53);
  assert.equal(r.visitors, 1117);
  assert.equal(r.blogs, 173);
  assert.deepEqual(r.keywords[0], { t: '음식이 맛있어요', n: 987 });
});

it('네이버: 0 점은 점수 없음으로 다룬다', () => {
  // 방문자 리뷰가 288 개인데 평균이 정확히 0 인 가게가 실측 55 건. 실제 평점이 아니라 미제공이다.
  const html = '{"PlaceDetailBase:123":{"visitorReviewsTotal":288,"visitorReviewsScore":0,"cafeBlogReviewsTotal":267}}';
  const r = parseNaver(html, '123');
  assert.equal(r.score, null);
  assert.equal(r.visitors, 288);
});

it('네이버: 다른 장소의 점수를 집지 않는다', () => {
  // 주변 추천 블록에 다른 업체 값이 같이 실린다. 앵커 밖의 값을 쓰면 안 된다.
  const html =
    '{"PlaceDetailBase:999":{"visitorReviewsTotal":10,"visitorReviewsScore":1.1}}' +
    '{"PlaceDetailBase:123":{"visitorReviewsTotal":1117,"visitorReviewsScore":4.53}}';
  assert.equal(parseNaver(html, '123').score, 4.53);
});

it('네이버: 영업시간을 카카오와 같은 형식으로 집는다', () => {
  // 실측 구조. newBusinessHours[0].businessHours 가 오늘부터 7일이고 요일 이름이 값에 들어 있다.
  // 마지막 날처럼 "목(9/24)" 로 날짜가 붙기도 해서 첫 글자만 본다.
  const day = (d, start, end) =>
    `{"__typename":"WorkingHoursInfo","day":"${d}",` +
    (start
      ? `"businessHours":{"__typename":"StartEndTime","start":"${start}","end":"${end}"},"breakHours":null}`
      : '"businessHours":null,"breakHours":null}');
  const html =
    '{"PlaceDetailBase:123":{"visitorReviewsTotal":10,"visitorReviewsScore":4.1}}' +
    '"businessHours":[' +
    [
      day('금', '11:30', '23:00'),
      day('토', '11:30', '23:00'),
      day('일', null),
      day('월', '11:30', '23:00'),
      day('화', '11:30', '23:00'),
      day('수', '11:30', '23:00'),
      day('목(9/24)', '11:30', '23:30'),
    ].join(',') +
    ']';
  const r = parseNaver(html, '123');
  assert.equal(r.hoursDay, 5); // 금
  assert.equal(r.hours.length, 7);
  assert.equal(r.hours[0], '11:30~23:00');
  assert.equal(r.hours[2], ''); // 휴무는 빈 문자열 — 카카오 규약과 같다
  assert.equal(r.hours[6], '11:30~23:30');
});

it('네이버: 영업시간이 아예 없으면 필드를 만들지 않는다', () => {
  // 빈 배열을 넣으면 화면이 "영업시간" 절을 빈 채로 그린다. 없으면 없는 것이다.
  const html = '{"PlaceDetailBase:123":{"visitorReviewsTotal":10,"visitorReviewsScore":4.1}}';
  const r = parseNaver(html, '123');
  assert.equal(r.hours, undefined);
  assert.equal(r.hoursDay, undefined);
});

it('네이버: 대표 메뉴는 repr 배지가 붙은 것을 먼저 쓴다', () => {
  // 가격은 "5,500원" 같은 표시 문자열로 온다. 숫자만 남긴다.
  const item = (name, price, repr) =>
    `{"__typename":"PlaceMenuItem","id":"x","type":"normal","name":"${name}",` +
    `"badges":[${repr ? '"repr"' : ''}],` +
    `"price":{"__typename":"PlaceMenuPrice","priceType":"fixed","displayText":"${price}"}}`;
  const html =
    '{"PlaceDetailBase:123":{"visitorReviewsTotal":10,"visitorReviewsScore":4.1}}' +
    [item('사이드', '2,000원', false), item('떡볶이', '5,500원', true), item('왕김말이', '2,000원', true)].join(',');
  const r = parseNaver(html, '123');
  assert.deepEqual(r.menus, [
    { name: '떡볶이', price: 5500 },
    { name: '왕김말이', price: 2000 },
  ]);
});

it('네이버: 가격 없는 메뉴도 버리지 않는다', () => {
  // 가격을 안 적은 업주가 있다. 이름만이라도 보여 주는 편이 낫다.
  const html =
    '{"PlaceDetailBase:123":{"visitorReviewsTotal":10,"visitorReviewsScore":4.1}}' +
    '{"__typename":"PlaceMenuItem","id":"x","name":"오늘의 파스타","badges":["repr"],' +
    '"price":{"__typename":"PlaceMenuPrice","priceType":"changing","displayText":"변동"}}';
  assert.deepEqual(parseNaver(html, '123').menus, [{ name: '오늘의 파스타' }]);
});

it('네이버: 사라진 장소는 폐업으로 분류한다', () => {
  // placeDetail 이 null 인 페이지가 HTTP 200 으로 온다. 파싱 실패로 세면 게이트가 오작동한다.
  const html = '__APOLLO_STATE__ = {"ROOT_QUERY":{"placeDetail({\\"input\\":{\\"id\\":\\"123\\"}})":null}}';
  assert.deepEqual(parseNaver(html, '123'), { gone: true });
});

// ---------- 붙은 매칭 되재기 (구글 3열 게이트) ----------
// 여기서 헐거우면 다른 가게의 구글 평점을 이 가게 것으로 내보낸다. 없는 것보다 나쁘다.

it('되재기: 덧붙은 이름은 같은 가게로 본다', () => {
  assert.equal(nameMatch('기태만두', '기태만두Gitae'), true);
  assert.equal(nameMatch('백나예김밥 효자촌서현점', '백나예김밥'), true);
  assert.equal(nameMatch('보슬보슬', '보슬보슬 역삼본점(restaurants)'), true);
});

it('되재기: 다른 상호는 안 붙인다', () => {
  assert.equal(nameMatch('자매수산', '형제수산'), false);
  assert.equal(nameMatch('맛짱분식', ''), false);
  // 앞 두 글자만 겹치는 건 상호가 같다는 근거가 못 된다.
  assert.equal(nameMatch('김밥천국', '김밥나라해장국집'), false);
});

it('되재기: 이름·좌표 중 하나만 맞으면 사람이 본다', () => {
  assert.equal(verifyVerdict(true, 20), 'ok');
  assert.equal(verifyVerdict(true, 900), 'suspect');   // 이름은 같은데 멀다
  assert.equal(verifyVerdict(false, 10), 'suspect');   // 자리는 같은데 이름이 다르다
  assert.equal(verifyVerdict(false, 900), 'mismatch');
  // 좌표를 못 받은 건(null)은 "가깝다" 로 봐주면 안 된다.
  assert.equal(verifyVerdict(true, null), 'suspect');
});

it('되재기: 거리는 미터로 나온다', () => {
  // 강남역 ↔ 역삼역은 실측 약 800m 다. 단위를 km 로 잘못 쓰면 150m 게이트가 통째로 무력해진다.
  const d = distanceM(37.497942, 127.027621, 37.500622, 127.036456);
  assert.ok(d > 700 && d < 950, `${d}m`);
  assert.equal(Math.round(distanceM(37.5, 127.0, 37.5, 127.0)), 0);
});

it('카카오: 점수·가격·영업시간·랭킹을 집는다', () => {
  const r = parseKakao({
    kakaomap_review: { score_set: { average_score: 3, review_count: 49 } },
    blog_review: { review_count: 370 },
    ai_mate: { price_level: { symbol: '₩₩₩₩' } },
    summary: { status: 'Y', name: '자매수산', regions: [{ depth: 1, name: '서울' }, { depth: 2, name: '강남구' }] },
    open_hours: { week_from_today: { week_periods: [{ days: [{ on_days: { start_end_time_desc: '14:00 ~ 24:00' } }, {}] }] } },
    menu: { menus: { items: [{ name: '대광어회', price: 55000 }] } },
    trend_rank: { show_ranking_card: true, display_text: '강남구 회 인기 맛집', menu_rank: { rank: 5 } },
    photos: { counts: { total: 1261 } },
  });
  assert.equal(r.score, 3);
  assert.equal(r.count, 49);
  assert.equal(r.blogs, 370);
  assert.equal(r.price, 4);
  assert.deepEqual(r.hours, ['14:00 ~ 24:00', '']);
  assert.deepEqual(r.menus, [{ name: '대광어회', price: 55000 }]);
  assert.equal(r.rank.n, 5);
  assert.equal(r.closed, undefined);
});

it('카카오: 휴무일로 쪼개진 영업시간 묶음을 전부 읽고 쉬는 시간을 붙인다', () => {
  // 실응답(2026-10-14) 모양: 수~토 / 일 휴무 / 월~화 세 묶음. 첫 묶음만 읽으면 4일에서 끊긴다.
  const on = { start_end_time_desc: '07:00 ~ 19:00', break_times_desc: ['14:00 ~ 15:00 브레이크타임'] };
  const r = parseKakao({
    open_hours: { week_from_today: { week_periods: [
      { days: [{ on_days: on }, { on_days: on }, { on_days: on }, { on_days: on }] },
      { days: [{ off_days_desc: '휴무일' }] },
      { days: [{ on_days: on }, { on_days: { start_end_time_desc: '07:00 ~ 19:00' } }] },
    ] } },
  });
  assert.equal(r.hours.length, 7);
  assert.equal(r.hours[0], '07:00 ~ 19:00 (브레이크 14:00 ~ 15:00)');
  assert.equal(r.hours[4], '');
  assert.equal(r.hours[6], '07:00 ~ 19:00');
});

it('카카오: AI 요약과 시간대별 방문을 줄여 담는다', () => {
  const uv = Array(24).fill(-1);
  uv.splice(11, 6, 200, 400, 100, -1, 50, 300); // 11~16시, 14시는 쉬는 시간
  const r = parseKakao({
    ai_mate: { summary: { title: '속 꽉 찬 김밥', contents: ['김밥 추천', '채식 메뉴', '단체석', '테라스'] } },
    visitor: { weekly_uv_average: uv },
  });
  assert.deepEqual(r.ai, { title: '속 꽉 찬 김밥', points: ['김밥 추천', '채식 메뉴', '단체석'] });
  assert.deepEqual(r.busy, { from: 11, v: [50, 100, 25, 0, 13, 75] });
  // 자료가 하나도 없으면(전부 -1) 담지 않는다.
  assert.equal(parseKakao({ visitor: { weekly_uv_average: Array(24).fill(-1) } }).busy, undefined);
});

it('카카오: 영업상태가 Y 가 아니면 폐업 표시', () => {
  assert.equal(parseKakao({ summary: { status: 'C' } }).closed, true);
});

// ---------- 평점 Worker ----------
// 메모리 KV. list/metadata 는 쓰지 않는 경로만 검사한다.
function memKv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  return {
    m,
    async get(k, type) { const v = m.get(k); return v == null ? null : type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, v); },
  };
}
const ORIGIN = 'http://localhost:5173';
const health = async (env) => {
  const ctx = { waitUntil() {} };
  const res = await workerMod.fetch(new Request('https://w.example/health', { headers: { Origin: ORIGIN } }), env, ctx);
  return res.json();
};

it('Worker /health 의 배포본 표식은 배포 때 넣은 값이다(코드에 박은 날짜가 아니다)', async () => {
  const body = await health({ ALLOWED_ORIGINS: ORIGIN, RATINGS: memKv(), DEPLOY_SHA: 'abc1234', DEPLOY_AT: '2026-12-12' });
  assert.equal(body.commit, 'abc1234');
  assert.equal(body.builtAt, '2026-12-12');
  // 표식 없이 올렸으면 비어 있다 — 지어낸 날짜를 내보내지 않는다.
  const bare = await health({ ALLOWED_ORIGINS: ORIGIN, RATINGS: memKv() });
  assert.equal(bare.commit, '');
  assert.equal(bare.builtAt, '');
  const src = fs.readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8');
  assert.ok(!/^\s*const BUILT_AT\s*=/m.test(src), 'worker/index.js 에 손으로 박은 BUILT_AT 이 있다');
});

it('배포 스크립트는 커밋과 한국 날짜를 넣고 값에 콜론을 넣지 않는다', () => {
  const vars = deployVars({ sha: 'abc1234', dirty: false, now: new Date('2026-12-11T16:30:00Z') });
  assert.deepEqual(vars, ['DEPLOY_SHA:abc1234', 'DEPLOY_AT:2026-12-12']); // UTC 16:30 = 한국 12-12 01:30
  for (const v of vars) assert.equal(v.split(':').length, 2, v);
  assert.equal(deployVars({ sha: 'abc1234', dirty: true })[0], 'DEPLOY_SHA:abc1234-dirty');
});

it('Worker 는 구글 호출 성공·실패 시각을 남기고 /health 가 보여 준다(키 거절이 조용히 묻히지 않게)', async () => {
  const kv = memKv();
  // 셈하는 곳(QUOTA)이 없으면 Worker 가 구글을 아예 부르지 않는다 — 진짜 셈 클래스를 메모리에 붙인다
  const rows = new Map();
  const counter = new QuotaCounter({ storage: { get: async (k) => rows.get(k), put: async (k, v) => void rows.set(k, v) } });
  const QUOTA = { idFromName: (n) => n, get: () => ({ fetch: (u) => counter.fetch(new Request(u)) }) };
  const env = { ALLOWED_ORIGINS: ORIGIN, RATINGS: kv, GOOGLE_PLACES_KEY: 'test-key', QUOTA };
  const realFetch = globalThis.fetch;
  const realCaches = globalThis.caches;
  const realWarn = console.warn;
  let status = 403;
  globalThis.fetch = async () => new Response(status === 200 ? JSON.stringify({ rating: 4.2, userRatingCount: 10 }) : '{}', { status });
  globalThis.caches = { default: { match: async () => null, put: async () => {} } };
  console.warn = () => {};
  try {
    const ctx = { waitUntil() {} };
    const ask = (g) => workerMod.fetch(new Request(`https://w.example/?g=${g}`, { headers: { Origin: ORIGIN } }), env, ctx);
    await ask('gidA');
    let h = await health(env);
    assert.equal(h.google, true);
    assert.equal(h.googleOkAt, '');
    assert.match(h.googleErrAt, /^\d{4}-\d\d-\d\dT/);
    assert.equal(h.googleError, 'HTTP 403');
    // 같은 실패가 이어지면 다시 쓰지 않는다(무료 put 한도).
    const before = kv.m.get('stat:google');
    let puts = 0;
    const put = kv.put;
    kv.put = async (k, v) => { if (k === 'stat:google') puts++; return put(k, v); };
    await ask('gidB');
    assert.equal(puts, 0);
    assert.equal(kv.m.get('stat:google'), before);
    // 성공하면 바로 남긴다. 실패 기록은 지우지 않는다(언제 마지막으로 실패했는지도 본다).
    status = 200;
    await ask('gidC');
    h = await health(env);
    assert.match(h.googleOkAt, /^\d{4}-/);
    assert.equal(h.googleError, 'HTTP 403');
    assert.equal(puts, 1);
    // /health 를 되풀이해 불러도 KV 는 1분에 한 번만 읽는다(하루 읽기 몫을 태우지 않게).
    let gets = 0;
    const get = kv.get;
    kv.get = async (...a) => { gets++; return get(...a); };
    for (let i = 0; i < 20; i++) await health(env);
    assert.ok(gets <= 1, `KV 읽기 ${gets}번`);
    // 키가 없으면 기록을 보여 주지 않는다.
    const noKey = await health({ ALLOWED_ORIGINS: ORIGIN, RATINGS: kv });
    assert.equal(noKey.google, false);
    assert.equal(noKey.googleOkAt, '');
  } finally {
    globalThis.fetch = realFetch;
    globalThis.caches = realCaches;
    console.warn = realWarn;
  }
});

// ---------- CI(동기화 워크플로) ----------
// 워크플로 YAML 을 단계 덩어리로 자른다. 들여쓰기가 일정한(steps 6칸) 이 저장소 파일 전용이다.
function workflowSteps(file) {
  const text = fs.readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8');
  const body = text.slice(text.indexOf('    steps:'));
  return body.split(/\n(?=      - )/).slice(1).map((block) => ({
    block,
    name: (block.match(/^      - name: (.*)$/m) ?? block.match(/^        name: (.*)$/m))?.[1] ?? '',
    id: block.match(/^        id: (\S+)$/m)?.[1] ?? '',
    if: block.match(/^        if: (.*)$/m)?.[1] ?? '',
    continueOnError: /^        continue-on-error: true(\s+#.*)?$/m.test(block),
  }));
}

it('즐겨찾기 수집 실패 사유는 로그 표식으로 가른다(코드 결함을 네이버 탓으로 적지 않는다)', () => {
  assert.equal(fetchReason('Error: LOGIN_REQUIRED: NAVER_COOKIE 가 만료됐거나', 1), 'NAVER_COOKIE 만료 또는 Actions IP 무효');
  assert.equal(fetchReason('NAVER_COOKIE 가 없습니다. .env 에 넣거나', 1), 'NAVER_COOKIE secret 누락');
  // 2026-12-11 실행 48802410242 의 실제 오류 줄
  assert.match(fetchReason("ReferenceError: Cannot access 'unavailable' before initialization", 1), /^코드 오류/);
  assert.match(fetchReason('Error: HTTP 429 — /api', 1), /한도 초과/);
  assert.equal(fetchReason('Error: HTTP 500 — /api', 1), '네이버 API 수집 오류');
  assert.equal(fetchReason('LOGIN_REQUIRED', 0), '');
  // Node 의 fetch 는 연결이 끊기면 「TypeError: fetch failed」를 던진다. 이름은 TypeError 지만 코드 결함이 아니라
  // 네트워크 실패다 — 「코드를 고쳐야 합니다」로 적으면 원인이 또 바뀐다.
  const netLog = [
    'TypeError: fetch failed',
    '    at node:internal/deps/undici/undici:13510:13',
    "  [cause]: ConnectTimeoutError: Connect Timeout Error (attempted address: pages.map.naver.com:443, timeout: 10000ms) { code: 'UND_ERR_CONNECT_TIMEOUT' }",
  ].join('\n');
  assert.match(fetchReason(netLog, 1), /^네이버 연결 실패/);
  assert.match(fetchReason('TypeError: fetch failed\n  [cause]: Error: getaddrinfo EAI_AGAIN pages.map.naver.com', 1), /^네이버 연결 실패/);
  assert.match(fetchReason('TimeoutError: The operation was aborted due to timeout', 1), /^네이버 연결 실패/);
  // 진짜 코드 결함 TypeError 는 그대로 코드 오류다.
  assert.match(fetchReason("TypeError: Cannot read properties of undefined (reading 'folders')", 1), /^코드 오류/);
});

it('실패 이슈는 실패한 단계를 전부 이름으로 적는다(커밋·배포 깨우기 포함)', () => {
  const body = failureReport({
    fetch: { outcome: 'failure', outputs: { reason: 'NAVER_COOKIE 만료 또는 Actions IP 무효' } },
    ratings: { outcome: 'success', outputs: {} },
    deploy_wake: { outcome: 'failure', outputs: {} },
  }, { runId: 1, url: 'https://x/runs/1' });
  assert.match(body, /\*\*즐겨찾기 수집\*\* — NAVER_COOKIE 만료/);
  assert.match(body, /\*\*배포 깨우기\*\*/);
  assert.match(body, /기존 장소 목록으로 계속 갱신/);
  assert.ok(!body.includes('알 수 없는'), body);
  assert.match(failureReport({ commit: { outcome: 'failure' } }, { runId: 2, url: 'u' }), /\*\*커밋\*\*/);
});

it('sync-myplace.yml: id 가 있는 단계는 전부 실패 이슈 단계 목록에 있고, 이슈는 단계 전체를 넘겨받는다', () => {
  const steps = workflowSteps('sync-myplace.yml');
  const ids = steps.map((s) => s.id).filter(Boolean);
  for (const id of ids) assert.ok(SYNC_STAGES[id], `SYNC_STAGES 에 「${id}」 단계가 없다(실패하면 이슈에 이름이 안 적힌다)`);
  const issue = steps.find((s) => s.name === '실패 알림 이슈');
  assert.ok(issue && /toJSON\(steps\)/.test(issue.block) && /failureReport/.test(issue.block), '실패 이슈가 단계 전체를 failureReport 로 적지 않는다');
  assert.ok(steps.find((s) => s.id === 'fetch').block.includes('ci-report.mjs fetch-reason'), '수집 사유를 ci-report 로 가르지 않는다');
  for (const id of ['commit', 'deploy_wake']) assert.ok(ids.includes(id), `${id} 단계에 id 가 없다`);
});

it('sync-myplace.yml: 쿠키 수집이 실패해도 매칭·평점은 기존 장소 목록으로 돌고, 실행은 실패로 끝난다', () => {
  const steps = workflowSteps('sync-myplace.yml');
  const by = (id) => steps.find((s) => s.id === id);
  assert.ok(by('fetch').continueOnError, '수집 단계가 실패하면 뒤 단계(평점)가 전부 건너뛰어진다');
  for (const id of ['enrich', 'places']) assert.match(by(id).if, /steps\.fetch\.outcome == 'success'/, `${id} 는 새 수집분이 있을 때만`);
  for (const id of ['match', 'places_merge', 'ratings', 'ratings_build', 'meta', 'verify', 'commit']) {
    assert.ok(!/steps\.fetch/.test(by(id).if), `${id} 가 수집 성공에 묶여 있다`);
  }
  // 수집이 실패했으면 데이터를 올린 뒤 실행을 실패로 끝낸다 — 실패 이슈는 열리고 「성공 시 종료」는 안 돈다.
  const gate = steps.find((s) => /steps\.fetch\.outcome == 'failure'/.test(s.if) && /exit 1/.test(s.block));
  assert.ok(gate, '수집 실패를 실행 결과로 되돌리는 단계가 없다');
  assert.ok(steps.indexOf(gate) > steps.indexOf(by('deploy_wake')), '실패 처리는 커밋·배포 깨우기 뒤에 와야 한다');
  assert.ok(/ls -t reports\/diff-\*\.md 2>\/dev\/null/.test(by('report').block), '수집 실패로 diff 리포트가 없을 때 리포트 단계가 죽는다');
});

it('sync-myplace.yml · enrich.yml: push 는 몇 번 다시 시도한다', () => {
  for (const file of ['sync-myplace.yml', 'enrich.yml']) {
    const commit = workflowSteps(file).find((s) => s.id === 'commit');
    assert.match(commit.block, /for i in 1 2 3/, `${file} 커밋 단계에 push 재시도가 없다`);
  }
});

it('구글 키 거절은 상태 파일로 남고 이슈 본문에는 공개해도 되는 것만 들어간다', () => {
  // 실제 403 본문 꼴. message 의 프로젝트 번호는 공개 이슈에 옮기지 않는다.
  const body = JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'Requests from project 123456789 are blocked.',
    details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_SERVICE_BLOCKED' }] } });
  assert.deepEqual(googleAuthInfo(403, body), { http: 403, status: 'PERMISSION_DENIED', reason: 'API_KEY_SERVICE_BLOCKED' });
  assert.deepEqual(googleAuthInfo(401, 'not json'), { http: 401, status: '', reason: '' });
  const open = googleKeyIssue({ state: 'auth-error', http: 403, status: 'PERMISSION_DENIED', reason: 'API_KEY_SERVICE_BLOCKED' });
  assert.equal(open.action, 'open');
  assert.match(open.body, /HTTP 403 · PERMISSION_DENIED · API_KEY_SERVICE_BLOCKED/);
  assert.ok(!/123456789/.test(open.body + open.title));
  assert.equal(googleKeyIssue({ state: 'ok' }).action, 'close');
  for (const st of [null, { state: 'unchecked' }, { state: 'no-key' }]) assert.equal(googleKeyIssue(st).action, 'none');
});

it('match.mjs 는 구글 호출 결과를 raw/google-status.json 에 남긴다(거절 = auth-error, 성공 = ok)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'matpin-match-'));
  try {
    fs.mkdirSync(path.join(dir, 'public/data'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'public/data/places.json'), JSON.stringify([
      { id: 1, name: '시험식당', category: '한식', placeId: '111', lat: 37.5, lng: 127.0, address: '서울특별시 중구 명동 1' },
    ]));
    const stub = path.join(dir, 'stub.mjs');
    fs.writeFileSync(stub, `globalThis.fetch = async () => process.env.STUB_STATUS === '200'
      ? new Response(JSON.stringify({ places: [] }), { status: 200 })
      : new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'project 123456789', details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }] } }), { status: 403 });`);
    const run = (status) => spawnSync(process.execPath, ['--import', pathToFileURL(stub).href,
      fileURLToPath(new URL('./match.mjs', import.meta.url)), '--source=google', '--delay=0'],
    { cwd: dir, env: { ...process.env, GOOGLE_PLACES_KEY: 'test-key', KAKAO_REST_KEY: '', STUB_STATUS: status }, encoding: 'utf8' });
    const read = () => JSON.parse(fs.readFileSync(path.join(dir, 'raw/google-status.json'), 'utf8'));
    let r = run('403');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(read(), { state: 'auth-error', http: 403, status: 'PERMISSION_DENIED', reason: 'API_KEY_SERVICE_BLOCKED' });
    fs.rmSync(path.join(dir, 'raw/match.json')); // 못 찾음 표시 없이 다시 부르게
    r = run('200');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(read(), { state: 'ok' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it('구글 키 거절 이슈는 동기화·보강 두 워크플로가 매칭 뒤에 열고 닫는다', () => {
  for (const file of ['sync-myplace.yml', 'enrich.yml']) {
    const steps = workflowSteps(file);
    const match = steps.findIndex((s) => s.id === 'match');
    const issue = steps.findIndex((s) => /google-status\.json/.test(s.block) && /googleKeyIssue/.test(s.block));
    assert.ok(match >= 0 && issue > match, `${file}: 매칭 뒤 구글 키 이슈 단계가 없다`);
    assert.ok(steps[issue].continueOnError, `${file}: 이슈 단계가 실패해도 데이터 커밋은 돌아야 한다`);
    const text = fs.readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8');
    assert.match(text, /^  issues: write(\s+#.*)?$/m, `${file}: 이슈를 열 권한이 없다`);
  }
});

// ---------- 평점 수집 원본 ----------
it('평점 수집이 실패해도 직전 정상 값을 지우지 않는다(실패는 lastError 에만, at 은 성공 때만)', () => {
  const prev = { score: 4.4, visitors: 789, blogs: 12, at: '2026-10-14T00:00:00.000Z' };
  const now = '2026-10-20T02:00:00.000Z';
  // 10-20 장흥식당: 한 번의 실패가 네이버 4.4 · 방문 789 를 지우고 at 을 그날로 찍었다.
  const kept = settle(prev, { error: 'HTTP 500' }, now);
  assert.equal(kept.score, 4.4);
  assert.equal(kept.visitors, 789);
  assert.equal(kept.at, prev.at, '실패한 날을 수집 시각으로 찍으면 다음 실행이 「신선함」으로 보고 다시 묻지 않는다');
  assert.equal(kept.lastError, 'HTTP 500');
  assert.equal(kept.lastErrorAt, now);
  assert.equal(settle(prev, { parseError: 'no apollo' }, now).score, 4.4);
  // 직전 값이 없으면 실패만 남기고 at 은 없다 → 다음 실행이 다시 묻는다.
  const first = settle(undefined, { error: 'HTTP 500' }, now);
  assert.equal(first.at, undefined);
  assert.equal(first.error, 'HTTP 500');
  // 성공하면 새 값 + at, 지난 실패 표시는 지운다.
  const ok = settle(kept, { score: 4.5, visitors: 800 }, now);
  assert.deepEqual(ok, { score: 4.5, visitors: 800, at: now });
  // 점수 없음(null)도 정상 응답이다.
  assert.equal(settle(prev, { score: null, visitors: 1039 }, now).score, null);
});

it('카카오에서 사라짐(gone)은 정상 관측이고, 하루 이상 띄운 확인만 센다', () => {
  const g1 = settle({ score: 4.1, at: '2026-11-01T00:00:00.000Z' }, { gone: true }, '2026-12-01T00:00:00.000Z', { id: '15' });
  assert.deepEqual(g1, { gone: true, id: '15', at: '2026-12-01T00:00:00.000Z', goneCount: 1 });
  // 같은 실행 안에서 두 번(샤드 + 결측) 물어도 한 번으로 센다.
  assert.equal(settle(g1, { gone: true }, '2026-12-01T01:00:00.000Z', { id: '15' }).goneCount, 1);
  assert.equal(settle(g1, { gone: true }, '2026-12-08T00:00:00.000Z', { id: '15' }).goneCount, 2);
  // 사라짐 뒤 실패는 사라짐 관측을 지우지 않는다.
  assert.equal(settle(g1, { error: 'HTTP 500' }, '2026-12-08T00:00:00.000Z').gone, true);
});

it('카카오 ID 가 바뀌면 옛 ID 의 사라짐 횟수를 이어 세지 않는다(새 ID 를 한 번의 404 로 지우지 않게)', () => {
  // 옛 ID 15 가 두 번 사라져 지워진 뒤 새 ID 16 으로 다시 붙은 곳. 16 의 첫 404 는 첫 번째 확인이다.
  const old = { gone: true, goneCount: 2, id: '15', at: '2026-12-01T00:00:00.000Z' };
  const g = settle(old, { gone: true }, '2026-12-08T00:00:00.000Z', { id: '16' });
  assert.equal(g.goneCount, 1);
  assert.equal(g.id, '16');
  // 새 ID 로 받다 실패하면 옛 ID 의 칸을 직전 값으로 남기지 않는다(다른 가게 값이다).
  const prevOk = { score: 4.1, count: 3, id: '15', at: '2026-12-01T00:00:00.000Z' };
  const failed = settle(prevOk, { error: 'HTTP 500' }, '2026-12-08T00:00:00.000Z', { id: '16' });
  assert.equal(failed.score, undefined);
  assert.equal(failed.error, 'HTTP 500');
  // 같은 ID 면 예전처럼 이어 센다.
  assert.equal(settle(old, { gone: true }, '2026-12-08T00:00:00.000Z', { id: '15' }).goneCount, 3);
});

it('--missing 은 네이버 칸 없음·카카오 칸 없음도 고른다(샤드를 몇 주 기다리지 않게)', () => {
  const place = { placeId: '1', kakaoId: '9' };
  assert.deepEqual(missingWants(['naver'], { kakao: { score: 4 } }, place), { naver: true, kakao: false });
  assert.deepEqual(missingWants(['naver'], { closed: true }, place), { naver: false, kakao: false }, '폐업 표시된 곳은 다시 묻지 않는다');
  assert.deepEqual(missingWants(['naver'], undefined, { ...place, closed: true }), { naver: false, kakao: false });
  assert.deepEqual(missingWants(['kakao'], { naver: { score: 4 } }, place), { naver: false, kakao: true });
  assert.deepEqual(missingWants(['kakao'], { naver: { score: 4 } }, { placeId: '1' }), { naver: false, kakao: false }, 'kakaoId 가 없으면 카카오는 못 묻는다');
  assert.deepEqual(missingWants(['entry'], undefined, place), { naver: true, kakao: true });
  assert.deepEqual(missingWants(['entry', 'naver', 'kakao'], { naver: { score: 4 }, kakao: { score: 4 } }, place), { naver: false, kakao: false });
  assert.deepEqual(missingWants(['hours'], { naver: { score: 4 } }, place), { naver: true, kakao: true });
  assert.throws(() => missingWants(['bogus'], {}, place), /--missing/);
});

// 스크립트를 임시 폴더에서 그대로 돌린다(raw/ · public/data 가 상대 경로라 저장소 파일을 건드리지 않는다).
function runIn(dir, script, argv = [], { stub, env = {} } = {}) {
  const pre = [];
  if (stub) {
    const file = path.join(dir, 'stub.mjs');
    fs.writeFileSync(file, stub);
    pre.push('--import', pathToFileURL(file).href);
  }
  return spawnSync(process.execPath, [...pre, fileURLToPath(new URL(script, import.meta.url)), ...argv],
    { cwd: dir, env: { ...process.env, ...env }, encoding: 'utf8' });
}
function tempWith(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'matpin-'));
  for (const [rel, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof data === 'string' ? data : JSON.stringify(data));
  }
  return dir;
}
const readIn = (dir, rel) => JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'));

it('sync-myplace.yml: 평점 단계가 빠진 네이버·카카오 칸도 다시 묻는다', () => {
  const ratings = workflowSteps('sync-myplace.yml').find((s) => s.id === 'ratings');
  assert.match(ratings.block, /ratings\.mjs --missing=entry,naver,kakao/);
});

it('ratings.mjs: 네이버 파싱 실패·카카오 사라짐이 직전 값을 덮지 않는다(사라짐은 카카오 ID 와 함께 남는다)', () => {
  const old = '2026-09-01T00:00:00.000Z';
  const dir = tempWith({
    'public/data/places.json': [{ id: 1, name: '장흥식당', category: '한식', placeId: '18553489', lat: 37.5, lng: 127, address: '서울특별시 중구 명동 1', kakaoId: '15' }],
    'raw/ratings.json': { 18553489: { name: '장흥식당', naver: { score: 4.4, visitors: 789, at: old }, kakao: { score: 4.1, count: 10, at: old } } },
  });
  try {
    const r = runIn(dir, './ratings.mjs', ['--force', '--delay=0'], {
      stub: `globalThis.fetch = async (url) => String(url).includes('naver')
        ? new Response('<html></html>', { status: 200 }) : new Response('{}', { status: 404 });`,
    });
    assert.equal(r.status, 0, r.stderr);
    const got = readIn(dir, 'raw/ratings.json')['18553489'];
    assert.equal(got.naver.score, 4.4);
    assert.equal(got.naver.visitors, 789);
    assert.equal(got.naver.at, old);
    assert.match(got.naver.lastError, /parseError/);
    assert.equal(got.kakao.gone, true);
    assert.equal(got.kakao.id, '15');
    assert.equal(got.kakao.goneCount, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('build-ratings: 실패가 얹힌 칸은 직전 값을 내보내고 실패로 세며, 카카오 사라짐은 실패로 세지 않는다', () => {
  const at = '2026-12-01T00:00:00.000Z';
  const places = [];
  const raw = {};
  for (let i = 1; i <= 150; i++) {
    places.push({ id: i, name: `가게${i}`, category: '한식', placeId: String(i), lat: 37.5, lng: 127, address: '서울특별시 중구 명동 1', kakaoId: String(1000 + i) });
    raw[i] = { naver: { score: 4, visitors: 10, at }, kakao: { score: 4, count: 3, at, id: String(1000 + i) } };
  }
  raw[1].naver = { score: 4.4, visitors: 789, at, lastError: 'HTTP 500', lastErrorAt: at };
  // 카카오 사라짐 2곳(2/150 = 1.3% — 실패로 세면 관문에 걸린다)
  raw[2].kakao = { gone: true, goneCount: 1, at, id: '1002' };
  raw[3].kakao = { gone: true, goneCount: 2, at, id: '1003' };
  // 매칭이 바뀐 곳: 옛 카카오 ID 로 받은 값은 내보내지 않는다.
  raw[4].kakao = { score: 2.0, count: 1, at, id: '999' };
  const dir = tempWith({ 'public/data/places.json': places, 'raw/ratings.json': raw });
  try {
    const r = runIn(dir, './build-ratings.mjs');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const out = readIn(dir, 'public/data/ratings.json');
    assert.equal(out[1].naver.score, 4.4, '실패가 얹힌 칸의 직전 값이 빠졌다');
    assert.equal(out[2].kakao, undefined);
    assert.equal(out[4].kakao, undefined, '다른 카카오 ID 로 받은 값이 남았다');
    assert.match(r.stdout, /네이버 파싱 실패율 < 1% — 0\.67% \(1\/150\)/);
    assert.match(r.stdout, /카카오 파싱 실패율 < 1% — 0\.00%/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- 평점 수집을 멈추는 때(연달아 실패, 시간 한도) ----------
// ratings.mjs 를 가짜 fetch 로 돌린다. 기다림은 0초로 줄이고, 어느 소스를 몇 번 불렀는지 센다.
function runRatings(argv, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'matpin-ratings-'));
  try {
    const at = '2026-12-01T00:00:00.000Z';
    const places = Array.from({ length: 14 }, (_, i) => ({
      id: i + 1, name: `시험식당${i + 1}`, placeId: String(101 + i), kakaoId: String(201 + i),
    }));
    const store = Object.fromEntries(places.map((p) => [p.placeId, {
      name: p.name, naver: { score: 4.4, at }, kakao: { score: 4.1, id: p.kakaoId, at },
    }]));
    fs.mkdirSync(path.join(dir, 'public/data'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'raw'));
    fs.writeFileSync(path.join(dir, 'public/data/places.json'), JSON.stringify(places));
    fs.writeFileSync(path.join(dir, 'raw/ratings.json'), JSON.stringify(store));
    const stub = path.join(dir, 'stub.mjs');
    fs.writeFileSync(stub, `
      const calls = { naver: 0, kakao: 0 };
      const realTimeout = globalThis.setTimeout;
      globalThis.setTimeout = (fn, _ms, ...rest) => realTimeout(fn, 0, ...rest);
      let clock = Number(process.env.STUB_CLOCK ?? 0); // 한 번 부를 때마다 1분 가는 시계
      if (clock) Date.now = () => clock;
      globalThis.fetch = async (url) => {
        const source = String(url).includes('kakao.com') ? 'kakao' : 'naver';
        const id = Number(String(url).match(/\\d+/g).at(-1));
        calls[source]++;
        if (clock) clock += 60000;
        if (process.env.STUB_DOWN === source && !(process.env.STUB_FLAKY && id % 5 === 0)) {
          throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT', message: 'Connect Timeout Error' } });
        }
        return new Response('', { status: 404 }); // 사라짐. 정상 응답으로 친다
      };
      process.on('exit', () => console.log('CALLS ' + JSON.stringify(calls)));
    `);
    const output = path.join(dir, 'github-output.txt');
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href,
      fileURLToPath(new URL('./ratings.mjs', import.meta.url)), ...argv],
    { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: output, ...env }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return {
      calls: JSON.parse(r.stdout.match(/^CALLS (.*)$/m)[1]),
      store: JSON.parse(fs.readFileSync(path.join(dir, 'raw/ratings.json'), 'utf8')),
      stopped: fs.existsSync(output) ? (fs.readFileSync(output, 'utf8').match(/^stopped=(.*)$/m)?.[1] ?? '') : '',
    };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

it('한 소스가 연달아 10곳 실패하면 그 소스만 멈추고 다른 소스는 끝까지 받는다', () => {
  // 2027-01-02: GitHub 서버가 카카오에 연결되지 않아 한 곳에 50초씩 들었고, 작업 제한(180분)에 걸려
  // 먼저 받아 둔 즐겨찾기까지 통째로 사라졌다.
  const kakao = runRatings(['--force'], { STUB_DOWN: 'kakao' });
  assert.deepEqual(kakao.calls, { naver: 14, kakao: 40 }); // 10곳 × 네 번씩
  assert.match(kakao.stopped, /카카오/);
  assert.match(kakao.stopped, /UND_ERR_CONNECT_TIMEOUT/, '연결 실패의 진짜 이유(cause)가 안 남는다');
  for (const id of ['101', '114']) assert.equal(kakao.store[id].kakao.score, 4.1, `${id}: 못 받은 곳은 직전 값 그대로`);
  assert.equal(kakao.store['114'].naver.gone, true);
  const naver = runRatings(['--force'], { STUB_DOWN: 'naver' });
  assert.deepEqual(naver.calls, { naver: 40, kakao: 14 });
  assert.match(naver.stopped, /네이버/);
});

it('모을 소스가 하나도 안 남으면 남은 곳을 헛돌지 않고 끝낸다', () => {
  const r = runRatings(['--force', '--source=kakao'], { STUB_DOWN: 'kakao' });
  assert.deepEqual(r.calls, { naver: 0, kakao: 40 });
  assert.match(r.stopped, /14곳 중 10곳/);
});

it('실패가 이어지지 않으면 멈추지 않는다', () => {
  const r = runRatings(['--force'], { STUB_DOWN: 'kakao', STUB_FLAKY: '1' }); // 205, 210 은 성공
  assert.deepEqual(r.calls, { naver: 14, kakao: 12 * 4 + 2 });
  assert.equal(r.stopped, '');
});

it('시간 한도가 되면 모은 데까지 저장하고 정상으로 끝낸다', () => {
  const start = 1_800_000_000; // 초
  const r = runRatings(['--force', '--source=naver', `--deadline=${start + 5 * 60}`], { STUB_CLOCK: String(start * 1000) });
  assert.equal(r.calls.naver, 5);
  assert.equal(r.store['105'].naver.gone, true);
  assert.equal(r.store['106'].naver.score, 4.4);
  assert.match(r.stopped, /14곳 중 5곳/);
});

it('실패 이슈는 평점을 다 모으지 못한 이유를 적는다', () => {
  const ok = { outcome: 'success', outputs: {} };
  const ratings = { outcome: 'success', outputs: { stopped: '카카오가 연속 10곳 실패해 멈춤(fetch failed)' } };
  const body = failureReport({ fetch: ok, ratings, commit: ok }, { runId: 3, url: 'u' });
  assert.match(body, /카카오가 연속 10곳 실패해 멈춤/);
  assert.ok(!body.includes('목록에 없는 단계'), body);
  // 커밋까지 못 갔으면 다른 실패가 또 있다는 뜻이라 그 줄은 남긴다.
  assert.match(failureReport({ ratings }, { runId: 4, url: 'u' }), /목록에 없는 단계/);
});

it('sync-myplace.yml: 새 가게 평점을 먼저 모으고, 작업 제한 전에 멈춘다', () => {
  const ratings = workflowSteps('sync-myplace.yml').find((s) => s.id === 'ratings');
  const runs = ratings.block.split('\n').filter((l) => /^\s+node scripts\/ratings\.mjs /.test(l));
  assert.equal(runs.length, 2);
  assert.match(runs[0], /--missing=entry,naver,kakao/, '시간이 모자란 날에는 새 가게 평점이 빈 채로 남는다');
  assert.match(runs[1], /--shard=/);
  for (const line of runs) assert.match(line, /--deadline=\$DEADLINE/);
  const text = fs.readFileSync(new URL('../.github/workflows/sync-myplace.yml', import.meta.url), 'utf8');
  const limit = Number(text.match(/^ {4}timeout-minutes: (\d+)/m)[1]);
  const budget = Number(ratings.block.match(/DEADLINE=\$\(\( \$\(date \+%s\) \+ (\d+) \* 60 \)\)/)?.[1]);
  // 앞 단계(매칭이 막히면 20분)와 마지막 한 곳의 재시도(최대 10분), 시험과 커밋이 남은 시간에 들어가야 한다.
  assert.ok(budget <= limit - 40, `평점 수집 ${budget}분에 앞뒤 단계를 더하면 작업 제한 ${limit}분을 넘길 수 있다`);
});

it('sync-myplace.yml, enrich.yml: 평점을 다 못 모은 날은 모은 데까지 올린 뒤 실행을 실패로 끝낸다', () => {
  for (const file of ['sync-myplace.yml', 'enrich.yml']) {
    const steps = workflowSteps(file);
    const ratings = steps.find((s) => s.id === 'ratings');
    assert.match(ratings?.block ?? '', /node scripts\/ratings\.mjs /, `${file}: 평점 단계에 id 가 없어 stopped 를 읽지 못한다`);
    const gate = steps.findIndex((s) => /steps\.ratings\.outputs\.stopped/.test(s.if) && /exit 1/.test(s.block));
    assert.ok(gate >= 0, `${file}: 다 못 모은 날도 성공으로 끝나 아무도 모른다`);
    assert.ok(gate > steps.findIndex((s) => s.name === '배포 깨우기'), `${file}: 올리기 전에 실패로 돌리면 모은 것이 사라진다`);
  }
});

// ---------- 평점 복원(항목별 수집 시각) ----------
it('복원은 항목·소스마다 실제 수집 시각을 쓴다(얕은 복제의 마지막 커밋 날짜를 모든 항목에 찍지 않는다)', () => {
  const published = {
    1: { naver: { score: 4 }, kakao: { score: 3, count: 1 }, hours: ['월 10:00 ~ 20:00'] },
    2: { naver: { score: 5 } },
  };
  const state = { 1: { n: '2026-10-20T02:13Z', k: '2026-12-02T16:20Z', kid: '15' } };
  const { store } = restore({ published, details: { 1: { ai: '요약' } }, state, cache: {} });
  assert.equal(store[1].naver.at, '2026-10-20T02:13Z');
  assert.equal(store[1].kakao.at, '2026-12-02T16:20Z');
  assert.equal(store[1].kakao.id, '15');
  assert.equal(store[1].kakao.ai, '요약');
  assert.deepEqual(store[1].hours, ['월 10:00 ~ 20:00']);
  // 모르면 찍지 않는다 → 다음 수집이 다시 받는다(안전한 쪽).
  assert.equal(store[2].naver.at, undefined);
});

it('복원: raw 캐시는 공개본보다 새 칸에만 쓴다(동기화가 새로 받은 값을 옛 캐시가 되돌리지 않게)', () => {
  // 12-12: 보강 캐시 00:04 저장 → 01:09 동기화가 네이버를 새로 받아 공개. 다음 보강이 캐시로 되돌릴 뻔했다.
  const published = { 1: { naver: { score: 4.5, visitors: 900 } }, 2: { naver: { score: 3 } } };
  const state = { 1: { n: '2026-12-12T01:09Z' }, 2: { n: '2026-11-01T00:00Z' } };
  const cache = {
    1: { naver: { score: 4.2, visitors: 800, at: '2026-12-12T00:04:00.000Z' } },
    2: { naver: { score: 3.3, at: '2026-12-05T00:00:00.000Z' } }, // 공개보다 새 수집분(커밋 전에 끊긴 실행)
    3: { naver: { error: 'HTTP 500', errorAt: '2026-12-05T00:00:00.000Z' } }, // 공개본에 없는 진행분은 그대로
  };
  const { store, fromCache } = restore({ published, details: {}, state, cache });
  assert.equal(store[1].naver.score, 4.5, '옛 캐시가 새 공개값을 덮었다');
  assert.equal(store[2].naver.score, 3.3);
  assert.equal(store[3].naver.error, 'HTTP 500');
  assert.equal(fromCache, 1);
  // 공개본 칸의 날짜를 모르면 공개본을 믿는다(캐시가 옛 값일 수 있다).
  const unknown = restore({ published, details: {}, state: {}, cache }).store;
  assert.equal(unknown[1].naver.score, 4.5);
});

it('복원: 카카오에서 사라짐 관측은 공개본에 칸이 없어도 상태 파일에서 되살린다(두 번 확인을 셀 수 있게)', () => {
  const { store } = restore({ published: { 1: { naver: { score: 4 } } }, details: {}, cache: {},
    state: { 1: { n: '2026-12-01T00:00Z', k: '2026-12-01T00:00Z', kid: '15', kg: 1 } } });
  assert.deepEqual(store[1].kakao, { gone: true, goneCount: 1, at: '2026-12-01T00:00Z', id: '15' });
});

it('상태 파일은 수집 원본에서 소스별 마지막 성공 시각·카카오 ID·사라짐 횟수만 뽑는다', () => {
  const places = [{ placeId: '1', kakaoId: '15' }, { placeId: '2', kakaoId: '20' }, { placeId: '3' }, { placeId: '4', kakaoId: '40' }];
  const raw = {
    1: { naver: { score: 4, at: '2026-12-12T01:09:33.120Z', lastError: 'x' }, kakao: { score: 3, at: '2026-12-02T16:20:00.000Z', id: '15' } },
    2: { naver: { error: 'HTTP 500', errorAt: '2026-12-12T01:00:00.000Z' }, kakao: { gone: true, goneCount: 2, at: '2026-12-12T01:00:00.000Z', id: '20' } },
    3: { kakao: { score: 1, at: '2026-12-01T00:00:00.000Z', id: '9' } }, // 카카오 ID 가 지워진 곳
    4: { kakao: { score: 1, at: '2026-12-01T00:00:00.000Z', id: '41' } }, // 다른 ID 로 받은 값
    9: { naver: { score: 1, at: '2026-12-01T00:00:00.000Z' } }, // 목록에 없는 곳
  };
  assert.deepEqual(stateFromRaw(raw, places), {
    1: { n: '2026-12-12T01:09Z', k: '2026-12-02T16:20Z', kid: '15' },
    2: { k: '2026-12-12T01:00Z', kid: '20', kg: 2 },
  });
  const text = serializeState({ 2: { n: 'b' }, 10: { n: 'c' }, 1: { n: 'a' } });
  assert.deepEqual(JSON.parse(text), { 1: { n: 'a' }, 2: { n: 'b' }, 10: { n: 'c' } });
  assert.equal(text.split('\n').length, 6, '한 줄에 한 곳(diff 가 읽히게)');
  assert.equal(STATE_FILE, 'data/ratings-state.json');
});

it('처음 상태 파일은 공개본 이력에서 칸이 마지막으로 바뀐 커밋 날짜로 만든다(더 오래된 쪽 = 안전한 쪽)', () => {
  const v = (date, ratings) => ({ date, ratings });
  const state = stateFromHistory([
    v('2026-10-14T11:18:23Z', { 1: { naver: { score: 4 }, kakao: { score: 3 } }, 2: { naver: { score: 5 } } }),
    v('2026-10-20T02:13:49Z', { 1: { naver: { score: 4.1 }, kakao: { score: 3 } }, 2: { naver: { score: 5 } } }),
    v('2026-12-02T16:47:15Z', { 1: { naver: { score: 4.1 }, kakao: { score: 3.2 } }, 2: { naver: { score: 5 } } }),
  ], [{ placeId: '1', kakaoId: '15' }, { placeId: '2' }]);
  assert.deepEqual(state, {
    1: { n: '2026-10-20T02:13Z', k: '2026-12-02T16:47Z', kid: '15' },
    2: { n: '2026-10-14T11:18Z' },
  });
});

it('restore-ratings.mjs 는 git 이력이 아니라 상태 파일을 읽고, build-ratings 가 상태 파일을 쓴다', () => {
  const src = fs.readFileSync(new URL('./restore-ratings.mjs', import.meta.url), 'utf8');
  assert.ok(!/child_process|execFileSync/.test(src), 'restore-ratings 가 아직 git 이력 날짜를 쓴다');
  const dir = tempWith({
    'public/data/places.json': [{ id: 1, name: '가', category: '한식', placeId: '1', lat: 37.5, lng: 127, address: '서울특별시 중구 명동 1', kakaoId: '15' }],
    'public/data/ratings.json': { 1: { naver: { score: 4, visitors: 1 }, kakao: { score: 3, count: 1 } } },
    'data/ratings-state.json': { 1: { n: '2026-10-20T02:13Z', k: '2026-12-02T16:20Z', kid: '15' } },
  });
  try {
    let r = runIn(dir, './restore-ratings.mjs');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readIn(dir, 'raw/ratings.json')[1].naver.at, '2026-10-20T02:13Z');
    r = runIn(dir, './build-ratings.mjs');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(readIn(dir, 'data/ratings-state.json'), { 1: { n: '2026-10-20T02:13Z', k: '2026-12-02T16:20Z', kid: '15' } });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('동기화·보강 워크플로는 상태 파일을 데이터와 같이 커밋한다', () => {
  for (const file of ['sync-myplace.yml', 'enrich.yml']) {
    const commit = workflowSteps(file).find((s) => s.id === 'commit');
    assert.match(commit.block, /git add [^\n]*data\/ratings-state\.json/, `${file}: 상태 파일을 커밋하지 않는다`);
  }
});

// ---------- 카카오에서 사라진 가게 ----------
it('카카오 사라짐을 두 번(띄워서) 확인한 ID 만 지울 대상이다', () => {
  const place = { placeId: '1', kakaoId: '15' };
  assert.equal(kakaoVanished({ kg: 2, kid: '15' }, place), true);
  assert.equal(kakaoVanished({ kg: 1, kid: '15' }, place), false, '한 번의 404 로 지우지 않는다');
  assert.equal(kakaoVanished({ kg: 3, kid: '99' }, place), false, '다른 ID 의 사라짐이다');
  assert.equal(kakaoVanished({ kg: 2, kid: '15' }, { placeId: '1' }), false);
  assert.equal(kakaoVanished(undefined, place), false);
});

const KAKAO_PLACE = { id: 1, name: '카페히토', category: '카페', folder: '카페', mcidName: '카페', placeId: '1', lat: 37.5, lng: 127,
  address: '서울특별시 중구 명동 1', sido: '서울특별시', sigungu: '중구', dong: '명동', naverUrl: 'https://map.naver.com/v5/entry/place/1',
  kakaoId: '1581592389', matchConfidence: 'high' };
const kakaoStub = (docs) => `globalThis.fetch = async () => new Response(JSON.stringify({ documents: ${JSON.stringify(docs)} }), { status: 200 });`;
const matchThenPlaces = (dir, docs) => {
  let r = runIn(dir, './match.mjs', ['--source=kakao', '--delay=0'], { stub: kakaoStub(docs), env: { KAKAO_REST_KEY: 'test' } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  r = runIn(dir, './build-places.mjs', ['--from-existing', '--no-report']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return readIn(dir, 'public/data/places.json')[0];
};

it('match.mjs: 카카오에서 두 번 사라진 ID 는 지우고 다시 찾는다(못 찾으면 places.json 에서도 빠진다)', () => {
  const dir = tempWith({
    'public/data/places.json': [KAKAO_PLACE],
    'data/ratings-state.json': { 1: { k: '2026-12-08T00:00Z', kid: '1581592389', kg: 2 } },
  });
  try {
    // 같은 ID 가 검색에 나와도 다시 붙이지 않는다(가게 상세가 두 번 404 였다).
    const p = matchThenPlaces(dir, [{ id: '1581592389', place_name: '카페히토', x: '127', y: '37.5', category_name: '음식점 > 카페' }]);
    assert.equal(p.kakaoId, undefined, '사라진 카카오 ID 가 places.json 에 남았다');
    assert.equal(p.matchConfidence, undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('match.mjs: 사라진 ID 대신 새 카카오 가게를 찾으면 그 ID 로 바꾼다', () => {
  const dir = tempWith({
    'public/data/places.json': [KAKAO_PLACE],
    'data/ratings-state.json': { 1: { k: '2026-12-08T00:00Z', kid: '1581592389', kg: 2 } },
  });
  try {
    const p = matchThenPlaces(dir, [{ id: '2222', place_name: '카페히토', x: '127', y: '37.5', category_name: '음식점 > 카페' }]);
    assert.equal(p.kakaoId, '2222');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('match.mjs: 보강 캐시에 예전에 지운 다른 ID 표시가 남아 있어도 지금 사라진 ID 를 지운다', () => {
  const dir = tempWith({
    'public/data/places.json': [KAKAO_PLACE],
    'data/ratings-state.json': { 1: { k: '2026-12-08T00:00Z', kid: '1581592389', kg: 2 } },
    // 몇 달 전에 지운 옛 ID 777 의 표시와, 그 뒤 붙은 지금 ID 가 같이 남은 보강 캐시.
    'raw/match.json': { 1: { name: '카페히토', kakaoCleared: '777', kakaoId: '1581592389', confidence: 'high' } },
  });
  try {
    const p = matchThenPlaces(dir, [{ id: '1581592389', place_name: '카페히토', x: '127', y: '37.5', category_name: '음식점 > 카페' }]);
    assert.equal(p.kakaoId, undefined, '사라진 카카오 ID 가 다시 붙었다');
    assert.equal(readIn(dir, 'raw/match.json')[1].kakaoCleared, '1581592389');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('match.mjs: 사라짐 확인이 한 번뿐이면 그대로 둔다', () => {
  const dir = tempWith({
    'public/data/places.json': [KAKAO_PLACE],
    'data/ratings-state.json': { 1: { k: '2026-12-08T00:00Z', kid: '1581592389', kg: 1 } },
  });
  try {
    const p = matchThenPlaces(dir, []);
    assert.equal(p.kakaoId, '1581592389');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- 외부 ID 하나 = 가게 하나 ----------
it('한 외부 ID 를 여럿이 나눠 가지면 이름이 그 외부 이름과 정확히 같은 곳만 남긴다', () => {
  const members = [{ key: 'a', name: '아루히' }, { key: 'b', name: '아루히 니와' }, { key: 'c', name: '아루히 모모' }];
  assert.deepEqual([...sharedIdLosers(members, '아루히 니와')], ['a', 'c']);
  // 외부 이름을 모르거나, 정확히 같은 곳이 없으면(접두·근접 규칙으로만 붙음) 모두 뗀다.
  assert.deepEqual([...sharedIdLosers(members, null)], ['a', 'b', 'c']);
  assert.deepEqual([...sharedIdLosers([{ key: 'a', name: '그러므로' }, { key: 'b', name: '그러므로part2' }], '그러므로 노형점')], ['a', 'b']);
  // 같은 가게를 두 번 저장했으면(이름이 같음) 먼저 저장한 한 곳만 남긴다.
  assert.deepEqual([...sharedIdLosers([{ key: 'a', name: '삼미미' }, { key: 'b', name: '삼미미 ' }], '삼미미')], ['b']);
});

const SHARED_BASE = { category: '일식', folder: '일식', mcidName: '일식', lat: 37.5, lng: 127,
  address: '서울특별시 영등포구 여의도동 35-5', sido: '서울특별시', sigungu: '영등포구', dong: '여의도동' };
const sharedPlace = (id, name, extra) => ({ ...SHARED_BASE, id, name, placeId: String(10 + id), naverUrl: `https://map.naver.com/v5/entry/place/${10 + id}`, ...extra });
const dupIds = (places, field) => {
  const ids = places.map((p) => p[field]).filter(Boolean);
  return ids.length - new Set(ids).size;
};

it('build-places: 외부 ID 를 나눠 가진 곳은 정확히 같은 이름만 남기고, 중복 0 관문을 통과한다', () => {
  const dir = tempWith({
    'public/data/places.json': [
      sharedPlace(1, '아루히', { kakaoId: 'K1', matchConfidence: 'medium', googlePlaceId: 'G1' }),
      sharedPlace(2, '아루히 니와', { kakaoId: 'K1', matchConfidence: 'high', googlePlaceId: 'G1' }),
      sharedPlace(3, '아루히 모모', { googlePlaceId: 'G1' }),
      sharedPlace(4, '그러므로', { kakaoId: 'K2', matchConfidence: 'medium' }),
      sharedPlace(5, '그러므로part2', { kakaoId: 'K2', matchConfidence: 'medium' }),
      sharedPlace(6, '홀로', { kakaoId: 'K3', matchConfidence: 'high', googlePlaceId: 'G3' }),
    ],
    // 이번 매칭이 K1 의 카카오 이름을 남겼다. K2 · G1 은 이름을 모른다.
    'raw/match.json': { 12: { name: '아루히 니와', kakaoId: 'K1', kakaoName: '아루히 니와', confidence: 'high' } },
  });
  try {
    const r = runIn(dir, './build-places.mjs', ['--from-existing', '--no-report']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const out = Object.fromEntries(readIn(dir, 'public/data/places.json').map((p) => [p.name, p]));
    assert.equal(out['아루히 니와'].kakaoId, 'K1');
    assert.equal(out['아루히 니와'].matchConfidence, 'high');
    assert.equal(out['아루히'].kakaoId, undefined, '다른 가게의 카카오 ID 가 남았다');
    assert.equal(out['아루히'].matchConfidence, undefined);
    for (const n of ['아루히', '아루히 니와', '아루히 모모']) assert.equal(out[n].googlePlaceId, undefined, `${n}: 이름을 모르는 공유 구글 ID 가 남았다`);
    for (const n of ['그러므로', '그러므로part2']) assert.equal(out[n].kakaoId, undefined);
    assert.equal(out['홀로'].kakaoId, 'K3');
    assert.equal(out['홀로'].googlePlaceId, 'G3');
    assert.match(r.stdout, /PASS {2}카카오 ID 중복 0/);
    assert.match(r.stdout, /PASS {2}구글 ID 중복 0/);
    assert.match(r.stdout, /여러 가게가 나눠 가진 외부 ID 3건/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('build-places: 지금 places.json 으로 다시 만들어도 외부 ID 중복이 0 이다', () => {
  // 2026-12-12 공개본에는 카카오 3쌍 · 구글 6묶음이 있었다. 다음 동기화의 places.json 이 이렇게 나온다.
  const real = JSON.parse(fs.readFileSync(new URL('../public/data/places.json', import.meta.url), 'utf8'));
  const dir = tempWith({ 'public/data/places.json': real });
  try {
    const r = runIn(dir, './build-places.mjs', ['--from-existing', '--no-report']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const out = readIn(dir, 'public/data/places.json');
    assert.equal(out.length, real.length);
    assert.equal(dupIds(out, 'kakaoId'), 0);
    assert.equal(dupIds(out, 'googlePlaceId'), 0);
    // 중복이 아니던 곳의 외부 ID 는 그대로다.
    const before = new Map(real.map((p) => [p.placeId, p]));
    const count = (places, field) => new Map(places.filter((p) => p[field]).reduce((m, p) => m.set(p[field], (m.get(p[field]) ?? 0) + 1), new Map()));
    for (const field of ['kakaoId', 'googlePlaceId']) {
      const n = count(real, field);
      for (const p of out) {
        const was = before.get(p.placeId)[field];
        if (was && n.get(was) === 1) assert.equal(p[field], was, `${p.name} 의 ${field} 가 바뀌었다`);
      }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('match.mjs: 같은 high 면 이름이 정확히 같은 후보가 더 가까운 접두 후보보다 앞선다', () => {
  const place = { ...SHARED_BASE, id: 1, name: '아루히', placeId: '11', naverUrl: 'https://map.naver.com/v5/entry/place/11' };
  const dir = tempWith({ 'public/data/places.json': [place] });
  try {
    const p = matchThenPlaces(dir, [
      { id: 'K1', place_name: '아루히 니와', x: '127', y: '37.5', category_name: '음식점 > 일식' }, // 0m · 접두
      { id: 'K9', place_name: '아루히', x: '127', y: '37.5003', category_name: '음식점 > 일식' }, // 약 33m · 정확히 같음
    ]);
    assert.equal(p.kakaoId, 'K9');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('match.mjs: 구글 ID 를 붙일 때 구글 쪽 이름을 남긴다(나눠 가진 ID 를 가를 때 쓴다)', () => {
  const place = { ...SHARED_BASE, id: 1, name: '아루히', placeId: '11', naverUrl: 'https://map.naver.com/v5/entry/place/11' };
  const dir = tempWith({ 'public/data/places.json': [place] });
  try {
    const stub = `globalThis.fetch = async (url) => String(url).includes('googleapis')
      ? new Response(JSON.stringify({ places: [{ id: 'G9', displayName: { text: '아루히' }, location: { latitude: 37.5, longitude: 127 } }] }), { status: 200 })
      : new Response(JSON.stringify({ documents: [] }), { status: 200 });`;
    const r = runIn(dir, './match.mjs', ['--delay=0'], { stub, env: { KAKAO_REST_KEY: 'test', GOOGLE_PLACES_KEY: 'test' } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const m = readIn(dir, 'raw/match.json')[11];
    assert.equal(m.googlePlaceId, 'G9');
    assert.equal(m.googleName, '아루히');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('구글 키가 없을 때 안내에 Mac 에서 넣는 법도 있다', () => {
  for (const f of ['google-fill.mjs', 'google-verify-match.mjs']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(src, /Mac, bash: {3}export GOOGLE_PLACES_KEY=/, f);
    assert.match(src, /PowerShell: {2}\$env:GOOGLE_PLACES_KEY/, f);
  }
});

await Promise.all(pending);
console.log(`${passed}개 통과${process.exitCode ? ' · 실패 있음' : ''}`);
