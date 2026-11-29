package io.cryptopulse.domain;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BacktestRunRepository extends JpaRepository<BacktestRunEntity, Long> {
    List<BacktestRunEntity> findTop20ByOwnerUsernameOrderByCreatedAtDesc(String ownerUsername);
    List<BacktestRunEntity> findByOwnerUsernameOrderByCreatedAtDesc(String ownerUsername);
}
