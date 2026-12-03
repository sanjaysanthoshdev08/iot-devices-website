#include "Settings.h"
#include <Preferences.h>

static const char* NS = "hykon";

void loadSettings(DeviceSettings& s) {
  Preferences p;
  p.begin(NS, true);                       // read-only
  s.wifiSsid       = p.getString("ssid", "");
  s.wifiPass       = p.getString("pass", "");
  s.serverUrl      = p.getString("server", DEFAULT_SERVER_URL);   // the built-in address unless one was saved
  s.deviceCode     = p.getString("code", "");
  s.serial         = p.getString("serial", "");
  s.activationCode = p.getString("act", "");
  s.keyId          = p.getString("keyid", "");
  s.secret         = p.getString("secret", "");
  s.systemId       = p.getString("system", "");
  s.lastError      = p.getString("err", "");
  p.end();
}

void saveSettings(const DeviceSettings& s) {
  Preferences p;
  p.begin(NS, false);
  p.putString("ssid", s.wifiSsid);
  p.putString("pass", s.wifiPass);
  p.putString("server", s.serverUrl);
  p.putString("code", s.deviceCode);
  p.putString("serial", s.serial);
  p.putString("act", s.activationCode);
  p.putString("keyid", s.keyId);
  p.putString("secret", s.secret);
  p.putString("system", s.systemId);
  p.putString("err", s.lastError);
  p.end();
}

void clearSettings() {
  Preferences p;
  p.begin(NS, false);
  p.clear();
  p.end();
}
