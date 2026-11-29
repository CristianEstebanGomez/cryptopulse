package io.cryptopulse.domain;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PortfolioPositionRepository extends JpaRepository<PortfolioPositionEntity, Long> {
    List<PortfolioPositionEntity> findByPortfolioIdOrderByIdAsc(Long portfolioId);
    long countByPortfolioId(Long portfolioId);
}
