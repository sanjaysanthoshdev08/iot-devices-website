package com.hykon.iot_backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hykon.iot_backend.exception.InvalidCredentialsException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * Checks a Google "ID token" with Google itself (signature, expiry) and makes sure it was issued
 * for THIS website's Google client ID. Only then is the email trusted.
 */
@Component
public class GoogleTokenVerifier {

    private static final String TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo?id_token=";

    private final String clientId;
    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    public GoogleTokenVerifier(@Value("${app.google.client-id:}") String clientId) {
        this.clientId = clientId == null ? "" : clientId.trim();
    }

    public GoogleIdentity verify(String idToken) {
        if (clientId.isEmpty()) {
            throw new InvalidCredentialsException("Google sign-in is not configured");
        }

        JsonNode body;
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(
                            TOKENINFO_URL + URLEncoder.encode(idToken, StandardCharsets.UTF_8)))
                    .timeout(Duration.ofSeconds(8))
                    .GET()
                    .build();
            HttpResponse<String> response =
                    http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new InvalidCredentialsException("Google sign-in failed");
            }
            body = mapper.readTree(response.body());
        } catch (InvalidCredentialsException e) {
            throw e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new InvalidCredentialsException("Google sign-in failed");
        } catch (Exception e) {
            throw new InvalidCredentialsException("Google sign-in failed");
        }

        return check(body);
    }

    /** Visible for tests: validates what Google returned. */
    GoogleIdentity check(JsonNode body) {
        String aud = text(body, "aud");
        String iss = text(body, "iss");
        String email = text(body, "email");
        boolean verified = "true".equalsIgnoreCase(text(body, "email_verified"));

        boolean issuerOk = "accounts.google.com".equals(iss)
                || "https://accounts.google.com".equals(iss);

        if (!clientId.equals(aud) || !issuerOk || email.isEmpty() || !verified) {
            throw new InvalidCredentialsException("Google sign-in failed");
        }

        return new GoogleIdentity(email.toLowerCase(), text(body, "name"), true);
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? "" : value.asText("").trim();
    }
}
