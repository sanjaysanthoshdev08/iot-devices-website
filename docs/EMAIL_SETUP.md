# Email setup (password reset codes and website enquiries)

The website sends two kinds of email:

1. **Password reset codes** to a user who forgot their password.
2. **Enquiry notices** to the HYKON team when someone uses the contact form (optional).

If no mail server is configured, nothing breaks:

- Password reset codes are written to the backend log (development only).
- Enquiries are still saved and the HYKON administrator reads them on the **Accounts** page.

## Settings (environment variables of the backend)

| Variable | Meaning | Example |
|---|---|---|
| `SPRING_MAIL_HOST` | SMTP server | `smtp.gmail.com`, `smtp-relay.brevo.com` |
| `SPRING_MAIL_PORT` | SMTP port | `587` |
| `SPRING_MAIL_USERNAME` | SMTP login | `noreply@yourdomain.com` |
| `SPRING_MAIL_PASSWORD` | SMTP password or app password | (keep secret) |
| `MAIL_FROM` | "From" address (optional) | `HYKON <noreply@yourdomain.com>` |
| `ENQUIRY_NOTIFY_TO` | Who is emailed for each enquiry (comma separated, optional) | `sales@yourdomain.com, support@yourdomain.com` |

Set `SPRING_MAIL_HOST` **only when you really have a mail server**. A blank value still counts as
"configured", which turns the log fallback off and makes every email fail.

## Gmail

Gmail does not accept your normal password from programs. Turn on 2-step verification for the
account, create an **App password** (Google Account → Security → App passwords) and use that as
`SPRING_MAIL_PASSWORD`. If Gmail answers *Authentication failed*, the password is wrong, was
revoked, or is not an app password; the backend then only logs the error and the reset email is not
delivered.

For a product, use a transactional mail service (Brevo, Amazon SES, SendGrid, Postmark): free or cheap
for a small volume, and the mail is less likely to land in spam than mail sent from a personal Gmail.

## Running with Docker

Put the values in `.env` (copy the lines from `.env.example`) and start with the mail file added:

```
docker compose -f docker-compose.yml -f docker-compose.mail.yml up -d --build
```

## Checking it works

1. Use **Forgot password** on the login page with a real account's email.
2. The email should arrive within a minute. If it does not, read the backend log: a line
   `Failed to send password reset email … Authentication failed` means the SMTP login is wrong.
3. Send a message from the contact form; the HYKON administrator sees it under **Website enquiries**
   on the Accounts page, and `ENQUIRY_NOTIFY_TO` receives an email when configured.
