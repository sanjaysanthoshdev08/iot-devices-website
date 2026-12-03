package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.DeviceConnectionStatus;
import com.hykon.iot_backend.dto.DeviceStatusSummary;
import com.hykon.iot_backend.entity.User;
import com.hykon.iot_backend.repository.DeviceStatusSummaryStore;
import com.hykon.iot_backend.repository.DeviceStatusSummaryStore.Scope;
import com.hykon.iot_backend.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

/**
 * Live device status for the signed-in account, using the same visibility rules as the device list:
 * HYKON admin and the overseer see every device; a distributor login sees its own distributor's devices;
 * a branch admin sees its branch; a customer sees the devices they own or were authorized for.
 */
@Service
@Transactional(readOnly = true)
public class DeviceStatusSummaryService {

    private final UserRepository users;
    private final DeviceStatusSummaryStore store;

    public DeviceStatusSummaryService(UserRepository users, DeviceStatusSummaryStore store) {
        this.users = users;
        this.store = store;
    }

    public DeviceStatusSummary summaryFor(String email) {
        User account = activeAccount(email);

        return switch (account.getRole().getName()) {
            case HYKON_ADMIN -> store.forAll();
            case DISTRIBUTOR_ADMIN -> account.seesAllDistributors()
                    ? store.forAll()
                    : store.forDistributorAdministrator(account.getId());
            case BRANCH_ADMIN -> store.forBranchAdministrator(account.getId());
            case USER -> store.forCustomer(account.getId());
        };
    }

    /** Live status of the listed devices (at most 100). Devices outside the account's scope are left out. */
    public List<DeviceConnectionStatus> connectionStatusFor(String email, List<Long> ids) {
        User account = activeAccount(email);
        if (ids == null || ids.isEmpty()) {
            return List.of();
        }
        if (ids.size() > DeviceStatusSummaryStore.MAX_IDS || ids.stream().anyMatch(i -> i == null || i <= 0)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Send between 1 and " + DeviceStatusSummaryStore.MAX_IDS + " positive device ids");
        }
        return store.connections(scopeOf(account), ids);
    }

    /** The devices the signed-in account may see (same rules as the device list). */
    public Scope scopeForEmail(String email) {
        return scopeOf(activeAccount(email));
    }

    private Scope scopeOf(User account) {
        return switch (account.getRole().getName()) {
            case HYKON_ADMIN -> DeviceStatusSummaryStore.allDevices();
            case DISTRIBUTOR_ADMIN -> account.seesAllDistributors()
                    ? DeviceStatusSummaryStore.allDevices()
                    : DeviceStatusSummaryStore.distributorAdministrator(account.getId());
            case BRANCH_ADMIN -> DeviceStatusSummaryStore.branchAdministrator(account.getId());
            case USER -> DeviceStatusSummaryStore.customer(account.getId());
        };
    }

    private User activeAccount(String email) {
        return users.findByEmailWithRole(email)
                .filter(u -> "ACTIVE".equalsIgnoreCase(u.getStatus()) && u.getRole() != null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "An active account is required"));
    }
}
