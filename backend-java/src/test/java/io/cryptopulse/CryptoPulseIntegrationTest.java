package io.cryptopulse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.nullable;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import io.cryptopulse.client.PythonEngineClient;
import io.cryptopulse.dto.EngineDtos.BacktestResponse;
import io.cryptopulse.dto.EngineDtos.CopilotAnalyzeResponse;
import io.cryptopulse.dto.EngineDtos.CopilotStatusResponse;
import io.cryptopulse.dto.EngineDtos.EquityPoint;
import io.cryptopulse.dto.EngineDtos.MarketScannerEntry;
import io.cryptopulse.dto.EngineDtos.MarketScannerResponse;
import io.cryptopulse.dto.EngineDtos.MarketSummary;
import io.cryptopulse.dto.EngineDtos.NewsArticle;
import io.cryptopulse.dto.EngineDtos.NewsFeedResponse;
import io.cryptopulse.dto.EngineDtos.RecentTradesResponse;
import io.cryptopulse.dto.EngineDtos.RecommendedBacktest;
import io.cryptopulse.dto.EngineDtos.SweepCandidate;
import io.cryptopulse.dto.EngineDtos.SweepResponse;
import io.cryptopulse.dto.EngineDtos.TradePrint;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.client.RestClientException;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Testcontainers
class CryptoPulseIntegrationTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> timescaledb = new PostgreSQLContainer<>(
            DockerImageName.parse("timescale/timescaledb:2.31.2-pg16-oss")
                    .asCompatibleSubstituteFor("postgres")
    );

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private PythonEngineClient pythonEngineClient;

    @BeforeEach
    void setupMocks() {
        long now = Instant.now().getEpochSecond();
        when(pythonEngineClient.getMarkets(anyString())).thenReturn(List.of(
                new MarketSummary("BTC/USDT", "kraken", 95400.0, 2.4, 96200.0, 92800.0, 125000000.0, now, "replay"),
                new MarketSummary("ETH/USDT", "kraken", 3420.0, 1.8, 3490.0, 3310.0, 54000000.0, now, "replay"),
                new MarketSummary("SOL/USDT", "kraken", 218.5, 4.1, 224.0, 205.0, 31000000.0, now, "replay")
        ));

        when(pythonEngineClient.runBacktest(any())).thenReturn(new BacktestResponse(
                "BTC/USDT", "1h", "sma_cross", "replay", 300,
                10000.0, 11240.5, 12.405, 8.2, 1.45, 2.1, -4.5, 60.0, 5,
                List.of(new EquityPoint(now - 3600, 10000.0, 0.0), new EquityPoint(now, 11240.5, 0.0)),
                List.of()
        ));

        when(pythonEngineClient.getCopilotStatus(nullable(String.class))).thenReturn(new CopilotStatusResponse(
                false,
                "openrouter/free",
                true,
                15,
                14,
                List.of("openrouter/free"),
                "Public telemetry only"
        ));

        when(pythonEngineClient.analyzeWithCopilot(any(), nullable(String.class), nullable(String.class)))
                .thenAnswer(inv -> {
                    String byok = inv.getArgument(1, String.class);
                    return new CopilotAnalyzeResponse(
                            "BTC/USDT",
                            "1h",
                            "replay",
                            byok != null && !byok.isBlank() ? "openrouter-byok" : "deterministic-quant",
                            byok != null ? "openrouter/free" : "quant-heuristics-v1",
                            false,
                            14,
                            "BTC/USDT Neutral Quant Regime",
                            "neutral",
                            68,
                            "Grounded test summary",
                            List.of("RSI neutral", "Positive spread"),
                            List.of("Watch anomaly spike"),
                            List.of("get_market_snapshot", "run_parameter_sweep"),
                            null,
                            new RecommendedBacktest(
                                    "BTC/USDT", "1h", "rsi_mean_reversion", 14, 30, 30, 70, 10000.0, 10.0, "Top Sharpe"
                            ),
                            List.of(new SweepCandidate(
                                    "rsi_mean_reversion", 14, 30, 30, 70, 3.2, -1.5, 1.15, -4.2, 75.0, 4, 10320.0, null
                            ))
                    );
                });

        when(pythonEngineClient.runBacktestSweep(any())).thenReturn(new SweepResponse(
                "BTC/USDT",
                "1h",
                "replay",
                8,
                List.of(new SweepCandidate(
                        "rsi_mean_reversion", 14, 30, 30, 70, 3.2, -1.5, 1.15, -4.2, 75.0, 4, 10320.0, null
                ))
        ));

        when(pythonEngineClient.getRecentTrades(anyString(), anyString(), eq(20), anyString()))
                .thenReturn(new RecentTradesResponse(
                        "BTC/USDT",
                        "kraken",
                        "replay",
                        62.5,
                        List.of(new TradePrint("trd-1", now, "buy", 95410.0, 0.45, 42934.5))
                ));

        when(pythonEngineClient.getNewsFeed(anyString(), eq(10), anyString()))
                .thenReturn(new NewsFeedResponse(
                        "ALL",
                        "replay",
                        now,
                        1,
                        0,
                        0,
                        List.of(new NewsArticle(
                                "CoinDesk",
                                "Bitcoin ETF inflows hit weekly milestone",
                                "https://example.com/news",
                                now,
                                "Institutional spot inflows increased.",
                                List.of("BTC"),
                                "BULLISH"
                        ))
                ));

        when(pythonEngineClient.getMarketScanner(anyString(), anyString()))
                .thenReturn(new MarketScannerResponse(
                        "1h",
                        now,
                        "replay",
                        "Informational analytics only.",
                        List.of(new MarketScannerEntry(
                                "BTC/USDT", 95400.0, 2.4, "BULLISH", 56.4, 18.2, 16.5, 0.04, 1, 0,
                                78, "STRONG_BUY_WATCH", "Above SMA20/EMA50 · Positive MACD", "replay"
                        ))
                ));
    }

    private String loginDemoJwt() throws Exception {
        MvcResult loginRes = mockMvc.perform(post("/api/v1/auth/demo-login"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andReturn();
        JsonNode loginNode = objectMapper.readTree(loginRes.getResponse().getContentAsString());
        return loginNode.get("accessToken").asText();
    }

    @Test
    void jwtSecurityEnforcesMutationsWhileDemoLoginUnlocksWriteAndDeleteApis() throws Exception {
        String positionJson = """
                {"symbol":"SOL/USDT","quantity":12.5,"avgEntryPrice":180.0,"notes":"Integration test"}
                """;

        mockMvc.perform(post("/api/v1/portfolio/positions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(positionJson))
                .andExpect(status().isUnauthorized());

        String unauthGqlMutation = objectMapper.writeValueAsString(Map.of(
                "query", "mutation { addPosition(input:{symbol:\"SOL/USDT\",quantity:1,avgEntryPrice:150}) { id } }"
        ));
        mockMvc.perform(post("/graphql")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(unauthGqlMutation))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").isNotEmpty());

        mockMvc.perform(get("/api/v1/auth/me"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(false));

        String token = loginDemoJwt();

        mockMvc.perform(get("/api/v1/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(true))
                .andExpect(jsonPath("$.username").value("demo-trader"));

        MvcResult created = mockMvc.perform(post("/api/v1/portfolio/positions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(positionJson))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.symbol").value("SOL/USDT"))
                .andReturn();

        long createdId = objectMapper.readTree(created.getResponse().getContentAsString()).get("id").asLong();

        mockMvc.perform(delete("/api/v1/portfolio/positions/{id}", createdId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNoContent());

        mockMvc.perform(delete("/api/v1/portfolio/positions/{id}", 999999L)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void backtestPersistsHistoryAndGraphQlBatchMappingResolvesLiveMarkets() throws Exception {
        String backtestPayload = """
                {"pair":"BTC/USDT","timeframe":"1h","strategy":"sma_cross","initialCash":10000,"commissionBps":10,"fastWindow":10,"slowWindow":30,"rsiOversold":30,"rsiOverbought":70,"mode":"replay"}
                """;

        mockMvc.perform(post("/api/v1/backtests")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(backtestPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.final_equity").value(11240.5));

        String graphqlBody = objectMapper.writeValueAsString(Map.of("query", """
                query {
                  portfolio {
                    ownerUsername
                    totalValueUsd
                    positions {
                      symbol
                      liveMarket {
                        lastPrice
                        dataSource
                      }
                    }
                  }
                  backtestRuns {
                    pair
                    strategy
                    totalReturnPct
                  }
                }
                """));

        mockMvc.perform(post("/graphql")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(graphqlBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").doesNotExist())
                .andExpect(jsonPath("$.data.portfolio.ownerUsername").value("demo-trader"))
                .andExpect(jsonPath("$.data.portfolio.positions[0].liveMarket.lastPrice").isNumber())
                .andExpect(jsonPath("$.data.backtestRuns[0].strategy").value("sma_cross"));
    }

    @Test
    void validationNotFoundAndUpstreamErrorsReturnCleanJsonPayloads() throws Exception {
        String token = loginDemoJwt();

        // Validation error on negative quantity
        mockMvc.perform(post("/api/v1/portfolio/positions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"symbol":"BTC/USDT","quantity":-1,"avgEntryPrice":90000}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("VALIDATION_ERROR"));

        // 404 on unknown alert
        mockMvc.perform(patch("/api/v1/alerts/999999/toggle")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNotFound());

        // Create and toggle alert cleanly
        MvcResult alertCreated = mockMvc.perform(post("/api/v1/alerts")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pair":"ETH/USDT","conditionType":"ABOVE","thresholdPrice":4200}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.active").value(true))
                .andReturn();

        long alertId = objectMapper.readTree(alertCreated.getResponse().getContentAsString()).get("id").asLong();
        mockMvc.perform(patch("/api/v1/alerts/{id}/toggle", alertId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.active").value(false));

        // Upstream engine exception maps cleanly to 502 ANALYTICS_ENGINE_ERROR
        when(pythonEngineClient.runBacktest(any())).thenThrow(new RestClientException("Engine timeout"));
        MvcResult errRes = mockMvc.perform(post("/api/v1/backtests")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pair":"BTC/USDT","timeframe":"1h","strategy":"sma_cross","initialCash":10000,"commissionBps":10,"fastWindow":10,"slowWindow":30,"rsiOversold":30,"rsiOverbought":70,"mode":"replay"}
                                """))
                .andExpect(status().isBadGateway())
                .andReturn();
        assertThat(errRes.getResponse().getContentAsString()).contains("ANALYTICS_ENGINE_ERROR");
    }

    @Test
    void copilotStatusAnalyzeAndSweepRelayByokHeaderCleanly() throws Exception {
        mockMvc.perform(get("/api/v1/agent/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.default_model").value("openrouter/free"))
                .andExpect(jsonPath("$.free_only_guard_enabled").value(true));

        mockMvc.perform(post("/api/v1/agent/analyze")
                        .header("X-OpenRouter-Key", "sk-or-byok-integration")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pair":"BTC/USDT","timeframe":"1h","mode":"replay","question":"Evaluate RSI and anomalies"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.provider_mode").value("openrouter-byok"))
                .andExpect(jsonPath("$.recommended_backtest.strategy").value("rsi_mean_reversion"));

        mockMvc.perform(post("/api/v1/backtests/sweep")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pair":"BTC/USDT","timeframe":"1h","mode":"replay","initialCash":10000,"commissionBps":10,"strategyFilter":"all"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.evaluated_configs").value(8))
                .andExpect(jsonPath("$.candidates[0].sharpe_ratio").value(1.15));

        mockMvc.perform(get("/api/v1/trades")
                        .param("pair", "BTC/USDT")
                        .param("exchange", "kraken")
                        .param("mode", "replay"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.buy_volume_pct").value(62.5))
                .andExpect(jsonPath("$.trades[0].side").value("buy"));

        mockMvc.perform(get("/api/v1/news")
                        .param("asset", "ALL")
                        .param("mode", "replay"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bullish_count").value(1))
                .andExpect(jsonPath("$.articles[0].sentiment").value("BULLISH"));

        mockMvc.perform(get("/api/v1/scanner")
                        .param("timeframe", "1h")
                        .param("mode", "replay"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.markets[0].confluence_score").value(78))
                .andExpect(jsonPath("$.markets[0].signal_badge").value("STRONG_BUY_WATCH"));
    }

    @Test
    void watchdogEvaluatesPriceAlertsAndDispatchesDiscordWebhookPayload() throws Exception {
        String token = loginDemoJwt();
        List<String> receivedPayloads = new CopyOnWriteArrayList<>();
        HttpServer hookServer = HttpServer.create(new InetSocketAddress(0), 0);
        hookServer.createContext("/discord-hook", exchange -> {
            try (InputStream is = exchange.getRequestBody()) {
                receivedPayloads.add(new String(is.readAllBytes(), StandardCharsets.UTF_8));
            }
            byte[] resp = "{\"ok\":true}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, resp.length);
            exchange.getResponseBody().write(resp);
            exchange.close();
        });
        hookServer.start();

        try {
            String hookUrl = "http://localhost:" + hookServer.getAddress().getPort() + "/discord-hook/secret-token-1234";
            MvcResult webhookCreated = mockMvc.perform(post("/api/v1/alerts/webhooks")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "channelType", "DISCORD",
                                    "label", "Integration Discord",
                                    "webhookUrl", hookUrl
                            ))))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.channelType").value("DISCORD"))
                    .andReturn();

            long webhookId = objectMapper.readTree(webhookCreated.getResponse().getContentAsString()).get("id").asLong();

            // Masked URL check
            mockMvc.perform(get("/api/v1/alerts/webhooks"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$[0].maskedUrl").value(org.hamcrest.Matchers.containsString("...")));

            // Direct test delivery
            mockMvc.perform(post("/api/v1/alerts/webhooks/{id}/test", webhookId)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status").value("SENT"));

            // Create BELOW alert that crosses current BTC price (mocked at 95400.0 <= 96000.0)
            mockMvc.perform(post("/api/v1/alerts")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"pair":"BTC/USDT","conditionType":"BELOW","thresholdPrice":96000}
                                    """))
                    .andExpect(status().isCreated());

            mockMvc.perform(post("/api/v1/alerts/evaluate-now")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.triggeredAlerts").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1)))
                    .andExpect(jsonPath("$.deliveriesRecorded").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1)));

            assertThat(receivedPayloads).hasSizeGreaterThanOrEqualTo(2);
            assertThat(receivedPayloads.getLast()).contains("CryptoPulse Watchdog").contains("BTC/USDT");

            mockMvc.perform(get("/api/v1/alerts/deliveries"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$[0].status").value("SENT"));

            mockMvc.perform(delete("/api/v1/alerts/webhooks/{id}", webhookId)
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                    .andExpect(status().isNoContent());
        } finally {
            hookServer.stop(0);
        }
    }
}
