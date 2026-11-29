package io.cryptopulse.web;

import io.cryptopulse.client.PythonEngineClient;
import io.cryptopulse.dto.EngineDtos.CopilotAnalyzePayload;
import io.cryptopulse.dto.EngineDtos.CopilotAnalyzeResponse;
import io.cryptopulse.dto.EngineDtos.CopilotStatusResponse;
import io.cryptopulse.dto.EngineDtos.SweepRequestPayload;
import io.cryptopulse.dto.EngineDtos.SweepResponse;
import io.cryptopulse.security.AuthUtils;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class CopilotController {

    private final PythonEngineClient pythonEngineClient;

    public CopilotController(PythonEngineClient pythonEngineClient) {
        this.pythonEngineClient = pythonEngineClient;
    }

    public record CopilotAnalyzeRequestBody(
            @NotBlank String pair,
            @NotBlank String timeframe,
            String mode,
            @NotBlank @Size(min = 3, max = 600) String question,
            Boolean includeSweep,
            @Size(max = 120) String model
    ) {}

    public record SweepRequestBody(
            @NotBlank String pair,
            @NotBlank String timeframe,
            String mode,
            @Min(100) @Max(10_000_000) Double initialCash,
            @Min(0) @Max(200) Double commissionBps,
            String strategyFilter
    ) {}

    @GetMapping("/agent/status")
    public CopilotStatusResponse getStatus(Authentication auth, HttpServletRequest request) {
        return pythonEngineClient.getCopilotStatus(resolveClientId(auth, request));
    }

    @PostMapping("/agent/analyze")
    public CopilotAnalyzeResponse analyze(
            @Valid @RequestBody CopilotAnalyzeRequestBody req,
            @RequestHeader(value = "X-OpenRouter-Key", required = false) String byokKey,
            Authentication auth,
            HttpServletRequest request
    ) {
        CopilotAnalyzePayload payload = new CopilotAnalyzePayload(
                req.pair(),
                req.timeframe(),
                req.mode() != null && !req.mode().isBlank() ? req.mode() : "hybrid",
                req.question(),
                req.includeSweep() == null || req.includeSweep(),
                req.model()
        );
        return pythonEngineClient.analyzeWithCopilot(payload, byokKey, resolveClientId(auth, request));
    }

    @PostMapping("/backtests/sweep")
    public SweepResponse runSweep(@Valid @RequestBody SweepRequestBody req) {
        SweepRequestPayload payload = new SweepRequestPayload(
                req.pair(),
                req.timeframe(),
                req.mode() != null && !req.mode().isBlank() ? req.mode() : "hybrid",
                req.initialCash() != null ? req.initialCash() : 10_000.0,
                req.commissionBps() != null ? req.commissionBps() : 10.0,
                req.strategyFilter() != null && !req.strategyFilter().isBlank() ? req.strategyFilter() : "all"
        );
        return pythonEngineClient.runBacktestSweep(payload);
    }

    private static String resolveClientId(Authentication auth, HttpServletRequest request) {
        if (auth != null && auth.isAuthenticated()) {
            String user = AuthUtils.resolveUsername(auth);
            if (!user.isBlank()) {
                return user + ":" + request.getRemoteAddr();
            }
        }
        String forwarded = request.getHeader("X-Forwarded-For");
        return forwarded != null && !forwarded.isBlank()
                ? forwarded.split(",")[0].trim()
                : request.getRemoteAddr();
    }
}
