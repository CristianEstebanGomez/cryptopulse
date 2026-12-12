package io.cryptopulse.service;

import io.cryptopulse.client.PythonEngineClient;
import io.cryptopulse.domain.BacktestRunEntity;
import io.cryptopulse.domain.BacktestRunRepository;
import io.cryptopulse.dto.EngineDtos.BacktestRequestPayload;
import io.cryptopulse.dto.EngineDtos.BacktestResponse;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BacktestService {

    private static final int MAX_PERSISTED_RUNS_PER_USER = 40;

    private final PythonEngineClient engineClient;
    private final BacktestRunRepository runRepository;

    public BacktestService(PythonEngineClient engineClient, BacktestRunRepository runRepository) {
        this.engineClient = engineClient;
        this.runRepository = runRepository;
    }

    public BacktestResponse preview(BacktestRequestPayload payload) {
        return engineClient.runBacktest(payload);
    }

    @Transactional
    public BacktestResponse executeAndPersist(String username, BacktestRequestPayload payload) {
        String resolvedUser = (username == null || username.isBlank()) ? PortfolioService.DEMO_USER : username;
        BacktestResponse res = engineClient.runBacktest(payload);

        BacktestRunEntity entity = new BacktestRunEntity();
        entity.setOwnerUsername(resolvedUser);
        entity.setPair(res.pair());
        entity.setTimeframe(res.timeframe());
        entity.setStrategy(res.strategy());
        entity.setInitialCash(BigDecimal.valueOf(res.initialCash()));
        entity.setFinalEquity(BigDecimal.valueOf(res.finalEquity()));
        entity.setTotalReturnPct(BigDecimal.valueOf(res.totalReturnPct()));
        entity.setSharpeRatio(BigDecimal.valueOf(res.sharpeRatio()));
        entity.setMaxDrawdownPct(BigDecimal.valueOf(res.maxDrawdownPct()));
        entity.setWinRatePct(BigDecimal.valueOf(res.winRatePct()));
        entity.setTradeCount(res.tradeCount());
        entity.setDataSource(res.dataSource());
        runRepository.save(entity);

        List<BacktestRunEntity> runs = runRepository.findByOwnerUsernameOrderByCreatedAtDesc(resolvedUser);
        if (runs.size() > MAX_PERSISTED_RUNS_PER_USER) {
            runRepository.deleteAll(runs.subList(MAX_PERSISTED_RUNS_PER_USER, runs.size()));
        }

        return res;
    }

    @Transactional(readOnly = true)
    public List<BacktestRunEntity> getRecentRuns(String username) {
        String resolvedUser = (username == null || username.isBlank()) ? PortfolioService.DEMO_USER : username;
        return runRepository.findTop20ByOwnerUsernameOrderByCreatedAtDesc(resolvedUser);
    }
}
