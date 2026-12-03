package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.DeviceAlertResponse;
import com.hykon.iot_backend.repository.DeviceAlertStore;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/** Alerts for the signed-in account, with the same device visibility rules as the device list. */
@Service
@Transactional(readOnly = true)
public class DeviceAlertService {

    private final DeviceStatusSummaryService scopes;
    private final DeviceAlertStore store;

    public DeviceAlertService(DeviceStatusSummaryService scopes, DeviceAlertStore store) {
        this.scopes = scopes;
        this.store = store;
    }

    public List<DeviceAlertResponse> listFor(String email, boolean openOnly, int limit) {
        return store.list(scopes.scopeForEmail(email), openOnly, limit);
    }

    public long openCountFor(String email) {
        return store.openCount(scopes.scopeForEmail(email));
    }
}
