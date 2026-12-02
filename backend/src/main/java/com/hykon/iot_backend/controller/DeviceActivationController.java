package com.hykon.iot_backend.controller;

import com.hykon.iot_backend.config.DeviceActivationSecurityConfig;
import com.hykon.iot_backend.dto.DeviceActivationRequest;
import com.hykon.iot_backend.dto.IssuedDeviceCredential;
import com.hykon.iot_backend.response.ApiResponse;
import com.hykon.iot_backend.service.DeviceActivationService;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** A device activates itself with Device ID, serial number and its one-time code: POST /api/v1/device/activate. */
@RestController
@RequestMapping(DeviceActivationSecurityConfig.PATH)
public class DeviceActivationController {

    private final DeviceActivationService service;

    public DeviceActivationController(DeviceActivationService service) {
        this.service = service;
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<ApiResponse<IssuedDeviceCredential>> activate(
            @Valid @RequestBody DeviceActivationRequest request
    ) {
        var credential = service.activate(
                request.deviceCode(), request.serialNumber(), request.activationCode());
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.success(
                        "Device activated. Store the secret securely; it cannot be retrieved later.",
                        credential));
    }
}
