package io.cryptopulse.service;

import io.cryptopulse.client.PythonEngineClient;
import io.cryptopulse.config.AppProperties;
import io.cryptopulse.domain.AlertDeliveryEntity;
import io.cryptopulse.domain.AlertDeliveryRepository;
import io.cryptopulse.domain.AlertWebhookEntity;
import io.cryptopulse.domain.AlertWebhookRepository;
import io.cryptopulse.domain.PriceAlertEntity;
import io.cryptopulse.domain.PriceAlertRepository;
import io.cryptopulse.dto.EngineDtos.CopilotAnalyzePayload;
import io.cryptopulse.dto.EngineDtos.CopilotAnalyzeResponse;
import io.cryptopulse.dto.EngineDtos.MarketSummary;
import java.math.BigDecimal;
import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AlertWatchdogService {

    private static final Logger log = LoggerFactory.getLogger(AlertWatchdogService.class);

    public record EvaluationReport(
            int checkedAlerts,
            int triggeredAlerts,
            int deliveriesRecorded,
            List<AlertDeliveryEntity> deliveries
    ) {}

    private final PriceAlertRepository alertRepository;
    private final AlertWebhookRepository webhookRepository;
    private final AlertDeliveryRepository deliveryRepository;
    private final PythonEngineClient pythonEngineClient;
    private final AppProperties appProperties;
    private final RestClient webhookClient;

    public AlertWatchdogService(
            PriceAlertRepository alertRepository,
            AlertWebhookRepository webhookRepository,
            AlertDeliveryRepository deliveryRepository,
            PythonEngineClient pythonEngineClient,
            AppProperties appProperties
    ) {
        this.alertRepository = alertRepository;
        this.webhookRepository = webhookRepository;
        this.deliveryRepository = deliveryRepository;
        this.pythonEngineClient = pythonEngineClient;
        this.appProperties = appProperties;

        HttpClient http = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(3))
                .build();
        JdkClientHttpRequestFactory rf = new JdkClientHttpRequestFactory(http);
        rf.setReadTimeout(Duration.ofSeconds(5));
        this.webhookClient = RestClient.builder().requestFactory(rf).build();
    }

    public URI validateWebhookUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Webhook URL is required");
        }
        URI uri;
        try {
            uri = new URI(rawUrl.trim());
        } catch (URISyntaxException exc) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid webhook URL syntax");
        }
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
        String host = uri.getHost();
        if (host == null || host.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Webhook URL must contain a valid hostname");
        }

        boolean allowLocal = appProperties.alerts().allowLocalWebhooks();
        if (!"https".equals(scheme) && !(allowLocal && "http".equals(scheme))) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Webhook URL must use HTTPS (HTTP allowed only when local webhooks are enabled)"
            );
        }

        if (!allowLocal) {
            if ("localhost".equalsIgnoreCase(host) || host.endsWith(".local") || host.endsWith(".internal")) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Local/internal webhook hosts are blocked");
            }
            try {
                for (InetAddress addr : InetAddress.getAllByName(host)) {
                    if (addr.isAnyLocalAddress()
                            || addr.isLoopbackAddress()
                            || addr.isLinkLocalAddress()
                            || addr.isSiteLocalAddress()
                            || addr.isMulticastAddress()) {
                        throw new ResponseStatusException(
                                HttpStatus.BAD_REQUEST,
                                "Private or loopback IP webhook destinations are blocked by SSRF guard"
                        );
                    }
                }
            } catch (UnknownHostException exc) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unable to resolve webhook hostname");
            }
        }
        return uri;
    }

    @Scheduled(fixedDelayString = "${cryptopulse.alerts.poll-interval-ms:30000}")
    @Transactional
    public void evaluateScheduled() {
        List<PriceAlertEntity> active = alertRepository.findByActiveTrue();
        if (active.isEmpty()) {
            return;
        }
        try {
            evaluateAlertsInternal(active);
        } catch (Exception exc) {
            log.warn("Scheduled alert watchdog pass encountered an issue: {}", exc.getMessage());
        }
    }

    @Transactional
    public EvaluationReport evaluateNow(String ownerUsername) {
        List<PriceAlertEntity> active = alertRepository.findByActiveTrue().stream()
                .filter(a -> ownerUsername == null || a.getOwnerUsername().equals(ownerUsername))
                .toList();
        if (active.isEmpty()) {
            return new EvaluationReport(0, 0, 0, List.of());
        }
        return evaluateAlertsInternal(active);
    }

    @Transactional
    public AlertDeliveryEntity sendTestWebhook(Long webhookId, String ownerUsername) {
        AlertWebhookEntity webhook = webhookRepository.findById(webhookId)
                .filter(w -> w.getOwnerUsername().equals(ownerUsername))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Webhook not found"));

        validateWebhookUrl(webhook.getWebhookUrl());
        String summary = "CryptoPulse Watchdog connectivity test verified for "
                + webhook.getChannelType() + " (" + webhook.getLabel() + ").";
        return dispatchToWebhook(
                null,
                webhook,
                ownerUsername,
                "BTC/USDT",
                "TEST_PING",
                0.0,
                summary
        );
    }

    private EvaluationReport evaluateAlertsInternal(List<PriceAlertEntity> activeAlerts) {
        Map<String, MarketSummary> marketsByPair = pythonEngineClient.getMarkets("hybrid").stream()
                .collect(Collectors.toMap(
                        m -> m.pair().toUpperCase(Locale.ROOT),
                        Function.identity(),
                        (a, b) -> a
                ));

        OffsetDateTime now = OffsetDateTime.now();
        int triggeredCount = 0;
        List<AlertDeliveryEntity> recorded = new ArrayList<>();

        for (PriceAlertEntity alert : activeAlerts) {
            MarketSummary market = marketsByPair.get(alert.getPair().toUpperCase(Locale.ROOT));
            if (market == null || market.lastPrice() <= 0) {
                continue;
            }
            alert.setLastCheckedAt(now);
            alert.setLastPrice(BigDecimal.valueOf(market.lastPrice()));

            if (!isConditionMet(alert, market.lastPrice())) {
                alertRepository.save(alert);
                continue;
            }

            if (alert.getTriggeredAt() != null
                    && alert.getTriggeredAt().plusSeconds(alert.getCooldownSeconds()).isAfter(now)) {
                alertRepository.save(alert);
                continue;
            }

            alert.setTriggered(true);
            alert.setTriggeredAt(now);
            alertRepository.save(alert);
            triggeredCount++;

            String summary = buildTriggerSummary(alert, market.lastPrice());
            List<AlertWebhookEntity> webhooks = webhookRepository.findByOwnerUsernameAndEnabledTrue(alert.getOwnerUsername());
            if (webhooks.isEmpty()) {
                recorded.add(saveSimulatedDelivery(alert, market.lastPrice(), summary));
            } else {
                for (AlertWebhookEntity wh : webhooks) {
                    recorded.add(dispatchToWebhook(
                            alert.getId(),
                            wh,
                            alert.getOwnerUsername(),
                            alert.getPair(),
                            alert.getConditionType(),
                            market.lastPrice(),
                            summary
                    ));
                }
            }
        }

        return new EvaluationReport(activeAlerts.size(), triggeredCount, recorded.size(), recorded);
    }

    private boolean isConditionMet(PriceAlertEntity alert, double observedPrice) {
        double threshold = alert.getThresholdPrice().doubleValue();
        String cond = alert.getConditionType() != null ? alert.getConditionType().toUpperCase(Locale.ROOT) : "ABOVE";
        return switch (cond) {
            case "BELOW" -> observedPrice <= threshold;
            case "ABOVE" -> observedPrice >= threshold;
            default -> observedPrice >= threshold;
        };
    }

    private String buildTriggerSummary(PriceAlertEntity alert, double observedPrice) {
        String baseSummary = String.format(
                Locale.US,
                "Watchdog alert: %s crossed %s $%,.2f (observed $%,.2f).",
                alert.getPair(),
                alert.getConditionType(),
                alert.getThresholdPrice().doubleValue(),
                observedPrice
        );
        try {
            CopilotAnalyzeResponse brief = pythonEngineClient.analyzeWithCopilot(
                    new CopilotAnalyzePayload(
                            alert.getPair(),
                            "1h",
                            "hybrid",
                            baseSummary + " Provide concise technical and anomaly risk context.",
                            false,
                            null
                    ),
                    null,
                    "watchdog-service"
            );
            if (brief != null && brief.headline() != null && !brief.headline().isBlank()) {
                return baseSummary + " " + brief.headline() + " (" + brief.bias() + ").";
            }
        } catch (Exception exc) {
            log.debug("Watchdog AI context fallback for {}: {}", alert.getPair(), exc.getMessage());
        }
        return baseSummary;
    }

    private AlertDeliveryEntity saveSimulatedDelivery(PriceAlertEntity alert, double price, String summary) {
        AlertDeliveryEntity delivery = new AlertDeliveryEntity();
        delivery.setAlertId(alert.getId());
        delivery.setOwnerUsername(alert.getOwnerUsername());
        delivery.setPair(alert.getPair());
        delivery.setConditionType(alert.getConditionType());
        delivery.setTriggerPrice(BigDecimal.valueOf(price));
        delivery.setAiSummary(summary);
        delivery.setStatus("SIMULATED");
        delivery.setResponseExcerpt("No enabled webhook channel; alert logged in Watchdog history.");
        AlertDeliveryEntity saved = deliveryRepository.save(delivery);
        trimDeliveries(alert.getOwnerUsername());
        return saved;
    }

    private AlertDeliveryEntity dispatchToWebhook(
            Long alertId,
            AlertWebhookEntity webhook,
            String ownerUsername,
            String pair,
            String conditionType,
            double price,
            String summary
    ) {
        AlertDeliveryEntity delivery = new AlertDeliveryEntity();
        delivery.setAlertId(alertId);
        delivery.setWebhookId(webhook.getId());
        delivery.setOwnerUsername(ownerUsername);
        delivery.setPair(pair);
        delivery.setConditionType(conditionType);
        delivery.setTriggerPrice(BigDecimal.valueOf(price));
        delivery.setAiSummary(summary);

        try {
            validateWebhookUrl(webhook.getWebhookUrl());
            Map<String, Object> body = formatPayload(webhook.getChannelType(), pair, conditionType, price, summary);
            ResponseEntity<String> response = webhookClient.post()
                    .uri(webhook.getWebhookUrl())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .toEntity(String.class);
            delivery.setStatus(response.getStatusCode().is2xxSuccessful() ? "SENT" : "FAILED");
            delivery.setHttpStatus(response.getStatusCode().value());
            delivery.setResponseExcerpt(truncate(response.getBody(), 360));
        } catch (Exception exc) {
            delivery.setStatus("FAILED");
            delivery.setResponseExcerpt(truncate(exc.getMessage(), 360));
        }
        AlertDeliveryEntity saved = deliveryRepository.save(delivery);
        trimDeliveries(ownerUsername);
        return saved;
    }

    private void trimDeliveries(String ownerUsername) {
        List<AlertDeliveryEntity> deliveries = deliveryRepository.findByOwnerUsernameOrderByCreatedAtDesc(ownerUsername);
        if (deliveries.size() > 50) {
            deliveryRepository.deleteAll(deliveries.subList(50, deliveries.size()));
        }
    }

    private Map<String, Object> formatPayload(
            String channelType,
            String pair,
            String conditionType,
            double price,
            String summary
    ) {
        String channel = channelType != null ? channelType.toUpperCase(Locale.ROOT) : "GENERIC_WEBHOOK";
        if ("DISCORD".equals(channel)) {
            return Map.of(
                    "username", "CryptoPulse Watchdog",
                    "content", summary,
                    "embeds", List.of(Map.of(
                            "title", pair + " · " + conditionType,
                            "description", summary,
                            "color", 1096065
                    ))
            );
        }
        if ("SLACK".equals(channel)) {
            return Map.of("text", "*" + pair + " (" + conditionType + ")* — " + summary);
        }
        return Map.of(
                "event", "cryptopulse.alert.triggered",
                "pair", pair,
                "conditionType", conditionType,
                "observedPrice", price,
                "summary", summary,
                "timestamp", OffsetDateTime.now().toString()
        );
    }

    private static String truncate(String val, int maxLen) {
        if (val == null || val.isBlank()) {
            return "OK";
        }
        String trimmed = val.trim();
        return trimmed.length() <= maxLen ? trimmed : trimmed.substring(0, maxLen);
    }
}
