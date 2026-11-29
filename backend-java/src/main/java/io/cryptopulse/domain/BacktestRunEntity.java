package io.cryptopulse.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;

@Entity
@Table(name = "backtest_runs")
public class BacktestRunEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "owner_username", nullable = false, length = 64)
    private String ownerUsername;

    @Column(nullable = false, length = 24)
    private String pair;

    @Column(nullable = false, length = 12)
    private String timeframe;

    @Column(nullable = false, length = 48)
    private String strategy;

    @Column(name = "initial_cash", nullable = false, precision = 20, scale = 4)
    private BigDecimal initialCash;

    @Column(name = "final_equity", nullable = false, precision = 20, scale = 4)
    private BigDecimal finalEquity;

    @Column(name = "total_return_pct", nullable = false, precision = 12, scale = 4)
    private BigDecimal totalReturnPct;

    @Column(name = "sharpe_ratio", nullable = false, precision = 12, scale = 4)
    private BigDecimal sharpeRatio;

    @Column(name = "max_drawdown_pct", nullable = false, precision = 12, scale = 4)
    private BigDecimal maxDrawdownPct;

    @Column(name = "win_rate_pct", nullable = false, precision = 12, scale = 4)
    private BigDecimal winRatePct;

    @Column(name = "trade_count", nullable = false)
    private int tradeCount;

    @Column(name = "data_source", nullable = false, length = 16)
    private String dataSource;

    @Column(name = "created_at", nullable = false)
    private OffsetDateTime createdAt = OffsetDateTime.now();

    public Long getId() { return id; }
    public String getOwnerUsername() { return ownerUsername; }
    public void setOwnerUsername(String ownerUsername) { this.ownerUsername = ownerUsername; }
    public String getPair() { return pair; }
    public void setPair(String pair) { this.pair = pair; }
    public String getTimeframe() { return timeframe; }
    public void setTimeframe(String timeframe) { this.timeframe = timeframe; }
    public String getStrategy() { return strategy; }
    public void setStrategy(String strategy) { this.strategy = strategy; }
    public BigDecimal getInitialCash() { return initialCash; }
    public void setInitialCash(BigDecimal initialCash) { this.initialCash = initialCash; }
    public BigDecimal getFinalEquity() { return finalEquity; }
    public void setFinalEquity(BigDecimal finalEquity) { this.finalEquity = finalEquity; }
    public BigDecimal getTotalReturnPct() { return totalReturnPct; }
    public void setTotalReturnPct(BigDecimal totalReturnPct) { this.totalReturnPct = totalReturnPct; }
    public BigDecimal getSharpeRatio() { return sharpeRatio; }
    public void setSharpeRatio(BigDecimal sharpeRatio) { this.sharpeRatio = sharpeRatio; }
    public BigDecimal getMaxDrawdownPct() { return maxDrawdownPct; }
    public void setMaxDrawdownPct(BigDecimal maxDrawdownPct) { this.maxDrawdownPct = maxDrawdownPct; }
    public BigDecimal getWinRatePct() { return winRatePct; }
    public void setWinRatePct(BigDecimal winRatePct) { this.winRatePct = winRatePct; }
    public int getTradeCount() { return tradeCount; }
    public void setTradeCount(int tradeCount) { this.tradeCount = tradeCount; }
    public String getDataSource() { return dataSource; }
    public void setDataSource(String dataSource) { this.dataSource = dataSource; }
    public OffsetDateTime getCreatedAt() { return createdAt; }
}
