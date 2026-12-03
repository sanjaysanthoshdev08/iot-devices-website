#pragma once
#include <Arduino.h>

#define FIRMWARE_VERSION "1.0.0"

// Server address built into the program (set in platformio.ini, see README). When it is set, the setup
// page already knows the server, so the customer only enters Wi-Fi and the activation code.
#ifndef DEFAULT_SERVER_URL
#define DEFAULT_SERVER_URL ""
#endif

// Everything that makes THIS ESP32 different from another one. It is saved in the chip's own flash
// memory (not in the program), which is why the same program file can run on every ESP32.
struct DeviceSettings {
  String wifiSsid;        // home Wi-Fi name
  String wifiPass;        // home Wi-Fi password
  String serverUrl;       // website API address, e.g. https://api.yourdomain.com or http://192.168.1.50:8080
  String deviceCode;      // Device ID registered on the website
  String serial;          // serial number printed on the label
  String activationCode;  // one-time code from the label (used once, then erased)
  String keyId;           // device key, received automatically at activation
  String secret;          // device secret, received automatically at activation
  String systemId;        // which system this ESP32 is wired to (see Profiles.cpp)
  String lastError;       // last problem, shown on the setup page

  bool activated() const { return keyId.length() > 0 && secret.length() > 0; }
  bool configured() const {
    return wifiSsid.length() && serverUrl.length() && deviceCode.length() && serial.length()
        && systemId.length() && (activated() || activationCode.length());
  }
};

void loadSettings(DeviceSettings& s);
void saveSettings(const DeviceSettings& s);
void clearSettings();   // factory reset
