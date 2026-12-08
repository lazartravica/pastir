package sh.pastir.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import org.junit.Test;

public class PastirClipboardTest {
    @Test
    public void onlyBundledContentCanReadWithoutAnOriginBoundConfirmation() {
        String home = "https://app.pastir.invalid", pc = "http://desk.invalid:8080";
        assertEquals(PastirClipboardPlugin.Read.ALLOW, PastirClipboardPlugin.readPolicy(home, home, home));
        assertEquals(PastirClipboardPlugin.Read.CONFIRM, PastirClipboardPlugin.readPolicy(pc, pc, home));
        assertEquals(PastirClipboardPlugin.Read.CONFIRM, PastirClipboardPlugin.readPolicy(home, home, null));
        assertEquals(PastirClipboardPlugin.Read.DENY, PastirClipboardPlugin.readPolicy(pc, home, home));
        assertEquals(PastirClipboardPlugin.Read.DENY, PastirClipboardPlugin.readPolicy(pc, "http://desk.invalid", home));
        assertEquals(PastirClipboardPlugin.Read.DENY, PastirClipboardPlugin.readPolicy(null, home, home));
    }
    @Test
    public void validatesTextLengthAndPresence() {
        assertFalse(PastirClipboardPlugin.isValidText(null));
        assertTrue(PastirClipboardPlugin.isValidText(""));
        assertTrue(PastirClipboardPlugin.isValidText("hello terminal"));
        assertTrue(PastirClipboardPlugin.isValidText("a".repeat(PastirClipboardPlugin.MAX_TEXT_CHARS)));
        assertFalse(PastirClipboardPlugin.isValidText("a".repeat(PastirClipboardPlugin.MAX_TEXT_CHARS + 1)));
    }

    @Test
    public void readsStreamsUpToLimitAndRejectsOversizedPayloads() throws Exception {
        byte[] exact = new byte[] {1, 2, 3, 4};
        assertArrayEquals(exact, PastirClipboardPlugin.readBounded(new ByteArrayInputStream(exact), 4));
        assertNull(PastirClipboardPlugin.readBounded(new ByteArrayInputStream(exact), 3));
        assertArrayEquals(new byte[0], PastirClipboardPlugin.readBounded(new ByteArrayInputStream(new byte[0]), 4));
    }
}
