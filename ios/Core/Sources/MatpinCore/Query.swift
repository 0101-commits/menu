import Foundation

// 원본: src/lib/categories.ts, search.ts, place-query.ts, geo.ts

public struct CategoryGroup: Identifiable, Hashable, Sendable {
    public let key: String
    public let label: String
    public let color: UInt32
    public let tint: UInt32
    let members: [String]
    public var id: String { key }

    public static let all: [CategoryGroup] = [
        .init(key: "korean", label: "한식", color: 0x96480F, tint: 0xFBE9DC, members: ["한식", "국물"]),
        .init(key: "noodle", label: "면 요리", color: 0x755700, tint: 0xFAF0CC, members: ["면"]),
        .init(key: "meat", label: "고기", color: 0xA3302A, tint: 0xFBE3E0, members: ["구이"]),
        .init(key: "western", label: "양식", color: 0x1E6A4B, tint: 0xDFF1E8, members: ["양식"]),
        .init(key: "cafe", label: "카페", color: 0x6B4530, tint: 0xF0E6DF, members: ["카페", "디저트"]),
        .init(key: "japanese", label: "일식", color: 0x17616B, tint: 0xDCF0F1, members: ["일식"]),
        .init(key: "chinese", label: "중식과 아시아", color: 0x56610F, tint: 0xEDF1D3, members: ["중식", "아시아"]),
        .init(key: "bar", label: "술집", color: 0x5442A6, tint: 0xEAE6FA, members: ["술집"]),
        .init(key: "seafood", label: "해산물", color: 0x1A5F92, tint: 0xDEEDF9, members: ["해산물"]),
        .init(key: "snack", label: "분식", color: 0xA02C60, tint: 0xFCE4ED, members: ["분식"]),
        other,
    ]
    public static let other = CategoryGroup(key: "other", label: "기타", color: 0x56606C, tint: 0xE9ECEF, members: ["기타"])

    static func byKey(_ k: String) -> CategoryGroup { all.first { $0.key == k } ?? other }

    public static func of(category: String, mcidName: String) -> CategoryGroup {
        // 일식은 네이버 업종을 보고 나눈다.
        if category == "일식" {
            if mcidName.contains(#/라면|우동|소바/#) { return byKey("noodle") }
            if mcidName.contains(#/이자카야/#) { return byKey("bar") }
            if mcidName.contains(#/초밥|생선회|참치/#) { return byKey("seafood") }
        }
        return all.first { $0.members.contains(category) } ?? other
    }

    public static func of(_ p: Place) -> CategoryGroup { of(category: p.category, mcidName: p.mcidName) }

    /// 대분류 이름이나 묶음 key 를 묶음 key 로. 모르는 값은 버린다.
    static func keys(_ values: [String]) -> Set<String> {
        Set(values.compactMap { v in all.first { $0.key == v }?.key ?? all.first { $0.members.contains(v) }?.key })
    }
}

/// 검색 색인 한 줄
public struct IndexEntry: Sendable {
    public let place: Place
    let name: String
    let nameCho: String
    let kind: String
    let haystack: String
}

public enum Search {
    static let cho: [Character] = Array("ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ")
    static let categories = ["한식", "분식", "국물", "면", "중식", "아시아", "구이", "술집", "해산물", "일식", "양식", "카페", "디저트", "기타"]
    static let alias: [String: String] = [
        "고기": "구이", "삼겹살": "구이", "갈비": "구이", "곱창": "구이",
        "술": "술집", "이자카야": "술집", "포차": "술집", "와인": "술집",
        "커피": "카페", "베이커리": "디저트", "빵": "디저트", "케이크": "디저트",
        "파스타": "양식", "피자": "양식", "스테이크": "양식",
        "초밥": "일식", "스시": "일식", "라멘": "면", "라면": "면", "국수": "면",
        "회": "해산물", "조개": "해산물", "해물": "해산물",
        "마라탕": "중식", "짜장면": "중식", "짬뽕": "중식",
        "쌀국수": "아시아", "베트남": "아시아", "태국": "아시아",
        "떡볶이": "분식", "김밥": "분식",
        "국밥": "국물", "찌개": "국물", "탕": "국물",
    ]

    /// "김밥" → "ㄱㅂ"
    public static func choseong(_ s: String) -> String {
        String(s.map { ch -> Character in
            guard ch.unicodeScalars.count == 1, let c = ch.unicodeScalars.first?.value, (0xAC00...0xD7A3).contains(c) else { return ch }
            return cho[Int(c - 0xAC00) / 588]
        })
    }

    static func isChoseongQuery(_ q: String) -> Bool {
        q.filter { !$0.isWhitespace }.count >= 2 && q.allSatisfy { $0.isWhitespace || cho.contains($0) }
    }

    /// "강남역 일식" → 대분류와 남은 검색어
    public static func parse(_ q: String) -> (categories: [String], text: String) {
        var cats: [String] = [], rest: [String] = []
        for t in q.split(whereSeparator: \.isWhitespace).map(String.init) {
            guard let c = categories.contains(t) ? t : alias[t] else { rest.append(t); continue }
            if !cats.contains(c) { cats.append(c) }
        }
        return (cats, rest.joined(separator: " "))
    }

    public static func index(_ places: [Place]) -> [IndexEntry] {
        places.map { p in
            let name = p.name.lowercased()
            return IndexEntry(place: p, name: name, nameCho: choseong(p.name), kind: p.mcidName.lowercased(),
                              haystack: "\(name) \(p.mcidName.lowercased()) \(p.address.lowercased()) \(p.dong ?? "")")
        }
    }

    /// 이름 앞 일치, 이름 포함, 세분류, 주소 순. 같은 점수는 원래 순서.
    public static func places(_ index: [IndexEntry], _ text: String) -> [Place] {
        let q = text.trimmingCharacters(in: .whitespaces)
        if q.isEmpty { return index.map(\.place) }
        let isCho = isChoseongQuery(q)
        let needle = isCho ? q.filter { !$0.isWhitespace } : q.lowercased()
        func score(_ e: IndexEntry) -> Int {
            let name = isCho ? e.nameCho : e.name
            if name.hasPrefix(needle) { return 4 }
            if name.contains(needle) { return 3 }
            if isCho { return 0 }
            if e.kind.contains(needle) { return 2 }
            return e.haystack.contains(needle) ? 1 : 0
        }
        var hits: [(place: Place, score: Int, at: Int)] = []
        for (i, e) in index.enumerated() {
            let s = score(e)
            if s > 0 { hits.append((e.place, s, i)) }
        }
        return hits.sorted { $0.score != $1.score ? $0.score > $1.score : $0.at < $1.at }.map(\.place)
    }
}

public struct Coordinate: Equatable, Sendable {
    public let lat: Double
    public let lng: Double
    public init(lat: Double, lng: Double) { self.lat = lat; self.lng = lng }
}

public enum Geo {
    /// km
    public static func haversine(_ a: Coordinate, _ b: Coordinate) -> Double {
        let rad = Double.pi / 180
        let dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
        let h = pow(sin(dLat / 2), 2) + cos(a.lat * rad) * cos(b.lat * rad) * pow(sin(dLng / 2), 2)
        return 6371 * 2 * atan2(h.squareRoot(), (1 - h).squareRoot())
    }
    public static func format(_ km: Double) -> String {
        km < 1 ? "\(Int((km * 1000).rounded()))m" : String(format: "%.1fkm", km)
    }
}

public enum SortKey: String, CaseIterable, Sendable {
    case rating, distance, reviews
    public var label: String {
        switch self {
        case .rating: "평점순"
        case .distance: "거리순"
        case .reviews: "리뷰 많은순"
        }
    }
}

public struct PlaceFilters: Equatable, Sendable {
    public var text = ""
    /// 묶음 key
    public var groups: Set<String> = []
    public var openOnly = false
    public init(text: String = "", groups: Set<String> = [], openOnly: Bool = false) {
        self.text = text
        self.groups = groups
        self.openOnly = openOnly
    }
}

/// 받아 온 자료 한 벌과 미리 계산한 것
public struct Catalog: Sendable {
    public let places: [Place]
    public let ratings: RatingsMap
    public let means: SourceMeans
    let index: [IndexEntry]
    let summaries: [String: RatingSummary]
    let hasHours: Bool

    public init(places: [Place], ratings: RatingsMap) {
        self.places = places
        self.ratings = ratings
        let means = Rating.means(ratings)
        self.means = means
        index = Search.index(places)
        summaries = ratings.mapValues { Rating.summarize($0, means) }
        hasHours = ratings.values.contains { !($0.hours ?? []).isEmpty }
    }

    public func summary(_ p: Place) -> RatingSummary { summaries[p.placeId] ?? Rating.summarize(nil) }

    /// 폐업한 곳은 영업 상태를 말하지 않는다.
    public func status(_ p: Place, now: Date = Date()) -> OpenStatus {
        let r = ratings[p.placeId]
        return Hours.status(p.isClosed ? nil : r?.hours, hoursDay: r?.hoursDay, now: now)
    }

    public func filter(_ f: PlaceFilters, now: Date = Date()) -> [Place] {
        let parsed = Search.parse(f.text)
        var list = places
        var groups = f.groups
        let typed = CategoryGroup.keys(parsed.categories)
        // 검색어에 적은 음식 종류도 같은 거르기다. 칩과 겹치면 합친다(웹과 같다).
        groups.formUnion(typed)
        if !parsed.text.isEmpty { list = Search.places(index, parsed.text) }
        if !groups.isEmpty { list = list.filter { groups.contains(CategoryGroup.of($0).key) } }
        // 영업시간 자료가 하나도 없으면 거르지 않는다(전부 사라지는 것 방지).
        if f.openOnly, hasHours {
            list = list.filter { p in
                let r = ratings[p.placeId]
                return Hours.isOpenNow(r?.hours, hoursDay: r?.hoursDay, now: now)
            }
        }
        return list
    }

    /// 기준 위치가 없으면 거리순은 평점순이 된다. 폐업은 맨 뒤.
    public func sort(_ list: [Place], by key: SortKey, origin: Coordinate?) -> [Place] {
        let keyed: [(place: Place, key: Double, at: Int)] = list.enumerated().map { i, p in
            let value: Double
            if key == .distance, let origin {
                value = Geo.haversine(origin, Coordinate(lat: p.lat, lng: p.lng))
            } else if key == .reviews {
                value = -Double(summaries[p.placeId]?.totalReviews ?? 0)
            } else {
                value = -(summaries[p.placeId]?.combined ?? -1)
            }
            return (p, value, i)
        }
        let sorted = keyed.sorted { $0.key != $1.key ? $0.key < $1.key : $0.at < $1.at }.map(\.place)
        return sorted.filter { !$0.isClosed } + sorted.filter(\.isClosed)
    }
}

/// 지도에 그릴 점 하나. 가게 하나이거나 가까운 가게 묶음
public struct Cluster: Identifiable, Sendable {
    public let id: String
    public let coordinate: Coordinate
    public let places: [Place]
}

public enum Clustering {
    /// 보이는 영역만 격자로 묶는다. 4천 곳을 한꺼번에 그리지 않기 위해서다.
    public static func clusters(_ places: [Place], center: Coordinate, latSpan: Double, lngSpan: Double, cells: Int = 6) -> [Cluster] {
        // 아주 좁게 보면 묶지 않는다.
        let merge = latSpan > 0.006
        let dLat = max(latSpan / Double(cells * 2), 1e-6), dLng = max(lngSpan / Double(cells), 1e-6)
        var bins: [String: [Place]] = [:]
        for p in places where abs(p.lat - center.lat) <= latSpan / 2 && abs(p.lng - center.lng) <= lngSpan / 2 {
            let key = merge ? "\(Int((p.lat / dLat).rounded(.down))):\(Int((p.lng / dLng).rounded(.down)))" : p.placeId
            bins[key, default: []].append(p)
        }
        var found: [Cluster] = []
        for (key, list) in bins {
            var latSum: Double = 0
            var lngSum: Double = 0
            for p in list {
                latSum += p.lat
                lngSum += p.lng
            }
            let n = Double(list.count)
            let middle = Coordinate(lat: latSum / n, lng: lngSum / n)
            found.append(Cluster(id: list.count == 1 ? list[0].placeId : key, coordinate: middle, places: list))
        }
        found.sort { (a: Cluster, b: Cluster) -> Bool in
            if a.places.count != b.places.count { return a.places.count > b.places.count }
            return a.id < b.id
        }
        guard merge else { return found }
        // 격자 경계 양쪽의 점은 화면에서 겹친다. 누르는 크기(약 44pt)보다 가까우면 큰 쪽에 합친다.
        let nearLat: Double = latSpan * 0.06
        let nearLng: Double = lngSpan * 0.11
        var out: [Cluster] = []
        for c in found {
            let hit: Int? = out.firstIndex { (o: Cluster) -> Bool in
                let dLat: Double = abs(o.coordinate.lat - c.coordinate.lat)
                let dLng: Double = abs(o.coordinate.lng - c.coordinate.lng)
                return dLat < nearLat && dLng < nearLng
            }
            guard let i = hit else {
                out.append(c)
                continue
            }
            let merged: [Place] = out[i].places + c.places
            out[i] = Cluster(id: out[i].id, coordinate: out[i].coordinate, places: merged)
        }
        return out.sorted { (a: Cluster, b: Cluster) -> Bool in a.id < b.id }
    }
}
