package io.cryptopulse.security;

import io.cryptopulse.service.PortfolioService;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;

public final class AuthUtils {

    private AuthUtils() {}

    public static boolean isAuthenticatedUser(Authentication authentication) {
        return authentication != null
                && authentication.isAuthenticated()
                && !(authentication instanceof AnonymousAuthenticationToken)
                && !"anonymousUser".equals(authentication.getName());
    }

    public static String resolveUsername(Authentication authentication) {
        return isAuthenticatedUser(authentication) ? authentication.getName() : PortfolioService.DEMO_USER;
    }
}
