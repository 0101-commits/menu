import MatpinCore
import SwiftUI

@main
struct MatpinApp: App {
    @State private var store = Store()

    var body: some Scene {
        WindowGroup {
            MainTabs()
                .environment(store)
                .tint(Theme.primary)
                .preferredColorScheme(.light)
        }
    }
}

enum Tab: String { case map, list, settings }

/// 실행 값. `-demo YES -screen place` 면 견본 자료로 그 화면을 바로 연다(tools/shots.sh).
enum Launch {
    static let demo = UserDefaults.standard.bool(forKey: "demo")
    static let screen: String? = demo ? UserDefaults.standard.string(forKey: "screen") : nil
    /// 견본 가게들의 가운데
    static let center = Coordinate(lat: 37.3849, lng: 127.1232)
}

struct MainTabs: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var phase
    @State private var tab: Tab = Launch.screen.flatMap(Tab.init) ?? (Launch.screen == "place" ? .list : .map)

    var body: some View {
        TabView(selection: $tab) {
            MapScreen().tabItem { Label("지도", systemImage: "map") }.tag(Tab.map)
            ListScreen().tabItem { Label("목록", systemImage: "list.bullet") }.tag(Tab.list)
            SettingsView().tabItem { Label("설정", systemImage: "gearshape") }.tag(Tab.settings)
        }
        .task(id: phase) {
            if phase == .active { await store.load() }
        }
    }
}

/// 앱 전체가 함께 쓰는 자료와 거르기 상태. 지도와 목록이 같은 거르기를 쓴다.
@MainActor @Observable
final class Store {
    let api = MatpinAPI(demo: Launch.demo)
    let location = Location()
    private(set) var catalog: Catalog?
    private(set) var meta: DataMeta?
    private(set) var details: DetailsMap = [:]
    private(set) var results: [Place] = []
    private(set) var error: String?

    var filters = PlaceFilters() { didSet { if filters != oldValue { refresh() } } }
    var sort: SortKey = .distance { didSet { refresh() } }

    /// 내 위치. 견본 모드에서는 견본 가운데
    var origin: Coordinate? { Launch.demo ? Launch.center : location.coordinate }
    /// 위치를 모르면 거리순은 평점순으로 보인다(웹과 같다).
    var effectiveSort: SortKey { sort == .distance && origin == nil ? .rating : sort }

    init() {
        location.onChange = { [weak self] in self?.refresh() }
    }

    func load() async {
        if catalog == nil, let c = await api.cached() { show(c) }
        do {
            show(try await api.catalog())
            error = nil
        } catch is CancellationError {
        } catch { self.error = error.localizedDescription }
        meta = (try? await api.meta()) ?? meta
    }

    /// 상세 보조 정보는 상세를 처음 열 때 받는다. 없어도 상세는 열린다.
    func loadDetails() async {
        if details.isEmpty { details = (try? await api.details()) ?? [:] }
    }

    func clearCache() { api.clearCache() }

    private func show(_ c: Catalog) {
        catalog = c
        refresh()
    }

    private func refresh() {
        guard let catalog else { return }
        results = catalog.sort(catalog.filter(filters), by: effectiveSort, origin: origin)
    }
}
