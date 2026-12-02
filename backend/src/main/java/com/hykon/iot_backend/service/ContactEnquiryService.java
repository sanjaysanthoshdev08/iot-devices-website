package com.hykon.iot_backend.service;

import com.hykon.iot_backend.dto.ContactEnquiryRequest;
import com.hykon.iot_backend.dto.ContactEnquiryResponse;
import com.hykon.iot_backend.entity.ContactEnquiry;
import com.hykon.iot_backend.repository.ContactEnquiryRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Stores website enquiries, tells the team by email when a mail server is configured
 * (ENQUIRY_NOTIFY_TO + the SPRING_MAIL_* settings), and limits how often one visitor can send.
 */
@Service
public class ContactEnquiryService {

    private static final Logger log = LoggerFactory.getLogger(ContactEnquiryService.class);

    static final int MAX_PER_WINDOW = 5;
    static final Duration WINDOW = Duration.ofHours(1);

    private final ContactEnquiryRepository repository;
    private final ObjectProvider<JavaMailSender> mailSenderProvider;
    private final String notifyTo;
    private final String from;
    private final String username;
    private final ConcurrentHashMap<String, Deque<Instant>> recent = new ConcurrentHashMap<>();

    public ContactEnquiryService(
            ContactEnquiryRepository repository,
            ObjectProvider<JavaMailSender> mailSenderProvider,
            @Value("${app.enquiry.notify-to:}") String notifyTo,
            @Value("${app.mail.from:}") String from,
            @Value("${spring.mail.username:}") String username
    ) {
        this.repository = repository;
        this.mailSenderProvider = mailSenderProvider;
        this.notifyTo = notifyTo;
        this.from = from;
        this.username = username;
    }

    /** clientKey identifies the visitor for the rate limit (their address). */
    @Transactional
    public void submit(ContactEnquiryRequest request, String clientKey) {
        enforceLimit(clientKey);

        ContactEnquiry enquiry = new ContactEnquiry();
        enquiry.setFirstName(request.firstName().trim());
        enquiry.setLastName(request.lastName().trim());
        enquiry.setEmail(request.email().trim());
        String phone = request.phone() == null ? "" : request.phone().trim();
        enquiry.setPhone(phone.isEmpty() ? null : phone);
        enquiry.setMessage(request.message().trim());
        repository.save(enquiry);

        notifyTeam(enquiry);
    }

    @Transactional(readOnly = true)
    public Page<ContactEnquiryResponse> list(int page, int size) {
        int safeSize = Math.min(Math.max(size, 1), 100);
        return repository.findAllByOrderByCreatedAtDesc(PageRequest.of(Math.max(page, 0), safeSize))
                .map(ContactEnquiryResponse::from);
    }

    @Transactional
    public ContactEnquiryResponse markHandled(Long id) {
        ContactEnquiry enquiry = repository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Enquiry not found"));
        enquiry.setStatus("HANDLED");
        return ContactEnquiryResponse.from(repository.save(enquiry));
    }

    private void enforceLimit(String clientKey) {
        String key = (clientKey == null || clientKey.isBlank()) ? "unknown" : clientKey;
        Instant now = Instant.now();
        Deque<Instant> times = recent.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (times) {
            while (!times.isEmpty() && times.peekFirst().isBefore(now.minus(WINDOW))) {
                times.pollFirst();
            }
            if (times.size() >= MAX_PER_WINDOW) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "Too many messages sent. Please try again later.");
            }
            times.addLast(now);
        }
        if (recent.size() > 10_000) {          // keep memory bounded
            recent.entrySet().removeIf(e -> {
                synchronized (e.getValue()) {
                    return e.getValue().isEmpty() || e.getValue().peekLast().isBefore(now.minus(WINDOW));
                }
            });
        }
    }

    /** Never throws: a mail problem must not lose or fail the enquiry. */
    private void notifyTeam(ContactEnquiry e) {
        if (notifyTo.isBlank()) {
            log.info("New website enquiry #{} from {} {} <{}> (no ENQUIRY_NOTIFY_TO set, not emailed)",
                    e.getId(), e.getFirstName(), e.getLastName(), e.getEmail());
            return;
        }
        JavaMailSender mailSender = mailSenderProvider.getIfAvailable();
        if (mailSender == null) {
            log.info("New website enquiry #{} saved; no mail server configured, not emailed", e.getId());
            return;
        }
        try {
            SimpleMailMessage mail = new SimpleMailMessage();
            String sender = !from.isBlank() ? from : username;
            if (!sender.isBlank()) mail.setFrom(sender);
            mail.setTo(notifyTo.split("\\s*,\\s*"));
            mail.setReplyTo(e.getEmail());
            mail.setSubject("New website enquiry from " + e.getFirstName() + " " + e.getLastName());
            mail.setText("Name: " + e.getFirstName() + " " + e.getLastName() + "\n"
                    + "Email: " + e.getEmail() + "\n"
                    + "Phone: " + (e.getPhone() == null ? "-" : e.getPhone()) + "\n\n"
                    + e.getMessage() + "\n");
            mailSender.send(mail);
        } catch (RuntimeException ex) {
            log.error("Could not email enquiry #{}: {}", e.getId(), ex.getMessage());
        }
    }
}
