// HYKON universal device firmware.
//
// ONE program for every ESP32. What differs between devices (Wi-Fi, Device ID, serial, key, which
// system it is wired to) is saved in the chip's own memory by the setup page, not in this program.
//
// Start-up flow:
//   1. No settings yet (or hold the BOOT button for 5 s while powering on)  -> setup Wi-Fi + setup page
//   2. Join the home Wi-Fi (if that fails for 40 s)                         -> setup page again
//   3. No key yet                                                            -> activate with the label's code
//   4. Key available                                                         -> send a reading every 5 seconds
#include <Arduino.h>
#include <WiFi.h>
#include "Settings.h"
#include "Profiles.h"
#include "Portal.h"
#include "Cloud.h"

static DeviceSettings settings;
static const SystemProfile* profile = nullptr;
static const uint8_t RESET_PIN = 0;          // the BOOT button on most ESP32 boards

static bool resetRequested() {
  pinMode(RESET_PIN, INPUT_PULLUP);
  if (digitalRead(RESET_PIN) != LOW) return false;
  Serial.println("BOOT button held: keep holding for 5 seconds to erase the settings...");
  uint32_t start = millis();
  while (digitalRead(RESET_PIN) == LOW) {
    if (millis() - start >= 5000) return true;
    delay(50);
  }
  return false;
}

static bool connectWifi(uint32_t timeoutMs) {
  WiFi.mode(WIFI_STA);
  WiFi.begin(settings.wifiSsid.c_str(), settings.wifiPass.c_str());
  Serial.printf("Connecting to Wi-Fi \"%s\"", settings.wifiSsid.c_str());
  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < timeoutMs) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) Serial.printf("Connected, IP %s\n", WiFi.localIP().toString().c_str());
  return WiFi.status() == WL_CONNECTED;
}

static void failToSetup(const String& message) {
  settings.lastError = message;
  saveSettings(settings);
  runSetupPortal(settings, message);        // never returns
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.printf("\nHYKON device firmware %s\n", FIRMWARE_VERSION);

  if (resetRequested()) {
    clearSettings();
    Serial.println("Settings erased.");
  }

  loadSettings(settings);
  if (!settings.configured()) {
    runSetupPortal(settings, "");           // never returns
  }

  profile = findProfile(settings.systemId);
  if (!profile) failToSetup("The saved system type is not known. Choose the system again.");

  if (!connectWifi(40000)) {
    failToSetup("Could not join the Wi-Fi \"" + settings.wifiSsid + "\". Check its name and password.");
  }

  clockStart();

  if (!settings.activated()) {
    Serial.println("Activating this device...");
    ActivateResult result = ActivateResult::NetworkError;
    for (int attempt = 1; attempt <= 5 && result == ActivateResult::NetworkError; attempt++) {
      result = activateDevice(settings);
      if (result == ActivateResult::NetworkError) delay(5000 * attempt);
    }
    if (result == ActivateResult::Refused) {
      settings.activationCode = "";
      failToSetup("Activation was refused. Check the Device ID, serial number and activation code on the label.");
    }
    if (result != ActivateResult::Ok) {
      failToSetup("Could not reach the server at " + settings.serverUrl + ". Check the address and the internet.");
    }
    Serial.println("Activated. The device key is saved.");
  }

  telemetryInit();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {      // Wi-Fi dropped: reconnect, keep the same pending reading
    if (!connectWifi(20000)) {
      delay(2000);
      return;
    }
  }
  if (!clockIsReady()) clockStart();

  if (telemetryTick(settings, *profile) == TelemetryAction::KeyRejected) {
    Serial.println("Device key rejected. Restarting to ask for a new activation code.");
    delay(500);
    ESP.restart();
  }
  delay(20);
}
