package io.cryptopulse.web;

import io.cryptopulse.security.AuthUtils;
import io.cryptopulse.security.JwtService;
import io.cryptopulse.service.PortfolioService;
import java.util.Map;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final JwtService jwtService;

    public AuthController(JwtService jwtService) {
        this.jwtService = jwtService;
    }

    @PostMapping("/demo-login")
    public Map<String, String> demoLogin() {
        String token = jwtService.issueDemoToken(PortfolioService.DEMO_USER);
        return Map.of(
                "accessToken", token,
                "tokenType", "Bearer",
                "username", PortfolioService.DEMO_USER
        );
    }

    @GetMapping("/me")
    public Map<String, Object> me(Authentication authentication) {
        boolean authenticated = AuthUtils.isAuthenticatedUser(authentication);
        return Map.of(
                "authenticated", authenticated,
                "username", authenticated ? authentication.getName() : "guest"
        );
    }
}
