package com.hykon.iot_backend.dto;

/**
 * Live fleet status for the Overview page, for the devices the signed-in account may see.
 *
 * online   = latest reading is newer than onlineWithinSeconds
 * warning  = online AND (operating mode FAULT or battery charge under 20%); it is counted inside "online"
 * offline  = has sent readings before, but not recently
 * noData   = never sent a reading
 * total    = online + offline + noData
 */
public record DeviceStatusSummary(
        long total,
        long online,
        long warning,
        long offline,
        long noData,
        int onlineWithinSeconds
) {}
