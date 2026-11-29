package io.cryptopulse.config;

import java.util.Arrays;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "cryptopulse")
public record AppProperties(
        String engineUrl,
        String jwtSecret,
        long jwtExpirationSeconds,
        String corsOrigins,
        AlertProperties alerts,
        RateLimitProperties rateLimit
) {
    public AppProperties {
        if (alerts == null) {
            alerts = new AlertProperties(30_000L, false);
        }
        if (rateLimit == null) {
            rateLimit = new RateLimitProperties(true, 3000, 15, 30, 45);
        }
    }

    public record AlertProperties(
            long pollIntervalMs,
            boolean allowLocalWebhooks
    ) {
        public AlertProperties {
            if (pollIntervalMs <= 0) {
                pollIntervalMs = 30_000L;
            }
        }
    }

    public record RateLimitProperties(
            boolean enabled,
            int readPerMinute,
            int computePerMinute,
            int backtestPerMinute,
            int writePerMinute
    ) {
        public RateLimitProperties {
            if (readPerMinute <= 0) readPerMinute = 3000;
            if (computePerMinute <= 0) computePerMinute = 15;
            if (backtestPerMinute <= 0) backtestPerMinute = 30;
            if (writePerMinute <= 0) writePerMinute = 45;
        }
    }

    public List<String> allowedOriginList() {
        if (corsOrigins == null || corsOrigins.isBlank()) {
            return List.of("http://localhost:4200");
        }
        return Arrays.stream(corsOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();
    }
}
