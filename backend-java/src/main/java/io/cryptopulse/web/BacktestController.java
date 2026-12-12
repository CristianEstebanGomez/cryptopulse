package io.cryptopulse.web;

import io.cryptopulse.domain.BacktestRunEntity;
import io.cryptopulse.dto.EngineDtos.BacktestRequestPayload;
import io.cryptopulse.dto.EngineDtos.BacktestResponse;
import io.cryptopulse.security.AuthUtils;
import io.cryptopulse.service.BacktestService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/backtests")
public class BacktestController {

    private final BacktestService backtestService;

    public BacktestController(BacktestService backtestService) {
        this.backtestService = backtestService;
    }

    public record RunBacktestRequest(
            @NotBlank String pair,
            @NotBlank String timeframe,
            @NotBlank String strategy,
            @Min(100) @Max(10_000_000) double initialCash,
            @Min(0) @Max(200) double commissionBps,
            @Min(2) @Max(100) int fastWindow,
            @Min(5) @Max(250) int slowWindow,
            @Min(5) @Max(49) int rsiOversold,
            @Min(51) @Max(95) int rsiOverbought,
            String mode
    ) {}

    public record BacktestRunSummaryView(
            Long id,
            String pair,
            String timeframe,
            String strategy,
            double initialCash,
            double finalEquity,
            double totalReturnPct,
            double sharpeRatio,
            double maxDrawdownPct,
            double winRatePct,
            int tradeCount,
            String dataSource,
            String createdAt
    ) {
        public static BacktestRunSummaryView from(BacktestRunEntity e) {
            return new BacktestRunSummaryView(
                    e.getId(),
                    e.getPair(),
                    e.getTimeframe(),
                    e.getStrategy(),
                    e.getInitialCash().doubleValue(),
                    e.getFinalEquity().doubleValue(),
                    e.getTotalReturnPct().doubleValue(),
                    e.getSharpeRatio().doubleValue(),
                    e.getMaxDrawdownPct().doubleValue(),
                    e.getWinRatePct().doubleValue(),
                    e.getTradeCount(),
                    e.getDataSource(),
                    e.getCreatedAt().toString()
            );
        }
    }

    @GetMapping
    public List<BacktestRunSummaryView> history(Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return backtestService.getRecentRuns(username).stream()
                .map(BacktestRunSummaryView::from)
                .toList();
    }

    @PostMapping
    public BacktestResponse runBacktest(
            @Valid @RequestBody RunBacktestRequest req,
            Authentication authentication
    ) {
        String username = AuthUtils.resolveUsername(authentication);
        return backtestService.executeAndPersist(username, payload(req, req.mode() != null ? req.mode() : "hybrid"));
    }

    // Public edge keeps read-only calculations on the sweep path.
    @PostMapping(path = "/sweep", params = "view=single")
    public BacktestResponse preview(@Valid @RequestBody RunBacktestRequest req) {
        return backtestService.preview(payload(req, "replay"));
    }

    private static BacktestRequestPayload payload(RunBacktestRequest req, String mode) {
        return new BacktestRequestPayload(
                req.pair(), req.timeframe(), req.strategy(), req.initialCash(), req.commissionBps(),
                req.fastWindow(), req.slowWindow(), req.rsiOversold(), req.rsiOverbought(), mode
        );
    }
}
