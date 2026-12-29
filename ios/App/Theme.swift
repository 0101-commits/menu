import MatpinCore
import SwiftUI

/// 색과 모양. 값의 원본은 웹의 src/styles/bridge.css, src/lib/categories.ts 다.
enum Theme {
    static let primary = Color(hex: 0xC8362A)
    static let primaryWeak = Color(hex: 0xFDF1EF)
    static let bg = Color(hex: 0xF7F8F9)
    static let fill = Color(hex: 0xF2F3F6)
    static let ink = Color(hex: 0x1A1C20)
    static let ink2 = Color(hex: 0x555D6D)
    static let line = Color(hex: 0xE5E7EB)
    static let ok = Color(hex: 0x1B7030)
    static let closing = Color(hex: 0x9A4D00)

    static func status(_ s: OpenState) -> Color {
        switch s {
        case .open: ok
        case .closingSoon, .onBreak: closing
        default: ink2
        }
    }

    static func brand(_ s: Source) -> Color {
        switch s {
        case .naver: Color(hex: 0x03A94D)
        case .kakao: Color(hex: 0xF5C400)
        case .google: Color(hex: 0x4285F4)
        }
    }

    static func symbol(_ g: CategoryGroup) -> String {
        switch g.key {
        case "cafe": "cup.and.saucer.fill"
        case "bar": "wineglass.fill"
        case "seafood": "fish.fill"
        case "meat": "flame.fill"
        default: "fork.knife"
        }
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

struct FoodTile: View {
    let group: CategoryGroup
    var size: CGFloat = 40
    var body: some View {
        Image(systemName: Theme.symbol(group))
            .font(.system(size: size * 0.42))
            .foregroundStyle(Color(hex: group.color))
            .frame(width: size, height: size)
            .background(Color(hex: group.tint), in: RoundedRectangle(cornerRadius: size * 0.28))
            .accessibilityHidden(true)
    }
}

struct Chip: View {
    let title: String
    let on: Bool
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(on ? .semibold : .regular))
                .foregroundStyle(on ? .white : Theme.ink)
                .padding(.horizontal, 14)
                .frame(minHeight: 36)
                .background(on ? Theme.primary : Color.white, in: Capsule())
                .overlay(Capsule().stroke(on ? .clear : Theme.line))
                .frame(minHeight: 44)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// 영업 중과 음식 종류. 지도와 목록이 함께 쓴다.
struct FilterChips: View {
    @Environment(Store.self) private var store
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Chip(title: "영업 중", on: store.filters.openOnly) { store.filters.openOnly.toggle() }
                ForEach(CategoryGroup.all) { g in
                    Chip(title: g.label, on: store.filters.groups.contains(g.key)) {
                        if store.filters.groups.remove(g.key) == nil { store.filters.groups.insert(g.key) }
                    }
                }
            }
            .padding(.horizontal, 16)
        }
    }
}
