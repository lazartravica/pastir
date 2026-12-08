package sh.pastir.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PastirAuthReturnTest {
    private static final String STATE = "s7Hq-2xK_9pL";

    @Test
    public void aSuccessInTheFragmentEndsTheWait() {
        assertTrue(PastirAuthPlugin.isOwnReturn("pastir://account/callback#code=c0de&state=" + STATE, STATE));
    }

    @Test
    public void aDenialInTheFragmentEndsTheWait() {
        assertTrue(PastirAuthPlugin.isOwnReturn("pastir://account/callback#error=access_denied&state=" + STATE, STATE));
    }

    @Test
    public void aSuccessInTheQueryFromAnOlderServiceEndsTheWait() {
        assertTrue(PastirAuthPlugin.isOwnReturn("pastir://account/callback?code=c0de&state=" + STATE, STATE));
    }

    @Test
    public void anotherSignInsStateIsLeftWaiting() {
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback#code=c0de&state=other", STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback?error=access_denied&state=other", STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback#code=c0de&state=other?state=" + STATE, STATE));
    }

    @Test
    public void anotherAddressIsIgnored() {
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/elsewhere#code=c0de&state=" + STATE, STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://other/callback#code=c0de&state=" + STATE, STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("https://account/callback#code=c0de&state=" + STATE, STATE));
    }

    @Test
    public void theFragmentIsReadBeforeTheQuery() {
        assertTrue(PastirAuthPlugin.isOwnReturn("pastir://account/callback?code=c0de&state=other#code=c0de&state=" + STATE, STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback?code=c0de&state=" + STATE + "#code=c0de&state=other", STATE));
    }

    @Test
    public void anEmptyFragmentFallsBackToTheQuery() {
        assertTrue(PastirAuthPlugin.isOwnReturn("pastir://account/callback?code=c0de&state=" + STATE + "#", STATE));
    }

    @Test
    public void anAddressWithNoFieldsIsIgnored() {
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback", STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback#", STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback?", STATE));
    }

    @Test
    public void theFirstStateNamedWins() {
        assertTrue(PastirAuthPlugin.isOwnReturn("pastir://account/callback#state=" + STATE + "&state=other&code=c0de", STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback#state=other&state=" + STATE + "&code=c0de", STATE));
    }

    @Test
    public void namesAndValuesArePercentDecoded() {
        assertTrue(PastirAuthPlugin.isOwnReturn("pastir://account/callback#co%64e=c0de&state=s%2Bq%3D", "s+q="));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback#code=c0de&state=s%2Bq%3D", "s%2Bq%3D"));
    }

    @Test
    public void aMalformedEscapeIsIgnored() {
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback#code=a%zzb&state=" + STATE, STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback#code=c0de&state=" + STATE + "%", STATE));
    }

    @Test
    public void aReturnWithNeitherCodeNorErrorIsIgnored() {
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback#state=" + STATE, STATE));
        assertFalse(PastirAuthPlugin.isOwnReturn("pastir://account/callback#code=c0de&state=" + STATE, null));
    }
}
