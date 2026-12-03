package com.hykon.iot_backend.dto;

import java.time.Instant;

/**
 * Live status of one device for the System list.
 *
 * status: ONLINE (reading in the last 30 s), WARNING (online with a fault or battery under 20%),
 * OFFLINE (readings before, none recently) or NO_DATA (never reported).
 */
public record DeviceConnectionStatus(long deviceId, String status, Instant lastReadingAt) {}
