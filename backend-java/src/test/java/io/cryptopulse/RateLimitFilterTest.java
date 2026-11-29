package io.cryptopulse;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.cryptopulse.config.AppProperties;
import io.cryptopulse.config.AppProperties.AlertProperties;
import io.cryptopulse.config.AppProperties.RateLimitProperties;
import io.cryptopulse.security.RateLimitFilter;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class RateLimitFilterTest {

    @SuppressWarnings("unchecked")
    private static ObjectProvider<StringRedisTemplate> emptyRedisProvider() {
        return org.mockito.Mockito.mock(ObjectProvider.class);
    }

    @Test
    void throttlesComputeTierAfterConfiguredBurstAndSetsHeaders() throws Exception {
        AppProperties props = new AppProperties(
                "http://localhost:8001",
                "secret-value-over-32-characters-long",
                3600,
                "http://localhost:4200",
                new AlertProperties(30_000L, false),
                new RateLimitProperties(true, 100, 2, 10, 10)
        );
        RateLimitFilter filter = new RateLimitFilter(props, emptyRedisProvider(), new ObjectMapper());
        FilterChain chain = (req, res) -> {};

        for (int i = 0; i < 2; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/agent/analyze");
            req.setRemoteAddr("198.51.100.10");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertThat(res.getStatus()).isEqualTo(200);
            assertThat(res.getHeader("X-RateLimit-Limit")).isEqualTo("2");
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/api/v1/agent/analyze");
        blockedReq.setRemoteAddr("198.51.100.10");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        filter.doFilter(blockedReq, blockedRes, chain);

        assertThat(blockedRes.getStatus()).isEqualTo(429);
        assertThat(blockedRes.getHeader("Retry-After")).isEqualTo("60");
        assertThat(blockedRes.getContentAsString()).contains("RATE_LIMIT_EXCEEDED");
    }

    @Test
    void doesNotThrottleActuatorHealthProbes() throws Exception {
        AppProperties props = new AppProperties(
                "http://localhost:8001",
                "secret-value-over-32-characters-long",
                3600,
                "http://localhost:4200",
                new AlertProperties(30_000L, false),
                new RateLimitProperties(true, 1, 1, 1, 1)
        );
        RateLimitFilter filter = new RateLimitFilter(props, emptyRedisProvider(), new ObjectMapper());
        FilterChain chain = (req, res) -> {};

        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/actuator/health");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertThat(res.getStatus()).isEqualTo(200);
        }
    }
}
