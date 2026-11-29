package io.cryptopulse.ws;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.cryptopulse.client.PythonEngineClient;
import io.cryptopulse.dto.EngineDtos.MarketSummary;
import java.io.IOException;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

@Component
public class MarketWebSocketHandler extends TextWebSocketHandler {

    private static final Logger log = LoggerFactory.getLogger(MarketWebSocketHandler.class);
    private static final int MAX_WS_SESSIONS = 100;

    private final Set<WebSocketSession> sessions = ConcurrentHashMap.newKeySet();
    private final PythonEngineClient engineClient;
    private final ObjectMapper objectMapper;

    public MarketWebSocketHandler(PythonEngineClient engineClient, ObjectMapper objectMapper) {
        this.engineClient = engineClient;
        this.objectMapper = objectMapper;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        if (sessions.size() >= MAX_WS_SESSIONS) {
            try {
                session.close(CloseStatus.POLICY_VIOLATION.withReason("WebSocket connection cap reached"));
            } catch (IOException ignored) {
                // ignore
            }
            return;
        }
        sessions.add(session);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        sessions.remove(session);
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        sessions.remove(session);
        log.debug("WebSocket transport error for {}: {}", session.getId(), exception.getMessage());
    }

    @Scheduled(fixedDelay = 3000)
    public void broadcastMarketTicks() {
        if (sessions.isEmpty()) {
            return;
        }
        try {
            List<MarketSummary> markets = engineClient.getMarkets("hybrid");
            String payload = objectMapper.writeValueAsString(markets);
            TextMessage message = new TextMessage(payload);
            for (WebSocketSession session : sessions) {
                if (session.isOpen()) {
                    try {
                        session.sendMessage(message);
                    } catch (IOException ex) {
                        log.debug("Closing broken WebSocket session {}: {}", session.getId(), ex.getMessage());
                        sessions.remove(session);
                    }
                }
            }
        } catch (Exception ex) {
            log.debug("Market tick broadcast skipped: {}", ex.getMessage());
        }
    }
}
