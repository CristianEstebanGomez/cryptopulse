package io.cryptopulse.web;

import io.cryptopulse.domain.AlertDeliveryEntity;
import io.cryptopulse.domain.AlertDeliveryRepository;
import io.cryptopulse.domain.AlertWebhookEntity;
import io.cryptopulse.domain.AlertWebhookRepository;
import io.cryptopulse.domain.PriceAlertEntity;
import io.cryptopulse.domain.PriceAlertRepository;
import io.cryptopulse.security.AuthUtils;
import io.cryptopulse.service.AlertWatchdogService;
import io.cryptopulse.service.AlertWatchdogService.EvaluationReport;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import java.math.BigDecimal;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/alerts")
public class AlertController {

    private static final int MAX_ALERTS_PER_USER = 20;
    private static final int MAX_WEBHOOKS_PER_USER = 5;

    private final PriceAlertRepository alertRepository;
    private final AlertWebhookRepository webhookRepository;
    private final AlertDeliveryRepository deliveryRepository;
    private final AlertWatchdogService watchdogService;

    public AlertController(
            PriceAlertRepository alertRepository,
            AlertWebhookRepository webhookRepository,
            AlertDeliveryRepository deliveryRepository,
            AlertWatchdogService watchdogService
    ) {
        this.alertRepository = alertRepository;
        this.webhookRepository = webhookRepository;
        this.deliveryRepository = deliveryRepository;
        this.watchdogService = watchdogService;
    }

    public record CreateAlertRequest(
            @NotBlank String pair,
            @NotBlank @Pattern(regexp = "(?i)^(ABOVE|BELOW)$") String conditionType,
            @Positive double thresholdPrice
    ) {}

    public record AlertView(
            Long id,
            String pair,
            String conditionType,
            double thresholdPrice,
            boolean active,
            boolean triggered,
            Double lastPrice,
            String triggeredAt
    ) {
        public static AlertView from(PriceAlertEntity e) {
            return new AlertView(
                    e.getId(),
                    e.getPair(),
                    e.getConditionType(),
                    e.getThresholdPrice().doubleValue(),
                    e.isActive(),
                    e.isTriggered(),
                    e.getLastPrice() != null ? e.getLastPrice().doubleValue() : null,
                    e.getTriggeredAt() != null ? e.getTriggeredAt().toString() : null
            );
        }
    }

    public record CreateWebhookRequest(
            @NotBlank @Pattern(regexp = "(?i)^(DISCORD|SLACK|GENERIC_WEBHOOK)$") String channelType,
            @NotBlank String label,
            @NotBlank String webhookUrl
    ) {}

    public record WebhookView(
            Long id,
            String channelType,
            String label,
            String maskedUrl,
            boolean enabled,
            String createdAt
    ) {
        public static WebhookView from(AlertWebhookEntity w) {
            return new WebhookView(
                    w.getId(),
                    w.getChannelType(),
                    w.getLabel(),
                    maskUrl(w.getWebhookUrl()),
                    w.isEnabled(),
                    w.getCreatedAt().toString()
            );
        }
    }

    public record DeliveryView(
            Long id,
            Long alertId,
            Long webhookId,
            String pair,
            String conditionType,
            double triggerPrice,
            String aiSummary,
            String status,
            Integer httpStatus,
            String responseExcerpt,
            String createdAt
    ) {
        public static DeliveryView from(AlertDeliveryEntity d) {
            return new DeliveryView(
                    d.getId(),
                    d.getAlertId(),
                    d.getWebhookId(),
                    d.getPair(),
                    d.getConditionType(),
                    d.getTriggerPrice().doubleValue(),
                    d.getAiSummary(),
                    d.getStatus(),
                    d.getHttpStatus(),
                    d.getResponseExcerpt(),
                    d.getCreatedAt().toString()
            );
        }
    }

    public record EvaluateSummaryView(
            int checkedAlerts,
            int triggeredAlerts,
            int deliveriesRecorded,
            List<DeliveryView> deliveries
    ) {
        public static EvaluateSummaryView from(EvaluationReport r) {
            return new EvaluateSummaryView(
                    r.checkedAlerts(),
                    r.triggeredAlerts(),
                    r.deliveriesRecorded(),
                    r.deliveries().stream().map(DeliveryView::from).toList()
            );
        }
    }

    @GetMapping
    public List<AlertView> getAlerts(Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return alertRepository.findByOwnerUsernameOrderByCreatedAtDesc(username)
                .stream()
                .map(AlertView::from)
                .toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AlertView createAlert(@Valid @RequestBody CreateAlertRequest req, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        String normalizedPair = req.pair().trim().toUpperCase(Locale.ROOT);
        if (!normalizedPair.matches("^[A-Z0-9]{2,10}/[A-Z0-9]{2,10}$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid pair format");
        }
        if (alertRepository.countByOwnerUsername(username) >= MAX_ALERTS_PER_USER) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Alert quota reached (max " + MAX_ALERTS_PER_USER + " active/saved alerts). Delete old alerts first."
            );
        }
        PriceAlertEntity entity = new PriceAlertEntity();
        entity.setOwnerUsername(username);
        entity.setPair(normalizedPair);
        entity.setConditionType(req.conditionType().toUpperCase(Locale.ROOT));
        entity.setThresholdPrice(BigDecimal.valueOf(req.thresholdPrice()));
        entity.setActive(true);
        entity.setTriggered(false);
        return AlertView.from(alertRepository.save(entity));
    }

    @PatchMapping("/{id}/toggle")
    public AlertView toggleAlert(@PathVariable Long id, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        PriceAlertEntity entity = alertRepository.findById(id)
                .filter(a -> a.getOwnerUsername().equals(username))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Alert not found"));
        entity.setActive(!entity.isActive());
        return AlertView.from(alertRepository.save(entity));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteAlert(@PathVariable Long id, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        PriceAlertEntity entity = alertRepository.findById(id)
                .filter(a -> a.getOwnerUsername().equals(username))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Alert not found"));
        alertRepository.delete(entity);
    }

    @GetMapping("/webhooks")
    public List<WebhookView> listWebhooks(Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return webhookRepository.findByOwnerUsernameOrderByCreatedAtDesc(username)
                .stream()
                .map(WebhookView::from)
                .toList();
    }

    @PostMapping("/webhooks")
    @ResponseStatus(HttpStatus.CREATED)
    public WebhookView createWebhook(@Valid @RequestBody CreateWebhookRequest req, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        if (webhookRepository.countByOwnerUsername(username) >= MAX_WEBHOOKS_PER_USER) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Webhook quota reached (max " + MAX_WEBHOOKS_PER_USER + " channels per user)."
            );
        }
        watchdogService.validateWebhookUrl(req.webhookUrl());
        AlertWebhookEntity entity = new AlertWebhookEntity();
        entity.setOwnerUsername(username);
        entity.setChannelType(req.channelType().toUpperCase(Locale.ROOT));
        entity.setLabel(req.label().trim());
        entity.setWebhookUrl(req.webhookUrl().trim());
        entity.setEnabled(true);
        return WebhookView.from(webhookRepository.save(entity));
    }

    @DeleteMapping("/webhooks/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteWebhook(@PathVariable Long id, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        AlertWebhookEntity entity = webhookRepository.findById(id)
                .filter(w -> w.getOwnerUsername().equals(username))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Webhook not found"));
        webhookRepository.delete(entity);
    }

    @PostMapping("/webhooks/{id}/test")
    public DeliveryView testWebhook(@PathVariable Long id, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return DeliveryView.from(watchdogService.sendTestWebhook(id, username));
    }

    @GetMapping("/deliveries")
    public List<DeliveryView> listDeliveries(Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return deliveryRepository.findTop25ByOwnerUsernameOrderByCreatedAtDesc(username)
                .stream()
                .map(DeliveryView::from)
                .toList();
    }

    @PostMapping("/evaluate-now")
    public EvaluateSummaryView evaluateNow(Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return EvaluateSummaryView.from(watchdogService.evaluateNow(username));
    }

    private static String maskUrl(String url) {
        if (url == null || url.length() < 16) {
            return "****";
        }
        int schemeIdx = url.indexOf("://");
        int tailStart = Math.max(schemeIdx + 3, url.length() - 6);
        return url.substring(0, Math.min(url.length(), schemeIdx + 16)) + "..." + url.substring(tailStart);
    }
}
