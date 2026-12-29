// swift-tools-version: 5.9
// 화면이 아닌 것(서버 연결, 자료 모양, 규칙). 맥에서 `cd Core && swift test` 로 시험한다.
import PackageDescription

let package = Package(
    name: "MatpinCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "MatpinCore", targets: ["MatpinCore"])],
    targets: [
        .target(name: "MatpinCore", resources: [.copy("Fixtures")]),
        .testTarget(name: "MatpinCoreTests", dependencies: ["MatpinCore"]),
    ]
)
