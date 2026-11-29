package io.cryptopulse.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

public final class EngineDtos {

    private EngineDtos() {}

    public record MarketSummary(
            String pair,
            String exchange,
            @JsonProperty("last_price") double lastPrice,
            @JsonProperty("change_24h_pct") double change24hPct,
            @JsonProperty("high_24h") double high24h,
            @JsonProperty("low_24h") double low24h,
            @JsonProperty("volume_24h") double volume24h,
            long timestamp,
            @JsonProperty("data_source") String dataSource
    ) {}

    public record CandlePoint(
            long time,
            double open,
            double high,
            double low,
            double close,
            double volume,
            Double sma20,
            Double ema50,
            Double rsi14,
            Double macd,
            @JsonProperty("macd_signal") Double macdSignal,
            @JsonProperty("bb_upper") Double bbUpper,
            @JsonProperty("bb_lower") Double bbLower
    ) {}

    public record CandleResponse(
            String pair,
            String timeframe,
            String exchange,
            @JsonProperty("data_source") String dataSource,
            List<CandlePoint> candles
    ) {}

    public record OrderBookLevel(
            double price,
            double amount,
            double total,
            @JsonProperty("is_wall") boolean isWall
    ) {
        public OrderBookLevel(double price, double amount, double total) {
            this(price, amount, total, false);
        }
    }

    public record OrderBookResponse(
            String pair,
            String exchange,
            double spread,
            @JsonProperty("spread_bps") double spreadBps,
            @JsonProperty("mid_price") double midPrice,
            long timestamp,
            @JsonProperty("data_source") String dataSource,
            List<OrderBookLevel> bids,
            List<OrderBookLevel> asks
    ) {}

    public record ExchangeQuote(
            String exchange,
            double bid,
            double ask,
            double last,
            @JsonProperty("spread_bps") double spreadBps,
            @JsonProperty("data_source") String dataSource
    ) {}

    public record ExchangeComparisonResponse(
            String pair,
            @JsonProperty("arbitrage_spread_pct") double arbitrageSpreadPct,
            @JsonProperty("cheapest_ask_exchange") String cheapestAskExchange,
            @JsonProperty("highest_bid_exchange") String highestBidExchange,
            List<ExchangeQuote> quotes
    ) {}

    public record DerivativesMetric(
            String pair,
            String exchange,
            @JsonProperty("funding_rate_pct") double fundingRatePct,
            @JsonProperty("open_interest_usd") double openInterestUsd,
            @JsonProperty("long_short_ratio") double longShortRatio,
            @JsonProperty("liquidation_24h_usd") double liquidation24hUsd,
            long timestamp,
            @JsonProperty("data_source") String dataSource,
            String note
    ) {}

    public record BacktestRequestPayload(
            String pair,
            String timeframe,
            String strategy,
            @JsonProperty("initial_cash") double initialCash,
            @JsonProperty("commission_bps") double commissionBps,
            @JsonProperty("fast_window") int fastWindow,
            @JsonProperty("slow_window") int slowWindow,
            @JsonProperty("rsi_oversold") int rsiOversold,
            @JsonProperty("rsi_overbought") int rsiOverbought,
            String mode
    ) {}

    public record EquityPoint(long time, double equity, @JsonProperty("drawdown_pct") double drawdownPct) {}

    public record TradeRecord(
            @JsonProperty("entry_time") long entryTime,
            @JsonProperty("exit_time") long exitTime,
            double size,
            @JsonProperty("entry_price") double entryPrice,
            @JsonProperty("exit_price") double exitPrice,
            double pnl,
            @JsonProperty("return_pct") double returnPct
    ) {}

    public record BacktestResponse(
            String pair,
            String timeframe,
            String strategy,
            @JsonProperty("data_source") String dataSource,
            @JsonProperty("candle_count") int candleCount,
            @JsonProperty("initial_cash") double initialCash,
            @JsonProperty("final_equity") double finalEquity,
            @JsonProperty("total_return_pct") double totalReturnPct,
            @JsonProperty("buy_hold_return_pct") double buyHoldReturnPct,
            @JsonProperty("sharpe_ratio") double sharpeRatio,
            @JsonProperty("sortino_ratio") double sortinoRatio,
            @JsonProperty("max_drawdown_pct") double maxDrawdownPct,
            @JsonProperty("win_rate_pct") double winRatePct,
            @JsonProperty("trade_count") int tradeCount,
            @JsonProperty("equity_curve") List<EquityPoint> equityCurve,
            List<TradeRecord> trades
    ) {}

    public record AnomalyEvent(
            String pair,
            String timeframe,
            long timestamp,
            @JsonProperty("close_price") double closePrice,
            double volume,
            @JsonProperty("return_pct") double returnPct,
            @JsonProperty("z_score_volume") double zScoreVolume,
            @JsonProperty("anomaly_score") double anomalyScore,
            String severity,
            String reason
    ) {}

    public record AnomalyResponse(
            String pair,
            String timeframe,
            @JsonProperty("data_source") String dataSource,
            List<AnomalyEvent> anomalies
    ) {}

    public record ReplaySessionInfo(
            @JsonProperty("session_id") String sessionId,
            String pair,
            String timeframe,
            int bars,
            @JsonProperty("start_time") long startTime,
            @JsonProperty("end_time") long endTime
    ) {}

    public record ReplayStepResponse(
            @JsonProperty("session_id") String sessionId,
            int index,
            @JsonProperty("total_bars") int totalBars,
            CandlePoint candle,
            @JsonProperty("data_source") String dataSource
    ) {}

    public record SweepRequestPayload(
            String pair,
            String timeframe,
            String mode,
            @JsonProperty("initial_cash") double initialCash,
            @JsonProperty("commission_bps") double commissionBps,
            @JsonProperty("strategy_filter") String strategyFilter
    ) {}

    public record SweepCandidate(
            String strategy,
            @JsonProperty("fast_window") int fastWindow,
            @JsonProperty("slow_window") int slowWindow,
            @JsonProperty("rsi_oversold") int rsiOversold,
            @JsonProperty("rsi_overbought") int rsiOverbought,
            @JsonProperty("total_return_pct") double totalReturnPct,
            @JsonProperty("buy_hold_return_pct") double buyHoldReturnPct,
            @JsonProperty("sharpe_ratio") double sharpeRatio,
            @JsonProperty("max_drawdown_pct") double maxDrawdownPct,
            @JsonProperty("win_rate_pct") double winRatePct,
            @JsonProperty("trade_count") int tradeCount,
            @JsonProperty("final_equity") double finalEquity,
            @JsonProperty("overfit_warning") String overfitWarning
    ) {}

    public record SweepResponse(
            String pair,
            String timeframe,
            @JsonProperty("data_source") String dataSource,
            @JsonProperty("evaluated_configs") int evaluatedConfigs,
            List<SweepCandidate> candidates
    ) {}

    public record RecommendedBacktest(
            String pair,
            String timeframe,
            String strategy,
            @JsonProperty("fast_window") int fastWindow,
            @JsonProperty("slow_window") int slowWindow,
            @JsonProperty("rsi_oversold") int rsiOversold,
            @JsonProperty("rsi_overbought") int rsiOverbought,
            @JsonProperty("initial_cash") double initialCash,
            @JsonProperty("commission_bps") double commissionBps,
            String rationale
    ) {}

    public record CopilotAnalyzePayload(
            String pair,
            String timeframe,
            String mode,
            String question,
            @JsonProperty("include_sweep") boolean includeSweep,
            String model
    ) {}

    public record CopilotAnalyzeResponse(
            String pair,
            String timeframe,
            @JsonProperty("data_source") String dataSource,
            @JsonProperty("provider_mode") String providerMode,
            String model,
            boolean cached,
            @JsonProperty("demo_quota_remaining") Integer demoQuotaRemaining,
            String headline,
            String bias,
            @JsonProperty("confidence_pct") int confidencePct,
            String summary,
            @JsonProperty("key_signals") List<String> keySignals,
            List<String> risks,
            @JsonProperty("tools_used") List<String> toolsUsed,
            @JsonProperty("fallback_reason") String fallbackReason,
            @JsonProperty("recommended_backtest") RecommendedBacktest recommendedBacktest,
            @JsonProperty("sweep_leaderboard") List<SweepCandidate> sweepLeaderboard
    ) {}

    public record CopilotStatusResponse(
            @JsonProperty("openrouter_server_configured") boolean openrouterServerConfigured,
            @JsonProperty("default_model") String defaultModel,
            @JsonProperty("free_only_guard_enabled") boolean freeOnlyGuardEnabled,
            @JsonProperty("demo_daily_limit") int demoDailyLimit,
            @JsonProperty("demo_remaining_today") int demoRemainingToday,
            @JsonProperty("free_model_presets") List<String> freeModelPresets,
            @JsonProperty("privacy_notice") String privacyNotice
    ) {}

    public record TradePrint(
            @JsonProperty("trade_id") String tradeId,
            long time,
            String side,
            double price,
            double amount,
            @JsonProperty("notional_usd") double notionalUsd
    ) {}

    public record RecentTradesResponse(
            String pair,
            String exchange,
            @JsonProperty("data_source") String dataSource,
            @JsonProperty("buy_volume_pct") double buyVolumePct,
            List<TradePrint> trades
    ) {}

    public record NewsArticle(
            String source,
            String title,
            String url,
            @JsonProperty("published_at") long publishedAt,
            String summary,
            List<String> assets,
            String sentiment
    ) {}

    public record NewsFeedResponse(
            String asset,
            @JsonProperty("data_source") String dataSource,
            @JsonProperty("fetched_at") long fetchedAt,
            @JsonProperty("bullish_count") int bullishCount,
            @JsonProperty("bearish_count") int bearishCount,
            @JsonProperty("neutral_count") int neutralCount,
            List<NewsArticle> articles
    ) {}

    public record MarketScannerEntry(
            String pair,
            @JsonProperty("last_price") double lastPrice,
            @JsonProperty("change_24h_pct") double change24hPct,
            @JsonProperty("trend_regime") String trendRegime,
            Double rsi14,
            @JsonProperty("macd_hist") Double macdHist,
            @JsonProperty("book_imbalance_pct") double bookImbalancePct,
            @JsonProperty("arb_spread_pct") double arbSpreadPct,
            @JsonProperty("anomaly_count") int anomalyCount,
            @JsonProperty("high_anomaly_count") int highAnomalyCount,
            @JsonProperty("confluence_score") int confluenceScore,
            @JsonProperty("signal_badge") String signalBadge,
            String rationale,
            @JsonProperty("data_source") String dataSource
    ) {}

    public record MarketScannerResponse(
            String timeframe,
            @JsonProperty("generated_at") long generatedAt,
            @JsonProperty("data_source") String dataSource,
            String disclaimer,
            List<MarketScannerEntry> markets
    ) {}
}
