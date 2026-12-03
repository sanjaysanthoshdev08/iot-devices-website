package com.hykon.iot_backend.service;

import com.hykon.iot_backend.repository.DeviceAlertStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

/**
 * Tells a system's owner and authorized customers about a new alert by e-mail, when an SMTP server is
 * configured (SPRING_MAIL_HOST etc., see docs/EMAIL_SETUP.md). Without one it only logs, and the alert is
 * still shown on the website. Never throws: a mail problem must not stop alert checking.
 */
@Component
public class AlertEmailSender {

    private static final Logger log = LoggerFactory.getLogger(AlertEmailSender.class);

    private final ObjectProvider<JavaMailSender> mailSenderProvider;
    private final DeviceAlertStore store;
    private final String from;
    private final String username;

    public AlertEmailSender(
            ObjectProvider<JavaMailSender> mailSenderProvider,
            DeviceAlertStore store,
            @Value("${app.mail.from:}") String from,
            @Value("${spring.mail.username:}") String username
    ) {
        this.mailSenderProvider = mailSenderProvider;
        this.store = store;
        this.from = from;
        this.username = username;
    }

    public void alertOpened(long deviceId, long alertId, String message) {
        try {
            var target = store.target(deviceId);
            if (target.emails().isEmpty()) {
                return;
            }
            JavaMailSender mailSender = mailSenderProvider.getIfAvailable();
            if (mailSender == null) {
                log.info("Alert for {} (not emailed, no mail server configured): {}", target.systemName(), message);
                return;
            }
            String sender = !from.isBlank() ? from : username;
            boolean sent = false;
            for (String email : target.emails()) {
                try {
                    SimpleMailMessage mail = new SimpleMailMessage();
                    if (!sender.isBlank()) {
                        mail.setFrom(sender);
                    }
                    mail.setTo(email);
                    mail.setSubject("HYKON alert: " + target.systemName());
                    mail.setText("Hello,\n\nYour system \"" + target.systemName() + "\" needs attention:\n\n"
                            + message + "\n\nOpen the HYKON website and go to Alerts for details.\n");
                    mailSender.send(mail);
                    sent = true;
                } catch (RuntimeException ex) {
                    log.error("Could not email an alert to {}: {}", email, ex.getMessage());
                }
            }
            if (sent) {
                store.markEmailed(alertId);
            }
        } catch (RuntimeException ex) {
            log.error("Alert e-mail failed: {}", ex.getMessage());
        }
    }
}
