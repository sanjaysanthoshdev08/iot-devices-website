package com.hykon.iot_backend.service;

import com.hykon.iot_backend.entity.Distributor;
import com.hykon.iot_backend.entity.DistributorBranch;
import com.hykon.iot_backend.repository.DistributorBranchRepository;
import com.hykon.iot_backend.repository.DistributorRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * HYKON administrator: edit and delete distributors and branches.
 * Codes are identities and never change. A distributor or branch can be deleted only when it is empty
 * (no branches / no devices). Its login account is removed too when nothing else depends on it,
 * otherwise the login is disabled so history stays intact.
 */
@Service
@Transactional
public class AdminRecordService {

    private static final Logger log = LoggerFactory.getLogger(AdminRecordService.class);

    public record DeleteResult(String message, boolean loginRemoved, boolean loginDisabled) {}

    private final DistributorRepository distributors;
    private final DistributorBranchRepository branches;
    private final JdbcTemplate jdbc;

    public AdminRecordService(
            DistributorRepository distributors,
            DistributorBranchRepository branches,
            JdbcTemplate jdbc
    ) {
        this.distributors = distributors;
        this.branches = branches;
        this.jdbc = jdbc;
    }

    public Distributor updateDistributor(Long id, String name, String state, String district) {
        Distributor d = distributors.findById(id).orElseThrow(() -> notFound("Distributor not found"));
        String cleanName = required(name, "Distributor name", 150);
        d.setName(cleanName);
        d.setState(optional(state, "State", 100));
        d.setDistrict(optional(district, "District", 100));
        return distributors.save(d);
    }

    public DistributorBranch updateBranch(Long id, String name, String location, String address, String pincode) {
        DistributorBranch b = branches.findById(id).orElseThrow(() -> notFound("Branch not found"));
        b.setName(required(name, "Branch name", 150));
        b.setLocation(required(location, "Branch location", 150));
        b.setAddress(optional(address, "Address", 255));
        String pin = optional(pincode, "PIN code", 6);
        if (pin != null && !pin.matches("[0-9]{6}")) {
            throw bad("PIN code must be exactly 6 digits.");
        }
        b.setPincode(pin);
        return branches.save(b);
    }

    /** Switch a distributor ACTIVE / INACTIVE. Nothing is deleted; an inactive one cannot be used to claim or verify devices. */
    public Distributor setDistributorStatus(Long id, String status) {
        Distributor d = distributors.findById(id).orElseThrow(() -> notFound("Distributor not found"));
        d.setStatus(requireStatus(status));
        return distributors.save(d);
    }

    /** Switch a branch ACTIVE / INACTIVE. Nothing is deleted; devices and readings stay as they are. */
    public DistributorBranch setBranchStatus(Long id, String status) {
        DistributorBranch b = branches.findById(id).orElseThrow(() -> notFound("Branch not found"));
        b.setStatus(requireStatus(status));
        return branches.save(b);
    }

    private String requireStatus(String status) {
        String s = status == null ? "" : status.trim().toUpperCase();
        if (!s.equals("ACTIVE") && !s.equals("INACTIVE")) {
            throw bad("Status must be ACTIVE or INACTIVE.");
        }
        return s;
    }

    public DeleteResult deleteBranch(Long id) {
        DistributorBranch b = branches.findById(id).orElseThrow(() -> notFound("Branch not found"));
        Long deviceCount = jdbc.queryForObject("SELECT COUNT(*) FROM devices WHERE branch_id = ?", Long.class, id);
        if (deviceCount != null && deviceCount > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "This branch still has " + deviceCount + " device(s). Delete or move them first.");
        }
        Long adminId = b.getBranchAdmin() == null ? null : b.getBranchAdmin().getId();
        String code = b.getBranchCode();

        jdbc.update("DELETE FROM session_access_grants WHERE branch_id = ?", id);
        jdbc.update("DELETE FROM distributor_branches WHERE id = ?", id);
        log.warn("Branch {} (id {}) deleted", code, id);

        return finishWithLogin("Branch " + code + " deleted.", adminId);
    }

    public DeleteResult deleteDistributor(Long id) {
        Distributor d = distributors.findById(id).orElseThrow(() -> notFound("Distributor not found"));
        Long branchCount = jdbc.queryForObject(
                "SELECT COUNT(*) FROM distributor_branches WHERE distributor_id = ?", Long.class, id);
        if (branchCount != null && branchCount > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "This distributor still has " + branchCount + " branch(es). Delete them first.");
        }
        Long adminId = d.getAdministrator() == null ? null : d.getAdministrator().getId();
        String code = d.getDistributorCode();

        jdbc.update("DELETE FROM distributors WHERE id = ?", id);
        log.warn("Distributor {} (id {}) deleted", code, id);

        // The overseer and a login shared with another distributor are left alone.
        boolean keep = adminId == null
                || Boolean.TRUE.equals(jdbc.queryForObject(
                        "SELECT all_distributors FROM users WHERE id = ?", Boolean.class, adminId))
                || count("SELECT COUNT(*) FROM distributors WHERE administrator_user_id = ?", adminId) > 0;
        return keep
                ? new DeleteResult("Distributor " + code + " deleted.", false, false)
                : finishWithLogin("Distributor " + code + " deleted.", adminId);
    }

    /** Removes the login when nothing refers to it any more; otherwise disables it so history stays valid. */
    private DeleteResult finishWithLogin(String message, Long userId) {
        if (userId == null) {
            return new DeleteResult(message, false, false);
        }
        long references =
                count("SELECT COUNT(*) FROM devices WHERE created_by_user_id = ? OR owner_user_id = ?", userId, userId)
              + count("SELECT COUNT(*) FROM distributors WHERE created_by_user_id = ? OR administrator_user_id = ?", userId, userId)
              + count("SELECT COUNT(*) FROM distributor_branches WHERE branch_admin_user_id = ?", userId)
              + count("SELECT COUNT(*) FROM device_purchases WHERE customer_user_id = ? OR recorded_by_user_id = ?", userId, userId);

        if (references > 0) {
            jdbc.update("UPDATE users SET status = 'INACTIVE' WHERE id = ?", userId);
            return new DeleteResult(message + " Its login was disabled because it created other records.", false, true);
        }
        jdbc.update("DELETE FROM refresh_tokens WHERE user_id = ?", userId);
        jdbc.update("DELETE FROM password_reset_tokens WHERE user_id = ?", userId);
        jdbc.update("DELETE FROM login_sessions WHERE user_id = ?", userId);   // session access grants cascade
        jdbc.update("DELETE FROM users WHERE id = ?", userId);
        return new DeleteResult(message + " Its login was removed.", true, false);
    }

    private long count(String sql, Object... args) {
        Long n = jdbc.queryForObject(sql, Long.class, args);
        return n == null ? 0 : n;
    }

    private static String required(String value, String label, int max) {
        String v = value == null ? "" : value.trim();
        if (v.isEmpty() || v.length() > max) {
            throw bad(label + " is required and must be at most " + max + " characters.");
        }
        return v;
    }

    private static String optional(String value, String label, int max) {
        if (value == null || value.trim().isEmpty()) return null;
        String v = value.trim();
        if (v.length() > max) {
            throw bad(label + " must be at most " + max + " characters.");
        }
        return v;
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException notFound(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }
}
