import Foundation

// 원본: src/lib/hours.ts. 판정은 늘 한국 시간이다.
// hours[0] 은 보는 날이 아니라 수집한 날이므로 hoursDay 로 어긋난 날 수를 민다.

public enum OpenState: String, Sendable { case open, closingSoon, onBreak, closed, dayoff, unknown }

public struct OpenStatus: Equatable, Sendable {
    public let state: OpenState
    public let text: String
    static let unknown = OpenStatus(state: .unknown, text: "")
}

public enum Hours {
    static let seoul: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Asia/Seoul")!
        return c
    }()

    /// 0=일
    public static func seoulDay(_ now: Date = Date()) -> Int { seoul.component(.weekday, from: now) - 1 }

    public static func todayIndex(_ hoursDay: Int?, _ now: Date = Date()) -> Int {
        guard let hoursDay else { return 0 }
        return (seoulDay(now) - hoursDay + 7) % 7
    }

    public static func status(_ hours: [String]?, hoursDay: Int? = nil, now: Date = Date()) -> OpenStatus {
        guard let hours, !hours.isEmpty else { return .unknown }
        let idx = todayIndex(hoursDay, now)
        guard idx < hours.count else { return .unknown }
        let nowMin = seoul.component(.hour, from: now) * 60 + seoul.component(.minute, from: now)
        let today = hours[idx]
        if today.trimmingCharacters(in: .whitespaces).isEmpty { return OpenStatus(state: .dayoff, text: "오늘 휴무") }
        guard let t = parse(today) else { return .unknown }

        // 자정을 넘겨 여는 가게를 새벽에 보면 어젯밤에 시작한 영업이다.
        if t.overnight, nowMin < t.end {
            return OpenStatus(state: t.end - nowMin <= 60 ? .closingSoon : .open, text: statusText(nowMin, t.end))
        }
        if nowMin < t.start { return OpenStatus(state: .closed, text: "\(fmt(t.start)) 영업 시작") }
        let end = t.overnight ? t.end + 24 * 60 : t.end
        let done = OpenStatus(state: .closed, text: "영업 종료")
        if nowMin >= end { return done }
        // 쉬는 시간이 마감에 닿으면 다시 열지 않는다.
        if let b = t.breaks.first(where: { nowMin >= $0.start && nowMin < $0.end }) {
            return b.end >= end ? done : OpenStatus(state: .onBreak, text: "브레이크타임, \(fmt(b.end))에 다시 열어요")
        }
        if let b = t.breaks.first(where: { $0.start > nowMin && $0.start - nowMin <= 60 && $0.start < end }) {
            return OpenStatus(state: .closingSoon, text: "곧 브레이크타임, \(fmt(b.start))부터")
        }
        return OpenStatus(state: end - nowMin <= 60 ? .closingSoon : .open, text: statusText(nowMin, t.end))
    }

    public static func isOpenNow(_ hours: [String]?, hoursDay: Int? = nil, now: Date = Date()) -> Bool {
        let s = status(hours, hoursDay: hoursDay, now: now).state
        return s == .open || s == .closingSoon
    }

    /// "07:00 ~ 19:00 (브레이크 14:00 ~ 15:00)" → 영업 범위와 쉬는 시간
    public static func splitBreak(_ s: String) -> (span: String, breaks: String?) {
        guard let m = s.wholeMatch(of: #/(.*?)\s*\(브레이크\s*([^)]*)\)\s*/#) else { return (s, nil) }
        return (String(m.1), String(m.2))
    }

    private struct Range_ { let start: Int; let end: Int }

    private static func ranges(_ s: String) -> [Range_] {
        s.matches(of: #/(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})/#).compactMap { m in
            guard let a = Int(m.1), let b = Int(m.2), let c = Int(m.3), let d = Int(m.4) else { return nil }
            return Range_(start: a * 60 + b, end: c * 60 + d)
        }
    }

    private static func parse(_ s: String) -> (start: Int, end: Int, overnight: Bool, breaks: [Range_])? {
        let parts = splitBreak(s)
        guard let span = ranges(parts.span).first else { return nil }
        // "24:00" 은 그날 자정
        let end = span.end == 24 * 60 ? 24 * 60 - 1 : span.end
        let breaks = ranges(parts.breaks ?? "").filter { $0.start < $0.end }
        return (span.start, end, end < span.start, breaks)
    }

    private static func statusText(_ now: Int, _ end: Int) -> String {
        let remain = end >= now ? end - now : end + 24 * 60 - now
        return remain <= 60 ? "곧 마감, \(fmt(end))까지" : "영업 중, \(fmt(end))까지"
    }

    private static func fmt(_ min: Int) -> String { String(format: "%02d:%02d", min / 60 % 24, min % 60) }
}
