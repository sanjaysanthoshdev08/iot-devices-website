package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.DeviceStatusSummary;
import com.hykon.iot_backend.entity.User;
import com.hykon.iot_backend.repository.DeviceStatusSummaryStore;
import com.hykon.iot_backend.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Live fleet status for the signed-in account, using the same visibility rules as the device list:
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
        User account = users.findByEmailWithRole(email)
                .filter(u -> "ACTIVE".equalsIgnoreCase(u.getStatus()) && u.getRole() != null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "An active account is required"));

        return switch (account.getRole().getName()) {
            case HYKON_ADMIN -> store.forAll();
            case DISTRIBUTOR_ADMIN -> account.seesAllDistributors()
                    ? store.forAll()
                    : store.forDistributorAdministrator(account.getId());
            case BRANCH_ADMIN -> store.forBranchAdministrator(account.getId());
            case USER -> store.forCustomer(account.getId());
        };
    }
}
