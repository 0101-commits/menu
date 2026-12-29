import Foundation

/// matpin.pages.dev 의 공개 JSON 을 읽는다. 서버에 쓰는 일은 없다.
/// 받은 바이트를 그대로 캐시에 두고, 다음에는 ETag 로 바뀌었는지만 묻는다.
public final class MatpinAPI: Sendable {
    public static let site = URL(string: "https://matpin.pages.dev")!
    private let session: URLSession
    private let folder: URL
    private let isDemo: Bool

    public init(demo: Bool = false) {
        isDemo = demo
        let c = URLSessionConfiguration.default
        // ETag 를 직접 다룬다.
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.urlCache = nil
        session = URLSession(configuration: c)
        folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("data", isDirectory: true)
    }

    /// 기기에 받아 둔 목록. 없으면 nil
    public func cached() async -> Catalog? {
        if isDemo { return nil }
        guard let places: [Place] = stored("places") else { return nil }
        return Catalog(places: places, ratings: stored("ratings") ?? [:])
    }

    /// 새로 확인해 가져온다. 평점은 못 받아도 목록과 지도는 살린다.
    public func catalog() async throws -> Catalog {
        async let ratings: RatingsMap? = try? fetch("ratings")
        let places: [Place] = try await fetch("places")
        return Catalog(places: places, ratings: await ratings ?? [:])
    }

    public func details() async throws -> DetailsMap { try await fetch("details") }
    public func meta() async throws -> DataMeta { try await fetch("meta") }

    /// 받아 둔 자료 지우기
    public func clearCache() { try? FileManager.default.removeItem(at: folder) }

    private func file(_ name: String) -> URL { folder.appendingPathComponent("\(name).json") }

    private func stored<T: Decodable>(_ name: String) -> T? {
        guard let data = try? Data(contentsOf: file(name)) else { return nil }
        return try? HTTP.decode(data)
    }

    private func fetch<T: Decodable & Sendable>(_ name: String) async throws -> T {
        if isDemo {
            guard let d = Fixture.data(name) else { throw APIError(status: 404, message: "견본 자료가 없습니다: \(name)") }
            return try HTTP.decode(d)
        }
        let old = try? Data(contentsOf: file(name))
        let tagFile = folder.appendingPathComponent("\(name).etag")
        var req = URLRequest(url: Self.site.appendingPathComponent("data/\(name).json"), timeoutInterval: 30)
        if old != nil, let tag = try? String(contentsOf: tagFile, encoding: .utf8) {
            req.setValue(tag, forHTTPHeaderField: "If-None-Match")
        }
        do {
            let (data, res) = try await session.data(for: req)
            let http = res as? HTTPURLResponse
            let status = http?.statusCode ?? 0
            if status == 304, let old { return try HTTP.decode(old) }
            guard status == 200 else { throw APIError(status: status, message: "자료를 받지 못했습니다(\(status)).") }
            // 읽히는 자료만 저장한다.
            let value: T = try HTTP.decode(data)
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try? data.write(to: file(name), options: .atomic)
            try? (http?.value(forHTTPHeaderField: "Etag") ?? "").write(to: tagFile, atomically: true, encoding: .utf8)
            return value
        } catch let e as URLError where e.code == .cancelled {
            throw CancellationError()
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            // 끊겼거나 서버가 이상하면 받아 둔 것을 쓴다.
            if let old, let value: T = try? HTTP.decode(old) { return value }
            if error is APIError { throw error }
            throw APIError(status: 0, message: "서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.")
        }
    }
}
