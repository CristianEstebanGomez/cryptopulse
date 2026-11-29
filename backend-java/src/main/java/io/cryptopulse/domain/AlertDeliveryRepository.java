package io.cryptopulse.domain;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AlertDeliveryRepository extends JpaRepository<AlertDeliveryEntity, Long> {
    List<AlertDeliveryEntity> findTop25ByOwnerUsernameOrderByCreatedAtDesc(String ownerUsername);
    List<AlertDeliveryEntity> findByOwnerUsernameOrderByCreatedAtDesc(String ownerUsername);
}
