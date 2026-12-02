package com.hykon.iot_backend.dto;

import com.hykon.iot_backend.entity.ContactEnquiry;

import java.time.Instant;

/** What the HYKON administrator sees in the enquiries list. */
public record ContactEnquiryResponse(
        Long id,
        String firstName,
        String lastName,
        String email,
        String phone,
        String message,
        String status,
        Instant createdAt
) {
    public static ContactEnquiryResponse from(ContactEnquiry e) {
        return new ContactEnquiryResponse(e.getId(), e.getFirstName(), e.getLastName(), e.getEmail(),
                e.getPhone(), e.getMessage(), e.getStatus(), e.getCreatedAt());
    }
}
