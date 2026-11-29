package io.cryptopulse.graphql;

import io.cryptopulse.client.PythonEngineClient;
import io.cryptopulse.domain.PortfolioPositionEntity;
import io.cryptopulse.domain.PriceAlertEntity;
import io.cryptopulse.domain.PriceAlertRepository;
import io.cryptopulse.dto.EngineDtos.AnomalyResponse;
import io.cryptopulse.dto.EngineDtos.BacktestRequestPayload;
import io.cryptopulse.dto.EngineDtos.BacktestResponse;
import io.cryptopulse.dto.EngineDtos.CandleResponse;
import io.cryptopulse.dto.EngineDtos.DerivativesMetric;
import io.cryptopulse.dto.EngineDtos.ExchangeComparisonResponse;
import io.cryptopulse.dto.EngineDtos.MarketSummary;
import io.cryptopulse.dto.EngineDtos.OrderBookResponse;
import io.cryptopulse.security.AuthUtils;
import io.cryptopulse.service.BacktestService;
import io.cryptopulse.service.PortfolioService;
import io.cryptopulse.service.PortfolioService.PortfolioView;
import io.cryptopulse.service.PortfolioService.PositionView;
import io.cryptopulse.web.AlertController.AlertView;
import io.cryptopulse.web.BacktestController.BacktestRunSummaryView;
import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.BatchMapping;
import org.springframework.graphql.data.method.annotation.MutationMapping;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Controller;
import org.springframework.web.server.ResponseStatusException;

@Controller
public class CryptoPulseGraphQlController {

    private final PythonEngineClient engineClient;
    private final PortfolioService portfolioService;
    private final BacktestService backtestService;
    private final PriceAlertRepository alertRepository;

    public CryptoPulseGraphQlController(
            PythonEngineClient engineClient,
            PortfolioService portfolioService,
            BacktestService backtestService,
            PriceAlertRepository alertRepository
    ) {
        this.engineClient = engineClient;
        this.portfolioService = portfolioService;
        this.backtestService = backtestService;
        this.alertRepository = alertRepository;
    }

    public record BacktestInput(
            String pair,
            String timeframe,
            String strategy,
            double initialCash,
            double commissionBps,
            int fastWindow,
            int slowWindow,
            int rsiOversold,
            int rsiOverbought,
            String mode
    ) {}

    public record PositionInput(String symbol, double quantity, double avgEntryPrice, String notes) {}

    public record AlertInput(String pair, String conditionType, double thresholdPrice) {}

    @QueryMapping
    public List<MarketSummary> markets(@Argument String mode) {
        return engineClient.getMarkets(mode != null ? mode : "hybrid");
    }

    @QueryMapping
    public CandleResponse candles(
            @Argument String pair,
            @Argument String timeframe,
            @Argument Integer limit,
            @Argument String mode
    ) {
        return engineClient.getCandles(
                pair,
                timeframe != null ? timeframe : "1h",
                limit != null ? limit : 200,
                mode != null ? mode : "hybrid"
        );
    }

    @QueryMapping
    public OrderBookResponse orderBook(
            @Argument String pair,
            @Argument String exchange,
            @Argument Integer limit,
            @Argument String mode
    ) {
        return engineClient.getOrderBook(
                pair,
                exchange != null ? exchange : "kraken",
                limit != null ? limit : 15,
                mode != null ? mode : "hybrid"
        );
    }

    @QueryMapping
    public ExchangeComparisonResponse exchangeComparison(@Argument String pair, @Argument String mode) {
        return engineClient.compareExchanges(pair, mode != null ? mode : "hybrid");
    }

    @QueryMapping
    public DerivativesMetric derivatives(@Argument String pair, @Argument String mode) {
        return engineClient.getDerivatives(pair, mode != null ? mode : "hybrid");
    }

    @QueryMapping
    public AnomalyResponse anomalies(
            @Argument String pair,
            @Argument String timeframe,
            @Argument String mode
    ) {
        return engineClient.getAnomalies(
                pair,
                timeframe != null ? timeframe : "1h",
                250,
                mode != null ? mode : "hybrid"
        );
    }

    @QueryMapping
    public PortfolioView portfolio(Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return portfolioService.getPortfolioSummary(username);
    }

    @BatchMapping(typeName = "PortfolioPosition", field = "liveMarket")
    public Map<PositionView, MarketSummary> liveMarket(List<PositionView> positions) {
        Map<String, MarketSummary> marketByPair = engineClient.getMarkets("hybrid").stream()
                .collect(Collectors.toMap(MarketSummary::pair, m -> m, (a, b) -> a));
        Map<PositionView, MarketSummary> result = new HashMap<>();
        for (PositionView pos : positions) {
            result.put(pos, pos.liveMarket() != null ? pos.liveMarket() : marketByPair.get(pos.symbol()));
        }
        return result;
    }

    @QueryMapping
    public List<AlertView> alerts(Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return alertRepository.findByOwnerUsernameOrderByCreatedAtDesc(username)
                .stream()
                .map(AlertView::from)
                .toList();
    }

    @QueryMapping
    public List<BacktestRunSummaryView> backtestRuns(Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return backtestService.getRecentRuns(username)
                .stream()
                .map(BacktestRunSummaryView::from)
                .toList();
    }

    @MutationMapping
    public BacktestResponse runBacktest(@Argument BacktestInput input, Authentication authentication) {
        if (input.initialCash() < 100 || input.initialCash() > 10_000_000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "initialCash must be between 100 and 10,000,000");
        }
        String username = AuthUtils.resolveUsername(authentication);
        BacktestRequestPayload payload = new BacktestRequestPayload(
                input.pair(),
                input.timeframe(),
                input.strategy(),
                input.initialCash(),
                input.commissionBps(),
                input.fastWindow(),
                input.slowWindow(),
                input.rsiOversold(),
                input.rsiOverbought(),
                input.mode() != null ? input.mode() : "hybrid"
        );
        return backtestService.executeAndPersist(username, payload);
    }

    @MutationMapping
    @PreAuthorize("isAuthenticated()")
    public PositionView addPosition(@Argument PositionInput input, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        PortfolioPositionEntity saved = portfolioService.addPosition(
                username, input.symbol(), input.quantity(), input.avgEntryPrice(), input.notes()
        );
        return new PositionView(
                saved.getId(),
                saved.getSymbol(),
                saved.getQuantity().doubleValue(),
                saved.getAvgEntryPrice().doubleValue(),
                saved.getNotes(),
                null
        );
    }

    @MutationMapping
    @PreAuthorize("isAuthenticated()")
    public boolean deletePosition(@Argument Long id, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return portfolioService.deletePosition(id, username);
    }

    @MutationMapping
    @PreAuthorize("isAuthenticated()")
    public AlertView createAlert(@Argument AlertInput input, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        String pair = input.pair() != null ? input.pair().trim().toUpperCase(Locale.ROOT) : "";
        String cond = input.conditionType() != null ? input.conditionType().trim().toUpperCase(Locale.ROOT) : "";
        if (!pair.matches("^[A-Z0-9]{2,10}/[A-Z0-9]{2,10}$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid pair format");
        }
        if (!"ABOVE".equals(cond) && !"BELOW".equals(cond)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "conditionType must be ABOVE or BELOW");
        }
        if (input.thresholdPrice() <= 0 || !Double.isFinite(input.thresholdPrice())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "thresholdPrice must be positive");
        }
        if (alertRepository.countByOwnerUsername(username) >= 20) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Alert quota reached (max 20)");
        }
        PriceAlertEntity entity = new PriceAlertEntity();
        entity.setOwnerUsername(username);
        entity.setPair(pair);
        entity.setConditionType(cond);
        entity.setThresholdPrice(BigDecimal.valueOf(input.thresholdPrice()));
        entity.setActive(true);
        entity.setTriggered(false);
        return AlertView.from(alertRepository.save(entity));
    }

    @MutationMapping
    @PreAuthorize("isAuthenticated()")
    public AlertView toggleAlert(@Argument Long id, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        PriceAlertEntity entity = alertRepository.findById(id)
                .filter(a -> a.getOwnerUsername().equals(username))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Alert not found"));
        entity.setActive(!entity.isActive());
        return AlertView.from(alertRepository.save(entity));
    }
}
