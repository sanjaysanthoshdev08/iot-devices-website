package com.hykon.iot_backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** What a device sends once to activate itself and receive its key. */
public record DeviceActivationRequest(
        @NotBlank @Size(max = 100) String deviceCode,
        @NotBlank @Size(max = 50) String serialNumber,
        @NotBlank @Size(max = 32) String activationCode
) {
    @Override
    public String toString() {
        return "DeviceActivationRequest[redacted]";
    }
}
