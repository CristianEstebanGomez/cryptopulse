package io.cryptopulse.domain;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PriceAlertRepository extends JpaRepository<PriceAlertEntity, Long> {
    List<PriceAlertEntity> findByOwnerUsernameOrderByCreatedAtDesc(String ownerUsername);
    List<PriceAlertEntity> findByActiveTrue();
    long countByOwnerUsername(String ownerUsername);
}
