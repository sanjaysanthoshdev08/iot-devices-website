package com.hykon.iot_backend.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/**
 * Website telemetry response. Contains no device credential or payload hash.
 *
 * firmwareVersion, deviceModel and extraMeasurements come from the universal (v2) format:
 * extraMeasurements holds readings that have no dedicated dashboard card yet (name -> value and unit).
 * They are null/empty for readings sent in the original (v1) format.
 */
public record TelemetryReadingResponse(
        long readingId,
        long deviceId,
        int schemaVersion,
        UUID bootId,
        long sequence,
        Instant measuredAt,
        Instant receivedAt,
        long uptimeMs,
        boolean simulated,
        TelemetryRequest.OperatingMode operatingMode,
        TelemetryRequest.Battery battery,
        TelemetryRequest.Grid grid,
        TelemetryRequest.Load load,
        String firmwareVersion,
        String deviceModel,
        Map<String, ExtraMeasurement> extraMeasurements
) {
    /** One extra reading. value is null when the device reported it as unavailable. */
    public record ExtraMeasurement(BigDecimal value, String unit) {}

    /** Original shape (no extras), kept so existing callers keep working. */
    public TelemetryReadingResponse(
            long readingId, long deviceId, int schemaVersion, UUID bootId, long sequence,
            Instant measuredAt, Instant receivedAt, long uptimeMs, boolean simulated,
            TelemetryRequest.OperatingMode operatingMode,
            TelemetryRequest.Battery battery, TelemetryRequest.Grid grid, TelemetryRequest.Load load
    ) {
        this(readingId, deviceId, schemaVersion, bootId, sequence, measuredAt, receivedAt, uptimeMs,
                simulated, operatingMode, battery, grid, load, null, null, Map.of());
    }
}
