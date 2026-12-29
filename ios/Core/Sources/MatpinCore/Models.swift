import Foundation

// 모양의 원본은 웹의 src/types.ts. 자료는 public/data/*.json 이다.
// 앱은 이 자료를 읽기만 한다. 저장할 때는 받은 원본 바이트를 그대로 둔다(MatpinAPI).

public struct Place: Decodable, Identifiable, Hashable, Sendable {
    public let id: Int
    public let name: String
    public let category: String
    public let mcidName: String
    /// 네이버 place ID. 평점의 기준 키
    public let placeId: String
    public let lat: Double
    public let lng: Double
    public let address: String
    public let naverUrl: String
    public let dong: String?
    public let kakaoId: String?
    public let googlePlaceId: String?
    /// 네이버가 폐업으로 표시한 곳. 아니면 칸이 없다.
    public let closed: Bool?
    public let infoChanged: Bool?

    public var isClosed: Bool { closed == true }
}

public struct Keyword: Decodable, Hashable, Sendable {
    public let t: String
    public let n: Int
}

public struct NaverRating: Decodable, Sendable {
    public let score: Double?
    public let visitors: Int?
    public let blogs: Int?
    public let keywords: [Keyword]?
    /// 네이버가 자기 화면에 점수를 보이지 않는 상태
    public let scoreHidden: Bool?
}

public struct KakaoRank: Decodable, Sendable {
    public let text: String?
    public let n: Int?
}

public struct KakaoRating: Decodable, Sendable {
    public let score: Double?
    public let count: Int?
    public let blogs: Int?
    public let price: Int?
    public let rank: KakaoRank?
}

public struct GoogleRating: Decodable, Sendable {
    public let score: Double?
    public let count: Int?
}

public struct MenuItem: Decodable, Hashable, Sendable {
    public let name: String
    public let price: Int?
}

public struct Ratings: Decodable, Sendable {
    public let naver: NaverRating?
    public let kakao: KakaoRating?
    public let google: GoogleRating?
    /// 수집한 날부터 7일. 빈 문자열은 휴무
    public let hours: [String]?
    /// hours[0] 의 요일(0=일)
    public let hoursDay: Int?
    public let menus: [MenuItem]?
}

public typealias RatingsMap = [String: Ratings]

public struct PlaceDetails: Decodable, Sendable {
    public struct AI: Decodable, Sendable {
        public let title: String
        public let points: [String]?
    }
    public let ai: AI?
}

public typealias DetailsMap = [String: PlaceDetails]

public struct DataMeta: Decodable, Sendable {
    public let generatedAt: String?
    public let myplaceFetchedAt: String?
    public let ratingsAt: String?
}
