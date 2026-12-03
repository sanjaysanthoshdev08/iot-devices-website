-- Removes TEST customer accounts that own nothing. Run by hand, after a backup:
--   psql -U postgres -d hykon_iot -f backend/sql/maintenance/cleanup-test-users.sql
-- It never touches staff accounts or any account that owns a system, distributor or branch.
-- Change the list below if you want to remove other accounts. To preview without deleting,
-- change the final COMMIT to ROLLBACK.
BEGIN;

CREATE TEMP TABLE doomed ON COMMIT DROP AS
SELECT u.id, u.email
FROM users u JOIN roles r ON r.id = u.role_id
WHERE r.name = 'USER'
  AND lower(u.email) IN (
    'sanjay.test@example.com', 'sanjay.register2@example.com', 'sanjay.register3@example.com',
    'login.test@example.com',
    'iot.integration.test.20261013@example.com', 'iot.integration.test.20261013b@example.com',
    'iot.demo.2026@example.com',
    'customer_b@example.com', 'customer_c@example.com',
    'resettest7574@example.test')
  AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.owner_user_id = u.id OR d.created_by_user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM device_purchases p WHERE p.customer_user_id = u.id OR p.recorded_by_user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM distributors x WHERE x.administrator_user_id = u.id OR x.created_by_user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM distributor_branches b WHERE b.branch_admin_user_id = u.id);

SELECT 'will delete' AS action, id, email FROM doomed ORDER BY id;

DELETE FROM refresh_tokens          WHERE user_id IN (SELECT id FROM doomed);
DELETE FROM login_sessions          WHERE user_id IN (SELECT id FROM doomed);
DELETE FROM password_reset_tokens   WHERE user_id IN (SELECT id FROM doomed);
DELETE FROM users                   WHERE id IN (SELECT id FROM doomed);

COMMIT;
