import XCTest
@testable import PastirHomeCore

/// On the app's own scheme a host is compared as it is written and has no port: WebKit keeps `capacitor://APP.pastir.invalid`
/// apart from `capacitor://app.pastir.invalid` (another origin, with storage of its own), so the app must not trust the one
/// for the other.
final class ExactHostTests: XCTestCase {
    private let hosted = URL(string: "https://app.pastir.invalid"), shell = URL(string: "capacitor://app.pastir.invalid")
    private let id = "0123456789abcdef0123456789abcdef"

    func testTheAppsOwnPagesAreAtLocalhostAsWrittenWithNoPort() {
        XCTAssertTrue(Home.bundledPage(URL(string: "capacitor://localhost/index.html")))
        XCTAssertTrue(Home.bundledPage(URL(string: "CAPACITOR://localhost")))
        for page in ["capacitor://LOCALHOST/error.html", "capacitor://Localhost/", "capacitor://localhost:1/", "capacitor://localhost:0/", "capacitor://localhost./"] {
            XCTAssertFalse(Home.bundledPage(URL(string: page)), page)
        }
    }

    func testTheShellIsAtItsHostAsWrittenWithNoPort() {
        XCTAssertTrue(Home.shellFrame(scheme: "capacitor", host: "app.pastir.invalid", port: 0, shell: shell))
        XCTAssertFalse(Home.shellFrame(scheme: "capacitor", host: "APP.pastir.invalid", port: 0, shell: shell))
        XCTAssertFalse(Home.shellFrame(scheme: "capacitor", host: "app.pastir.invalid.", port: 0, shell: shell))
        XCTAssertFalse(Home.shellFrame(scheme: "capacitor", host: "app.pastir.invalid", port: 443, shell: shell))
        XCTAssertFalse(Home.shellFrame(scheme: "Capacitor", host: "app.pastir.invalid", port: 0, shell: shell))
        XCTAssertTrue(Home.sameOrigin(URL(string: "capacitor://app.pastir.invalid/s/\(id)/"), shell))
        for page in ["capacitor://APP.pastir.invalid/", "capacitor://App.Pastir.Sh/s/\(id)/", "capacitor://app.pastir.invalid:443/", "capacitor://app.pastir.invalid./"] {
            XCTAssertFalse(Home.sameOrigin(URL(string: page), shell), page)
            XCTAssertFalse(Home.ownPage(URL(string: page), appOrigin: shell), page)
            XCTAssertNil(Home.relayScope(URL(string: page.hasSuffix("/s/\(id)/") ? page : page + "s/\(id)/"), appOrigin: shell), page)
        }
        XCTAssertNil(Home.homeStart("capacitor://APP.pastir.invalid/#pcs", appOrigin: shell))
        XCTAssertEqual(Home.shellForm("capacitor://APP.pastir.invalid/#pcs", hosted: hosted, shell: shell), "capacitor://APP.pastir.invalid/#pcs")
        // a web origin is one whatever its host's case, as a browser reads it
        XCTAssertTrue(Home.sameOrigin(URL(string: "https://APP.pastir.invalid:443/"), hosted))
        XCTAssertTrue(Home.shellFrame(scheme: "https", host: "app.pastir.invalid", port: 0, shell: hosted))
    }
}
