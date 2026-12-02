package com.hykon.iot_backend.service;

import com.hykon.iot_backend.controller.ContactEnquiryController;
import com.hykon.iot_backend.dto.ContactEnquiryRequest;
import com.hykon.iot_backend.entity.ContactEnquiry;
import com.hykon.iot_backend.repository.ContactEnquiryRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Validation;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ContactEnquiryServiceTest {

    private final ContactEnquiryRepository repository = mock(ContactEnquiryRepository.class);
    @SuppressWarnings("unchecked")
    private final ObjectProvider<JavaMailSender> mailProvider = mock(ObjectProvider.class);
    private final JavaMailSender mailSender = mock(JavaMailSender.class);

    private ContactEnquiryService service(String notifyTo) {
        when(mailProvider.getIfAvailable()).thenReturn(mailSender);
        return new ContactEnquiryService(repository, mailProvider, notifyTo, "noreply@hykon.test", "");
    }

    private static ContactEnquiryRequest valid() {
        return new ContactEnquiryRequest("Anil", "Kumar", "anil@example.com", "9876543210",
                "I want a quote for a Halo UPS.");
    }

    @Test
    void formRulesMatchTheWebsite() {
        var v = Validation.buildDefaultValidatorFactory().getValidator();
        assertTrue(v.validate(valid()).isEmpty());
        assertTrue(v.validate(new ContactEnquiryRequest("Anil", "Kumar", "anil@example.com", "", "Long enough message here")).isEmpty());
        assertFalse(v.validate(new ContactEnquiryRequest("A1", "Kumar", "anil@example.com", "", "Long enough message here")).isEmpty());
        assertFalse(v.validate(new ContactEnquiryRequest("Anil", "Kumar", "anil.example.com", "", "Long enough message here")).isEmpty());
        assertFalse(v.validate(new ContactEnquiryRequest("Anil", "Kumar", "john..doe@example.com", "", "Long enough message here")).isEmpty());
        assertFalse(v.validate(new ContactEnquiryRequest("Anil", "Kumar", "anil@example.com", "12345", "Long enough message here")).isEmpty());
        assertFalse(v.validate(new ContactEnquiryRequest("Anil", "Kumar", "anil@example.com", "", "short")).isEmpty());
        assertFalse(v.validate(new ContactEnquiryRequest("Anil", "Kumar", "anil@example.com", "", "x".repeat(1001))).isEmpty());
    }

    @Test
    void savesTheEnquiryAndEmailsTheTeamWhenConfigured() {
        service("team@hykon.test, sales@hykon.test").submit(valid(), "1.2.3.4");

        var saved = ArgumentCaptor.forClass(ContactEnquiry.class);
        verify(repository).save(saved.capture());
        assertEquals("Anil", saved.getValue().getFirstName());
        assertEquals("NEW", saved.getValue().getStatus());

        var mail = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(mail.capture());
        assertEquals(2, mail.getValue().getTo().length);
        assertEquals("anil@example.com", mail.getValue().getReplyTo());
    }

    @Test
    void withoutRecipientTheEnquiryIsOnlySaved() {
        service("").submit(valid(), "1.2.3.4");
        verify(repository).save(any(ContactEnquiry.class));
        verify(mailSender, never()).send(any(SimpleMailMessage.class));
    }

    @Test
    void aMailFailureNeverLosesTheEnquiry() {
        var svc = service("team@hykon.test");
        org.mockito.Mockito.doThrow(new RuntimeException("smtp down")).when(mailSender).send(any(SimpleMailMessage.class));
        svc.submit(valid(), "1.2.3.4");
        verify(repository).save(any(ContactEnquiry.class));
    }

    @Test
    void emptyPhoneIsStoredAsNull() {
        service("").submit(new ContactEnquiryRequest("Anil", "Kumar", "anil@example.com", "", "Long enough message here"), "k");
        var saved = ArgumentCaptor.forClass(ContactEnquiry.class);
        verify(repository).save(saved.capture());
        assertNull(saved.getValue().getPhone());
    }

    @Test
    void oneVisitorCanSendOnlyAFewPerHour() {
        var svc = service("");
        for (int i = 0; i < ContactEnquiryService.MAX_PER_WINDOW; i++) svc.submit(valid(), "9.9.9.9");
        var ex = assertThrows(ResponseStatusException.class, () -> svc.submit(valid(), "9.9.9.9"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, ex.getStatusCode());
        svc.submit(valid(), "8.8.8.8");   // another visitor is not affected
    }

    @Test
    void visitorAddressIsTheLastForwardedValueOrTheConnection() {
        HttpServletRequest direct = mock(HttpServletRequest.class);
        when(direct.getRemoteAddr()).thenReturn("10.0.0.5");
        assertEquals("10.0.0.5", ContactEnquiryController.clientKey(direct));

        HttpServletRequest proxied = mock(HttpServletRequest.class);
        when(proxied.getHeader("X-Forwarded-For")).thenReturn("6.6.6.6, 203.0.113.9");
        assertEquals("203.0.113.9", ContactEnquiryController.clientKey(proxied));
    }
}
