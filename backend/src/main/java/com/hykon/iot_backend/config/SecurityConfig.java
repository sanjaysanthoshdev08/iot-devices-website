package com.hykon.iot_backend.config;

import com.hykon.iot_backend.repository.UserRepository;
import com.hykon.iot_backend.security.JwtAuthenticationFilter;
import com.hykon.iot_backend.service.JwtService;
import com.hykon.iot_backend.service.LoginSessionService;

import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfigurationSource;

@Configuration
public class SecurityConfig {

    @Bean
    public JwtAuthenticationFilter jwtAuthenticationFilter(
            JwtService jwtService,
            UserRepository userRepository,
            LoginSessionService loginSessionService
    ) {
        return new JwtAuthenticationFilter(
                jwtService, userRepository, loginSessionService
        );
    }

    // Keep the JWT filter registered only in Spring Security's filter chain.
    @Bean
    public FilterRegistrationBean<JwtAuthenticationFilter>
    jwtAuthenticationFilterRegistration(
            JwtAuthenticationFilter jwtAuthenticationFilter
    ) {
        FilterRegistrationBean<JwtAuthenticationFilter> registration =
                new FilterRegistrationBean<>(jwtAuthenticationFilter);

        registration.setEnabled(false);

        return registration;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            CorsConfigurationSource corsConfigurationSource
    ) throws Exception {

        http
            // Enable the CORS policy defined in CorsConfig.
            .cors(cors ->
                cors.configurationSource(corsConfigurationSource)
            )
            .csrf(csrf -> csrf.disable())
            .formLogin(form -> form.disable())
            .httpBasic(basic -> basic.disable())
            .sessionManagement(session ->
                session.sessionCreationPolicy(SessionCreationPolicy.STATELESS)
            )
            .exceptionHandling(exceptions ->
                exceptions
                    // 401: authentication is missing or unsuccessful.
                    .authenticationEntryPoint(
                        (request, response, authException) -> {
                            response.setStatus(HttpStatus.UNAUTHORIZED.value());
                            response.setContentType("application/json");
                            response.setCharacterEncoding("UTF-8");

                            response.getWriter().write(
                                "{\"success\":false,\"status\":401,"
                                + "\"error\":\"Unauthorized\","
                                + "\"message\":\"Authentication is required\"}"
                            );
                        }
                    )

                    // 403: authenticated user lacks the required permission.
                    .accessDeniedHandler(
                        (request, response, accessDeniedException) -> {
                            response.setStatus(HttpStatus.FORBIDDEN.value());
                            response.setContentType("application/json");
                            response.setCharacterEncoding("UTF-8");

                            response.getWriter().write(
                                "{\"success\":false,\"status\":403,"
                                + "\"error\":\"Forbidden\","
                                + "\"message\":\"You do not have permission "
                                + "to access this resource\"}"
                            );
                        }
                    )
            )
            .authorizeHttpRequests(auth -> auth

                // Public Swagger UI and OpenAPI documentation.
                .requestMatchers(
                    "/swagger-ui.html",
                    "/swagger-ui/**",
                    "/v3/api-docs",
                    "/v3/api-docs/**"
                ).permitAll()

                // Public authentication endpoints: POST only.
                .requestMatchers(
                    HttpMethod.POST,
                    "/api/v1/auth/register",
                    "/api/v1/auth/login",
                    "/api/v1/auth/google",
                    "/api/v1/auth/refresh",
                    "/api/v1/auth/logout",
                    "/api/v1/auth/forgot-password",
                    "/api/v1/auth/reset-password",
                    "/api/v1/public/enquiries"
                ).permitAll()

                // Permit Spring Boot's error endpoint.
                .requestMatchers("/error").permitAll()

                // Health check for uptime monitors and Docker: only the plain UP / DOWN status.
                .requestMatchers(HttpMethod.GET, "/actuator/health").permitAll()

                // Admin endpoints require the HYKON_ADMIN role.
                .requestMatchers("/api/v1/admin/**").hasRole("HYKON_ADMIN")

                // Device claims require USER; shared user endpoints allow all three roles.
                .requestMatchers(
                    HttpMethod.POST,
                    "/api/v1/user/devices/claim"
                ).hasRole("USER")

                .requestMatchers("/api/v1/user/**")
                    .hasAnyRole("USER", "DISTRIBUTOR_ADMIN", "HYKON_ADMIN", "BRANCH_ADMIN")

                // All remaining endpoints require authentication.
                .requestMatchers(
                    HttpMethod.POST,
                    "/api/v1/management/devices",
                    "/api/v1/management/devices/**"
                ).hasAnyRole("HYKON_ADMIN", "DISTRIBUTOR_ADMIN", "BRANCH_ADMIN")

                .requestMatchers(
                    HttpMethod.GET,
                    "/api/v1/management/devices/options"
                ).hasAnyRole("HYKON_ADMIN", "DISTRIBUTOR_ADMIN", "BRANCH_ADMIN")

                .requestMatchers(
                    HttpMethod.DELETE,
                    "/api/v1/management/devices/**"
                ).hasAnyRole("HYKON_ADMIN", "DISTRIBUTOR_ADMIN", "BRANCH_ADMIN")

                .requestMatchers(
                    HttpMethod.POST,
                    "/api/v1/management/device-purchases"
                ).hasAnyRole("HYKON_ADMIN", "DISTRIBUTOR_ADMIN", "BRANCH_ADMIN")

                .requestMatchers(
                    HttpMethod.GET,
                    "/api/v1/devices",
                    "/api/v1/devices/*"
                ).hasAnyRole("USER", "DISTRIBUTOR_ADMIN", "HYKON_ADMIN", "BRANCH_ADMIN")

                .requestMatchers(
                    HttpMethod.POST,
                    "/api/v1/distributor/access/verify"
                ).hasRole("DISTRIBUTOR_ADMIN")

                .requestMatchers(
                    HttpMethod.POST,
                    "/api/v1/distributor/branches"
                ).hasRole("DISTRIBUTOR_ADMIN")

                .requestMatchers(
                    HttpMethod.GET,
                    "/api/v1/distributor/directory"
                ).hasAnyRole("DISTRIBUTOR_ADMIN", "HYKON_ADMIN")

                .requestMatchers(
                    HttpMethod.POST,
                    "/api/v1/distributor/distributors",
                    "/api/v1/distributor/distributors/register"
                ).hasAnyRole("DISTRIBUTOR_ADMIN", "HYKON_ADMIN")

                .requestMatchers(
                    HttpMethod.GET,
                    "/api/v1/distributor/logins"
                ).hasRole("DISTRIBUTOR_ADMIN")

                .anyRequest().authenticated()
            )
            .addFilterBefore(
                jwtAuthenticationFilter,
                UsernamePasswordAuthenticationFilter.class
            );

        return http.build();
    }
}