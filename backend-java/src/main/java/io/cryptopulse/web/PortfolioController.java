package io.cryptopulse.web;

import io.cryptopulse.domain.PortfolioPositionEntity;
import io.cryptopulse.security.AuthUtils;
import io.cryptopulse.service.PortfolioService;
import io.cryptopulse.service.PortfolioService.PortfolioView;
import io.cryptopulse.service.PortfolioService.PositionView;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/portfolio")
public class PortfolioController {

    private final PortfolioService portfolioService;

    public PortfolioController(PortfolioService portfolioService) {
        this.portfolioService = portfolioService;
    }

    public record CreatePositionRequest(
            @NotBlank String symbol,
            @Positive double quantity,
            @Positive double avgEntryPrice,
            String notes
    ) {}

    @GetMapping
    public PortfolioView getPortfolio(Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        return portfolioService.getPortfolioSummary(username);
    }

    @PostMapping("/positions")
    @ResponseStatus(HttpStatus.CREATED)
    public PositionView addPosition(
            @Valid @RequestBody CreatePositionRequest req,
            Authentication authentication
    ) {
        String username = AuthUtils.resolveUsername(authentication);
        PortfolioPositionEntity saved = portfolioService.addPosition(
                username, req.symbol(), req.quantity(), req.avgEntryPrice(), req.notes()
        );
        return new PositionView(
                saved.getId(),
                saved.getSymbol(),
                saved.getQuantity().doubleValue(),
                saved.getAvgEntryPrice().doubleValue(),
                saved.getNotes(),
                null
        );
    }

    @DeleteMapping("/positions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deletePosition(@PathVariable Long id, Authentication authentication) {
        String username = AuthUtils.resolveUsername(authentication);
        if (!portfolioService.deletePosition(id, username)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Position not found");
        }
    }
}
