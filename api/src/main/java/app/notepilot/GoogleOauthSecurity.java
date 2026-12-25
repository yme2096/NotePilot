package app.notepilot;

import java.io.IOException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.oauth2.client.CommonOAuth2Provider;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.server.ResponseStatusException;

@Configuration
class GoogleOauthSecurity {
    @Bean
    @ConditionalOnProperty(name="notepilot.google.enabled", havingValue="false", matchIfMissing=true)
    SecurityFilterChain passwordOnly(HttpSecurity http) throws Exception {
        // Workspace checks its own account cookie and Origin for all personal API writes.
        // The security chain is also needed when OAuth is disabled so the application
        // starts successfully without Google credentials.
        return http.csrf(AbstractHttpConfigurer::disable)
                .authorizeHttpRequests(auth -> auth.anyRequest().permitAll())
                .build();
    }

    @Bean
    @ConditionalOnProperty(name="notepilot.google.enabled", havingValue="true")
    ClientRegistrationRepository googleRegistration(
            @Value("${GOOGLE_CLIENT_ID:}") String clientId,
            @Value("${GOOGLE_CLIENT_SECRET:}") String clientSecret) {
        if (clientId.isBlank() || clientSecret.isBlank())
            throw new IllegalStateException("Google OAuth enabled but the Google client ID or secret is missing");
        return new InMemoryClientRegistrationRepository(CommonOAuth2Provider.GOOGLE.getBuilder("google")
                .clientId(clientId).clientSecret(clientSecret)
                .scope("openid", "email", "profile")
                .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                .build());
    }

    @Bean
    @ConditionalOnProperty(name="notepilot.google.enabled", havingValue="true")
    SecurityFilterChain googleOauth(HttpSecurity http, Workspace workspace) throws Exception {
        return http.csrf(AbstractHttpConfigurer::disable)
                .authorizeHttpRequests(auth -> auth.anyRequest().permitAll())
                .oauth2Login(oauth -> oauth
                        .successHandler((request, response, authentication) -> {
                            if (!(authentication.getPrincipal() instanceof OidcUser oidc)
                                    || !Boolean.TRUE.equals(oidc.getEmailVerified())) {
                                response.sendRedirect("/?authError=google-unverified");
                                return;
                            }
                            try {
                                workspace.googleLogin(oidc.getSubject(), oidc.getEmail(), request, response);
                                response.sendRedirect("/");
                            } catch (ResponseStatusException rejected) {
                                response.sendRedirect("/?authError=google-link-required");
                            }
                        })
                        .failureHandler((request, response, failure) ->
                                response.sendRedirect("/?authError=google-failed")))
                .build();
    }
}
