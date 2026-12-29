import MatpinCore
import SwiftUI

struct ListScreen: View {
    @Environment(Store.self) private var store
    @State private var path: [Place] = []

    var body: some View {
        @Bindable var store = store
        NavigationStack(path: $path) {
            List {
                if let error = store.error {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(error)
                        Button("다시 시도") { Task { await store.load() } }.fontWeight(.semibold)
                    }
                }
                Section {
                    ForEach(store.results) { p in
                        NavigationLink(value: p) { PlaceRow(place: p) }
                    }
                } header: {
                    Text("\(Rating.grouped(store.results.count))곳, \(store.effectiveSort.label)")
                }
                if store.catalog == nil, store.error == nil {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 200)
                } else if store.catalog != nil, store.results.isEmpty {
                    Text("조건에 맞는 가게가 없습니다. 거르기를 줄여 보세요.").foregroundStyle(Theme.ink2)
                }
            }
            .listStyle(.plain)
            .safeAreaInset(edge: .top, spacing: 0) {
                FilterChips().padding(.vertical, 4).background(.white)
            }
            .searchable(text: $store.filters.text, placement: .navigationBarDrawer(displayMode: .always), prompt: "가게, 동네, 메뉴 종류, 초성")
            .navigationTitle("맛핀")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                Menu {
                    Picker("정렬", selection: $store.sort) {
                        ForEach(SortKey.allCases, id: \.self) { Text($0.label).tag($0) }
                    }
                } label: {
                    Label("정렬", systemImage: "arrow.up.arrow.down")
                }
            }
            .refreshable { await store.load() }
            .navigationDestination(for: Place.self) { PlaceView(place: $0) }
            .onChange(of: store.sort) { _, s in
                if s == .distance { store.location.request() }
            }
            .onChange(of: store.results.first, initial: true) { _, first in
                if Launch.screen == "place", path.isEmpty, let first { path = [first] }
            }
        }
    }
}

struct PlaceRow: View {
    @Environment(Store.self) private var store
    let place: Place

    var body: some View {
        let ratings = store.catalog?.ratings[place.placeId]
        let status = store.catalog?.status(place)
        HStack(alignment: .top, spacing: 12) {
            FoodTile(group: CategoryGroup.of(place))
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(place.name).font(.body.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                    if place.isClosed { badge("폐업", Theme.primary) } else if place.infoChanged == true { badge("정보 변경", Theme.closing) }
                }
                Text([place.mcidName, place.dong ?? "", distance].filter { !$0.isEmpty }.joined(separator: ", "))
                    .font(.footnote).foregroundStyle(Theme.ink2).lineLimit(1)
                HStack(spacing: 10) {
                    ForEach(Rating.rows(place, ratings).filter { $0.score != nil || $0.state == "비공개" }) { row in
                        HStack(spacing: 4) {
                            Circle().fill(Theme.brand(row.source)).frame(width: 8, height: 8)
                            Text("\(row.source.label) \(row.text)").font(.footnote.monospacedDigit())
                        }
                    }
                }
                if let status, !status.text.isEmpty {
                    Text(status.text).font(.footnote).foregroundStyle(Theme.status(status.state))
                }
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private var distance: String {
        guard let origin = store.origin else { return "" }
        return Geo.format(Geo.haversine(origin, Coordinate(lat: place.lat, lng: place.lng)))
    }

    private func badge(_ text: String, _ color: Color) -> some View {
        Text(text).font(.caption2.weight(.semibold)).foregroundStyle(color)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .overlay(Capsule().stroke(color))
    }
}
