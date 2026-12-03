package com.hykon.iot_backend.service;

import com.hykon.iot_backend.repository.DeviceAlertStore;
import com.hykon.iot_backend.service.AlertRules.Action;
import com.hykon.iot_backend.service.AlertRules.Open;
import com.hykon.iot_backend.service.AlertRules.Resolve;
import com.hykon.iot_backend.service.AlertRules.Type;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/**
 * Every 30 seconds: looks at the newest reading of every device and opens or closes alerts by AlertRules.
 * Switch off with app.alerts.enabled=false (tests do).
 */
@Component
@ConditionalOnProperty(name = "app.alerts.enabled", havingValue = "true", matchIfMissing = true)
public class AlertEvaluator {

    private static final Logger log = LoggerFactory.getLogger(AlertEvaluator.class);

    private final DeviceAlertStore store;
    private final AlertEmailSender email;

    public AlertEvaluator(DeviceAlertStore store, AlertEmailSender email) {
        this.store = store;
        this.email = email;
    }

    @Scheduled(fixedDelay = 30_000, initialDelay = 45_000)
    public void scheduledRun() {
        try {
            evaluateOnce();
        } catch (RuntimeException ex) {
            log.error("Alert check failed, will try again: {}", ex.getMessage());
        }
    }

    /** One pass over all devices. Returns how many alerts were opened. */
    public int evaluateOnce() {
        Map<Long, Set<Type>> open = store.openTypesByDevice();
        int opened = 0;
        for (var snapshot : store.latestSnapshots()) {
            Set<Type> openNow = open.getOrDefault(snapshot.deviceId(), EnumSet.noneOf(Type.class));
            for (Action action : AlertRules.decide(snapshot, openNow)) {
                if (action instanceof Open o) {
                    store.open(o.deviceId(), o.type(), o.severity(), o.message()).ifPresent(id -> {
                        email.alertOpened(o.deviceId(), id, o.message());
                    });
                    opened++;
                } else if (action instanceof Resolve r) {
                    store.resolve(r.deviceId(), r.type());
                }
            }
        }
        return opened;
    }
}
