package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.TelemetryReadingResponse;
import com.hykon.iot_backend.repository.DeviceTelemetryReadStore;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

/** CSV report of a system's readings. Same access rule as the readings screens (verified session + device access). */
@Service
@Transactional(readOnly = true)
public class TelemetryCsvService {

    static final int MAX_ROWS = 50_000;

    static final String HEADER = "received_at,measured_at,mode,simulated,battery_voltage_v,battery_current_a,"
            + "battery_soc_percent,grid_present,grid_voltage_v,grid_frequency_hz,grid_input_power_w,"
            + "load_voltage_v,load_current_a,load_output_power_w,load_percent";

    private final SessionAccessPolicyService accessPolicy;
    private final DeviceQueryService deviceQueries;
    private final DeviceTelemetryReadStore readings;

    public TelemetryCsvService(SessionAccessPolicyService accessPolicy, DeviceQueryService deviceQueries,
                               DeviceTelemetryReadStore readings) {
        this.accessPolicy = accessPolicy;
        this.deviceQueries = deviceQueries;
        this.readings = readings;
    }

    public String export(Long deviceId, Instant from, Instant to, boolean includeSimulated, Authentication auth) {
        accessPolicy.requireVerified(auth);
        deviceQueries.get(deviceId, auth.getName());
        if (from == null || to == null || !from.isBefore(to)) {
            throw new IllegalArgumentException("Start must be earlier than end");
        }
        if (Duration.between(from, to).compareTo(Duration.ofDays(366)) > 0) {
            throw new IllegalArgumentException("Select a period of no more than 366 days");
        }
        return toCsv(readings.exportRange(deviceId, from, to, MAX_ROWS), includeSimulated);
    }

    static String toCsv(List<TelemetryReadingResponse> rows, boolean includeSimulated) {
        StringBuilder sb = new StringBuilder(HEADER).append("\r\n");
        for (TelemetryReadingResponse r : rows) {
            if (r.simulated() && !includeSimulated) continue;
            var b = r.battery();
            var g = r.grid();
            var l = r.load();
            sb.append(cell(r.receivedAt())).append(',')
              .append(cell(r.measuredAt())).append(',')
              .append(cell(r.operatingMode())).append(',')
              .append(r.simulated()).append(',')
              .append(cell(b == null ? null : b.voltageV())).append(',')
              .append(cell(b == null ? null : b.currentA())).append(',')
              .append(cell(b == null ? null : b.socPercent())).append(',')
              .append(cell(g == null ? null : g.present())).append(',')
              .append(cell(g == null ? null : g.voltageV())).append(',')
              .append(cell(g == null ? null : g.frequencyHz())).append(',')
              .append(cell(g == null ? null : g.inputPowerW())).append(',')
              .append(cell(l == null ? null : l.voltageV())).append(',')
              .append(cell(l == null ? null : l.currentA())).append(',')
              .append(cell(l == null ? null : l.outputPowerW())).append(',')
              .append(cell(l == null ? null : l.loadPercent()))
              .append("\r\n");
        }
        return sb.toString();
    }

    /** Empty for missing values; plain numbers have no commas or quotes so no escaping is needed. */
    private static String cell(Object value) {
        return value == null ? "" : value instanceof java.math.BigDecimal d ? d.toPlainString() : value.toString();
    }
}
