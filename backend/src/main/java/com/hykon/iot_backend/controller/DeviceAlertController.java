package com.hykon.iot_backend.controller;

import com.hykon.iot_backend.dto.DeviceAlertResponse;
import com.hykon.iot_backend.response.ApiResponse;
import com.hykon.iot_backend.service.DeviceAlertService;
import com.hykon.iot_backend.service.SessionAccessPolicyService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/** Alerts raised from device readings, limited to the devices the signed-in account may see. */
@RestController
@RequestMapping("/api/v1/alerts")
public class DeviceAlertController {

    private final DeviceAlertService service;
    private final SessionAccessPolicyService accessPolicy;

    public DeviceAlertController(DeviceAlertService service, SessionAccessPolicyService accessPolicy) {
        this.service = service;
        this.accessPolicy = accessPolicy;
    }

    /** GET /api/v1/alerts?state=open|all&limit=50 (newest first) */
    @GetMapping
    public ResponseEntity<ApiResponse<List<DeviceAlertResponse>>> list(
            @RequestParam(name = "state", defaultValue = "open") String state,
            @RequestParam(name = "limit", defaultValue = "50") int limit,
            Authentication authentication
    ) {
        accessPolicy.requireVerified(authentication);
        return ResponseEntity.ok(ApiResponse.success("Alerts retrieved successfully",
                service.listFor(authentication.getName(), !"all".equalsIgnoreCase(state), limit)));
    }

    /** GET /api/v1/alerts/open-count: for the badge on the Alerts menu item. */
    @GetMapping("/open-count")
    public ResponseEntity<ApiResponse<Map<String, Long>>> openCount(Authentication authentication) {
        accessPolicy.requireVerified(authentication);
        return ResponseEntity.ok(ApiResponse.success("Open alert count retrieved successfully",
                Map.of("open", service.openCountFor(authentication.getName()))));
    }
}
