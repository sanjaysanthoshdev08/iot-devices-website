# Running the tests

## Website (Angular)

```
npx ng test --watch=false
```

## Backend (Spring Boot)

Some tests use real PostgreSQL databases on this computer, so two settings are needed. Use your own values:

```
cd backend
$env:HYKON_GATE_TEST_DB_PASSWORD = "<postgres password>"   # for the integration tests
$env:DB_PASSWORD = "<postgres password>"                    # for the test that starts the whole app
$env:JWT_SECRET  = "<any base64 text of 32+ characters>"
mvn test
```

- The integration tests use a separate empty database named `hykon_iot_gate_test`. They create their own
  tables and remove them afterwards. They never touch `hykon_iot`.
- Without these settings, the integration tests and `IotBackendApplicationTests` stop with a clear
  message; the other tests run normally.
- Flyway (database migrations) is switched off in tests.
