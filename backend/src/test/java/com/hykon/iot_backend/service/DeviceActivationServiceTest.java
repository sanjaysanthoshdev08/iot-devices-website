package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.IssuedDeviceCredential;
import com.hykon.iot_backend.entity.Device;
import com.hykon.iot_backend.repository.DeviceActivationStore;
import com.hykon.iot_backend.repository.DeviceRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DeviceActivationServiceTest {

    private final DeviceTelemetryCredentialService credentials = mock(DeviceTelemetryCredentialService.class);
    private final DeviceRepository devices = mock(DeviceRepository.class);
    private final DeviceActivationStore store = mock(DeviceActivationStore.class);
    private final DeviceActivationService service = new DeviceActivationService(credentials, devices, store);

    private static final String CODE = "ABCD2345WXYZ";

    private Device device() {
        Device d = mock(Device.class);
        when(d.getId()).thenReturn(5L);
        when(d.getDeviceCode()).thenReturn("halo1200-100");
        when(d.getSerialNumber()).thenReturn("261100100");
        when(d.getStatus()).thenReturn("ACTIVE");
        return d;
    }

    private DeviceActivationStore.OpenCode open(Instant expires) {
        return new DeviceActivationStore.OpenCode(
                9L, DeviceActivationService.hash(CODE), 1L, 0, expires);
    }

    private final IssuedDeviceCredential issued =
            new IssuedDeviceCredential(UUID.randomUUID(), 5L, "halo1200-100", "secret");

    @Test
    void createdCodeIsReadableAndStoredOnlyAsAHash() {
        Device d = device();
        Authentication auth = mock(Authentication.class);
        when(credentials.authorizeAdministratedDevice(auth, 5L))
                .thenReturn(new DeviceTelemetryCredentialService.AdministratedDevice(1L, d));

        var code = service.createCode(auth, 5L);

        assertEquals("halo1200-100", code.deviceCode());
        assertTrue(code.activationCode().matches("[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}"));
        assertTrue(code.expiresAt().isAfter(Instant.now()));
        verify(store).invalidateOpenCodes(5L);
        verify(store).insert(eq(5L), eq(DeviceActivationService.hash(
                DeviceActivationService.normalize(code.activationCode()))), eq(1L), any());
    }

    @Test
    void validCodeIssuesTheKeyOnceAndMarksTheCodeUsed() {
        Device dev = device();
        when(devices.findByCodeForUpdate("halo1200-100")).thenReturn(Optional.of(dev));
        when(store.findOpen(5L)).thenReturn(Optional.of(open(Instant.now().plusSeconds(3600))));
        when(credentials.issueForActivation(5L, "halo1200-100", 1L)).thenReturn(issued);

        // the code may be typed loosely: lower case with dashes and spaces
        var result = service.activate(" halo1200-100 ", " 261100100 ", "abcd-2345 wxyz");

        assertNotNull(result);
        verify(store).markUsed(9L);
        verify(store, never()).recordFailure(anyLong(), anyInt());
    }

    @Test
    void wrongCodeIsCountedAndRefused() {
        Device dev = device();
        when(devices.findByCodeForUpdate("halo1200-100")).thenReturn(Optional.of(dev));
        when(store.findOpen(5L)).thenReturn(Optional.of(open(Instant.now().plusSeconds(3600))));

        var ex = assertThrows(ResponseStatusException.class,
                () -> service.activate("halo1200-100", "261100100", "WRONG-CODE-0000"));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(store).recordFailure(9L, DeviceActivationService.MAX_FAILED_ATTEMPTS);
        verify(store, never()).markUsed(anyLong());
        verify(credentials, never()).issueForActivation(anyLong(), any(), anyLong());
    }

    @Test
    void usedOrCancelledCodeHasNoOpenRowAndIsRefused() {
        Device dev = device();
        when(devices.findByCodeForUpdate("halo1200-100")).thenReturn(Optional.of(dev));
        when(store.findOpen(5L)).thenReturn(Optional.empty());

        var ex = assertThrows(ResponseStatusException.class,
                () -> service.activate("halo1200-100", "261100100", CODE));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(credentials, never()).issueForActivation(anyLong(), any(), anyLong());
    }

    @Test
    void wrongSerialUnknownDeviceAndExpiredCodeAreAllRefused() {
        Device dev = device();
        when(devices.findByCodeForUpdate("halo1200-100")).thenReturn(Optional.of(dev));
        when(devices.findByCodeForUpdate("nope")).thenReturn(Optional.empty());
        when(store.findOpen(5L)).thenReturn(Optional.of(open(Instant.now().minusSeconds(5))));

        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> service.activate("halo1200-100", "WRONG-SERIAL", CODE)).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> service.activate("nope", "261100100", CODE)).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> service.activate("halo1200-100", "261100100", CODE)).getStatusCode());
        verify(credentials, never()).issueForActivation(anyLong(), any(), anyLong());
    }

    @Test
    void failedGuessesMustSurviveTheRefusal() throws Exception {
        var method = DeviceActivationService.class.getMethod(
                "activate", String.class, String.class, String.class);
        var tx = method.getAnnotation(Transactional.class);
        assertNotNull(tx);
        assertTrue(java.util.Arrays.asList(tx.noRollbackFor()).contains(ResponseStatusException.class));
    }
}
