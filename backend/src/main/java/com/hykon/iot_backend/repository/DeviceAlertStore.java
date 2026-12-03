package com.hykon.iot_backend.repository;

import com.hykon.iot_backend.dto.DeviceAlertResponse;
import com.hykon.iot_backend.repository.DeviceStatusSummaryStore.Scope;
import com.hykon.iot_backend.service.AlertRules.Snapshot;
import com.hykon.iot_backend.service.AlertRules.Type;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/** Reads the newest reading of every device, and stores / lists alerts. */
@Repository
public class DeviceAlertStore {

    public static final int MAX_LIST = 200;

    /** Who to tell about a device: its name and the e-mail addresses of its owner and authorized customers. */
    public record Target(String systemName, List<String> emails) {}

    private final JdbcTemplate jdbc;

    public DeviceAlertStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Newest reading of every active device that has ever reported. */
    public List<Snapshot> latestSnapshots() {
        return jdbc.query("""
                SELECT DISTINCT ON (r.device_id)
                       r.device_id, r.battery_soc_percent, r.grid_present,
                       EXTRACT(EPOCH FROM (now() - r.received_at)) AS age_seconds
                  FROM device_telemetry_readings r
                  JOIN devices d ON d.id = r.device_id
                 WHERE d.status = 'ACTIVE'
                 ORDER BY r.device_id, r.received_at DESC, r.id DESC
                """, (rs, i) -> new Snapshot(
                rs.getLong("device_id"),
                rs.getDouble("age_seconds"),
                rs.getBigDecimal("battery_soc_percent"),
                (Boolean) rs.getObject("grid_present")));
    }

    /** Alert kinds that are open right now, per device. */
    public Map<Long, Set<Type>> openTypesByDevice() {
        Map<Long, Set<Type>> result = new HashMap<>();
        jdbc.query("SELECT device_id, alert_type FROM device_alerts WHERE resolved_at IS NULL", rs -> {
            result.computeIfAbsent(rs.getLong("device_id"), k -> EnumSet.noneOf(Type.class))
                    .add(Type.valueOf(rs.getString("alert_type")));
        });
        return result;
    }

    /** Opens an alert; returns its id, or empty when one of that kind is already open. */
    public Optional<Long> open(long deviceId, Type type, String severity, String message) {
        List<Long> ids = jdbc.query("""
                INSERT INTO device_alerts (device_id, alert_type, severity, message)
                VALUES (?, ?, ?, ?)
                ON CONFLICT (device_id, alert_type) WHERE resolved_at IS NULL DO NOTHING
                RETURNING id
                """, (rs, i) -> rs.getLong(1), deviceId, type.name(), severity, message);
        return ids.stream().findFirst();
    }

    public void resolve(long deviceId, Type type) {
        jdbc.update("UPDATE device_alerts SET resolved_at = now() WHERE device_id = ? AND alert_type = ? AND resolved_at IS NULL",
                deviceId, type.name());
    }

    public void markEmailed(long alertId) {
        jdbc.update("UPDATE device_alerts SET emailed_at = now() WHERE id = ?", alertId);
    }

    public Target target(long deviceId) {
        String name = jdbc.query("SELECT COALESCE(NULLIF(system_name, ''), device_code) FROM devices WHERE id = ?",
                (rs, i) -> rs.getString(1), deviceId).stream().findFirst().orElse("Your system");
        List<String> emails = jdbc.query("""
                SELECT DISTINCT u.email FROM users u
                 WHERE u.status = 'ACTIVE'
                   AND (u.id = (SELECT owner_user_id FROM devices WHERE id = ?)
                        OR u.id IN (SELECT user_id FROM device_authorized_customers WHERE device_id = ?))
                """, (rs, i) -> rs.getString(1), deviceId, deviceId);
        return new Target(name, emails);
    }

    /** Newest first, only devices inside the scope. */
    public List<DeviceAlertResponse> list(Scope scope, boolean openOnly, int limit) {
        List<Object> args = new ArrayList<>(scope.args());
        args.add(Math.max(1, Math.min(limit, MAX_LIST)));
        return jdbc.query("""
                SELECT a.id, a.device_id, d.device_code, d.system_name, a.alert_type, a.severity, a.message,
                       a.opened_at, a.resolved_at
                  FROM device_alerts a JOIN devices d ON d.id = a.device_id
                 WHERE a.device_id IN (%s) %s
                 ORDER BY a.opened_at DESC, a.id DESC
                 LIMIT ?
                """.formatted(scope.idsSql(), openOnly ? "AND a.resolved_at IS NULL" : ""),
                (rs, i) -> new DeviceAlertResponse(
                        rs.getLong("id"), rs.getLong("device_id"), rs.getString("device_code"),
                        rs.getString("system_name"), rs.getString("alert_type"), rs.getString("severity"),
                        rs.getString("message"), rs.getTimestamp("opened_at").toInstant(),
                        rs.getTimestamp("resolved_at") == null ? null : rs.getTimestamp("resolved_at").toInstant()),
                args.toArray());
    }

    public long openCount(Scope scope) {
        Long n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM device_alerts a WHERE a.resolved_at IS NULL AND a.device_id IN (%s)"
                        .formatted(scope.idsSql()),
                Long.class, scope.args().toArray());
        return n == null ? 0 : n;
    }
}
