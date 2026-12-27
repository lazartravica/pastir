package sh.pastir.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.junit.After;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.Timeout;

public class PCStoreTest {
    private static final String PASTIR = "{\"ok\":true,\"auth\":{\"required\":true,\"authenticated\":false},\"bridge_protocol\":1}";
    /** The store build's hosted origin, whatever this build's BuildConfig.APP_ORIGIN is. */
    private static final String STORE = "https://app.pastir.invalid";

    @Rule
    public final Timeout timeout = Timeout.seconds(20);

    private final List<ServerSocket> servers = new ArrayList<>();

    private final List<String> requestLines = Collections.synchronizedList(new ArrayList<>());
    private final List<String> cookieHeaders = Collections.synchronizedList(new ArrayList<>());

    private String serve(int status, String location, String body) throws IOException {
        return serve(status, location, body.getBytes(StandardCharsets.UTF_8));
    }

    private String serve(int status, String location, byte[] bytes) throws IOException {
        String head = "HTTP/1.1 " + status + " Test\r\n" + (location == null ? "" : "Location: " + location + "\r\n")
            + "Content-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n";
        return listen((line, out) -> {
            out.write(head.getBytes(StandardCharsets.UTF_8));
            out.write(bytes);
        });
    }

    private String serveSlowly(boolean headers) throws IOException {
        return listen((line, out) -> {
            String head = headers ? "HTTP/1.1 200 Test\r\nX-Slow: " : "HTTP/1.1 200 Test\r\nContent-Length: 1000000\r\nConnection: close\r\n\r\n";
            out.write(head.getBytes(StandardCharsets.UTF_8));
            try {
                while (true) {
                    out.write(headers ? 'a' : ' ');
                    out.flush();
                    Thread.sleep(50);
                }
            } catch (InterruptedException stopped) {
                Thread.currentThread().interrupt();
            }
        });
    }

    private interface Answer {
        void write(String requestLine, OutputStream out) throws IOException;
    }

    private String listen(Answer answer) throws IOException {
        ServerSocket server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        servers.add(server);
        Thread thread = new Thread(() -> {
            while (!server.isClosed()) {
                try (Socket socket = server.accept()) {
                    BufferedReader request = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                    String first = request.readLine();
                    requestLines.add(first);
                    String cookies = "";
                    for (String line = request.readLine(); line != null && !line.isEmpty(); line = request.readLine()) {
                        if (line.regionMatches(true, 0, "Cookie:", 0, 7)) cookies = line.substring(7).trim();
                    }
                    cookieHeaders.add(cookies);
                    OutputStream out = socket.getOutputStream();
                    answer.write(first, out);
                    out.flush();
                } catch (IOException closed) {
                    if (server.isClosed()) return;
                }
            }
        });
        thread.setDaemon(true);
        thread.start();
        return "http://127.0.0.1:" + server.getLocalPort();
    }

    private String redirecting(int redirects, String end) throws IOException {
        String next = end;
        for (int i = 0; i < redirects; i++) next = serve(302, next + "/api/health?scope=bridge", "");
        return next;
    }

    private static String probe(String target) {
        return PCStore.pastirOrigin(target, PCStore.PROBE_BUDGET_MS, new ArrayList<>());
    }

    private String servePaths(String health, String page) throws IOException {
        return listen((line, out) -> {
            boolean asksHealth = line != null && line.startsWith("GET /api/health");
            String body = asksHealth ? health : page;
            byte[] bytes = (body == null ? "" : body).getBytes(StandardCharsets.UTF_8);
            out.write(("HTTP/1.1 " + (body == null ? "404" : "200") + " Test\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(bytes);
        });
    }

    private static PCStore.Check check(String url) {
        return PCStore.check(url, request -> null, PCStore.ANSWER_SECONDS * 1000L);
    }

    @Test
    public void aPcUnderAPathIsScopedToItAndCheckedThere() throws IOException {
        // the sign-in proxy's root answers nothing of Pastir's; the PC's health is under its path
        String origin = listen((line, out) -> {
            boolean pastir = line.startsWith("GET /pastir/api/health");
            byte[] bytes = (pastir ? PASTIR : "<html>sign in</html>").getBytes(StandardCharsets.UTF_8);
            out.write(("HTTP/1.1 " + (pastir ? "200" : line.startsWith("GET /api/") ? "404" : "200") + " Test\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(bytes);
        });
        String scope = origin + "/pastir/";
        assertEquals(scope, PCStore.scopeOf(scope));
        assertEquals(scope, PCStore.scopeOf(scope + "?machine=local&pane=w1%3Ap1"));
        assertEquals(scope, PCStore.scopeOf(scope + "index.html"));
        assertNull(PCStore.scopeOf(origin));
        assertNull(PCStore.scopeOf(origin + "/"));
        assertNull(PCStore.scopeOf(origin + "/index.html"));
        assertNull(PCStore.scopeOf(origin + "/pastir/../other/"));
        assertEquals("pastir", PCStore.check(scope, scope, request -> null, PCStore.ANSWER_SECONDS * 1000L).kind);
        assertEquals("not-pastir", PCStore.check(scope, null, request -> null, PCStore.ANSWER_SECONDS * 1000L).kind);
        assertTrue(PCStore.scoped(scope));
        assertTrue(PCStore.belongs(scope + "?pane=w1", scope));
        assertFalse(PCStore.belongs(origin + "/login?next=%2Fpastir%2F", scope));
    }

    @Test
    public void aPairingLinkOpensOnlyTheOriginTheBuildPairsWith() {
        String shed = "pastir://pair?url=https%3A%2F%2Fshed.example%2Fpastir%2F&cookie=s%3Dt";
        assertNotNull(PCStore.pairLink(shed, "https://shed.example"));
        assertNull(PCStore.pairLink(shed, ""));
        assertNull(PCStore.pairLink(shed, null));
        for (String stranger : new String[] {
            "https%3A%2F%2Fevil.example%2Fpastir%2F",
            "https%3A%2F%2Fshed.example.evil.example%2F",
            "https%3A%2F%2Fshed.example%40evil.example%2F",
            "https%3A%2F%2Fshed.example%3A8443%2F",
            "https%3A%2F%2Fevil.example%2F%3Fshed.example",
        }) assertNull(stranger, PCStore.pairLink("pastir://pair?url=" + stranger + "&cookie=s%3Dt", "https://shed.example"));
        assertTrue(PCStore.pairAllowed("https://shed.example/pastir/", "https://shed.example"));
        assertFalse(PCStore.pairAllowed("https://evil.example/", "https://shed.example"));
        assertFalse(PCStore.pairAllowed("https://shed.example/", ""));
    }

    @Test
    public void capacitorsOwnPathsAreKnown() {
        assertTrue(PCStore.capacitorPath("/_capacitor_file_/data/user/0/com.example.pastir/app_webview/Default/Cookies"));
        assertTrue(PCStore.capacitorPath("/_capacitor_content_/x"));
        assertTrue(PCStore.capacitorPath("/_capacitor_http_interceptor_"));
        assertFalse(PCStore.capacitorPath("/pastir/_capacitor_file_/x"));
        assertFalse(PCStore.capacitorPath("/"));
        assertFalse(PCStore.capacitorPath(null));
    }

    @Test
    public void aPairingLinkNamesAnHttpsPcAndOneCookie() {
        PCStore.Pair pair = PCStore.pairLink("pastir://pair?url=https%3A%2F%2Fshed.example%2Fpastir%2F&cookie=gatekeeper_session%3Dabc.def.ghi&name=Shed");
        assertNotNull(pair);
        assertEquals("https://shed.example/pastir/", pair.url);
        assertEquals("gatekeeper_session=abc.def.ghi", pair.cookie);
        assertEquals("Shed", pair.name);
        assertNull(PCStore.pairLink("pastir://pair?url=https%3A%2F%2Fshed.example%2Fpastir%2F&cookie=s%3Dt").name);
        for (String bad : new String[] {
            null,
            "https://shed.example/pastir/",
            "pastir://account/callback?code=1",
            "pastir://pair",
            "pastir://pair?url=http%3A%2F%2Fshed.example%2Fpastir%2F&cookie=s%3Dt",
            "pastir://pair?url=https%3A%2F%2Fshed.example%2Fpastir%2F",
            "pastir://pair?url=https%3A%2F%2Fshed.example%2Fpastir%2F&cookie=nopair",
            "pastir://pair?url=https%3A%2F%2Fshed.example%2Fpastir%2F&cookie=s%3Dt%3B%20Path%3D%2F",
            "pastir://pair?url=https%3A%2F%2Fshed.example%2Fpastir%2F&cookie=s%3Da%20b",
            "pastir://pair?url=ftp%3A%2F%2Fshed.example%2F&cookie=s%3Dt",
            "pastir://pair?url=&cookie=s%3Dt",
        }) assertNull(bad, PCStore.pairLink(bad));
        assertEquals("s=t; Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax", PCStore.cookieHeader("s=t", "https://shed.example/pastir/"));
        assertNull(PCStore.cookieHeader("s=t", "http://shed.example/pastir/"));
        assertNull(PCStore.cookieHeader("s=t; HttpOnly", "https://shed.example/pastir/"));
    }

    @Test
    public void anAppLinkOpensAPairingLinkAndAViewOfAPcSavedUnderAPath() {
        List<String> saved = java.util.Arrays.asList("https://shed.example/pastir/", "https://nas.ts.net", STORE + "/s/0123456789abcdef0123456789abcdef/");
        String pair = "pastir://pair?url=https%3A%2F%2Fshed.example%2Fpastir%2F&cookie=s%3Dt";
        assertEquals(pair, PCStore.appLink("android.intent.action.VIEW", pair, STORE, saved, "https://shed.example"));
        String view = "https://shed.example/pastir/?machine=local&pane=w1%3Ap1&view=chat";
        assertEquals(view, PCStore.appLink("android.intent.action.VIEW", view, STORE, saved, "https://shed.example"));
        assertEquals("https://shed.example/pastir/", PCStore.savedKeyOf(view, saved));
        // the scope without its slash is the scope, as a relay PC's is (belongs): the proxy sends it on to the slash
        assertEquals("https://shed.example/pastir/", PCStore.savedKeyOf("https://shed.example/pastir", saved));
        // the proxy's own pages are nobody's, and a PC saved by its origin alone is never found by a link to its host
        for (String other : new String[] {
            "https://shed.example/login?next=%2Fpastir%2F",
            "https://shed.example/",
            "https://shed.example/pastirx/",
            "https://nas.ts.net/?pane=w1",
            "https://shed.example/pastir/../login",
        }) {
            assertNull(other, PCStore.savedKeyOf(other, saved));
            assertNull(other, PCStore.appLink("android.intent.action.VIEW", other, STORE, saved, "https://shed.example"));
        }
        assertNull(PCStore.appLink("android.intent.action.MAIN", pair, STORE, saved, "https://shed.example"));
        // a build that pairs with no origin, or with another, does not take it
        assertNull(PCStore.appLink("android.intent.action.VIEW", pair, STORE, saved, ""));
        assertNull(PCStore.appLink("android.intent.action.VIEW", pair, STORE, saved, "https://other.example"));
        // the hosted shell's PCs are found as before, not through the saved list
        assertEquals(STORE + "/s/0123456789abcdef0123456789abcdef/?pane=w1", PCStore.appLink("android.intent.action.VIEW", STORE + "/s/0123456789abcdef0123456789abcdef/?pane=w1", STORE, saved, "https://shed.example"));
        assertNull(PCStore.savedKeyOf(STORE + "/s/0123456789abcdef0123456789abcdef/?pane=w1", saved));
    }

    @After
    public void stop() throws IOException {
        for (ServerSocket server : servers) server.close();
    }

    @Test
    public void anPastirServerOfAnyVersionOrTheHostedAppIsPastir() throws IOException {
        assertEquals("pastir", check(serve(200, null, PASTIR) + "/?pair=123456").kind);
        assertEquals("pastir", check(serve(200, null, "{\"ok\":true,\"herdr\":{\"version\":\"0.4\"},\"auth\":{\"required\":false,\"authenticated\":true}}") + "/").kind);
        String shell = "<!doctype html><html><head><meta name=\"pastir-shell\" content=\"relay\" /></head></html>";
        assertEquals("pastir", check(serve(200, null, shell) + "/").kind);
        requestLines.clear();
        String copy = servePaths(null, shell);
        assertEquals("pastir", check(copy + "/s/0123456789abcdef0123456789abcdef/#offer=abc").kind);
        assertEquals(java.util.Arrays.asList("GET /api/health?scope=bridge HTTP/1.1", "GET /s/0123456789abcdef0123456789abcdef/ HTTP/1.1"), requestLines);
    }

    @Test
    public void anotherWebServerIsNotPastirAndItsPageIsAskedWithoutThePairingCode() throws IOException {
        requestLines.clear();
        PCStore.Check page = check(servePaths(null, "<!doctype html><title>Router</title>") + "/?pair=123456");
        assertEquals("not-pastir", page.kind);
        assertEquals("HTTP 404", page.detail);
        assertEquals(java.util.Arrays.asList("GET /api/health?scope=bridge HTTP/1.1", "GET / HTTP/1.1"), requestLines);
        assertEquals("unsure", check(serve(200, null, "{\"ok\":true}") + "/").kind);
    }

    @Test
    public void anAnswerThatDoesNotTellIsLeftToTheWebView() throws IOException {
        // Pastir stopped behind tailscale serve (502), a proxy or WAF that turns the probe away, a rate limit
        for (int status : new int[] {401, 403, 429, 500, 502, 503}) {
            PCStore.Check found = check(serve(status, null, "") + "/");
            assertEquals(status + "", "unsure", found.kind);
            assertEquals("HTTP " + status, found.detail);
            assertTrue(found.opens());
        }
        assertEquals("unsure", check(servePaths(null, null) + "/").kind);
    }

    @Test
    public void aConnectionThatFailsAtOnceIsRefusedUnlessTheHostCannotBeReached() {
        long later = System.nanoTime() + 60_000_000_000L;
        // Android's HttpURLConnection, for a closed port: no errno in the message, no cause
        assertEquals("refused", PCStore.failureKind(new java.net.ConnectException("Failed to connect to /192.168.0.10:7317"), later));
        IOException off = new java.net.ConnectException("Failed to connect to /192.168.0.11:7317");
        off.initCause(new java.net.NoRouteToHostException("connect failed: EHOSTUNREACH (No route to host)"));
        assertEquals("no-answer", PCStore.failureKind(off, later));
        assertEquals("no-answer", PCStore.failureKind(new java.net.ConnectException("connect failed: ENETUNREACH (Network is unreachable)"), later));
        assertEquals("timeout", PCStore.failureKind(new java.net.SocketTimeoutException("timeout"), later));
        assertEquals("unknown-host", PCStore.failureKind(new java.net.UnknownHostException("my-pc"), later));
    }

    @Test
    public void onlyTheLatestOpenNotCancelledGoesOn() {
        PCStore.Openings openings = new PCStore.Openings();
        int first = openings.start();
        int second = openings.start();
        assertFalse(openings.current(first));
        assertTrue(openings.current(second));
        openings.cancel();
        assertFalse(openings.current(second));
        assertTrue(openings.current(openings.start()));
    }

    @Test
    public void aRedirectIsLeftToTheWebView() throws IOException {
        PCStore.Check signIn = check(serve(302, "https://team.cloudflareaccess.com/login", "") + "/");
        assertEquals("in-front", signIn.kind);
        assertTrue(signIn.opens());
    }

    @Test
    public void aProxyServingItsLoginPageWithStatus200IsLeftToTheWebView() throws IOException {
        String login = "<!doctype html><title>Sign in</title><form><input type=\"password\"></form>";
        PCStore.Check signIn = check(servePaths(login, login) + "/");
        assertEquals("unsure", signIn.kind);
        assertTrue(signIn.opens());
        assertTrue(signIn.unverified);
    }

    @Test
    public void eachProbeSendsOnlyCookiesForItsOwnPath() throws IOException {
        String pc = servePaths(null, "<meta name=\"pastir-shell\">");
        String page = pc + "/pc/console";
        PCStore.Check result = PCStore.check(page, request -> {
            if (request.equals(pc + "/api/health?scope=bridge")) return "health_session=health";
            if (request.equals(page)) return "page_session=page";
            return null;
        }, PCStore.PROBE_BUDGET_MS);
        assertEquals("pastir", result.kind);
        assertEquals(java.util.Arrays.asList("health_session=health", "page_session=page"), cookieHeaders);
    }

    @Test
    public void saysWhyNoAnswerCame() throws IOException {
        ServerSocket closed = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        int port = closed.getLocalPort();
        closed.close();
        assertEquals("refused", check("http://127.0.0.1:" + port + "/").kind);
        assertEquals("unknown-host", check("http://no-such-pc.invalid:7317/").kind);
        PCStore.Check slow = PCStore.check(serveSlowly(true) + "/", request -> null, 300);
        assertEquals("timeout", slow.kind);
        assertFalse(slow.opens());
    }

    @Test
    public void anOriginThatAnswersAsPastirIsPastir() throws IOException {
        String pastir = serve(200, null, PASTIR);
        assertEquals(pastir, probe(pastir + "/?pair=123456"));
        assertEquals(Collections.singletonList("GET /api/health?scope=bridge HTTP/1.1"), requestLines);
    }

    @Test
    public void followsRedirectsOfItsQuestionToThePastirServer() throws IOException {
        String pastir = serve(200, null, PASTIR);
        String upgrade = serve(301, pastir + "/api/health?scope=bridge", "");
        List<String> path = new ArrayList<>();
        assertEquals(pastir, PCStore.pastirOrigin(upgrade + "/", PCStore.PROBE_BUDGET_MS, path));
        assertEquals(java.util.Arrays.asList(upgrade, pastir), path);
    }

    @Test
    public void followsAtMostFiveRedirects() throws IOException {
        String pastir = serve(200, null, PASTIR);
        assertEquals(pastir, probe(redirecting(PCStore.MAX_REDIRECTS, pastir) + "/"));
        assertNull(probe(redirecting(PCStore.MAX_REDIRECTS + 1, pastir) + "/"));
    }

    @Test
    public void aSignInPageOrAnotherSiteIsNotPastir() throws IOException {
        assertNull(probe(serve(200, null, "<!doctype html><title>Sign in</title>") + "/login"));
        assertNull(probe(serve(200, null, "{\"ok\":true}") + "/"));
        assertNull(probe(serve(200, null, "{\"ok\":true,\"auth\":{}}") + "/"));
        assertNull(probe(serve(200, null, "{\"ok\":\"true\",\"auth\":{},\"bridge_protocol\":1}") + "/"));
        assertNull(probe(serve(401, null, PASTIR) + "/"));
        String signIn = serve(200, null, "<!doctype html><title>Sign in</title>");
        assertNull(probe(serve(302, signIn + "/login?next=/", "") + "/"));
    }

    @Test
    public void onlyABridgeProtocolThisAppKnowsIsPastir() throws IOException {
        for (String version : new String[] {"-1", "0", "0.5", "1.0", "1e0", "2", "\"1\"", "true", "null", "99999999999999999999"}) {
            assertNull(version, probe(serve(200, null, "{\"ok\":true,\"auth\":{},\"bridge_protocol\":" + version + "}") + "/"));
        }
    }

    @Test
    public void anAnswerThatIsNotStrictJsonIsNotPastir() throws IOException {
        assertNull(probe(serve(200, null, "{ok:true,auth:{},bridge_protocol:1}") + "/"));
        assertNull(probe(serve(200, null, PASTIR + "trailing non-JSON") + "/"));
        assertNull(probe(serve(200, null, PASTIR + PASTIR) + "/"));
        assertNull(probe(serve(200, null, "{\"ok\":false,\"ok\":true,\"auth\":{},\"bridge_protocol\":1}") + "/"));
        assertNull(probe(serve(200, null, "{'ok':true,'auth':{},'bridge_protocol':1}") + "/"));
        assertNull(probe(serve(200, null, "{\"ok\":true,\"auth\":{},\"bridge_protocol\":1,}") + "/"));
        // a JSON escape takes ASCII hex digits only, not fullwidth ones
        assertNull(probe(serve(200, null, "{\"\\u\uFF10\uFF10\uFF16\uFF46\\u\uFF10\uFF10\uFF16\uFF42\":true,\"auth\":{},\"bridge_protocol\":1}") + "/"));
        String escaped = serve(200, null, "{\"\\u006f\\u006B\":true,\"auth\":{},\"bridge_protocol\":1}");
        assertEquals(escaped, probe(escaped + "/"));
        // nested deeper than the stack would take, inside the size limit
        assertNull(probe(serve(200, null, "[".repeat(60000)) + "/"));
        byte[] start = "{\"ok\":true,\"auth\":{},\"bridge_protocol\":1,\"x\":\"".getBytes(StandardCharsets.UTF_8);
        byte[] malformed = java.util.Arrays.copyOf(start, start.length + 3);
        malformed[start.length] = (byte) 0xFF;
        malformed[start.length + 1] = '"';
        malformed[start.length + 2] = '}';
        assertNull(probe(serve(200, null, malformed) + "/"));
        String pastir = serve(200, null, " \n" + PASTIR + "\r\n");
        assertEquals(pastir, probe(pastir + "/"));
    }

    @Test
    public void theWayToPastirNeverGoesOverPublicHttpOrFromHttpsToHttp() {
        assertEquals("http://pc.example.com", PCStore.insecureHop("https://pc.example.com", Collections.singletonList("http://pc.example.com")));
        assertEquals("http://100.64.0.2", PCStore.insecureHop("https://pc.tail1234.ts.net", Collections.singletonList("http://100.64.0.2")));
        assertEquals("http://public.example.com", PCStore.insecureHop("http://100.64.0.1", java.util.Arrays.asList("https://candidate.example.com", "http://public.example.com")));
        assertEquals("http://203.0.113.5:7421", PCStore.insecureHop("http://100.64.0.1", Collections.singletonList("http://203.0.113.5:7421")));
        assertNull(PCStore.insecureHop("http://100.64.0.1", Collections.singletonList("http://pc.tail1234.ts.net:7421")));
        assertNull(PCStore.insecureHop("http://192.168.1.5", Collections.singletonList("http://mypc.local:7421")));
        assertNull(PCStore.insecureHop("http://10.0.2.2:7491", Collections.singletonList("http://localhost:7492")));
        assertNull(PCStore.insecureHop("http://100.64.0.1", Collections.singletonList("https://pc.example.com")));
        assertNull(PCStore.insecureHop("https://a.example.com", java.util.Arrays.asList("https://b.example.com", "https://c.example.com:8443")));
    }

    @Test
    public void aSignInInFrontOfThePcIsRefusedOnlyOverInsecureHttp() {
        List<String> probed = Collections.singletonList("https://team.cloudflareaccess.com");
        assertNull(PCStore.refusedHop("https://pastir.example.com", "https://team.cloudflareaccess.com/cdn-cgi/access/login", null, probed));
        assertNull(PCStore.refusedHop("http://100.64.0.1", "http://auth.tail1234.ts.net/sign_in", null, Collections.emptyList()));
        assertEquals("http://team.example.com", PCStore.refusedHop("https://pastir.example.com", "http://team.example.com/login", null, Collections.emptyList()));
        assertEquals("http://auth.example.com", PCStore.refusedHop("http://100.64.0.1", "http://auth.example.com/sign_in", null, Collections.emptyList()));
        // an address with no origin Java can read (an underscore in the host) is refused, not a crash
        assertEquals("https://auth_server.corp.example/login", PCStore.refusedHop("https://pastir.example.com", "https://auth_server.corp.example/login", null, Collections.emptyList()));
        assertNull(PCStore.refusedHop("http://100.64.0.1", "https://pc.example.com/", "https://pc.example.com", Collections.singletonList("https://pc.example.com")));
        assertEquals("http://pc.example.com", PCStore.refusedHop("https://a.example.com", "https://b.example.com/", "http://pc.example.com", java.util.Arrays.asList("https://b.example.com", "http://pc.example.com")));
    }

    @Test
    public void publicHttpIsWhatTheConnectScreenWarnsAbout() {
        // a number in any form but a plain dotted quad is some IPv4 address to the web view, never judged private
        for (String warned : new String[] {"http://8.8.8.8", "http://172.15.0.1", "http://100.128.0.1", "http://[2001:db8::1]", "http://pc.example.com", "http://134744072:7421", "http://010.0.0.1", "http://0x8.8.8.8", "http://10.0.0.256", "http://134217729", "http://0x08000001"}) {
            assertTrue(warned, PCStore.publicHttp(warned));
        }
        for (String quiet : new String[] {"https://8.8.8.8", "http://10.1.2.3", "http://127.0.0.1:7421", "http://172.16.0.1", "http://192.168.0.9", "http://169.254.1.1", "http://100.64.0.1", "http://[::1]", "http://[fd7a:115c:a1e0::1]", "http://[fe80::1]", "http://pc", "http://localhost:7492", "http://pc.tail1234.ts.net", "http://pc.local", "http://pc.lan", "http://pc.home.arpa", "http://pc.internal"}) {
            assertFalse(quiet, PCStore.publicHttp(quiet));
        }
    }

    @Test
    public void aLoopIsNotPastir() throws IOException {
        String self = serve(302, "/api/health?scope=bridge", "");
        assertNull(probe(self + "/"));
    }

    @Test
    public void anAnswerThatNeverEndsIsNotPastirOnceTheBudgetIsSpent() throws IOException {
        assertNull(PCStore.pastirOrigin(serveSlowly(false) + "/", 300, new ArrayList<>()));
        assertNull(PCStore.pastirOrigin(serveSlowly(true) + "/", 300, new ArrayList<>()));
    }

    @Test
    public void anAddressNobodyAnswersOrThatIsNotHttpIsNotPastir() throws IOException {
        ServerSocket closed = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        int port = closed.getLocalPort();
        closed.close();
        assertNull(probe("http://127.0.0.1:" + port + "/"));
        assertNull(probe("intent://scan/#Intent;scheme=zxing;end"));
    }

    @Test
    public void aRelayPcIsKeyedByItsScopeAndAnOldOriginKeyStillWorks() {
        String scope = "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/";
        String offer = scope + "#offer=eyJ2IjoxfQ";
        assertEquals(scope, PCStore.scopeKey(scope, offer));
        assertEquals(scope, PCStore.scopeKey(scope, scope));
        assertNull(PCStore.scopeKey(scope, "https://evil.example/s/0123456789abcdef0123456789abcdef/#offer=x"));
        assertNull(PCStore.scopeKey("https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef", offer));
        assertNull(PCStore.scopeKey(scope + "?x=1", offer));
        assertNull(PCStore.scopeKey("https://app.pastir.invalid/", offer));
        assertNull(PCStore.scopeKey(scope, "https://app.pastir.invalid/s/fedcba9876543210fedcba9876543210/"));

        assertTrue(PCStore.belongs(offer, scope));
        assertTrue(PCStore.belongs("https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef", scope));
        assertFalse(PCStore.belongs("https://app.pastir.invalid/s/fedcba9876543210fedcba9876543210/", scope));
        assertFalse(PCStore.belongs("https://app.pastir.invalid/", scope));
        assertTrue(PCStore.belongs("https://pc.tail1234.ts.net/settings?x=1", "https://pc.tail1234.ts.net"));
        assertFalse(PCStore.belongs("https://pc.tail1234.ts.net:8443/", "https://pc.tail1234.ts.net"));
        assertEquals("https://pc.tail1234.ts.net", PCStore.origin("https://pc.tail1234.ts.net"));
        assertEquals("https://app.pastir.invalid", PCStore.origin(scope));
    }

    @Test
    public void aRelayLinkThatResolvesOutsideItsScopeIsRefused() {
        String scope = "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/";
        String other = "fedcba9876543210fedcba9876543210/";
        for (String escape : new String[] {
            scope + "../" + other,
            scope + "../../outside/",
            scope + "./x",
            scope + "%2e%2e/" + other,
            scope + "%2E%2E/" + other,
            scope + ".%2e/" + other,
            scope + "%252e%252e/" + other,
            scope + "..%2f" + other,
            scope + "x%2F..%2F..%2F" + other,
            scope + "..%5c" + other,
            scope + "x\\..\\..\\" + other,
            scope + "%zz",
        }) {
            assertNull(escape, PCStore.scopeKey(scope, escape));
            assertFalse(escape, PCStore.belongs(escape, scope));
        }
        assertFalse(PCStore.belongs("https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef0/", scope));
        assertNull(PCStore.scopeKey("https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef", scope + "#offer=x"));
        assertNull(PCStore.scopeKey("https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/../" + other, scope));
        assertEquals(scope, PCStore.scopeKey(scope, scope + "~render?x=1#offer=eyJ2IjoxfQ"));
        assertTrue(PCStore.belongs(scope + "deep/er/page.v2..html", scope));
        assertTrue(PCStore.belongs(scope + "caf%C3%A9/", scope));
        assertTrue(PCStore.belongs("https://pc.tail1234.ts.net/a/../b", "https://pc.tail1234.ts.net"));
    }

    @Test
    public void cleanPathKeepsOnlyPathsABrowserLoadsAsWritten() {
        assertEquals("/s/a/b.c/", PCStore.cleanPath("/s/a/b.c/"));
        assertEquals("", PCStore.cleanPath(""));
        for (String bad : new String[] {"/..", "/.", "/a/%2e", "/a/%252E%252e/", "/a%2fb", "/a%5Cb", "/a\\b", "/a%", "/a%2", "/a%C3"}) {
            assertNull(bad, PCStore.cleanPath(bad));
        }
    }

    @Test
    public void theStartPathKeepsAPairingLinkOrOfferAndElseOpensThePcsScopeOrRoot() {
        String scope = "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/";
        assertEquals("/s/0123456789abcdef0123456789abcdef/#offer=eyJ2IjoxfQ", PCStore.startPath(scope + "#offer=eyJ2IjoxfQ", scope));
        assertEquals("/s/0123456789abcdef0123456789abcdef/", PCStore.startPath(null, scope));
        // a link with the default port written out keeps its offer: the app saved its PC under the scope without the port
        String explicit = "https://app.pastir.invalid:443/s/0123456789abcdef0123456789abcdef/#offer=eyJ2IjoxfQ";
        assertEquals(scope, PCStore.appScope(explicit, STORE));
        assertEquals("/s/0123456789abcdef0123456789abcdef/#offer=eyJ2IjoxfQ", PCStore.startPath(explicit, PCStore.appScope(explicit, STORE)));
        assertEquals("/s/0123456789abcdef0123456789abcdef/#offer=eyJ2IjoxfQ", PCStore.startPath("https://APP.pastir.invalid/s/0123456789abcdef0123456789abcdef/#offer=eyJ2IjoxfQ", scope));
        assertEquals("/s/0123456789abcdef0123456789abcdef/", PCStore.startPath("https://app.pastir.invalid:8443/s/0123456789abcdef0123456789abcdef/#offer=eyJ2IjoxfQ", scope));
        assertEquals("/", PCStore.startPath(null, "https://pc.tail1234.ts.net"));
        assertEquals("/?pair=123456", PCStore.startPath("https://pc.tail1234.ts.net/?pair=123456", "https://pc.tail1234.ts.net"));
        assertEquals("/", PCStore.startPath("https://other.example/?pair=123456", "https://pc.tail1234.ts.net"));
    }

    @Test
    public void theStartKeepsAPairingLinksCodeOnThePastirOrigin() {
        assertEquals("https://pc.example.com/?pair=123456", PCStore.startOn("https://pc.example.com", "http://100.64.0.1/?pair=123456"));
        assertEquals("https://pc.example.com/", PCStore.startOn("https://pc.example.com", "http://100.64.0.1"));
    }

    @Test
    public void takesOnlyAViewOfAPcOnTheHostedShellAsAnAppLink() {
        String scope = "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/";
        String offer = scope + "#offer=eyJ2IjoxfQ";
        for (String link : new String[] {
            offer,
            scope,
            "https://APP.pastir.invalid:443/s/0123456789abcdef0123456789abcdef",
            scope + "#read=%2Fhome%2Fa.md&machine=local",
            scope + "?pane=w1%3Ap1",
        }) {
            assertEquals(link, PCStore.appLink("android.intent.action.VIEW", link, STORE));
            assertEquals(link, scope, PCStore.appScope(link, STORE));
        }
        assertNull(PCStore.appLink("android.intent.action.MAIN", offer, STORE));
        assertNull(PCStore.appLink("android.intent.action.VIEW", null, STORE));
        for (String other : new String[] {
            "http://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/",
            "https://app.pastir.invalid:8443/s/0123456789abcdef0123456789abcdef/",
            "https://app.pastir.invalid.evil.example/s/0123456789abcdef0123456789abcdef/",
            "https://app.pastir.invalid/",
            "https://app.pastir.invalid/sx/",
            "https://app.pastir.invalid/s/not-a-pc",
            "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/sw.js",
            "pastir://account/callback?code=1",
            "https://app.pastir.invalid/s/ bad",
        }) assertNull(other, PCStore.appLink("android.intent.action.VIEW", other, STORE));
    }

    @Test
    public void opensATappedAlertOnItsPaneInThePcThatSentIt() {
        String scope = "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/";
        String id = "0123456789abcdef0123456789abcdef";
        String home = "http://desktop.lan:7317";
        java.util.List<String> saved = java.util.Arrays.asList(home, scope, "https://laptop.example.ts.net");
        assertArrayEquals(new String[] { home, home + "/?machine=local&ws=w1&pane=w1%3Ap1&view=chat" },
            PCStore.alertLink(saved, home, id, null, "w1", "w1:p1", STORE));
        assertArrayEquals(new String[] { home, home + "/?machine=build%20box&pane=w2%3Ap3&view=chat" },
            PCStore.alertLink(saved, home, null, "build box", null, "w2:p3", STORE));
        assertArrayEquals(new String[] { scope, scope + "#machine=local&ws=w1&pane=w1%3Ap1&view=chat" },
            PCStore.alertLink(saved, "https://app.pastir.invalid", id, "local", "w1", "w1:p1", STORE));
        assertArrayEquals(new String[] { scope, scope + "#machine=local&pane=w1%3Ap1&view=chat" },
            PCStore.alertLink(saved, null, id, null, null, "w1:p1", STORE));
        assertEquals("https://laptop.example.ts.net", PCStore.alertLink(saved, "https://laptop.example.ts.net", id, null, null, "w1:p1", STORE)[0]);
        assertNull(PCStore.alertLink(saved, home, id, null, null, null, STORE));
        assertNull(PCStore.alertLink(saved, home, id, null, null, "", STORE));
        assertNull(PCStore.alertLink(saved, "http://forgotten.lan:7317", null, null, null, "w1:p1", STORE));
        assertNull(PCStore.alertLink(saved, null, "fedcba9876543210fedcba9876543210", null, null, "w1:p1", STORE));
        assertNull(PCStore.alertLink(saved, null, "../evil", null, null, "w1:p1", STORE));
        assertNull(PCStore.alertLink(saved, null, null, null, null, "w1:p1", STORE));
        // a relay ID never moves an alert from a saved address to the hosted shell
        assertNull(PCStore.alertLink(java.util.Collections.singletonList(scope), "http://forgotten.lan:7317", id, null, null, "w1:p1", STORE));
        java.util.List<String> withList = java.util.Arrays.asList(home, scope, "https://app.pastir.invalid");
        assertArrayEquals(new String[] { scope, scope + "#machine=local&pane=w1%3Ap1&view=chat" },
            PCStore.alertLink(withList, "https://app.pastir.invalid", id, null, null, "w1:p1", STORE));
    }

    @Test
    public void handsATappedAlertToTheOpenPageOfItsPcAndOpensAnyOtherPc() throws Exception {
        String scope = "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/";
        String id = "0123456789abcdef0123456789abcdef";
        String home = "http://desktop.lan:7317";
        String laptop = "https://laptop.example.ts.net";
        java.util.List<String> saved = java.util.Arrays.asList(home, scope, laptop, "https://app.pastir.invalid");
        PCStore.AlertTap same = PCStore.alertTap(saved, home, home + "/?machine=local&pane=w1%3Ap0", home, id, null, "w1", "w1:p1", STORE);
        assertNull(same.address);
        org.json.JSONObject selection = new org.json.JSONObject(same.selection);
        assertEquals("select-pane", selection.getString("type"));
        assertEquals("w1:p1", selection.getString("pane_id"));
        assertEquals("local", selection.getString("machine_id"));
        assertEquals("chat", selection.getString("view"));
        assertEquals("w1", selection.getString("workspace_id"));
        // a relay PC's page at its scope too; the values reach the page as they came, whatever they hold
        String odd = "p\"); alert(1); //\u2028</script>";
        PCStore.AlertTap relay = PCStore.alertTap(saved, scope, scope + "#machine=local", "https://app.pastir.invalid", id, "build box", null, odd, STORE);
        assertNull(relay.address);
        org.json.JSONObject relaySelection = new org.json.JSONObject(relay.selection);
        assertEquals(odd, relaySelection.getString("pane_id"));
        assertEquals("build box", relaySelection.getString("machine_id"));
        assertFalse(relaySelection.has("workspace_id"));
        PCStore.AlertTap other = PCStore.alertTap(saved, laptop, laptop + "/", home, id, null, "w1", "w1:p1", STORE);
        assertNull(other.selection);
        assertEquals(home, other.pc);
        assertEquals(home + "/?machine=local&ws=w1&pane=w1%3Ap1&view=chat", other.address);
        for (String shown : new String[] { null, "https://sso.example.com/login", scope }) {
            PCStore.AlertTap opened = PCStore.alertTap(saved, home, shown, home, id, null, null, "w1:p1", STORE);
            assertNull(shown, opened.selection);
            assertEquals(home + "/?machine=local&pane=w1%3Ap1&view=chat", opened.address);
        }
        assertNull(PCStore.alertTap(saved, home, home + "/", "http://forgotten.lan:7317", null, null, null, "w1:p1", STORE));
        assertNull(PCStore.alertTap(saved, home, home + "/", home, id, null, null, null, STORE));
    }

    @Test
    public void handsATappedAlertOnlyToAnAppPageAndOpensItsAddressOverAReaderOrAFile() {
        String scope = "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/";
        String id = "0123456789abcdef0123456789abcdef";
        String home = "http://desktop.lan:7317";
        java.util.List<String> saved = java.util.Arrays.asList(home, scope);
        String homeAddress = home + "/?machine=local&pane=w1%3Ap1&view=chat";
        String scopeAddress = scope + "#machine=local&pane=w1%3Ap1&view=chat";
        for (String shown : new String[] {
            home, home + "/", home + "/index.html", home + "/?machine=local&pane=w1%3Ap0", home + "/?read=", home + "/?read=+%20%C2%A0",
            home + "/#read=notes.md",
        }) {
            PCStore.AlertTap tap = PCStore.alertTap(saved, home, shown, home, null, null, null, "w1:p1", STORE);
            assertNotNull(shown, tap.selection);
            assertNull(shown, tap.address);
        }
        for (String shown : new String[] { scope, scope + "#machine=local&pane=w1%3Ap0", scope + "?machine=local#read=notes.md" }) {
            assertNotNull(shown, PCStore.alertTap(saved, scope, shown, "https://app.pastir.invalid", id, null, null, "w1:p1", STORE).selection);
        }
        for (String shown : new String[] {
            home + "/?read=notes.md", home + "/?machine=local&read=docs%2Fa.md", home + "/?%72ead=notes.md",
            home + "/api/file?path=a.html", home + "/ws", home + "/social-preview.png", home + "/notes.md",
        }) {
            PCStore.AlertTap tap = PCStore.alertTap(saved, home, shown, home, null, null, null, "w1:p1", STORE);
            assertNull(shown, tap.selection);
            assertEquals(shown, homeAddress, tap.address);
        }
        for (String shown : new String[] { scope + "#read=notes.md", scope + "#machine=local&read=a.md", scope + "?read=notes.md" }) {
            PCStore.AlertTap tap = PCStore.alertTap(saved, scope, shown, "https://app.pastir.invalid", id, null, null, "w1:p1", STORE);
            assertNull(shown, tap.selection);
            assertEquals(shown, scopeAddress, tap.address);
        }
    }

    @Test
    public void pairsOnlyFromAPcsScopeOrItsOfferAndOpensAnyOtherLinkAsAView() {
        String scope = "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/";
        assertTrue(PCStore.pairingLink(scope));
        assertTrue(PCStore.pairingLink(scope + "#offer=eyJ2IjoxfQ"));
        assertTrue(PCStore.pairingLink(scope + "#sign-in=github"));
        assertFalse(PCStore.pairingLink(scope + "#sign-in=github&read=a.md"));
        assertFalse(PCStore.pairingLink(scope + "#sign-in="));
        assertFalse(PCStore.pairingLink(scope + "#read=%2Fhome%2Fa.md&machine=local"));
        assertFalse(PCStore.pairingLink(scope + "#machine=local&pane=w1%3Ap1"));
        assertFalse(PCStore.pairingLink(scope + "?pane=w1%3Ap1"));
        assertFalse(PCStore.pairingLink(scope + "?pair=1#offer=eyJ2IjoxfQ"));
    }

    @Test
    public void opensAPairingLinkInPlaceOnlyOverTheHostedShell() {
        assertTrue(PCStore.showsHostedShell("https://app.pastir.invalid", STORE));
        assertTrue(PCStore.showsHostedShell("https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/", STORE));
        assertFalse(PCStore.showsHostedShell(null, STORE));
        assertFalse(PCStore.showsHostedShell("http://desktop.lan:7317", STORE));
        assertFalse(PCStore.showsHostedShell("https://app.pastir.invalid.evil.example", STORE));
        assertFalse(PCStore.showsHostedShell("http://app.pastir.invalid", STORE));
        assertTrue(PCStore.showsHostedShell("https://app.pastir.invalid:443", STORE));
        assertTrue(PCStore.showsHostedShell("https://APP.pastir.invalid:443/s/0123456789abcdef0123456789abcdef/", STORE));
        assertFalse(PCStore.showsHostedShell("https://app.pastir.invalid:8443", STORE));
        assertFalse(PCStore.showsHostedShell("http://app.pastir.invalid:443", STORE));
    }

    @Test
    public void aBuildForAnotherHostedOriginTakesThatOriginAndNotTheStoreOnes() {
        String preview = "https://pastir.invalid";
        String id = "0123456789abcdef0123456789abcdef";
        String scope = preview + "/s/" + id + "/";
        assertTrue(PCStore.showsHostedShell(preview, preview));
        assertTrue(PCStore.showsHostedShell(scope, preview));
        assertFalse(PCStore.showsHostedShell(STORE, preview));
        assertFalse(PCStore.showsHostedShell("http://pastir.invalid", preview));
        assertEquals(scope, PCStore.appScope(scope + "#offer=eyJ2IjoxfQ", preview));
        assertEquals(scope, PCStore.appScope("https://pastir.invalid:443/s/" + id, preview));
        assertEquals(scope + "#offer=eyJ2IjoxfQ", PCStore.appLink("android.intent.action.VIEW", scope + "#offer=eyJ2IjoxfQ", preview));
        assertNull(PCStore.appLink("android.intent.action.VIEW", STORE + "/s/" + id + "/#offer=eyJ2IjoxfQ", preview));
        assertNull(PCStore.appScope(preview + "/s/not-a-pc", preview));
        String home = "http://desktop.lan:7317";
        java.util.List<String> saved = java.util.Arrays.asList(home, scope, preview);
        assertArrayEquals(new String[] { scope, scope + "#machine=local&pane=w1%3Ap1&view=chat" },
            PCStore.alertLink(saved, preview, id, null, null, "w1:p1", preview));
        assertArrayEquals(new String[] { home, home + "/?machine=local&pane=w1%3Ap1&view=chat" },
            PCStore.alertLink(java.util.Arrays.asList(home, STORE), home, id, null, null, "w1:p1", preview));
        assertNull(PCStore.alertLink(java.util.Arrays.asList(STORE + "/s/" + id + "/"), null, id, null, null, "w1:p1", preview));
        assertNull(PCStore.alertTap(java.util.Arrays.asList(STORE + "/s/" + id + "/"), null, null, STORE, id, null, null, "w1:p1", preview));
        // a hosted origin on a port of its own: that port, and no other
        String local = "https://shell.example.ts.net:8443";
        assertEquals(local + "/s/" + id + "/", PCStore.appScope(local + "/s/" + id + "/", local));
        assertNull(PCStore.appScope("https://shell.example.ts.net/s/" + id + "/", local));
        assertTrue(PCStore.showsHostedShell(local + "/", local));
        assertFalse(PCStore.showsHostedShell("https://shell.example.ts.net", local));
    }

    @Test
    public void theBuildsHostedOriginIsTheOneBuildWebWroteElseTheStoreOne() throws IOException {
        // app/scripts/hosted-origin.ts writes it from PASTIR_APP_URL; the JVM tests run in app/android/app
        java.io.File written = new java.io.File("hosted-origin.properties");
        java.util.Properties build = new java.util.Properties();
        if (written.isFile()) {
            try (java.io.FileInputStream in = new java.io.FileInputStream(written)) {
                build.load(in);
            }
        }
        assertEquals(build.getProperty("appOrigin", STORE), BuildConfig.APP_ORIGIN);
    }

    @Test
    public void aPageThatFinishesLoadingKeepsTheStartOfAnotherPcThatCameMeanwhile() {
        String a = "https://app.pastir.invalid/s/0123456789abcdef0123456789abcdef/";
        String b = "https://app.pastir.invalid/s/fedcba9876543210fedcba9876543210/";
        String before = PCStore.pendingStart;
        try {
            PCStore.pendingStart = b + "#offer=eyJ2IjoxfQ";
            PCStore.startLoaded(a);
            assertEquals(b + "#offer=eyJ2IjoxfQ", PCStore.pendingStart);
            PCStore.startLoaded(b);
            assertNull(PCStore.pendingStart);
            PCStore.pendingStart = a + "#offer=eyJ2IjoxfQ";
            PCStore.startLoaded(a);
            assertNull(PCStore.pendingStart);
        } finally {
            PCStore.pendingStart = before;
        }
    }

    @Test
    public void theCoverTakesWhatIsLeftOfACheckJustDoneButNotADeadlineLeftFromLongAgo() {
        long full = PCStore.ANSWER_SECONDS * 1000L, now = 1_000_000L;
        assertEquals(full, PCStore.answerDelay(0, now));
        assertEquals(12_000L, PCStore.answerDelay(now + 12_000L, now));
        // a check that took nearly all of its time, or ran out a moment ago, still leaves the page its floor
        assertEquals(PCStore.PAGE_FLOOR_MS, PCStore.answerDelay(now + 1_000L, now));
        assertEquals(PCStore.PAGE_FLOOR_MS, PCStore.answerDelay(now - 2_000L, now));
        assertEquals(PCStore.PAGE_FLOOR_MS, PCStore.answerDelay(now - full, now));
        // a check that ended while the app was away, its opening never shown: a later opening gets the whole time
        assertEquals(full, PCStore.answerDelay(now - full - 1, now));
        assertEquals(full, PCStore.answerDelay(now - 10 * 60_000L, now));
    }

    @Test
    public void anotherPortOnThePcsHostIsAnotherOrigin() {
        String pc = "https://pc.example.ts.net";
        assertTrue(PCStore.sameOrigin(pc + "/files?x=1#top", pc));
        assertTrue(PCStore.sameOrigin("HTTPS://PC.example.ts.net:443/", pc));
        assertTrue(PCStore.sameOrigin(pc, "https://pc.example.ts.net:443"));
        assertTrue(PCStore.sameOrigin("http://pc.example.ts.net:80/", "http://pc.example.ts.net"));
        assertTrue(PCStore.sameOrigin("http://192.168.1.2:7317/a", "http://192.168.1.2:7317"));
        assertTrue(PCStore.sameOrigin("http://[::1]:80/", "http://[::1]"));
        assertFalse(PCStore.sameOrigin(pc + ":7231", pc));
        assertFalse(PCStore.sameOrigin(pc + ":7231/", pc + ":443"));
        assertFalse(PCStore.sameOrigin("http://192.168.1.2:3000/", "http://192.168.1.2:7317"));
        assertFalse(PCStore.sameOrigin("http://pc.example.ts.net", pc));
        assertFalse(PCStore.sameOrigin("https://pc.example.ts.net:80/", pc));
        assertFalse(PCStore.sameOrigin("https://other.example.ts.net", pc));
        assertFalse(PCStore.sameOrigin("https://pc.example.ts.net.evil.com", pc));
        assertFalse(PCStore.sameOrigin("pastir://pc.example.ts.net", "pastir://pc.example.ts.net"));
        assertFalse(PCStore.sameOrigin(null, pc));
    }
}
