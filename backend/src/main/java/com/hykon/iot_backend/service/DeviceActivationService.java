package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.IssuedDeviceCredential;
import com.hykon.iot_backend.entity.Device;
import com.hykon.iot_backend.repository.DeviceActivationStore;
import com.hykon.iot_backend.repository.DeviceRepository;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Locale;

/**
 * One-time activation codes. An administrator creates a code for a device; the device then sends its
 * Device ID, serial number and that code once and receives its own key, so nobody has to copy secrets.
 */
@Service
public class DeviceActivationService {

    static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I, easy to read
    static final int CODE_LENGTH = 12;
    static final int MAX_FAILED_ATTEMPTS = 5;
    static final Duration VALID_FOR = Duration.ofDays(30);
    private static final SecureRandom RANDOM = new SecureRandom();

    private final DeviceTelemetryCredentialService credentials;
    private final DeviceRepository devices;
    private final DeviceActivationStore store;

    public DeviceActivationService(
            DeviceTelemetryCredentialService credentials,
            DeviceRepository devices,
            DeviceActivationStore store
    ) {
        this.credentials = credentials;
        this.devices = devices;
        this.store = store;
    }

    public record ActivationCode(String deviceCode, String activationCode, Instant expiresAt) {
        @Override
        public String toString() {
            return "ActivationCode[redacted]";
        }
    }

    /** Administrator action: creates a new code (shown once) and cancels any earlier unused one. */
    @Transactional
    public ActivationCode createCode(Authentication authentication, Long deviceId) {
        var managed = credentials.authorizeAdministratedDevice(authentication, deviceId);
        Device device = managed.device();
        if (!"ACTIVE".equalsIgnoreCase(device.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "An activation code can only be created for an active device");
        }

        String code = generate();
        Instant expiresAt = Instant.now().plus(VALID_FOR);
        store.invalidateOpenCodes(device.getId());
        store.insert(device.getId(), hash(code), managed.administratorId(), expiresAt);
        return new ActivationCode(device.getDeviceCode(), format(code), expiresAt);
    }

    /**
     * Device action (no website login). Every refusal looks the same so nothing is revealed to guessers.
     * Failed guesses must be saved even though we throw, hence noRollbackFor.
     */
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public IssuedDeviceCredential activate(String deviceCode, String serialNumber, String activationCode) {
        if (blank(deviceCode) || blank(serialNumber) || blank(activationCode)) {
            throw refused();
        }

        Device device = devices.findByCodeForUpdate(deviceCode.trim()).orElseThrow(DeviceActivationService::refused);
        if (!"ACTIVE".equalsIgnoreCase(device.getStatus())
                || device.getSerialNumber() == null
                || !device.getSerialNumber().trim().equalsIgnoreCase(serialNumber.trim())) {
            throw refused();
        }

        var open = store.findOpen(device.getId()).orElseThrow(DeviceActivationService::refused);
        if (open.expiresAt().isBefore(Instant.now()) || open.createdByUserId() == null) {
            throw refused();
        }

        boolean matches = MessageDigest.isEqual(
                HexFormat.of().parseHex(hash(normalize(activationCode))),
                HexFormat.of().parseHex(open.codeHash()));
        if (!matches) {
            store.recordFailure(open.id(), MAX_FAILED_ATTEMPTS);
            throw refused();
        }

        store.markUsed(open.id());
        return credentials.issueForActivation(device.getId(), device.getDeviceCode(), open.createdByUserId());
    }

    static String generate() {
        StringBuilder sb = new StringBuilder(CODE_LENGTH);
        for (int i = 0; i < CODE_LENGTH; i++) {
            sb.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return sb.toString();
    }

    /** XXXX-XXXX-XXXX for printing on a label. */
    static String format(String code) {
        return code.substring(0, 4) + "-" + code.substring(4, 8) + "-" + code.substring(8, 12);
    }

    /** Upper case and no dashes or spaces, so labels can be typed loosely. */
    static String normalize(String code) {
        return code.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    }

    static String hash(String normalizedCode) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(normalizedCode.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is unavailable", e);
        }
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static ResponseStatusException refused() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN,
                "Activation was refused. Check the Device ID, serial number and activation code.");
    }
}
