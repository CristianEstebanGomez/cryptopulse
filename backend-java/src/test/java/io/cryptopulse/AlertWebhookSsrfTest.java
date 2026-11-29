package io.cryptopulse;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.cryptopulse.config.AppProperties;
import io.cryptopulse.config.AppProperties.AlertProperties;
import io.cryptopulse.service.AlertWatchdogService;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class AlertWebhookSsrfTest {

    @Test
    void strictModeBlocksHttpLoopbackAndPrivateWebhookTargets() {
        AppProperties strictProps = new AppProperties(
                "http://localhost:8001",
                "secret",
                3600,
                "http://localhost:4200",
                new AlertProperties(30_000L, false),
                null
        );
        AlertWatchdogService service = new AlertWatchdogService(null, null, null, null, strictProps);

        assertThatThrownBy(() -> service.validateWebhookUrl("http://hooks.example.com/webhook"))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("HTTPS");

        assertThatThrownBy(() -> service.validateWebhookUrl("https://localhost:8443/hook"))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("blocked");

        assertThatThrownBy(() -> service.validateWebhookUrl("https://127.0.0.1/hook"))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("SSRF");

        assertThatThrownBy(() -> service.validateWebhookUrl("https://192.168.1.10/hook"))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("SSRF");
    }

    @Test
    void localWebhookOverrideAllowsEmbeddedHttpTestHarness() {
        AppProperties localProps = new AppProperties(
                "http://localhost:8001",
                "secret",
                3600,
                "http://localhost:4200",
                new AlertProperties(30_000L, true),
                null
        );
        AlertWatchdogService service = new AlertWatchdogService(null, null, null, null, localProps);

        assertThatCode(() -> service.validateWebhookUrl("http://localhost:9000/discord"))
                .doesNotThrowAnyException();
    }
}
