package io.cryptopulse.web;

import io.cryptopulse.client.PythonEngineClient;
import io.cryptopulse.dto.EngineDtos.AnomalyResponse;
import io.cryptopulse.dto.EngineDtos.CandleResponse;
import io.cryptopulse.dto.EngineDtos.DerivativesMetric;
import io.cryptopulse.dto.EngineDtos.ExchangeComparisonResponse;
import io.cryptopulse.dto.EngineDtos.MarketScannerResponse;
import io.cryptopulse.dto.EngineDtos.MarketSummary;
import io.cryptopulse.dto.EngineDtos.NewsFeedResponse;
import io.cryptopulse.dto.EngineDtos.OrderBookResponse;
import io.cryptopulse.dto.EngineDtos.RecentTradesResponse;
import io.cryptopulse.dto.EngineDtos.ReplaySessionInfo;
import io.cryptopulse.dto.EngineDtos.ReplayStepResponse;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class MarketController {

    private final PythonEngineClient engineClient;

    public MarketController(PythonEngineClient engineClient) {
        this.engineClient = engineClient;
    }

    @GetMapping("/markets")
    public List<MarketSummary> getMarkets(@RequestParam(defaultValue = "hybrid") String mode) {
        return engineClient.getMarkets(mode);
    }

    @GetMapping("/markets/candles")
    public CandleResponse getCandles(
            @RequestParam(defaultValue = "BTC/USDT") String pair,
            @RequestParam(defaultValue = "1h") String timeframe,
            @RequestParam(defaultValue = "200") int limit,
            @RequestParam(defaultValue = "hybrid") String mode
    ) {
        return engineClient.getCandles(pair, timeframe, limit, mode);
    }

    @GetMapping("/orderbook")
    public OrderBookResponse getOrderBook(
            @RequestParam(defaultValue = "BTC/USDT") String pair,
            @RequestParam(defaultValue = "kraken") String exchange,
            @RequestParam(defaultValue = "15") int limit,
            @RequestParam(defaultValue = "hybrid") String mode
    ) {
        return engineClient.getOrderBook(pair, exchange, limit, mode);
    }

    @GetMapping("/trades")
    public RecentTradesResponse getRecentTrades(
            @RequestParam(defaultValue = "BTC/USDT") String pair,
            @RequestParam(defaultValue = "kraken") String exchange,
            @RequestParam(defaultValue = "20") int limit,
            @RequestParam(defaultValue = "hybrid") String mode
    ) {
        return engineClient.getRecentTrades(pair, exchange, limit, mode);
    }

    @GetMapping("/news")
    public NewsFeedResponse getNewsFeed(
            @RequestParam(defaultValue = "ALL") String asset,
            @RequestParam(defaultValue = "10") int limit,
            @RequestParam(defaultValue = "hybrid") String mode
    ) {
        return engineClient.getNewsFeed(asset, limit, mode);
    }

    @GetMapping("/scanner")
    public MarketScannerResponse getMarketScanner(
            @RequestParam(defaultValue = "1h") String timeframe,
            @RequestParam(defaultValue = "hybrid") String mode
    ) {
        return engineClient.getMarketScanner(timeframe, mode);
    }

    @GetMapping("/compare")
    public ExchangeComparisonResponse compareExchanges(
            @RequestParam(defaultValue = "BTC/USDT") String pair,
            @RequestParam(defaultValue = "hybrid") String mode
    ) {
        return engineClient.compareExchanges(pair, mode);
    }

    @GetMapping("/derivatives")
    public DerivativesMetric getDerivatives(
            @RequestParam(defaultValue = "BTC/USDT") String pair,
            @RequestParam(defaultValue = "hybrid") String mode
    ) {
        return engineClient.getDerivatives(pair, mode);
    }

    @GetMapping("/anomalies")
    public AnomalyResponse getAnomalies(
            @RequestParam(defaultValue = "BTC/USDT") String pair,
            @RequestParam(defaultValue = "1h") String timeframe,
            @RequestParam(defaultValue = "250") int limit,
            @RequestParam(defaultValue = "hybrid") String mode
    ) {
        return engineClient.getAnomalies(pair, timeframe, limit, mode);
    }

    @GetMapping("/replay/sessions")
    public List<ReplaySessionInfo> listReplaySessions() {
        return engineClient.listReplaySessions();
    }

    @GetMapping("/replay/step")
    public ReplayStepResponse getReplayStep(
            @RequestParam(defaultValue = "BTC_USDT_1h") String sessionId,
            @RequestParam(defaultValue = "60") int index
    ) {
        return engineClient.getReplayStep(sessionId, index);
    }
}
