package com.hykon.iot_backend.config;

import jakarta.servlet.FilterChain;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;

class LoginRateLimitFilterTest {

    private final AtomicLong now = new AtomicLong(1_000_000L);
    private final Clock clock = new Clock() {
        @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochMilli(now.get()); }
        @Override public long millis() { return now.get(); }
    };

    private final LoginRateLimitFilter filter = new LoginRateLimitFilter(3, 60, clock);

    private int attempt(String address, String path, int resultStatus) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setRequestURI(path);
        request.setRemoteAddr(address);
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicInteger reached = new AtomicInteger();
        FilterChain chain = (req, res) -> {
            reached.incrementAndGet();
            ((MockHttpServletResponse) res).setStatus(resultStatus);
        };
        filter.doFilter(request, response, chain);
        return reached.get() == 0 ? 429 : response.getStatus();
    }

    @Test
    void blocksAnAddressAfterTooManyFailures() throws Exception {
        for (int i = 0; i < 3; i++) {
            assertEquals(401, attempt("1.1.1.1", "/api/v1/auth/login", 401));
        }
        assertEquals(429, attempt("1.1.1.1", "/api/v1/auth/login", 200));
    }

    @Test
    void otherAddressesAreNotAffected() throws Exception {
        for (int i = 0; i < 3; i++) attempt("1.1.1.1", "/api/v1/auth/login", 401);
        assertEquals(200, attempt("2.2.2.2", "/api/v1/auth/login", 200));
    }

    @Test
    void aSuccessfulLoginClearsTheCount() throws Exception {
        attempt("1.1.1.1", "/api/v1/auth/login", 401);
        attempt("1.1.1.1", "/api/v1/auth/login", 401);
        attempt("1.1.1.1", "/api/v1/auth/login", 200);
        for (int i = 0; i < 2; i++) attempt("1.1.1.1", "/api/v1/auth/login", 401);
        assertEquals(200, attempt("1.1.1.1", "/api/v1/auth/login", 200));
    }

    @Test
    void theBlockEndsAfterTheWaitingTime() throws Exception {
        for (int i = 0; i < 3; i++) attempt("1.1.1.1", "/api/v1/auth/login", 401);
        assertEquals(429, attempt("1.1.1.1", "/api/v1/auth/login", 200));
        now.addAndGet(61_000);
        assertEquals(200, attempt("1.1.1.1", "/api/v1/auth/login", 200));
    }

    @Test
    void otherPagesAreNeverLimited() throws Exception {
        for (int i = 0; i < 5; i++) attempt("1.1.1.1", "/api/v1/devices", 401);
        assertEquals(200, attempt("1.1.1.1", "/api/v1/devices", 200));
    }
}
