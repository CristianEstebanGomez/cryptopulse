package io.cryptopulse.service;

import io.cryptopulse.client.PythonEngineClient;
import io.cryptopulse.domain.PortfolioEntity;
import io.cryptopulse.domain.PortfolioPositionEntity;
import io.cryptopulse.domain.PortfolioPositionRepository;
import io.cryptopulse.domain.PortfolioRepository;
import io.cryptopulse.dto.EngineDtos.MarketSummary;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PortfolioService {

    public static final String DEMO_USER = "demo-trader";
    public static final int MAX_POSITIONS_PER_PORTFOLIO = 25;
    private static final String PAIR_REGEX = "^[A-Z0-9]{2,10}/[A-Z0-9]{2,10}$";

    private final PortfolioRepository portfolioRepository;
    private final PortfolioPositionRepository positionRepository;
    private final PythonEngineClient engineClient;

    public PortfolioService(
            PortfolioRepository portfolioRepository,
            PortfolioPositionRepository positionRepository,
            PythonEngineClient engineClient
    ) {
        this.portfolioRepository = portfolioRepository;
        this.positionRepository = positionRepository;
        this.engineClient = engineClient;
    }

    public record PositionView(
            Long id,
            String symbol,
            double quantity,
            double avgEntryPrice,
            String notes,
            MarketSummary liveMarket
    ) {}

    public record PortfolioView(
            Long id,
            String ownerUsername,
            String displayName,
            String baseCurrency,
            double totalValueUsd,
            double totalCostUsd,
            double unrealizedPnlUsd,
            double unrealizedPnlPct,
            List<PositionView> positions
    ) {}

    public PortfolioEntity getOrCreatePortfolio(String username) {
        String resolved = (username == null || username.isBlank()) ? DEMO_USER : username;
        return portfolioRepository.findByOwnerUsername(resolved)
                .orElseGet(() -> {
                    PortfolioEntity entity = new PortfolioEntity();
                    entity.setOwnerUsername(resolved);
                    entity.setDisplayName(resolved + " Portfolio");
                    entity.setBaseCurrency("USDT");
                    return portfolioRepository.save(entity);
                });
    }

    @Transactional(readOnly = true)
    public List<PortfolioPositionEntity> getPositions(String username) {
        PortfolioEntity portfolio = portfolioRepository
                .findByOwnerUsername((username == null || username.isBlank()) ? DEMO_USER : username)
                .orElse(null);
        if (portfolio == null) {
            return List.of();
        }
        return positionRepository.findByPortfolioIdOrderByIdAsc(portfolio.getId());
    }

    @Transactional
    public PortfolioView getPortfolioSummary(String username) {
        PortfolioEntity portfolio = getOrCreatePortfolio(username);
        List<PortfolioPositionEntity> entities = positionRepository.findByPortfolioIdOrderByIdAsc(portfolio.getId());
        Map<String, MarketSummary> marketMap = engineClient.getMarkets("hybrid").stream()
                .collect(Collectors.toMap(MarketSummary::pair, m -> m, (a, b) -> a));

        double totalValue = 0.0;
        double totalCost = 0.0;

        List<PositionView> views = new java.util.ArrayList<>();
        for (PortfolioPositionEntity e : entities) {
            double qty = e.getQuantity().doubleValue();
            double entry = e.getAvgEntryPrice().doubleValue();
            MarketSummary live = marketMap.get(e.getSymbol());
            double currentPrice = (live != null && live.lastPrice() > 0) ? live.lastPrice() : entry;
            totalValue += qty * currentPrice;
            totalCost += qty * entry;
            views.add(new PositionView(e.getId(), e.getSymbol(), qty, entry, e.getNotes(), live));
        }

        double pnl = totalValue - totalCost;
        double pnlPct = totalCost > 0 ? (pnl / totalCost) * 100.0 : 0.0;
        return new PortfolioView(
                portfolio.getId(),
                portfolio.getOwnerUsername(),
                portfolio.getDisplayName(),
                portfolio.getBaseCurrency(),
                round2(totalValue),
                round2(totalCost),
                round2(pnl),
                round2(pnlPct),
                views
        );
    }

    @Transactional
    public PortfolioPositionEntity addPosition(String username, String symbol, double quantity, double avgEntryPrice, String notes) {
        String normalizedSymbol = symbol != null ? symbol.trim().toUpperCase() : "";
        if (!normalizedSymbol.matches(PAIR_REGEX)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Symbol must match BASE/QUOTE format (e.g. BTC/USDT)");
        }
        if (!Double.isFinite(quantity) || quantity <= 0 || !Double.isFinite(avgEntryPrice) || avgEntryPrice <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity and entry price must be finite positive numbers");
        }
        PortfolioEntity portfolio = getOrCreatePortfolio(username);
        if (positionRepository.countByPortfolioId(portfolio.getId()) >= MAX_POSITIONS_PER_PORTFOLIO) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Demo portfolio limit reached (max " + MAX_POSITIONS_PER_PORTFOLIO + " positions). Remove one first."
            );
        }
        String safeNotes = notes != null ? notes.trim() : null;
        if (safeNotes != null && safeNotes.length() > 250) {
            safeNotes = safeNotes.substring(0, 250);
        }
        PortfolioPositionEntity pos = new PortfolioPositionEntity();
        pos.setPortfolio(portfolio);
        pos.setSymbol(normalizedSymbol);
        pos.setQuantity(BigDecimal.valueOf(quantity));
        pos.setAvgEntryPrice(BigDecimal.valueOf(avgEntryPrice));
        pos.setNotes(safeNotes);
        pos.setUpdatedAt(OffsetDateTime.now());
        return positionRepository.save(pos);
    }

    @Transactional
    public boolean deletePosition(Long id, String username) {
        String owner = (username == null || username.isBlank()) ? DEMO_USER : username;
        return positionRepository.findById(id)
                .filter(pos -> pos.getPortfolio() != null && owner.equals(pos.getPortfolio().getOwnerUsername()))
                .map(pos -> {
                    positionRepository.delete(pos);
                    return true;
                })
                .orElse(false);
    }

    private static double round2(double value) {
        return Math.round(value * 100.0) / 100.0;
    }
}
