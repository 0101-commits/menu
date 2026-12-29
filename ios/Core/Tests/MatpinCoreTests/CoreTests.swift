import XCTest
@testable import MatpinCore

final class CoreTests: XCTestCase {
    /// 2026-01-01(목) 한국 시간
    private func at(_ h: Int, _ m: Int = 0) -> Date {
        ISO8601DateFormatter().date(from: String(format: "2026-01-01T%02d:%02d:00+09:00", h, m))!
    }
    private func ratings(_ json: String) throws -> Ratings { try HTTP.decode(Data(json.utf8)) }
    private func place(_ id: String, _ name: String, category: String = "분식", lat: Double = 37, closed: Bool = false) throws -> Place {
        let json = #"{"id":1,"name":"\#(name)","category":"\#(category)","mcidName":"","placeId":"\#(id)","lat":\#(lat),"lng":127,"address":"경기도","naverUrl":"","closed":\#(closed)}"#
        return try HTTP.decode(Data(json.utf8))
    }

    func testFixturesDecode() async throws {
        let api = MatpinAPI(demo: true)
        let c = try await api.catalog()
        XCTAssertGreaterThan(c.places.count, 30)
        XCTAssertFalse(c.ratings.isEmpty)
        let d = try await api.details()
        XCTAssertFalse(d.isEmpty)
        _ = try await api.meta()
    }

    func testOpenStatus() {
        let hours = Array(repeating: "11:00 ~ 22:00", count: 7)
        XCTAssertEqual(Hours.status(hours, now: at(15)).state, .open)
        XCTAssertEqual(Hours.status(hours, now: at(21, 30)).state, .closingSoon)
        XCTAssertEqual(Hours.status(hours, now: at(23)).state, .closed)
        XCTAssertEqual(Hours.status(hours, now: at(9)).state, .closed)
        XCTAssertEqual(Hours.status(nil, now: at(15)).state, .unknown)
        XCTAssertEqual(Hours.status(["", "11:00 ~ 22:00"], now: at(15)).state, .dayoff)
        XCTAssertEqual(Hours.status(Array(repeating: "18:00~02:00", count: 7), now: at(1, 30)).state, .closingSoon)
        XCTAssertEqual(Hours.status(Array(repeating: "00:00~00:00", count: 7), now: at(15)).state, .closed)
    }

    func testHoursDayShift() {
        // 2026-01-01 은 목요일(4). hours[0] 이 화요일(2)이면 2번 칸을 읽는다.
        let hours = ["", "", "11:00 ~ 22:00", "", "", "", ""]
        XCTAssertEqual(Hours.todayIndex(2, at(15)), 2)
        XCTAssertEqual(Hours.status(hours, hoursDay: 2, now: at(15)).state, .open)
        XCTAssertEqual(Hours.status(hours, hoursDay: 4, now: at(15)).state, .dayoff)
        // 7칸보다 짧으면 판정하지 않는다.
        XCTAssertEqual(Hours.status(["11:00 ~ 22:00"], hoursDay: 2, now: at(15)).state, .unknown)
    }

    func testBreakTime() {
        let h = Array(repeating: "11:00 ~ 22:00 (브레이크 14:00 ~ 15:00, 17:00 ~ 17:30)", count: 7)
        XCTAssertEqual(Hours.status(h, now: at(14, 20)).state, .onBreak)
        XCTAssertEqual(Hours.status(h, now: at(13, 30)).text, "곧 브레이크타임, 14:00부터")
        XCTAssertEqual(Hours.status(h, now: at(15, 30)).state, .open)
        let toEnd = Array(repeating: "11:00 ~ 15:00 (브레이크 14:30 ~ 16:00)", count: 7)
        XCTAssertEqual(Hours.status(toEnd, now: at(14, 45)).text, "영업 종료")
    }

    func testHiddenAndNullScores() throws {
        let hidden = try ratings(#"{"naver":{"score":4.5,"visitors":100,"blogs":1,"scoreHidden":true},"kakao":{"score":null,"count":3,"blogs":0}}"#)
        XCTAssertNil(Rating.raw(hidden, .naver))
        XCTAssertNil(Rating.summarize(hidden).combined)
        let p = try place("1", "가게")
        XCTAssertEqual(Rating.rows(p, hidden).map(\.text), ["비공개", "별점 없음"])
        // 점수가 아예 안 온 곳은 비공개라 하지 않는다.
        let none = try ratings(#"{"naver":{"score":null,"visitors":100,"blogs":1,"scoreHidden":true}}"#)
        XCTAssertEqual(Rating.rows(p, none)[0].text, "별점 없음")
        // 표본 0 인 점수는 없는 것이다.
        let zero = try ratings(#"{"kakao":{"score":2.0,"count":0,"blogs":0}}"#)
        XCTAssertNil(Rating.summarize(zero).combined)
    }

    func testBayesianAverage() throws {
        let r = try ratings(#"{"kakao":{"score":3.0,"count":20,"blogs":0}}"#)
        let s = Rating.summarize(r)
        XCTAssertEqual(try XCTUnwrap(s.combined), (20 * 3.0 + 20 * 3.9) / 40, accuracy: 0.0001)
        XCTAssertEqual(s.label, "카카오")
    }

    func testCategoryGroups() {
        XCTAssertEqual(CategoryGroup.of(category: "일식", mcidName: "일본식라면").key, "noodle")
        XCTAssertEqual(CategoryGroup.of(category: "일식", mcidName: "초밥,롤").key, "seafood")
        XCTAssertEqual(CategoryGroup.of(category: "일식", mcidName: "돈가스").key, "japanese")
        XCTAssertEqual(CategoryGroup.of(category: "국물", mcidName: "").key, "korean")
        XCTAssertEqual(CategoryGroup.of(category: "모름", mcidName: "").key, "other")
    }

    func testSearch() throws {
        let list = [try place("1", "서현 국밥"), try place("2", "김밥천국"), try place("3", "왕김밥")]
        let index = Search.index(list)
        XCTAssertEqual(Search.places(index, "김밥").map(\.placeId), ["2", "3"])
        XCTAssertEqual(Search.places(index, "ㄱㅂ").map(\.placeId), ["2", "1", "3"])
        XCTAssertEqual(Search.parse("서현 일식 초밥").text, "서현")
        XCTAssertEqual(Search.parse("서현 일식 초밥").categories, ["일식"])
    }

    func testFilterAndSort() throws {
        let places = [try place("1", "가", lat: 37.1, closed: true), try place("2", "나", lat: 37.2), try place("3", "다", lat: 37.05)]
        let c = Catalog(places: places, ratings: [:])
        // 영업시간 자료가 하나도 없으면 영업 중 거르기를 하지 않는다.
        XCTAssertEqual(c.filter(PlaceFilters(openOnly: true)).count, 3)
        let origin = Coordinate(lat: 37, lng: 127)
        XCTAssertEqual(c.sort(places, by: .distance, origin: origin).map(\.placeId), ["3", "2", "1"])
        XCTAssertEqual(c.sort(places, by: .distance, origin: nil).map(\.placeId), ["2", "3", "1"])
    }

    func testClusters() throws {
        let places = [try place("1", "가", lat: 37.0001), try place("2", "나", lat: 37.0002), try place("3", "다", lat: 38)]
        let center = Coordinate(lat: 37, lng: 127)
        let wide = Clustering.clusters(places, center: center, latSpan: 0.1, lngSpan: 0.1)
        XCTAssertEqual(wide.map(\.places.count), [2])
        XCTAssertEqual(Clustering.clusters(places, center: center, latSpan: 0.004, lngSpan: 0.004).count, 2)
        // 격자 경계를 사이에 둔 가까운 두 곳은 하나로 합친다.
        let edge = [try place("4", "라", lat: 37.0082), try place("5", "마", lat: 37.0084)]
        XCTAssertEqual(Clustering.clusters(edge, center: center, latSpan: 0.1, lngSpan: 0.1).map(\.places.count), [2])
    }
}
