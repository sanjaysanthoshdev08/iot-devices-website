package com.hykon.iot_backend.controller;

import com.hykon.iot_backend.dto.DeviceResponse;
import com.hykon.iot_backend.response.ApiResponse;
import com.hykon.iot_backend.service.DeviceAdminService;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

/**
 * Device edit and status (administrators within their scope), and delete (HYKON administrator only).
 */
@RestController
public class DeviceAdminController {

    public record DetailsRequest(@Size(max = 150) String systemName, @Size(max = 100) String model) {}
    public record StatusRequest(@Size(max = 20) String status) {}

    private final DeviceAdminService service;

    public DeviceAdminController(DeviceAdminService service) {
        this.service = service;
    }

    @PostMapping("/api/v1/management/devices/{deviceId}/details")
    public ResponseEntity<ApiResponse<DeviceResponse>> details(
            @PathVariable("deviceId") Long deviceId,
            @RequestBody DetailsRequest body,
            Authentication authentication
    ) {
        return ResponseEntity.ok(ApiResponse.success("Device updated",
                service.updateDetails(authentication, deviceId, body.systemName(), body.model())));
    }

    @PostMapping("/api/v1/management/devices/{deviceId}/status")
    public ResponseEntity<ApiResponse<DeviceResponse>> status(
            @PathVariable("deviceId") Long deviceId,
            @RequestBody StatusRequest body,
            Authentication authentication
    ) {
        return ResponseEntity.ok(ApiResponse.success("Device status updated",
                service.setStatus(authentication, deviceId, body.status())));
    }

    @DeleteMapping("/api/v1/admin/devices/{deviceId}")
    public ResponseEntity<ApiResponse<Void>> delete(
            @PathVariable("deviceId") Long deviceId,
            Authentication authentication
    ) {
        service.delete(authentication, deviceId);
        return ResponseEntity.ok(ApiResponse.success("Device deleted", null));
    }
}
