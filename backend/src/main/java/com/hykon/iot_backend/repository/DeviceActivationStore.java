package com.hykon.iot_backend.repository;

import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;

/** Database access for one-time device activation codes (only a hash of each code is stored). */
@Repository
public class DeviceActivationStore {

    private final JdbcTemplate jdbc;

    public DeviceActivationStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record OpenCode(
            long id, String codeHash, Long createdByUserId, int failedAttempts, Instant expiresAt
    ) {
        @Override
        public String toString() {
            return "OpenCode[redacted]";
        }
    }

    /** A new code replaces any earlier unused one. */
    public void invalidateOpenCodes(long deviceId) {
        jdbc.update("""
                UPDATE device_activation_codes
                   SET invalidated_at = clock_timestamp()
                 WHERE device_id = ? AND used_at IS NULL AND invalidated_at IS NULL
                """, deviceId);
    }

    public void insert(long deviceId, String codeHash, long createdByUserId, Instant expiresAt) {
        if (deviceId <= 0 || createdByUserId <= 0 || codeHash == null || !codeHash.matches("[0-9a-f]{64}")) {
            throw new IllegalArgumentException("Invalid activation code metadata");
        }
        jdbc.update("""
                INSERT INTO device_activation_codes
                    (device_id, code_hash, created_by_user_id, expires_at)
                VALUES (?, ?, ?, ?)
                """, deviceId, codeHash, createdByUserId, Timestamp.from(expiresAt));
    }

    public Optional<OpenCode> findOpen(long deviceId) {
        try {
            return Optional.ofNullable(jdbc.queryForObject("""
                    SELECT id, code_hash, created_by_user_id, failed_attempts, expires_at
                      FROM device_activation_codes
                     WHERE device_id = ? AND used_at IS NULL AND invalidated_at IS NULL
                    """, (rs, row) -> new OpenCode(
                    rs.getLong("id"),
                    rs.getString("code_hash"),
                    rs.getObject("created_by_user_id") == null ? null : rs.getLong("created_by_user_id"),
                    rs.getInt("failed_attempts"),
                    rs.getTimestamp("expires_at").toInstant()), deviceId));
        } catch (EmptyResultDataAccessException e) {
            return Optional.empty();
        }
    }

    /** Counts a wrong guess; the code is cancelled once it reaches the allowed number of failures. */
    public void recordFailure(long id, int maxFailures) {
        jdbc.update("""
                UPDATE device_activation_codes
                   SET failed_attempts = failed_attempts + 1,
                       invalidated_at = CASE WHEN failed_attempts + 1 >= ?
                                             THEN clock_timestamp() ELSE invalidated_at END
                 WHERE id = ?
                """, maxFailures, id);
    }

    public void markUsed(long id) {
        jdbc.update("UPDATE device_activation_codes SET used_at = clock_timestamp() WHERE id = ?", id);
    }
}
