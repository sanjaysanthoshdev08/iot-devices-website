package com.hykon.iot_backend.controller;

import com.hykon.iot_backend.response.ApiResponse;
import com.hykon.iot_backend.service.AdminRecordService;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** HYKON administrator only (everything under /api/v1/admin/**): edit and delete distributors and branches. */
@RestController
public class AdminRecordController {

    public record DistributorBody(@Size(max = 150) String name, @Size(max = 100) String state, @Size(max = 100) String district) {}
    public record BranchBody(@Size(max = 150) String name, @Size(max = 150) String location,
                             @Size(max = 255) String address, @Size(max = 6) String pincode) {}

    public record DistributorSummary(Long id, String distributorCode, String name, String state, String district, String status) {}
    public record BranchSummary(Long id, String branchCode, String name, String location, String address, String pincode, String status) {}

    private final AdminRecordService service;

    public AdminRecordController(AdminRecordService service) {
        this.service = service;
    }

    @PutMapping("/api/v1/admin/distributors/{id}")
    public ResponseEntity<ApiResponse<DistributorSummary>> updateDistributor(
            @PathVariable("id") Long id, @RequestBody DistributorBody body
    ) {
        var d = service.updateDistributor(id, body.name(), body.state(), body.district());
        return ResponseEntity.ok(ApiResponse.success("Distributor updated",
                new DistributorSummary(d.getId(), d.getDistributorCode(), d.getName(), d.getState(), d.getDistrict(), d.getStatus())));
    }

    public record StatusBody(String status) {}

    @PostMapping("/api/v1/admin/distributors/{id}/status")
    public ResponseEntity<ApiResponse<DistributorSummary>> setDistributorStatus(
            @PathVariable("id") Long id, @RequestBody StatusBody body
    ) {
        var d = service.setDistributorStatus(id, body.status());
        return ResponseEntity.ok(ApiResponse.success("Distributor " + d.getStatus().toLowerCase(),
                new DistributorSummary(d.getId(), d.getDistributorCode(), d.getName(), d.getState(), d.getDistrict(), d.getStatus())));
    }

    @PostMapping("/api/v1/admin/branches/{id}/status")
    public ResponseEntity<ApiResponse<BranchSummary>> setBranchStatus(
            @PathVariable("id") Long id, @RequestBody StatusBody body
    ) {
        var b = service.setBranchStatus(id, body.status());
        return ResponseEntity.ok(ApiResponse.success("Branch " + b.getStatus().toLowerCase(),
                new BranchSummary(b.getId(), b.getBranchCode(), b.getName(), b.getLocation(), b.getAddress(), b.getPincode(), b.getStatus())));
    }

    @DeleteMapping("/api/v1/admin/distributors/{id}")
    public ResponseEntity<ApiResponse<AdminRecordService.DeleteResult>> deleteDistributor(@PathVariable("id") Long id) {
        var result = service.deleteDistributor(id);
        return ResponseEntity.ok(ApiResponse.success(result.message(), result));
    }

    @PutMapping("/api/v1/admin/branches/{id}")
    public ResponseEntity<ApiResponse<BranchSummary>> updateBranch(
            @PathVariable("id") Long id, @RequestBody BranchBody body
    ) {
        var b = service.updateBranch(id, body.name(), body.location(), body.address(), body.pincode());
        return ResponseEntity.ok(ApiResponse.success("Branch updated",
                new BranchSummary(b.getId(), b.getBranchCode(), b.getName(), b.getLocation(), b.getAddress(), b.getPincode(), b.getStatus())));
    }

    @DeleteMapping("/api/v1/admin/branches/{id}")
    public ResponseEntity<ApiResponse<AdminRecordService.DeleteResult>> deleteBranch(@PathVariable("id") Long id) {
        var result = service.deleteBranch(id);
        return ResponseEntity.ok(ApiResponse.success(result.message(), result));
    }
}
