package com.hykon.iot_backend.repository;

import com.hykon.iot_backend.dto.DeviceConnectionStatus;
import com.hykon.iot_backend.dto.DeviceStatusSummary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.List;

/**
 * Live device status counts and per-device status, in one query each.
 * Callers choose the scope; only devices inside that scope are ever counted or returned.
 * The "online" window must match the 30 seconds used by the telemetry "latest" endpoint.
 */
@Repository
public class DeviceStatusSummaryStore {

    public static final int ONLINE_WITHIN_SECONDS = 30;
    public static final int LOW_BATTERY_PERCENT = 20;
    public static final int MAX_IDS = 100;

    /** Which devices an account may see: SQL returning device ids, plus its parameters. */
    public record Scope(String idsSql, List<Object> args) {
        @Override
        public boolean equals(Object o) {
            return o instanceof Scope s && idsSql.equals(s.idsSql) && args.equals(s.args);
        }

        @Override
        public int hashCode() {
            return idsSql.hashCode() * 31 + args.hashCode();
        }
    }

    private final JdbcTemplate jdbc;

    public DeviceStatusSummaryStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ---- scopes ----

    public static Scope allDevices() {
        return new Scope("SELECT d.id FROM devices d", List.of());
    }

    /** Devices of the branches of the distributor administered by this login. */
    public static Scope distributorAdministrator(long userId) {
        return new Scope("""
                SELECT d.id FROM devices d
                  JOIN distributor_branches b ON b.id = d.branch_id
                  JOIN distributors x ON x.id = b.distributor_id
                 WHERE x.administrator_user_id = ?
                """, List.of(userId));
    }

    /** Devices of the branch run by this branch administrator. */
    public static Scope branchAdministrator(long userId) {
        return new Scope("""
                SELECT d.id FROM devices d
                  JOIN distributor_branches b ON b.id = d.branch_id
                 WHERE b.branch_admin_user_id = ?
                """, List.of(userId));
    }

    /** Devices a customer owns or has been authorized to use. */
    public static Scope customer(long userId) {
        return new Scope("""
                SELECT d.id FROM devices d
                 WHERE d.owner_user_id = ?
                    OR EXISTS (SELECT 1 FROM device_authorized_customers a
                                WHERE a.device_id = d.id AND a.user_id = ?)
                """, List.of(userId, userId));
    }

    // ---- shortcuts kept for the existing callers ----

    public DeviceStatusSummary forAll() { return summarize(allDevices()); }
    public DeviceStatusSummary forDistributorAdministrator(long userId) { return summarize(distributorAdministrator(userId)); }
    public DeviceStatusSummary forBranchAdministrator(long userId) { return summarize(branchAdministrator(userId)); }
    public DeviceStatusSummary forCustomer(long userId) { return summarize(customer(userId)); }

    // ---- counts ----

    public DeviceStatusSummary summarize(Scope scope) {
        String sql = """
                WITH scoped AS (
                """ + scope.idsSql() + """
                ),
                latest AS (
                    SELECT DISTINCT ON (r.device_id)
                           r.device_id, r.received_at, r.operating_mode, r.battery_soc_percent
                      FROM device_telemetry_readings r
                      JOIN scoped s ON s.id = r.device_id
                     ORDER BY r.device_id, r.received_at DESC, r.id DESC
                )
                SELECT (SELECT COUNT(*) FROM scoped) AS total,
                       COUNT(*) FILTER (WHERE received_at >= now() - make_interval(secs => %d)) AS online,
                       COUNT(*) FILTER (WHERE received_at >= now() - make_interval(secs => %d)
                                          AND (operating_mode = 'FAULT'
                                               OR battery_soc_percent < %d)) AS warning,
                       COUNT(*) FILTER (WHERE received_at < now() - make_interval(secs => %d)) AS offline
                  FROM latest
                """.formatted(ONLINE_WITHIN_SECONDS, ONLINE_WITHIN_SECONDS, LOW_BATTERY_PERCENT, ONLINE_WITHIN_SECONDS);

        return jdbc.queryForObject(sql, (rs, row) -> {
            long total = rs.getLong("total");
            long online = rs.getLong("online");
            long warning = rs.getLong("warning");
            long offline = rs.getLong("offline");
            return new DeviceStatusSummary(
                    total, online, warning, offline,
                    Math.max(0, total - online - offline), ONLINE_WITHIN_SECONDS);
        }, scope.args().toArray());
    }

    // ---- per device ----

    /** Live status of the given devices, limited to those inside the scope (others are silently left out). */
    public List<DeviceConnectionStatus> connections(Scope scope, List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return List.of();
        }
        if (ids.size() > MAX_IDS) {
            throw new IllegalArgumentException("At most " + MAX_IDS + " device ids at a time");
        }
        String marks = String.join(",", ids.stream().map(i -> "?").toList());
        String sql = """
                WITH scoped AS (
                """ + scope.idsSql() + """
                ),
                latest AS (
                    SELECT DISTINCT ON (r.device_id)
                           r.device_id, r.received_at, r.operating_mode, r.battery_soc_percent
                      FROM device_telemetry_readings r
                     WHERE r.device_id IN (%s)
                       AND r.device_id IN (SELECT id FROM scoped)
                     ORDER BY r.device_id, r.received_at DESC, r.id DESC
                )
                SELECT s.id AS device_id, l.received_at,
                       CASE WHEN l.received_at IS NULL THEN 'NO_DATA'
                            WHEN l.received_at >= now() - make_interval(secs => %d)
                                 THEN CASE WHEN l.operating_mode = 'FAULT' OR l.battery_soc_percent < %d
                                           THEN 'WARNING' ELSE 'ONLINE' END
                            ELSE 'OFFLINE' END AS status
                  FROM scoped s
                  LEFT JOIN latest l ON l.device_id = s.id
                 WHERE s.id IN (%s)
                 ORDER BY s.id
                """.formatted(marks, ONLINE_WITHIN_SECONDS, LOW_BATTERY_PERCENT, marks);

        List<Object> args = new ArrayList<>(scope.args());
        args.addAll(ids);
        args.addAll(ids);
        return jdbc.query(sql, (rs, row) -> new DeviceConnectionStatus(
                rs.getLong("device_id"),
                rs.getString("status"),
                rs.getTimestamp("received_at") == null ? null : rs.getTimestamp("received_at").toInstant()),
                args.toArray());
    }
}
