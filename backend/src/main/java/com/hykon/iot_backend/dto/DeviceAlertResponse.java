package com.hykon.iot_backend.dto;

import java.time.Instant;

/** One alert for the Alerts page. resolvedAt is null while the alert is still open. */
public record DeviceAlertResponse(
        long id, long deviceId, String deviceCode, String systemName,
        String type, String severity, String message,
        Instant openedAt, Instant resolvedAt
) {}
