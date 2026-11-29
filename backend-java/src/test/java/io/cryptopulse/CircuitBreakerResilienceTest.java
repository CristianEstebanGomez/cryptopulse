package io.cryptopulse;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import io.cryptopulse.client.PythonEngineClient;
import io.cryptopulse.dto.EngineDtos.MarketSummary;
import java.net.InetSocketAddress;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

@SpringBootTest
@ActiveProfiles("test")
@Testcontainers
class CircuitBreakerResilienceTest {

    private static HttpServer failingEngineServer;

    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> timescaledb = new PostgreSQLContainer<>(
            DockerImageName.parse("timescale/timescaledb:2.31.2-pg16-oss")
                    .asCompatibleSubstituteFor("postgres")
    );

    @DynamicPropertySource
    static void registerFailingEngineUrl(DynamicPropertyRegistry registry) throws Exception {
        failingEngineServer = HttpServer.create(new InetSocketAddress(0), 0);
        failingEngineServer.createContext("/engine/markets", exchange -> {
            exchange.sendResponseHeaders(500, -1);
            exchange.close();
        });
        failingEngineServer.start();
        registry.add("cryptopulse.engine-url", () -> "http://localhost:" + failingEngineServer.getAddress().getPort());
    }

    @Autowired
    private PythonEngineClient pythonEngineClient;

    @Test
    void resilience4jCircuitBreakerReturnsFallbackWhenEngineReturns500() {
        try {
            List<MarketSummary> markets = pythonEngineClient.getMarkets("hybrid");
            assertThat(markets).isNotEmpty();
            assertThat(markets.getFirst().exchange()).isEqualTo("circuit-fallback");
            assertThat(markets.getFirst().dataSource()).isEqualTo("replay");
        } finally {
            if (failingEngineServer != null) {
                failingEngineServer.stop(0);
            }
        }
    }
}
