package io.cryptopulse.client;

import io.cryptopulse.config.AppProperties;
import io.cryptopulse.dto.EngineDtos.AnomalyResponse;
import io.cryptopulse.dto.EngineDtos.BacktestRequestPayload;
import io.cryptopulse.dto.EngineDtos.BacktestResponse;
import io.cryptopulse.dto.EngineDtos.CandleResponse;
import io.cryptopulse.dto.EngineDtos.CopilotAnalyzePayload;
import io.cryptopulse.dto.EngineDtos.CopilotAnalyzeResponse;
import io.cryptopulse.dto.EngineDtos.CopilotStatusResponse;
import io.cryptopulse.dto.EngineDtos.DerivativesMetric;
import io.cryptopulse.dto.EngineDtos.ExchangeComparisonResponse;
import io.cryptopulse.dto.EngineDtos.MarketScannerResponse;
import io.cryptopulse.dto.EngineDtos.MarketSummary;
import io.cryptopulse.dto.EngineDtos.NewsFeedResponse;
import io.cryptopulse.dto.EngineDtos.OrderBookResponse;
import io.cryptopulse.dto.EngineDtos.RecentTradesResponse;
import io.cryptopulse.dto.EngineDtos.ReplaySessionInfo;
import io.cryptopulse.dto.EngineDtos.ReplayStepResponse;
import io.cryptopulse.dto.EngineDtos.SweepRequestPayload;
import io.cryptopulse.dto.EngineDtos.SweepResponse;
import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

@Component
public class PythonEngineClient {

    private static final Logger log = LoggerFactory.getLogger(PythonEngineClient.class);
    private final RestClient restClient;

    public PythonEngineClient(AppProperties properties) {
        HttpClient httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(30));
        this.restClient = RestClient.builder()
                .baseUrl(properties.engineUrl())
                .requestFactory(requestFactory)
                .build();
    }

    @CircuitBreaker(name = "pythonEngine", fallbackMethod = "fallbackMarkets")
    public List<MarketSummary> getMarkets(String mode) {
        MarketSummary[] res = restClient.get()
                .uri("/engine/markets?mode={mode}", mode)
                .retrieve()
                .body(MarketSummary[].class);
        return res != null ? Arrays.asList(res) : List.of();
    }

    @CircuitBreaker(name = "pythonEngine")
    public CandleResponse getCandles(String pair, String timeframe, int limit, String mode) {
        return restClient.get()
                .uri("/engine/candles?pair={pair}&timeframe={tf}&limit={limit}&mode={mode}",
                        pair, timeframe, limit, mode)
                .retrieve()
                .body(CandleResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public OrderBookResponse getOrderBook(String pair, String exchange, int limit, String mode) {
        return restClient.get()
                .uri("/engine/orderbook?pair={pair}&exchange={ex}&limit={limit}&mode={mode}",
                        pair, exchange, limit, mode)
                .retrieve()
                .body(OrderBookResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public ExchangeComparisonResponse compareExchanges(String pair, String mode) {
        return restClient.get()
                .uri("/engine/compare?pair={pair}&mode={mode}", pair, mode)
                .retrieve()
                .body(ExchangeComparisonResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public RecentTradesResponse getRecentTrades(String pair, String exchange, int limit, String mode) {
        return restClient.get()
                .uri("/engine/trades?pair={pair}&exchange={exchange}&limit={limit}&mode={mode}",
                        pair, exchange, limit, mode)
                .retrieve()
                .body(RecentTradesResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public NewsFeedResponse getNewsFeed(String asset, int limit, String mode) {
        return restClient.get()
                .uri("/engine/news?asset={asset}&limit={limit}&mode={mode}", asset, limit, mode)
                .retrieve()
                .body(NewsFeedResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public MarketScannerResponse getMarketScanner(String timeframe, String mode) {
        return restClient.get()
                .uri("/engine/scanner?timeframe={timeframe}&mode={mode}", timeframe, mode)
                .retrieve()
                .body(MarketScannerResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public DerivativesMetric getDerivatives(String pair, String mode) {
        return restClient.get()
                .uri("/engine/derivatives?pair={pair}&mode={mode}", pair, mode)
                .retrieve()
                .body(DerivativesMetric.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public BacktestResponse runBacktest(BacktestRequestPayload payload) {
        return restClient.post()
                .uri("/engine/backtest")
                .contentType(MediaType.APPLICATION_JSON)
                .body(payload)
                .retrieve()
                .body(BacktestResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public AnomalyResponse getAnomalies(String pair, String timeframe, int limit, String mode) {
        return restClient.get()
                .uri("/engine/anomalies?pair={pair}&timeframe={tf}&limit={limit}&mode={mode}",
                        pair, timeframe, limit, mode)
                .retrieve()
                .body(AnomalyResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public List<ReplaySessionInfo> listReplaySessions() {
        return restClient.get()
                .uri("/engine/replay/sessions")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    @CircuitBreaker(name = "pythonEngine")
    public ReplayStepResponse getReplayStep(String sessionId, int index) {
        return restClient.get()
                .uri("/engine/replay/step?session_id={id}&index={idx}", sessionId, index)
                .retrieve()
                .body(ReplayStepResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public SweepResponse runBacktestSweep(SweepRequestPayload payload) {
        return restClient.post()
                .uri("/engine/backtest/sweep")
                .contentType(MediaType.APPLICATION_JSON)
                .body(payload)
                .retrieve()
                .body(SweepResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public CopilotStatusResponse getCopilotStatus(String clientId) {
        return restClient.get()
                .uri("/engine/agent/status")
                .headers(headers -> {
                    if (clientId != null && !clientId.isBlank()) {
                        headers.set("X-Client-Id", clientId);
                    }
                })
                .retrieve()
                .body(CopilotStatusResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public CopilotAnalyzeResponse analyzeWithCopilot(
            CopilotAnalyzePayload payload,
            String byokKey,
            String clientId
    ) {
        return restClient.post()
                .uri("/engine/agent/analyze")
                .contentType(MediaType.APPLICATION_JSON)
                .headers(headers -> {
                    if (byokKey != null && !byokKey.isBlank()) {
                        headers.set("X-OpenRouter-Key", byokKey);
                    }
                    if (clientId != null && !clientId.isBlank()) {
                        headers.set("X-Client-Id", clientId);
                    }
                })
                .body(payload)
                .retrieve()
                .body(CopilotAnalyzeResponse.class);
    }

    @SuppressWarnings("unused")
    private List<MarketSummary> fallbackMarkets(String mode, Throwable cause) {
        log.warn("Python engine unavailable for getMarkets ({}), returning resilient fallback: {}", mode, cause.getMessage());
        long now = Instant.now().getEpochSecond();
        return List.of(
                new MarketSummary("BTC/USDT", "circuit-fallback", 0.0, 0.0, 0.0, 0.0, 0.0, now, "replay"),
                new MarketSummary("ETH/USDT", "circuit-fallback", 0.0, 0.0, 0.0, 0.0, 0.0, now, "replay")
        );
    }
}
