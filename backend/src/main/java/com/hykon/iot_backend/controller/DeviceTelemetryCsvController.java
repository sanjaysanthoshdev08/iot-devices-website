package com.hykon.iot_backend.controller;

import com.hykon.iot_backend.service.TelemetryCsvService;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Map;

/** GET /api/v1/devices/{id}/telemetry/export.csv?from=&to=&simulated=false  (defaults: last 7 days, real readings only). */
@RestController
@RequestMapping("/api/v1/devices/{deviceId}/telemetry")
public class DeviceTelemetryCsvController {

    private final TelemetryCsvService service;

    public DeviceTelemetryCsvController(TelemetryCsvService service) {
        this.service = service;
    }

    @GetMapping("/export.csv")
    public ResponseEntity<byte[]> export(
            @PathVariable("deviceId") Long deviceId,
            @RequestParam(name = "from", required = false) String from,
            @RequestParam(name = "to", required = false) String to,
            @RequestParam(name = "simulated", defaultValue = "false") boolean simulated,
            Authentication authentication
    ) {
        Instant end = to == null || to.isBlank() ? Instant.now() : Instant.parse(to);
        Instant start = from == null || from.isBlank() ? end.minus(Duration.ofDays(7)) : Instant.parse(from);
        String csv = service.export(deviceId, start, end, simulated, authentication);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"hykon-readings-" + deviceId + ".csv\"")
                .body(csv.getBytes(StandardCharsets.UTF_8));
    }

    @ExceptionHandler({IllegalArgumentException.class, DateTimeParseException.class,
            org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class})
    public ResponseEntity<Map<String, Object>> invalidRequest() {
        return ResponseEntity.badRequest().body(Map.of("success", false, "status", 400,
                "message", "Use valid UTC timestamps (start before end, at most 366 days)."));
    }
}
