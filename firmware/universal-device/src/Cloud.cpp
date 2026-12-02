#include "Cloud.h"
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <time.h>

// The server's root certificate (PEM text) for https://. REQUIRED in production so the device only
// talks to the real server. While ALLOW_INSECURE_TLS is defined (development) it is not checked.
static const char* ROOT_CA_PEM = nullptr;

static const uint32_t SEND_INTERVAL_MS = 5000;   // the website shows ONLINE only if the newest reading is < 30 s old
static const uint32_t MAX_RETRY_MS = 60000;

// ---------------------------------------------------------------------------------------------
// Internet clock
// ---------------------------------------------------------------------------------------------
static bool clockStarted = false;
static bool clockOk = false;

void clockStart() {
  if (clockStarted) return;
  configTime(0, 0, "pool.ntp.org", "time.google.com");   // UTC
  clockStarted = true;
}

bool clockIsReady() {
  if (!clockOk) clockOk = time(nullptr) > 1700000000;     // a date after 2023 means the clock is set
  return clockOk;
}

// ---------------------------------------------------------------------------------------------
// HTTP helper: POST JSON over http:// or https://. Returns the HTTP code, or a negative number on a network error.
// ---------------------------------------------------------------------------------------------
static int postJson(const String& url, const String& json, const String* keyId, const String* secret, String& response) {
  HTTPClient http;
  WiFiClientSecure secure;
  WiFiClient plain;

  if (url.startsWith("https://")) {
#ifdef ALLOW_INSECURE_TLS
    secure.setInsecure();                                  // DEVELOPMENT ONLY
#else
    if (!ROOT_CA_PEM) return -100;                         // production build without a certificate: refuse to connect
    secure.setCACert(ROOT_CA_PEM);
#endif
    if (!http.begin(secure, url)) return -101;
  } else {
    if (!http.begin(plain, url)) return -101;
  }

  http.setTimeout(8000);                                   // a dead server must not freeze the device
  http.addHeader("Content-Type", "application/json");
  if (keyId && secret) {
    http.addHeader("X-Device-Key-Id", *keyId);
    http.addHeader("X-Device-Secret", *secret);
  }
  int code = http.POST(json);
  response = code > 0 ? http.getString() : String();
  http.end();
  return code;
}

// ---------------------------------------------------------------------------------------------
// Activation
// ---------------------------------------------------------------------------------------------
ActivateResult activateDevice(DeviceSettings& s) {
  JsonDocument body;
  body["deviceCode"] = s.deviceCode;
  body["serialNumber"] = s.serial;
  body["activationCode"] = s.activationCode;
  String json;
  serializeJson(body, json);

  String response;
  int code = postJson(s.serverUrl + "/api/v1/device/activate", json, nullptr, nullptr, response);
  Serial.printf("Activation reply: %d\n", code);

  if (code == 200) {
    JsonDocument doc;
    if (deserializeJson(doc, response) == DeserializationError::Ok) {
      String keyId = doc["data"]["keyId"] | "";
      String secret = doc["data"]["secret"] | "";
      if (keyId.length() && secret.length()) {
        s.keyId = keyId;
        s.secret = secret;
        s.activationCode = "";                             // used once; the key is stored instead
        s.lastError = "";
        saveSettings(s);
        return ActivateResult::Ok;
      }
    }
    return ActivateResult::NetworkError;
  }
  if (code == 403) return ActivateResult::Refused;
  return ActivateResult::NetworkError;
}

// ---------------------------------------------------------------------------------------------
// Telemetry
// ---------------------------------------------------------------------------------------------
static char bootId[37];
static uint64_t sequence = 1;           // 1 after every restart, then +1 for each delivered reading
static String pendingJson;              // the reading we are still trying to deliver (a retry must be identical)
static uint64_t pendingSinceMs = 0;
static uint32_t lastAttemptMs = 0;
static uint32_t retryDelayMs = SEND_INTERVAL_MS;

static uint64_t uptimeMs() { return (uint64_t)esp_timer_get_time() / 1000ULL; }

static void makeBootId() {
  uint8_t b[16];
  esp_fill_random(b, sizeof(b));
  b[6] = (b[6] & 0x0f) | 0x40;                             // UUID version 4
  b[8] = (b[8] & 0x3f) | 0x80;
  snprintf(bootId, sizeof(bootId), "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
           b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]);
}

void telemetryInit() {
  makeBootId();
  sequence = 1;
  pendingJson = "";
  lastAttemptMs = 0;
  retryDelayMs = 0;                     // first reading goes out at once
  Serial.printf("Boot ID: %s\n", bootId);
}

static void addMeasurement(JsonArray list, const char* key, float value, const char* unit) {
  JsonObject m = list.add<JsonObject>();
  m["key"] = key;
  if (isnan(value)) m["value"] = nullptr;                  // unavailable: null, never 0
  else m["value"] = value;
  if (unit[0]) m["unit"] = unit;
}

static String buildReadingJson(const DeviceSettings& s, const SystemProfile& profile, const Reading& r) {
  JsonDocument doc;
  doc["schemaVersion"] = 2;
  doc["deviceCode"] = s.deviceCode;
  doc["bootId"] = bootId;
  doc["sequence"] = (uint64_t)sequence;
  if (clockIsReady()) {
    char iso[25];
    time_t now = time(nullptr);
    struct tm t;
    gmtime_r(&now, &t);
    strftime(iso, sizeof(iso), "%Y-%m-%dT%H:%M:%SZ", &t);
    doc["measuredAt"] = iso;
  }
  doc["uptimeMs"] = (uint64_t)uptimeMs();
  doc["simulated"] = r.simulated;
  doc["operatingMode"] = (!isnan(r.gridPresent) && r.gridPresent == 0.0f) ? "BATTERY" : "LINE";
  doc["firmwareVersion"] = FIRMWARE_VERSION;
  doc["model"] = profile.name;

  JsonArray list = doc["measurements"].to<JsonArray>();
  addMeasurement(list, "battery_voltage_v", r.batteryVoltageV, "V");
  addMeasurement(list, "battery_current_a", r.batteryCurrentA, "A");
  addMeasurement(list, "battery_soc_percent", r.batterySocPercent, "%");
  addMeasurement(list, "grid_present", r.gridPresent, "");
  addMeasurement(list, "grid_voltage_v", r.gridVoltageV, "V");
  addMeasurement(list, "grid_frequency_hz", r.gridFrequencyHz, "Hz");
  addMeasurement(list, "grid_input_power_w", r.gridInputPowerW, "W");
  addMeasurement(list, "load_voltage_v", r.loadVoltageV, "V");
  addMeasurement(list, "load_current_a", r.loadCurrentA, "A");
  addMeasurement(list, "load_output_power_w", r.loadOutputPowerW, "W");
  addMeasurement(list, "load_percent", r.loadPercent, "%");
  addMeasurement(list, "heatsink_temp_c", r.heatsinkTempC, "C");
  addMeasurement(list, "rated_power_w", profile.ratedPowerW, "W");

  String json;
  serializeJson(doc, json);
  return json;
}

TelemetryAction telemetryTick(DeviceSettings& s, const SystemProfile& profile) {
  if (millis() - lastAttemptMs < retryDelayMs) return TelemetryAction::None;
  lastAttemptMs = millis();

  if (pendingJson.isEmpty()) {
    Reading reading;
    if (!readSystem(profile, reading)) {                   // the system could not be read this time: skip, try later
      retryDelayMs = SEND_INTERVAL_MS;
      return TelemetryAction::None;
    }
    pendingJson = buildReadingJson(s, profile, reading);
    pendingSinceMs = uptimeMs();
  }

  String response;
  int code = postJson(s.serverUrl + "/api/v2/telemetry/readings", pendingJson, &s.keyId, &s.secret, response);
  Serial.printf("Reading #%llu -> %d\n", (unsigned long long)sequence, code);

  if (code == 200) {                                       // accepted (or an identical retry acknowledged)
    pendingJson = "";
    sequence++;
    retryDelayMs = SEND_INTERVAL_MS;
  } else if (code == 401) {                                // key revoked or replaced: needs a new activation
    s.keyId = "";
    s.secret = "";
    s.lastError = "The device key was rejected. Enter a new activation code.";
    saveSettings(s);
    return TelemetryAction::KeyRejected;
  } else if (code == 400 || code == 403 || code == 409) {  // repeating the same bytes will not help: drop this reading
    Serial.printf("Server rejected the reading: %s\n", response.c_str());
    pendingJson = "";
    sequence++;                                            // gaps in the numbering are allowed
    retryDelayMs = 30000;
  } else {                                                 // network or server problem: wait longer each time
    retryDelayMs = min<uint32_t>(max<uint32_t>(retryDelayMs, SEND_INTERVAL_MS) * 2, MAX_RETRY_MS);
    if (uptimeMs() - pendingSinceMs > 23ULL * 3600 * 1000) {   // the server rejects readings older than 24 h
      pendingJson = "";
      sequence++;
    }
  }
  return TelemetryAction::None;
}
