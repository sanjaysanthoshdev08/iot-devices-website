-- Alerts raised from device readings: battery low, grid power lost, device offline.
-- Additive: one new table. An alert stays open (resolved_at IS NULL) until the condition clears.
CREATE TABLE device_alerts (
    id          BIGSERIAL PRIMARY KEY,
    device_id   BIGINT       NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    alert_type  VARCHAR(30)  NOT NULL,
    severity    VARCHAR(10)  NOT NULL,
    message     VARCHAR(255) NOT NULL,
    opened_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP WITH TIME ZONE,
    emailed_at  TIMESTAMP WITH TIME ZONE,
    CONSTRAINT ck_device_alert_type     CHECK (alert_type IN ('BATTERY_LOW', 'GRID_LOST', 'OFFLINE')),
    CONSTRAINT ck_device_alert_severity CHECK (severity IN ('WARNING', 'CRITICAL'))
);

-- At most one open alert of each kind per device (so nobody is alerted twice for the same event).
CREATE UNIQUE INDEX uq_device_alert_open ON device_alerts (device_id, alert_type) WHERE resolved_at IS NULL;
CREATE INDEX idx_device_alerts_device_time ON device_alerts (device_id, opened_at DESC);
