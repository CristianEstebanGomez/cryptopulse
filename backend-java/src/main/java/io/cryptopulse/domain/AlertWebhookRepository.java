package io.cryptopulse.domain;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AlertWebhookRepository extends JpaRepository<AlertWebhookEntity, Long> {
    List<AlertWebhookEntity> findByOwnerUsernameOrderByCreatedAtDesc(String ownerUsername);
    List<AlertWebhookEntity> findByOwnerUsernameAndEnabledTrue(String ownerUsername);
    long countByOwnerUsername(String ownerUsername);
}
