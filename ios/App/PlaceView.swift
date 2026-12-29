import MatpinCore
import SwiftUI

/// 가게 정보. 웹의 src/components/PlaceSheet.tsx
struct PlaceView: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    let place: Place

    private var ratings: Ratings? { store.catalog?.ratings[place.placeId] }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                header
                if place.isClosed || place.infoChanged == true {
                    Text(place.isClosed
                         ? "네이버에 폐업한 곳으로 표시돼 있어요. 가기 전에 네이버에서 확인해 보세요."
                         : "네이버에 정보가 바뀐 곳으로 표시돼 있어요. 주소와 영업시간을 네이버에서 확인해 보세요.")
                        .font(.subheadline).padding(12)
                        .background(Theme.primaryWeak, in: RoundedRectangle(cornerRadius: 12))
                }
                links
                scores
                summary
                hours
                menus
                keywords
                section("주소") { Text(place.address).textSelection(.enabled) }
            }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .foregroundStyle(Theme.ink)
        .navigationTitle(place.name)
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.loadDetails() }
    }

    private var header: some View {
        HStack(alignment: .top, spacing: 14) {
            FoodTile(group: CategoryGroup.of(place), size: 52)
            VStack(alignment: .leading, spacing: 4) {
                Text(place.name).font(.title2.bold())
                Text([place.mcidName, Rating.formatPrice(ratings?.kakao?.price) ?? ""].filter { !$0.isEmpty }.joined(separator: ", "))
                    .font(.subheadline).foregroundStyle(Theme.ink2)
                if let s = store.catalog?.status(place), !s.text.isEmpty {
                    Text(s.text).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.status(s.state))
                }
            }
        }
    }

    private var links: some View {
        HStack(spacing: 8) {
            link(.naver, place.naverUrl)
            link(.kakao, place.kakaoId.map { "https://place.map.kakao.com/\($0)" }
                 ?? "https://map.kakao.com/?q=\(encode("\(place.name) \(place.address)"))")
            link(.google, place.googlePlaceId.map { "https://www.google.com/maps/search/?api=1&query=\(encode(place.name))&query_place_id=\($0)" }
                 ?? "https://www.google.com/maps/search/\(encode(place.name))/@\(place.lat),\(place.lng),17z")
        }
    }

    private func encode(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
    }

    private func link(_ source: Source, _ address: String) -> some View {
        Button {
            if let u = URL(string: address), u.scheme == "https" { openURL(u) } // 가게 자료의 주소는 웹 주소만 연다
        } label: {
            HStack(spacing: 6) {
                Circle().fill(Theme.brand(source)).frame(width: 10, height: 10)
                Text(source.label).font(.subheadline.weight(.medium))
            }
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(Theme.fill, in: RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(source.label) 지도에서 열기")
    }

    private var scores: some View {
        section("지도별 별점") {
            ForEach(Rating.rows(place, ratings)) { row in
                HStack(spacing: 8) {
                    Circle().fill(Theme.brand(row.source)).frame(width: 10, height: 10)
                    Text(row.name)
                    Spacer()
                    Text(row.text).fontWeight(row.score != nil ? .bold : .regular)
                        .foregroundStyle(row.score != nil ? Theme.ink : Theme.ink2)
                    if !row.note.isEmpty {
                        Text(row.note).font(.footnote).foregroundStyle(Theme.ink2).frame(width: 140, alignment: .trailing)
                    }
                }
                .frame(minHeight: 32)
                .accessibilityElement(children: .combine)
            }
            if let c = Rating.summarize(ratings, store.catalog?.means ?? SourceMeans()).caution {
                Text(c).font(.footnote).foregroundStyle(Theme.closing)
            }
            if let rank = Rating.rankLabel(ratings?.kakao?.rank) {
                Text("카카오맵 \(rank)").font(.footnote).foregroundStyle(Theme.ink2)
            }
            if ratings?.google != nil {
                Text("평점 출처 Google Maps").font(.footnote).foregroundStyle(Theme.ink2)
            }
        }
    }

    @ViewBuilder private var summary: some View {
        // 출처와 주의 문구 없이는 띄우지 않는다.
        if let ai = store.details[place.placeId]?.ai {
            section("한 줄 요약") {
                Text(ai.title).fontWeight(.semibold)
                if let points = ai.points, !points.isEmpty { Text(points.joined(separator: ", ")) }
                Text("카카오맵의 AI 요약. 리뷰를 AI가 줄인 글이라 실제와 다를 수 있어요").font(.footnote).foregroundStyle(Theme.ink2)
            }
        }
    }

    @ViewBuilder private var hours: some View {
        if let list = ratings?.hours, !list.isEmpty {
            let days = ["일", "월", "화", "수", "목", "금", "토"]
            let base = ratings?.hoursDay ?? Hours.seoulDay()
            let today = Hours.todayIndex(ratings?.hoursDay)
            section("영업시간") {
                ForEach(Array(list.enumerated()), id: \.offset) { i, h in
                    let parts = Hours.splitBreak(h.trimmingCharacters(in: .whitespaces))
                    HStack(alignment: .top, spacing: 12) {
                        Text(days[(base + i) % 7]).frame(width: 24, alignment: .leading)
                        Text((parts.span.isEmpty ? "휴무" : parts.span) + (parts.breaks.map { ", 브레이크타임 \($0)" } ?? ""))
                    }
                    .font(.subheadline.weight(i == today ? .bold : .regular))
                    .foregroundStyle(i == today ? Theme.ink : Theme.ink2)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    @ViewBuilder private var menus: some View {
        if let list = ratings?.menus, !list.isEmpty {
            section("대표 메뉴") {
                ForEach(Array(list.enumerated()), id: \.offset) { _, m in
                    HStack(alignment: .firstTextBaseline) {
                        Text(m.name)
                        Spacer()
                        if let price = m.price, price > 0 {
                            Text("\(Rating.grouped(price))원").foregroundStyle(Theme.ink2)
                        }
                    }
                    .font(.subheadline)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    @ViewBuilder private var keywords: some View {
        if let list = ratings?.naver?.keywords, !list.isEmpty {
            section("방문자가 꼽은 점") {
                ForEach(list, id: \.self) { k in
                    HStack {
                        Text(k.t)
                        Spacer()
                        Text("\(Rating.formatCount(k.n))명").foregroundStyle(Theme.ink2)
                    }
                    .font(.subheadline)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    private func section<C: View>(_ title: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Divider()
            Text(title).font(.headline).padding(.top, 4)
            content()
        }
    }
}
