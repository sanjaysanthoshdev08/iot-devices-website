-- Migration 015: one-time activation codes for devices.
-- Additive: a new table only; existing tables and data are not changed.
-- A device sends its Device ID, serial number and activation code once and receives its own key.
-- Only a hash of the code is stored. A new code replaces the previous unused one.

CREATE TABLE IF NOT EXISTS device_activation_codes (
    id BIGSERIAL PRIMARY KEY,
    device_id BIGINT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    code_hash VARCHAR(64) NOT NULL,
    created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    invalidated_at TIMESTAMP WITH TIME ZONE,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT ck_activation_code_hash CHECK (code_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_activation_failed_attempts CHECK (failed_attempts >= 0)
);

CREATE INDEX IF NOT EXISTS idx_activation_codes_device
    ON device_activation_codes(device_id);

-- At most one open (unused, not invalidated) code per device.
CREATE UNIQUE INDEX IF NOT EXISTS uq_activation_open_code
    ON device_activation_codes(device_id)
    WHERE used_at IS NULL AND invalidated_at IS NULL;
