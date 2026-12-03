package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.TelemetryReadingResponse;
import com.hykon.iot_backend.dto.TelemetryRequest;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;

class TelemetryCsvServiceTest {

    private static TelemetryReadingResponse reading(boolean simulated, BigDecimal soc) {
        return new TelemetryReadingResponse(1, 1, 1, UUID.randomUUID(), 1,
                Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2026-01-01T00:00:01Z"), 10, simulated,
                TelemetryRequest.OperatingMode.LINE,
                new TelemetryRequest.Battery(new BigDecimal("12.5"), null, soc),
                new TelemetryRequest.Grid(true, new BigDecimal("230"), null, null),
                null);
    }

    @Test
    void writesHeaderAndOneRowPerReading_blankForMissing() {
        String csv = TelemetryCsvService.toCsv(List.of(reading(false, new BigDecimal("80"))), false);
        String[] lines = csv.split("\r\n");
        assertEquals(TelemetryCsvService.HEADER, lines[0]);
        assertEquals("2026-01-01T00:00:01Z,2026-01-01T00:00:00Z,LINE,false,12.5,,80,true,230,,,,,,", lines[1]);
    }

    @Test
    void skipsSimulatedUnlessAsked() {
        var rows = List.of(reading(true, null), reading(false, null));
        assertEquals(2, TelemetryCsvService.toCsv(rows, false).split("\r\n").length);
        assertEquals(3, TelemetryCsvService.toCsv(rows, true).split("\r\n").length);
    }
}
