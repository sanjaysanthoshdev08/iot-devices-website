package com.hykon.iot_backend.service;

import com.hykon.iot_backend.entity.Device;
import com.hykon.iot_backend.repository.DeviceRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DeviceAdminServiceTest {

    private final DeviceTelemetryCredentialService credentials = mock(DeviceTelemetryCredentialService.class);
    private final DeviceQueryService queries = mock(DeviceQueryService.class);
    private final DeviceRepository devices = mock(DeviceRepository.class);
    private final List<String> updates = new ArrayList<>();
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class, inv -> {
        if (inv.getMethod().getName().equals("update")) {
            updates.add(inv.getArgument(0));
            return 1;
        }
        return null;
    });
    private final DeviceAdminService service = new DeviceAdminService(credentials, queries, devices, jdbc);

    private Authentication auth(String role) {
        Authentication a = mock(Authentication.class);
        when(a.getName()).thenReturn("admin@x.com");
        org.mockito.Mockito.doReturn(List.of(new SimpleGrantedAuthority(role))).when(a).getAuthorities();
        return a;
    }

    private Device device(String status) {
        Device d = mock(Device.class);
        when(d.getStatus()).thenReturn(status);
        when(d.getDeviceCode()).thenReturn("halo1200-100");
        return d;
    }

    private void managed(Authentication a, Device d) {
        when(credentials.authorizeAdministratedDevice(a, 5L))
                .thenReturn(new DeviceTelemetryCredentialService.AdministratedDevice(1L, d));
    }

    @Test
    void editTrimsTheNameAndTurnsAnEmptyModelIntoNull() {
        Authentication a = auth("ROLE_BRANCH_ADMIN");
        Device d = device("ACTIVE");
        managed(a, d);

        service.updateDetails(a, 5L, "  Halo 5 kW  ", "   ");

        verify(d).setSystemName("Halo 5 kW");
        verify(d).setModel(null);
        verify(devices).save(d);
    }

    @Test
    void editRejectsAnEmptyOrTooLongName() {
        Authentication a = auth("ROLE_BRANCH_ADMIN");
        managed(a, device("ACTIVE"));
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.updateDetails(a, 5L, "  ", null)).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.updateDetails(a, 5L, "x".repeat(151), null)).getStatusCode());
    }

    @Test
    void statusMustBeActiveOrInactive() {
        Authentication a = auth("ROLE_BRANCH_ADMIN");
        Device d = device("ACTIVE");
        managed(a, d);

        service.setStatus(a, 5L, " inactive ");
        verify(d).setStatus("INACTIVE");

        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.setStatus(a, 5L, "DELETED")).getStatusCode());
    }

    @Test
    void onlyTheHykonAdministratorCanDelete() {
        Authentication a = auth("ROLE_DISTRIBUTOR_ADMIN");
        managed(a, device("INACTIVE"));
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> service.delete(a, 5L)).getStatusCode());
        assertTrue(updates.isEmpty());
    }

    @Test
    void anActiveDeviceMustBeDeactivatedBeforeItIsDeleted() {
        Authentication a = auth("ROLE_HYKON_ADMIN");
        managed(a, device("ACTIVE"));
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> service.delete(a, 5L)).getStatusCode());
        assertTrue(updates.isEmpty());
    }

    @Test
    void deletingAnInactiveDeviceClearsItsLinksFirstAndThenTheDevice() {
        Authentication a = auth("ROLE_HYKON_ADMIN");
        managed(a, device("INACTIVE"));

        service.delete(a, 5L);

        assertEquals(3, updates.size());
        assertTrue(updates.get(0).contains("session_access_grants"));
        assertTrue(updates.get(1).contains("device_purchases"));
        assertTrue(updates.get(2).startsWith("DELETE FROM devices"));
        verify(devices, never()).delete(org.mockito.ArgumentMatchers.any());
    }
}
