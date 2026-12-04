package com.hykon.iot_backend.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Clock;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Slows down password guessing: after too many FAILED logins from one address within a short time,
 * further login attempts from that address are refused for a while (HTTP 429). A successful login
 * clears the count. Applies to email login and Google sign-in.
 */
@Component
public class LoginRateLimitFilter extends OncePerRequestFilter {

    private static final Set<String> LIMITED_PATHS =
            Set.of("/api/v1/auth/login", "/api/v1/auth/google");

    private final int maxFailures;
    private final long windowMillis;
    private final Clock clock;
    private final ConcurrentHashMap<String, Deque<Long>> failures = new ConcurrentHashMap<>();

    @org.springframework.beans.factory.annotation.Autowired
    public LoginRateLimitFilter(
            @Value("${app.login-limit.max-failures:10}") int maxFailures,
            @Value("${app.login-limit.window-seconds:600}") long windowSeconds
    ) {
        this(maxFailures, windowSeconds, Clock.systemUTC());
    }

    LoginRateLimitFilter(int maxFailures, long windowSeconds, Clock clock) {
        this.maxFailures = Math.max(1, maxFailures);
        this.windowMillis = Math.max(1, windowSeconds) * 1000L;
        this.clock = clock;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !"POST".equalsIgnoreCase(request.getMethod())
                || !LIMITED_PATHS.contains(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain chain
    ) throws ServletException, IOException {

        String key = request.getRemoteAddr();

        if (recentFailures(key) >= maxFailures) {
            response.setStatus(429);
            response.setContentType("application/json");
            response.setHeader("Retry-After", String.valueOf(windowMillis / 1000));
            response.getWriter().write(
                    "{\"success\":false,\"status\":429,\"error\":\"Too Many Requests\","
                            + "\"message\":\"Too many failed login attempts. Please wait a few minutes and try again.\"}");
            return;
        }

        chain.doFilter(request, response);

        int status = response.getStatus();
        if (status == 401) {
            record(key);
        } else if (status == 200) {
            failures.remove(key);
        }
    }

    private int recentFailures(String key) {
        Deque<Long> times = failures.get(key);
        if (times == null) return 0;
        synchronized (times) {
            prune(times);
            return times.size();
        }
    }

    private void record(String key) {
        Deque<Long> times = failures.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (times) {
            prune(times);
            times.addLast(clock.millis());
        }
        if (failures.size() > 10_000) {
            failures.entrySet().removeIf(e -> {
                synchronized (e.getValue()) {
                    prune(e.getValue());
                    return e.getValue().isEmpty();
                }
            });
        }
    }

    private void prune(Deque<Long> times) {
        long cutoff = clock.millis() - windowMillis;
        while (!times.isEmpty() && times.peekFirst() < cutoff) {
            times.pollFirst();
        }
    }
}
