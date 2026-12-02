package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.DeviceResponse;
import com.hykon.iot_backend.entity.Device;
import com.hykon.iot_backend.repository.DeviceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.Locale;

/**
 * Edit, deactivate/activate and delete a device.
 * Edit and status: any administrator who may manage the device (HYKON, distributor, branch scope).
 * Delete: HYKON administrator only, and only after the device has been deactivated.
 * The device code and serial number are its identity and are never changed here.
 */
@Service
@Transactional
public class DeviceAdminService {

    private static final Logger log = LoggerFactory.getLogger(DeviceAdminService.class);

    private final DeviceTelemetryCredentialService credentials;
    private final DeviceQueryService queries;
    private final DeviceRepository devices;
    private final JdbcTemplate jdbc;

    public DeviceAdminService(
            DeviceTelemetryCredentialService credentials,
            DeviceQueryService queries,
            DeviceRepository devices,
            JdbcTemplate jdbc
    ) {
        this.credentials = credentials;
        this.queries = queries;
        this.devices = devices;
        this.jdbc = jdbc;
    }

    public DeviceResponse updateDetails(Authentication authentication, Long deviceId, String systemName, String model) {
        Device device = credentials.authorizeAdministratedDevice(authentication, deviceId).device();

        String name = systemName == null ? "" : systemName.trim();
        if (name.isEmpty() || name.length() > 150) {
            throw bad("System name is required and must be at most 150 characters.");
        }
        String cleanModel = model == null ? null : model.trim();
        if (cleanModel != null && cleanModel.length() > 100) {
            throw bad("Model must be at most 100 characters.");
        }

        device.setSystemName(name);
        device.setModel(cleanModel == null || cleanModel.isEmpty() ? null : cleanModel);
        devices.save(device);
        return queries.get(deviceId, authentication.getName());
    }

    public DeviceResponse setStatus(Authentication authentication, Long deviceId, String status) {
        Device device = credentials.authorizeAdministratedDevice(authentication, deviceId).device();

        String wanted = status == null ? "" : status.trim().toUpperCase(Locale.ROOT);
        if (!wanted.equals("ACTIVE") && !wanted.equals("INACTIVE")) {
            throw bad("Status must be ACTIVE or INACTIVE.");
        }
        device.setStatus(wanted);
        devices.save(device);
        log.info("Device {} set to {} by {}", device.getDeviceCode(), wanted, authentication.getName());
        return queries.get(deviceId, authentication.getName());
    }

    /** Permanent. Removes the device with its readings, keys, activation codes and customer access. */
    public void delete(Authentication authentication, Long deviceId) {
        boolean hykonAdmin = authentication != null && authentication.getAuthorities().stream()
                .anyMatch(a -> "ROLE_HYKON_ADMIN".equals(a.getAuthority()));
        if (!hykonAdmin) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the HYKON administrator can delete a device.");
        }

        Device device = credentials.authorizeAdministratedDevice(authentication, deviceId).device();
        if (!"INACTIVE".equalsIgnoreCase(device.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Deactivate the device first, then delete it.");
        }

        // Rows without automatic cleanup; readings, keys, activation codes and customer links cascade in the database.
        jdbc.update("DELETE FROM session_access_grants WHERE device_id = ?", deviceId);
        jdbc.update("DELETE FROM device_purchases WHERE device_id = ?", deviceId);
        jdbc.update("DELETE FROM devices WHERE id = ?", deviceId);
        log.warn("Device {} (id {}) deleted by {}", device.getDeviceCode(), deviceId, authentication.getName());
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
