package com.hykon.iot_backend.repository;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DeviceTelemetryReadStoreExtrasTest {

    @Test
    void readsNamesValuesAndUnitsInTheOrderGiven() {
        // PostgreSQL stores jsonb with spaces and may reorder the inner keys
        var extras = DeviceTelemetryReadStore.parseExtras(
                "{\"pv_power_w\": {\"unit\": \"W\", \"value\": 1200}, \"heatsink_temp_c\": {\"unit\": \"C\", \"value\": 41.5}}");

        assertEquals(2, extras.size());
        assertEquals(new BigDecimal("1200"), extras.get("pv_power_w").value());
        assertEquals("W", extras.get("pv_power_w").unit());
        assertEquals(new BigDecimal("41.5"), extras.get("heatsink_temp_c").value());
        assertEquals("C", extras.get("heatsink_temp_c").unit());
    }

    @Test
    void unavailableValueAndMissingUnitStayNull() {
        var extras = DeviceTelemetryReadStore.parseExtras("{\"fan_rpm\": {\"unit\": null, \"value\": null}}");
        assertNull(extras.get("fan_rpm").value());
        assertNull(extras.get("fan_rpm").unit());
    }

    @Test
    void emptyOrBrokenInputGivesAnEmptyMapAndNeverThrows() {
        assertTrue(DeviceTelemetryReadStore.parseExtras(null).isEmpty());
        assertTrue(DeviceTelemetryReadStore.parseExtras("").isEmpty());
        assertTrue(DeviceTelemetryReadStore.parseExtras("not json").isEmpty());
        assertTrue(DeviceTelemetryReadStore.parseExtras("[1,2]").isEmpty());
    }
}
