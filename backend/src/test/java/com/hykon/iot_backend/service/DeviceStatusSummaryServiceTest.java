package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.DeviceStatusSummary;
import com.hykon.iot_backend.entity.Role;
import com.hykon.iot_backend.entity.RoleName;
import com.hykon.iot_backend.entity.User;
import com.hykon.iot_backend.repository.DeviceStatusSummaryStore;
import com.hykon.iot_backend.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DeviceStatusSummaryServiceTest {

    private final UserRepository users = mock(UserRepository.class);
    private final DeviceStatusSummaryStore store = mock(DeviceStatusSummaryStore.class);
    private final DeviceStatusSummaryService service = new DeviceStatusSummaryService(users, store);
    private final DeviceStatusSummary result = new DeviceStatusSummary(4, 2, 1, 1, 1, 30);

    private User account(RoleName role, boolean overseer, String status) {
        User u = mock(User.class);
        Role r = mock(Role.class);
        when(r.getName()).thenReturn(role);
        when(u.getRole()).thenReturn(r);
        when(u.getId()).thenReturn(42L);
        when(u.getStatus()).thenReturn(status);
        when(u.seesAllDistributors()).thenReturn(overseer);
        when(users.findByEmailWithRole("who@x.com")).thenReturn(Optional.of(u));
        return u;
    }

    @Test
    void hykonAdminAndOverseerSeeEveryDevice() {
        account(RoleName.HYKON_ADMIN, false, "ACTIVE");
        when(store.forAll()).thenReturn(result);
        assertSame(result, service.summaryFor("who@x.com"));

        account(RoleName.DISTRIBUTOR_ADMIN, true, "ACTIVE");
        assertSame(result, service.summaryFor("who@x.com"));
        verify(store, never()).forDistributorAdministrator(42L);
    }

    @Test
    void aScopedDistributorSeesOnlyItsOwnDevices() {
        account(RoleName.DISTRIBUTOR_ADMIN, false, "ACTIVE");
        when(store.forDistributorAdministrator(42L)).thenReturn(result);
        assertSame(result, service.summaryFor("who@x.com"));
        verify(store, never()).forAll();
    }

    @Test
    void aBranchAdminSeesItsBranchAndACustomerSeesTheirDevices() {
        account(RoleName.BRANCH_ADMIN, false, "ACTIVE");
        when(store.forBranchAdministrator(42L)).thenReturn(result);
        assertSame(result, service.summaryFor("who@x.com"));

        account(RoleName.USER, false, "ACTIVE");
        when(store.forCustomer(42L)).thenReturn(result);
        assertSame(result, service.summaryFor("who@x.com"));
        verify(store, never()).forAll();
    }

    @Test
    void anInactiveOrUnknownAccountIsRefused() {
        account(RoleName.USER, false, "INACTIVE");
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> service.summaryFor("who@x.com")).getStatusCode());

        when(users.findByEmailWithRole("nobody@x.com")).thenReturn(Optional.empty());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> service.summaryFor("nobody@x.com")).getStatusCode());
    }

    @Test
    void connectionStatusUsesTheScopeOfTheRole() {
        List<Long> ids = List.of(1L, 2L);

        account(RoleName.HYKON_ADMIN, false, "ACTIVE");
        service.connectionStatusFor("who@x.com", ids);
        verify(store).connections(DeviceStatusSummaryStore.allDevices(), ids);

        account(RoleName.DISTRIBUTOR_ADMIN, false, "ACTIVE");
        service.connectionStatusFor("who@x.com", ids);
        verify(store).connections(DeviceStatusSummaryStore.distributorAdministrator(42L), ids);

        account(RoleName.BRANCH_ADMIN, false, "ACTIVE");
        service.connectionStatusFor("who@x.com", ids);
        verify(store).connections(DeviceStatusSummaryStore.branchAdministrator(42L), ids);

        account(RoleName.USER, false, "ACTIVE");
        service.connectionStatusFor("who@x.com", ids);
        verify(store).connections(DeviceStatusSummaryStore.customer(42L), ids);
    }

    @Test
    void connectionStatusRejectsBadIdListsAndSkipsTheDatabaseForEmptyOnes() {
        account(RoleName.USER, false, "ACTIVE");

        assertEquals(List.of(), service.connectionStatusFor("who@x.com", List.of()));
        verify(store, never()).connections(any(), any());

        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.connectionStatusFor("who@x.com", List.of(1L, -5L))).getStatusCode());
        List<Long> tooMany = java.util.stream.LongStream.rangeClosed(1, 101).boxed().toList();
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.connectionStatusFor("who@x.com", tooMany)).getStatusCode());
        verify(store, never()).connections(any(), any());
    }
}
