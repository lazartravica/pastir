// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "PastirPushCore",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [.library(name: "PastirPushCore", targets: ["PastirPushCore"])],
    targets: [
        .target(name: "PastirPushCore"),
        .testTarget(name: "PastirPushCoreTests", dependencies: ["PastirPushCore"])
    ]
)
