package com.hykon.iot_backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** The website enquiry form. The same rules are checked in the browser; the server never trusts that. */
public record ContactEnquiryRequest(
        @NotBlank @Size(min = 2, max = 50)
        @Pattern(regexp = "^\\p{L}[\\p{L} .'-]*$", message = "must contain letters only")
        String firstName,

        @NotBlank @Size(min = 2, max = 50)
        @Pattern(regexp = "^\\p{L}[\\p{L} .'-]*$", message = "must contain letters only")
        String lastName,

        @NotBlank @Size(max = 100)
        @Pattern(regexp = "^[A-Za-z0-9]+([._%+-][A-Za-z0-9]+)*@[A-Za-z0-9]+(-[A-Za-z0-9]+)*(\\.[A-Za-z0-9]+(-[A-Za-z0-9]+)*)*\\.[A-Za-z]{2,}$",
                message = "must be a valid email address")
        String email,

        @Pattern(regexp = "^$|^[0-9]{10}$", message = "must be exactly 10 digits")
        String phone,

        @NotBlank @Size(min = 10, max = 1000)
        String message
) {}
