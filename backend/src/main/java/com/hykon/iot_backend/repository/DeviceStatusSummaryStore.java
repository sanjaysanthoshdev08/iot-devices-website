package com.hykon.iot_backend.repository;

import com.hykon.iot_backend.dto.DeviceStatusSummary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Counts devices by live status in one query. Callers choose the scope; only ids inside that scope are counted.
 * The "online" window must match the 30 seconds used by the telemetry "latest" endpoint.
 */
@Repository
public class DeviceStatusSummaryStore {

    public static final int ONLINE_WITHIN_SECONDS = 30;
    public static final int LOW_BATTERY_PERCENT = 20;

    private final JdbcTemplate jdbc;

    public DeviceStatusSummaryStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Every device. */
    public DeviceStatusSummary forAll() {
        return summarize("SELECT d.id FROM devices d");
    }

    /** Devices of the branches of the distributor administered by this login. */
    public DeviceStatusSummary forDistributorAdministrator(long userId) {
        return summarize("""
                SELECT d.id FROM devices d
                  JOIN distributor_branches b ON b.id = d.branch_id
                  JOIN distributors x ON x.id = b.distributor_id
                 WHERE x.administrator_user_id = ?
                """, userId);
    }

    /** Devices of the branch run by this branch administrator. */
    public DeviceStatusSummary forBranchAdministrator(long userId) {
        return summarize("""
                SELECT d.id FROM devices d
                  JOIN distributor_branches b ON b.id = d.branch_id
                 WHERE b.branch_admin_user_id = ?
                """, userId);
    }

    /** Devices a customer owns or has been authorized to use. */
    public DeviceStatusSummary forCustomer(long userId) {
        return summarize("""
                SELECT d.id FROM devices d
                 WHERE d.owner_user_id = ?
                    OR EXISTS (SELECT 1 FROM device_authorized_customers a
                                WHERE a.device_id = d.id AND a.user_id = ?)
                """, userId, userId);
    }

    private DeviceStatusSummary summarize(String scopedIdsSql, Object... args) {
        String sql = """
                WITH scoped AS (
                """ + scopedIdsSql + """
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
        }, args);
    }
}
