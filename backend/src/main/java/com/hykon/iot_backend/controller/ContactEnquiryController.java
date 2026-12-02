package com.hykon.iot_backend.controller;

import com.hykon.iot_backend.dto.ContactEnquiryRequest;
import com.hykon.iot_backend.dto.ContactEnquiryResponse;
import com.hykon.iot_backend.response.ApiResponse;
import com.hykon.iot_backend.service.ContactEnquiryService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/**
 * Public: POST /api/v1/public/enquiries (the website contact form).
 * Administrator only (HYKON_ADMIN, through /api/v1/admin/**): list enquiries and mark one handled.
 */
@RestController
public class ContactEnquiryController {

    private final ContactEnquiryService service;

    public ContactEnquiryController(ContactEnquiryService service) {
        this.service = service;
    }

    @PostMapping("/api/v1/public/enquiries")
    public ResponseEntity<ApiResponse<Void>> submit(
            @Valid @RequestBody ContactEnquiryRequest request,
            HttpServletRequest http
    ) {
        service.submit(request, clientKey(http));
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Thank you! Your message has been sent. We will get back to you soon.", null));
    }

    @GetMapping("/api/v1/admin/enquiries")
    public ResponseEntity<ApiResponse<Page<ContactEnquiryResponse>>> list(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return ResponseEntity.ok(ApiResponse.success("Enquiries retrieved", service.list(page, size)));
    }

    @PostMapping("/api/v1/admin/enquiries/{id}/handled")
    public ResponseEntity<ApiResponse<ContactEnquiryResponse>> markHandled(@PathVariable("id") Long id) {
        return ResponseEntity.ok(ApiResponse.success("Enquiry marked as handled", service.markHandled(id)));
    }

    /**
     * Behind Nginx the real visitor address is the LAST value of X-Forwarded-For (added by our own proxy;
     * anything before it could be forged by the visitor). Without a proxy, use the connection address.
     */
    public static String clientKey(HttpServletRequest http) {
        String forwarded = http.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            String[] parts = forwarded.split(",");
            return parts[parts.length - 1].trim();
        }
        return http.getRemoteAddr();
    }
}
