package com.hykon.iot_backend.controller;

import com.hykon.iot_backend.response.ApiResponse;
import com.hykon.iot_backend.service.DeviceActivationService;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Administrator creates a one-time activation code for a device in their scope. */
@RestController
@RequestMapping("/api/v1/management/devices/{deviceId}/activation-code")
public class DeviceActivationAdminController {

    private final DeviceActivationService service;

    public DeviceActivationAdminController(DeviceActivationService service) {
        this.service = service;
    }

    @PostMapping
    public ResponseEntity<ApiResponse<DeviceActivationService.ActivationCode>> create(
            @PathVariable("deviceId") Long deviceId,
            Authentication authentication
    ) {
        var code = service.createCode(authentication, deviceId);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.success(
                        "Activation code created. Save it now; it cannot be shown again. "
                                + "Any earlier unused code no longer works.",
                        code));
    }
}
