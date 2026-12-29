import MatpinCore
import SwiftUI

struct SettingsView: View {
    @Environment(Store.self) private var store
    @State private var cleared = false

    var body: some View {
        NavigationStack {
            List {
                Section("자료") {
                    row("가게", store.catalog.map { "\(Rating.grouped($0.places.count))곳" })
                    row("가게 목록 받은 날", day(store.meta?.myplaceFetchedAt))
                    row("평점 받은 날", day(store.meta?.ratingsAt))
                    Button("지금 새로 확인") { Task { await store.load() } }
                    Button("받아 둔 자료 지우기") {
                        store.clearCache()
                        cleared = true
                    }
                    if cleared { Text("지웠습니다. 다음에 다시 받습니다.").foregroundStyle(Theme.ink2) }
                }
                Section("웹에서 쓰기") {
                    Link("맛핀 웹 열기", destination: MatpinAPI.site)
                    Text("방문 기록, 메모, 식사 약속은 아직 웹에서만 됩니다.").foregroundStyle(Theme.ink2)
                }
                Section("출처") {
                    Text("가게 목록은 네이버 즐겨찾기, 평점과 영업시간은 네이버와 카카오맵에서 받은 값입니다.")
                        .foregroundStyle(Theme.ink2)
                }
            }
            .navigationTitle("설정")
        }
    }

    private func row(_ name: String, _ value: String?) -> some View {
        LabeledContent(name, value: value ?? "모름")
    }

    /// "2026-12-21T00:40:11.081Z" → 한국 날짜
    private func day(_ iso: String?) -> String? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let iso, let d = f.date(from: iso) else { return nil }
        let out = DateFormatter()
        out.locale = Locale(identifier: "ko_KR")
        out.timeZone = TimeZone(identifier: "Asia/Seoul")
        out.dateFormat = "yyyy년 M월 d일"
        return out.string(from: d)
    }
}
