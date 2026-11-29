package io.cryptopulse.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.cryptopulse.config.AppProperties;
import io.cryptopulse.config.AppProperties.RateLimitProperties;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private static final int MAX_LOCAL_BUCKETS = 4096;

    private record WindowCounter(long minuteBucket, AtomicInteger count) {}

    private final AppProperties properties;
    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;
    private final ConcurrentHashMap<String, WindowCounter> localCounters = new ConcurrentHashMap<>();

    public RateLimitFilter(
            AppProperties properties,
            ObjectProvider<StringRedisTemplate> redisProvider,
            ObjectMapper objectMapper
    ) {
        this.properties = properties;
        this.redisTemplate = redisProvider.getIfAvailable();
        this.objectMapper = objectMapper;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        if (HttpMethod.OPTIONS.matches(request.getMethod())) {
            return true;
        }
        return "/actuator/health".equals(path)
                || "/actuator/info".equals(path)
                || "/actuator/prometheus".equals(path);
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        RateLimitProperties cfg = properties.rateLimit();
        if (!cfg.enabled()) {
            filterChain.doFilter(request, response);
            return;
        }

        String path = request.getRequestURI();
        String method = request.getMethod();
        String tier;
        int limit;

        if (HttpMethod.POST.matches(method)
                && ("/api/v1/agent/analyze".equals(path) || "/api/v1/backtests/sweep".equals(path))) {
            tier = "compute";
            limit = cfg.computePerMinute();
        } else if (HttpMethod.POST.matches(method) && "/api/v1/backtests".equals(path)) {
            tier = "backtest";
            limit = cfg.backtestPerMinute();
        } else if (!HttpMethod.GET.matches(method)
                && (path.startsWith("/api/v1/portfolio")
                        || path.startsWith("/api/v1/alerts")
                        || path.startsWith("/api/v1/auth"))) {
            tier = "write";
            limit = cfg.writePerMinute();
        } else if (path.startsWith("/api/") || path.startsWith("/graphql")) {
            tier = "read";
            limit = cfg.readPerMinute();
        } else {
            filterChain.doFilter(request, response);
            return;
        }

        String clientIp = extractClientIp(request);
        long minute = Instant.now().getEpochSecond() / 60L;
        int currentCount = incrementCounter(tier, clientIp, minute);
        int remaining = Math.max(0, limit - currentCount);

        response.setHeader("X-RateLimit-Limit", String.valueOf(limit));
        response.setHeader("X-RateLimit-Remaining", String.valueOf(remaining));

        if (currentCount > limit) {
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setHeader("Retry-After", "60");
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.getWriter().write(objectMapper.writeValueAsString(Map.of(
                    "error", "RATE_LIMIT_EXCEEDED",
                    "message", "Rate limit exceeded for tier '" + tier + "'. Retry in up to 60 seconds.",
                    "tier", tier,
                    "limitPerMinute", limit,
                    "timestamp", Instant.now().toString()
            )));
            return;
        }

        filterChain.doFilter(request, response);
    }

    private int incrementCounter(String tier, String clientIp, long minute) {
        String key = "cp:rl:" + tier + ":" + clientIp + ":" + minute;
        if (redisTemplate != null) {
            try {
                Long val = redisTemplate.opsForValue().increment(key);
                if (val != null) {
                    if (val == 1L) {
                        redisTemplate.expire(key, Duration.ofSeconds(120));
                    }
                    return val.intValue();
                }
            } catch (Exception ignored) {
                // Fall back to bounded local counter if Redis is unavailable
            }
        }

        if (localCounters.size() > MAX_LOCAL_BUCKETS) {
            localCounters.entrySet().removeIf(e -> e.getValue().minuteBucket() < minute);
        }
        String localKey = tier + ":" + clientIp;
        WindowCounter updated = localCounters.compute(localKey, (_k, existing) -> {
            if (existing == null || existing.minuteBucket() != minute) {
                return new WindowCounter(minute, new AtomicInteger(1));
            }
            existing.count().incrementAndGet();
            return existing;
        });
        return updated.count().get();
    }

    private static String extractClientIp(HttpServletRequest request) {
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return sanitizeIp(realIp);
        }
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return sanitizeIp(forwarded.split(",")[0]);
        }
        return sanitizeIp(request.getRemoteAddr());
    }

    private static String sanitizeIp(String raw) {
        if (raw == null || raw.isBlank()) {
            return "unknown";
        }
        String cleaned = raw.trim().replaceAll("[^0-9a-fA-F:.]", "");
        return cleaned.isEmpty() ? "unknown" : cleaned;
    }
}
