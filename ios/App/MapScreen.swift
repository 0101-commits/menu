import MapKit
import MatpinCore
import SwiftUI

struct MapScreen: View {
    @Environment(Store.self) private var store
    @State private var position: MapCameraPosition = .region(Self.start)
    @State private var region = Self.start
    @State private var selected: Place?
    /// 위치 단추를 누른 뒤 위치가 오면 지도를 옮긴다.
    @State private var wantsMe = false

    static let start = MKCoordinateRegion(
        center: CLLocationCoordinate2D(latitude: Launch.center.lat, longitude: Launch.center.lng),
        span: MKCoordinateSpan(latitudeDelta: 0.016, longitudeDelta: 0.012))

    private var clusters: [Cluster] {
        Clustering.clusters(store.results, center: Coordinate(lat: region.center.latitude, lng: region.center.longitude),
                            latSpan: region.span.latitudeDelta, lngSpan: region.span.longitudeDelta)
    }

    var body: some View {
        Map(position: $position) {
            ForEach(clusters) { c in
                Annotation(c.places.count == 1 ? c.places[0].name : "가게 \(c.places.count)곳",
                           coordinate: CLLocationCoordinate2D(latitude: c.coordinate.lat, longitude: c.coordinate.lng)) {
                    Button { tap(c) } label: { pin(c) }.buttonStyle(.plain)
                }
                .annotationTitles(.hidden)
            }
            if !Launch.demo { UserAnnotation() }
        }
        .onMapCameraChange(frequency: .onEnd) { region = $0.region }
        .safeAreaInset(edge: .top, spacing: 0) {
            FilterChips().padding(.vertical, 4).background(.thinMaterial)
        }
        .overlay(alignment: .bottomTrailing) { meButton }
        .overlay(alignment: .center) { state }
        .sheet(item: $selected) { p in
            NavigationStack { PlaceView(place: p) }
                .presentationDetents([.medium, .large])
        }
        .onChange(of: store.location.coordinate) { _, c in
            guard wantsMe, let c else { return }
            wantsMe = false
            move(CLLocationCoordinate2D(latitude: c.lat, longitude: c.lng), span: 0.012)
        }
    }

    @ViewBuilder private func pin(_ c: Cluster) -> some View {
        if c.places.count == 1 {
            let g = CategoryGroup.of(c.places[0])
            Image(systemName: Theme.symbol(g))
                .font(.system(size: 14))
                .foregroundStyle(.white)
                .frame(width: 30, height: 30)
                .background(Color(hex: g.color), in: Circle())
                .overlay(Circle().stroke(.white, lineWidth: 2))
                .frame(width: 44, height: 44)
                .accessibilityLabel("\(c.places[0].name), \(g.label)")
        } else {
            Text("\(c.places.count)")
                .font(.subheadline.bold())
                .foregroundStyle(Theme.primary)
                .frame(minWidth: 38, minHeight: 38)
                .background(.white, in: Circle())
                .overlay(Circle().stroke(Theme.primary, lineWidth: 2))
                .frame(width: 44, height: 44)
                .accessibilityLabel("가게 \(c.places.count)곳, 누르면 확대")
        }
    }

    private func tap(_ c: Cluster) {
        if c.places.count == 1 {
            selected = c.places[0]
        } else {
            move(CLLocationCoordinate2D(latitude: c.coordinate.lat, longitude: c.coordinate.lng),
                 span: region.span.latitudeDelta / 2.5)
        }
    }

    private func move(_ center: CLLocationCoordinate2D, span: Double) {
        let next = MKCoordinateRegion(center: center, span: MKCoordinateSpan(latitudeDelta: span, longitudeDelta: span * 0.75))
        withAnimation { position = .region(next) }
        region = next
    }

    private var meButton: some View {
        Button {
            if let c = store.origin {
                move(CLLocationCoordinate2D(latitude: c.lat, longitude: c.lng), span: 0.012)
            } else {
                wantsMe = true
            }
            store.location.request()
        } label: {
            Image(systemName: store.location.denied ? "location.slash" : "location.fill")
                .frame(width: 48, height: 48)
                .background(.white, in: Circle())
                .shadow(radius: 3)
        }
        .padding(16)
        .padding(.bottom, 24)
        .accessibilityLabel(store.location.denied ? "위치 권한이 꺼져 있습니다. 설정에서 켜 주세요" : "내 위치로 가기")
    }

    @ViewBuilder private var state: some View {
        if store.catalog == nil {
            VStack(spacing: 12) {
                if let error = store.error {
                    Text(error)
                    Button("다시 시도") { Task { await store.load() } }.fontWeight(.semibold).frame(minHeight: 44)
                } else {
                    ProgressView()
                    Text("가게를 불러오는 중입니다")
                }
            }
            .padding(20)
            .background(.white, in: RoundedRectangle(cornerRadius: 16))
            .padding(24)
        }
    }
}
