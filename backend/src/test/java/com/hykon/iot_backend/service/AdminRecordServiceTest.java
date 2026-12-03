package com.hykon.iot_backend.service;

import com.hykon.iot_backend.entity.Distributor;
import com.hykon.iot_backend.entity.DistributorBranch;
import com.hykon.iot_backend.entity.User;
import com.hykon.iot_backend.repository.DistributorBranchRepository;
import com.hykon.iot_backend.repository.DistributorRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.Function;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminRecordServiceTest {

    private final DistributorRepository distributors = mock(DistributorRepository.class);
    private final DistributorBranchRepository branches = mock(DistributorBranchRepository.class);
    private final List<String> updates = new ArrayList<>();
    private Function<String, Object> counts = sql -> 0L;

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class, inv -> {
        String method = inv.getMethod().getName();
        if (method.equals("update")) {
            updates.add(inv.getArgument(0));
            return 1;
        }
        if (method.equals("queryForObject")) {
            return counts.apply(inv.getArgument(0));
        }
        return null;
    });
    private final AdminRecordService service = new AdminRecordService(distributors, branches, jdbc);

    private DistributorBranch branchWithAdmin(long adminId) {
        DistributorBranch b = mock(DistributorBranch.class);
        User admin = mock(User.class);
        when(admin.getId()).thenReturn(adminId);
        when(b.getBranchAdmin()).thenReturn(admin);
        when(b.getBranchCode()).thenReturn("BR-KKD-01");
        return b;
    }

    @Test
    void aBranchWithDevicesCannotBeDeleted() {
        DistributorBranch br = branchWithAdmin(20L);
        when(branches.findById(7L)).thenReturn(Optional.of(br));
        counts = sql -> sql.contains("FROM devices WHERE branch_id") ? 2L : 0L;

        var ex = assertThrows(ResponseStatusException.class, () -> service.deleteBranch(7L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        assertTrue(updates.isEmpty());
    }

    @Test
    void anEmptyBranchIsDeletedAndItsUnusedLoginIsRemoved() {
        DistributorBranch br = branchWithAdmin(20L);
        when(branches.findById(7L)).thenReturn(Optional.of(br));

        var result = service.deleteBranch(7L);

        assertTrue(result.loginRemoved());
        assertFalse(result.loginDisabled());
        assertTrue(updates.get(0).contains("session_access_grants"));
        assertTrue(updates.get(1).startsWith("DELETE FROM distributor_branches"));
        assertTrue(updates.stream().anyMatch(s -> s.startsWith("DELETE FROM users")));
    }

    @Test
    void aLoginThatCreatedRecordsIsDisabledNotDeleted() {
        DistributorBranch br = branchWithAdmin(20L);
        when(branches.findById(7L)).thenReturn(Optional.of(br));
        counts = sql -> sql.contains("created_by_user_id") && sql.contains("FROM devices") ? 3L : 0L;

        var result = service.deleteBranch(7L);

        assertFalse(result.loginRemoved());
        assertTrue(result.loginDisabled());
        assertTrue(updates.stream().anyMatch(s -> s.contains("SET status = 'INACTIVE'")));
        assertTrue(updates.stream().noneMatch(s -> s.startsWith("DELETE FROM users")));
    }

    @Test
    void aDistributorWithBranchesCannotBeDeleted() {
        Distributor d = mock(Distributor.class);
        when(distributors.findById(3L)).thenReturn(Optional.of(d));
        counts = sql -> sql.contains("FROM distributor_branches WHERE distributor_id") ? 1L : 0L;

        assertEquals(HttpStatus.CONFLICT,
                assertThrows(ResponseStatusException.class, () -> service.deleteDistributor(3L)).getStatusCode());
        assertTrue(updates.isEmpty());
    }

    @Test
    void theOverseerLoginIsNeverTouchedWhenADistributorIsDeleted() {
        Distributor d = mock(Distributor.class);
        User admin = mock(User.class);
        when(admin.getId()).thenReturn(2L);
        when(d.getAdministrator()).thenReturn(admin);
        when(d.getDistributorCode()).thenReturn("DIST-TCR-01");
        when(distributors.findById(3L)).thenReturn(Optional.of(d));
        counts = sql -> sql.contains("all_distributors") ? Boolean.TRUE : 0L;

        var result = service.deleteDistributor(3L);

        assertFalse(result.loginRemoved());
        assertFalse(result.loginDisabled());
        assertEquals(1, updates.size());
        assertTrue(updates.get(0).startsWith("DELETE FROM distributors"));
    }

    @Test
    void editRulesAreChecked() {
        DistributorBranch b = mock(DistributorBranch.class);
        when(branches.findById(7L)).thenReturn(Optional.of(b));

        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.updateBranch(7L, "Kakkanad", "Kakkanad", "Road", "12")).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.updateBranch(7L, " ", "Kakkanad", null, null)).getStatusCode());

        service.updateBranch(7L, " Kakkanad Branch ", "Kakkanad", "", "682030");
        verify(b).setName("Kakkanad Branch");
        verify(b).setAddress(null);
        verify(b).setPincode("682030");
    }

    @Test
    void aBranchCanBeSwitchedInactiveAndBackWithoutDeletingAnything() {
        DistributorBranch br = mock(DistributorBranch.class);
        when(branches.findById(7L)).thenReturn(Optional.of(br));
        when(branches.save(br)).thenReturn(br);

        service.setBranchStatus(7L, " inactive ");
        verify(br).setStatus("INACTIVE");

        service.setBranchStatus(7L, "ACTIVE");
        verify(br).setStatus("ACTIVE");
        assertTrue(updates.isEmpty());
    }

    @Test
    void aDistributorCanBeSwitchedInactive() {
        Distributor d = mock(Distributor.class);
        when(distributors.findById(3L)).thenReturn(Optional.of(d));
        when(distributors.save(d)).thenReturn(d);

        service.setDistributorStatus(3L, "INACTIVE");

        verify(d).setStatus("INACTIVE");
    }

    @Test
    void aStatusOtherThanActiveOrInactiveIsRejectedAndAnUnknownRecordIsNotFound() {
        DistributorBranch br = mock(DistributorBranch.class);
        when(branches.findById(7L)).thenReturn(Optional.of(br));

        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.setBranchStatus(7L, "ARCHIVED")).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.setBranchStatus(7L, null)).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.setDistributorStatus(99L, "ACTIVE")).getStatusCode());
    }
}
