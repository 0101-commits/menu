import Foundation

// 원본: src/lib/rating.ts, src/lib/rating-rows.ts. 규칙을 바꾸면 양쪽을 같이 고친다.

public enum Source: String, CaseIterable, Sendable {
    case naver, kakao, google
    public var label: String {
        switch self {
        case .naver: "네이버"
        case .kakao: "카카오"
        case .google: "구글"
        }
    }
    /// 소스별 사전 표본
    var prior: Double {
        switch self {
        case .naver: 50
        case .kakao: 20
        case .google: 30
        }
    }
    var defaultMean: Double {
        switch self {
        case .naver: 4.3
        case .kakao: 3.9
        case .google: 4.2
        }
    }
}

public struct SourceMeans: Sendable {
    var values: [Source: Double]
    public init(_ values: [Source: Double] = [:]) { self.values = values }
    public subscript(_ s: Source) -> Double { values[s] ?? s.defaultMean }
}

public struct RatingSummary: Sendable {
    /// 정렬에 쓰는 보정 평균. 점수가 있는 소스가 없으면 nil
    public let combined: Double?
    public let only: Source?
    public let totalReviews: Int
    public let caution: String?
    /// 점수 앞에 붙일 말. 한 곳에서만 나온 점수를 "종합"이라 하지 않는다.
    public var label: String { only?.label ?? "종합 평점" }
}

public struct RatingRow: Identifiable, Sendable {
    public let source: Source
    public let name: String
    public let score: Double?
    /// 점수가 없을 때 그 자리에 적는 말
    public let state: String
    public let note: String
    public var id: String { source.rawValue }
    public var text: String { score.map { Rating.formatScore($0) } ?? state }
}

public enum Rating {
    /// 원 점수와 표본 수. 표본이 0 이거나 네이버가 숨긴 점수는 없는 것으로 본다.
    public static func raw(_ r: Ratings?, _ s: Source) -> (score: Double, n: Int)? {
        let score: Double?, n: Int?
        switch s {
        case .naver:
            if r?.naver?.scoreHidden == true { return nil }
            (score, n) = (r?.naver?.score, r?.naver?.visitors)
        case .kakao: (score, n) = (r?.kakao?.score, r?.kakao?.count)
        case .google: (score, n) = (r?.google?.score, r?.google?.count)
        }
        guard let score, let n, n > 0 else { return nil }
        return (score, n)
    }

    public static func means(_ map: RatingsMap) -> SourceMeans {
        var sum: [Source: Double] = [:], count: [Source: Int] = [:]
        for r in map.values {
            for s in Source.allCases {
                if let v = raw(r, s) {
                    sum[s, default: 0] += v.score
                    count[s, default: 0] += 1
                }
            }
        }
        return SourceMeans(sum.reduce(into: [:]) { $0[$1.key] = $1.value / Double(count[$1.key] ?? 1) })
    }

    public static func summarize(_ r: Ratings?, _ means: SourceMeans = SourceMeans()) -> RatingSummary {
        var adjusted: [Double] = [], scores: [Double] = [], used: [Source] = []
        var total = 0
        var small: Source?
        for s in Source.allCases {
            guard let v = raw(r, s) else { continue }
            adjusted.append((Double(v.n) * v.score + s.prior * means[s]) / (Double(v.n) + s.prior))
            scores.append(v.score)
            used.append(s)
            total += v.n
            if v.n < 20, small == nil { small = s }
        }
        guard !adjusted.isEmpty else { return RatingSummary(combined: nil, only: nil, totalReviews: 0, caution: nil) }
        let spread = scores.count > 1 ? (scores.max() ?? 0) - (scores.min() ?? 0) : nil
        let caution: String? = if let spread, spread >= 0.8 { "지도마다 평점이 갈립니다" } else { small.map { "\($0.label) 리뷰가 적습니다" } }
        return RatingSummary(combined: adjusted.reduce(0, +) / Double(adjusted.count), only: used.count == 1 ? used[0] : nil,
                             totalReviews: total, caution: caution)
    }

    /// 지도별 별점 줄. 구글 값은 자료에 있을 때만 줄을 만든다.
    public static func rows(_ place: Place, _ r: Ratings?) -> [RatingRow] {
        let n = r?.naver, k = r?.kakao
        var rows = [
            RatingRow(source: .naver, name: "네이버", score: raw(r, .naver)?.score,
                      state: n == nil ? "확인 전" : (n?.scoreHidden == true && n?.score != nil ? "비공개" : "별점 없음"),
                      note: n == nil ? "" : "방문자 리뷰 \(formatCount(n?.visitors))개"),
            RatingRow(source: .kakao, name: "카카오맵", score: raw(r, .kakao)?.score,
                      state: k != nil ? "별점 없음" : (place.kakaoId != nil ? "확인 전" : "못 찾음"),
                      note: (k?.count ?? 0) > 0 ? "별점 \(formatCount(k?.count))개" : ""),
        ]
        if let g = r?.google {
            rows.append(RatingRow(source: .google, name: "구글 지도", score: raw(r, .google)?.score, state: "별점 없음",
                                  note: (g.count ?? 0) > 0 ? "리뷰 \(formatCount(g.count))개" : ""))
        }
        return rows
    }

    public static func rankLabel(_ rank: KakaoRank?) -> String? {
        guard let rank else { return nil }
        let text = (rank.text ?? "").trimmingCharacters(in: .whitespaces)
        let n = (rank.n ?? 0) > 0 ? "\(rank.n!)위" : ""
        let label = [text, n].filter { !$0.isEmpty }.joined(separator: " ")
        return label.isEmpty ? nil : label
    }

    public static func formatScore(_ score: Double?) -> String {
        score.map { String(format: "%.1f", $0) } ?? "—"
    }

    public static func formatCount(_ n: Int?) -> String {
        guard let n, n != 0 else { return "0" }
        return n >= 10000 ? String(format: "%.1f만", Double(n) / 10000) : grouped(n)
    }

    public static func grouped(_ n: Int) -> String { n.formatted(.number.locale(Locale(identifier: "ko_KR"))) }

    public static func formatPrice(_ level: Int?) -> String? {
        guard let level, (1...4).contains(level) else { return nil }
        return String(repeating: "₩", count: level)
    }
}
