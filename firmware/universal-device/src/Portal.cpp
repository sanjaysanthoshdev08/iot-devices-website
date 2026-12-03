#include "Portal.h"
#include "Profiles.h"
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>

// Password of the setup Wi-Fi. Change it for production (for example print it on the label),
// because the customer types their home Wi-Fi password through this network.
#ifndef SETUP_AP_PASSWORD
#define SETUP_AP_PASSWORD "hykon-setup"
#endif

static String esc(const String& in) {
  String out;
  for (size_t i = 0; i < in.length(); i++) {
    char c = in[i];
    if (c == '&') out += "&amp;";
    else if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else if (c == '"') out += "&quot;";
    else if (c == '\'') out += "&#39;";
    else out += c;
  }
  return out;
}

static String field(const char* label, const char* name, const String& value, const char* type = "text",
                    const char* hint = "") {
  String h = "<label>" + String(label) + "</label><input name=\"" + name + "\" type=\"" + type +
             "\" value=\"" + esc(value) + "\" autocomplete=\"off\">";
  if (hint[0]) h += "<small>" + String(hint) + "</small>";
  return h;
}

static String page(const DeviceSettings& s, const String& message, const std::vector<String>& networks) {
  String h =
    "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
    "<title>HYKON device setup</title><style>"
    "body{font-family:system-ui,sans-serif;background:#0b1220;color:#e2e8f0;margin:0;padding:16px}"
    "main{max-width:420px;margin:0 auto}h1{font-size:1.2rem}label{display:block;margin:12px 0 4px;font-size:.85rem;color:#94a3b8}"
    "input,select{width:100%;padding:10px;border-radius:8px;border:1px solid #334155;background:#111b2e;color:#e2e8f0;box-sizing:border-box}"
    "small{color:#64748b;display:block;margin-top:3px}button{margin-top:18px;width:100%;padding:12px;border:0;border-radius:8px;"
    "background:#06b6d4;color:#04222b;font-weight:600;font-size:1rem}.msg{background:#3b1d1d;border:1px solid #7f1d1d;"
    "padding:10px;border-radius:8px;margin-bottom:8px}</style></head><body><main><h1>HYKON device setup</h1>";
  if (message.length()) h += "<div class=\"msg\">" + esc(message) + "</div>";
  h += "<form method=\"POST\" action=\"/save\">";
  h += "<label>Your Wi-Fi network</label><input name=\"ssid\" list=\"nets\" value=\"" + esc(s.wifiSsid) + "\" autocomplete=\"off\">";
  h += "<datalist id=\"nets\">";
  for (const auto& n : networks) h += "<option value=\"" + esc(n) + "\">";
  h += "</datalist>";
  h += field("Wi-Fi password", "pass", "", "password", "Leave empty only for an open network.");
  // With a built-in server address the customer does not need to see it (kept under "Advanced").
  const bool serverBuiltIn = String(DEFAULT_SERVER_URL).length() > 0;
  if (serverBuiltIn) h += "<details style=\"margin-top:12px\"><summary style=\"color:#64748b;font-size:.85rem\">Advanced: server address</summary>";
  h += field("Server address", "server", s.serverUrl, "text", "For example https://api.yourdomain.com");
  if (serverBuiltIn) h += "</details>";
  h += field("Device ID", "code", s.deviceCode, "text", "Printed on the label.");
  h += field("Serial number", "serial", s.serial, "text", "Printed on the label.");
  h += field("Activation code", "act", "", "text", "From the label, like ABCD-2345-WXYZ. Leave empty to keep the existing key.");
  h += "<label>System</label><select name=\"system\">";
  for (size_t i = 0; i < PROFILE_COUNT; i++) {
    h += "<option value=\"" + String(PROFILES[i].id) + "\"" + (s.systemId == PROFILES[i].id ? " selected" : "") + ">" +
         String(PROFILES[i].name) + "</option>";
  }
  h += "</select><button type=\"submit\">Save and connect</button></form>";
  h += "<small>Firmware " FIRMWARE_VERSION "</small></main></body></html>";
  return h;
}

void runSetupPortal(DeviceSettings& settings, const String& message) {
  String mac = WiFi.macAddress();
  mac.replace(":", "");
  String apName = "HYKON-" + mac.substring(mac.length() - 4);

  WiFi.mode(WIFI_AP_STA);
  std::vector<String> networks;
  int n = WiFi.scanNetworks();
  for (int i = 0; i < n; i++) {
    String ssid = WiFi.SSID(i);
    if (ssid.length() && std::find(networks.begin(), networks.end(), ssid) == networks.end()) networks.push_back(ssid);
  }
  WiFi.softAP(apName.c_str(), SETUP_AP_PASSWORD);

  DNSServer dns;
  dns.start(53, "*", WiFi.softAPIP());     // every address opens the setup page (captive portal)
  WebServer server(80);

  String shownMessage = message.length() ? message : settings.lastError;

  server.on("/", HTTP_GET, [&]() { server.send(200, "text/html", page(settings, shownMessage, networks)); });
  server.on("/save", HTTP_POST, [&]() {
    DeviceSettings s = settings;
    s.wifiSsid   = server.arg("ssid");   s.wifiSsid.trim();
    String pass  = server.arg("pass");
    if (pass.length() || s.wifiSsid != settings.wifiSsid) s.wifiPass = pass;
    s.serverUrl  = server.arg("server"); s.serverUrl.trim();
    while (s.serverUrl.endsWith("/")) s.serverUrl.remove(s.serverUrl.length() - 1);
    s.deviceCode = server.arg("code");   s.deviceCode.trim();
    s.serial     = server.arg("serial"); s.serial.trim();
    String act   = server.arg("act");    act.trim();
    s.systemId   = server.arg("system");

    String problem;
    if (!s.wifiSsid.length()) problem = "Enter your Wi-Fi network.";
    else if (!(s.serverUrl.startsWith("http://") || s.serverUrl.startsWith("https://"))) problem = "The server address must start with http:// or https://";
    else if (!s.deviceCode.length() || !s.serial.length()) problem = "Enter the Device ID and the serial number.";
    else if (!findProfile(s.systemId)) problem = "Choose the system.";
    else if (!act.length() && !s.activated()) problem = "Enter the activation code from the label.";

    if (problem.length()) {
      server.send(200, "text/html", page(s, problem, networks));
      return;
    }
    if (act.length()) {            // a new code means "get a new key"
      s.activationCode = act;
      s.keyId = "";
      s.secret = "";
    }
    s.lastError = "";
    saveSettings(s);
    server.send(200, "text/html",
                "<!doctype html><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                "<body style=\"font-family:system-ui;background:#0b1220;color:#e2e8f0;padding:24px\">"
                "<h2>Saved</h2><p>The device is restarting and connecting. You can close this page and rejoin your own Wi-Fi.</p>");
    delay(1500);
    ESP.restart();
  });
  server.onNotFound([&]() {
    server.sendHeader("Location", String("http://") + WiFi.softAPIP().toString() + "/", true);
    server.send(302, "text/plain", "");
  });
  server.begin();

  Serial.printf("Setup Wi-Fi: %s  (password: %s)  page: http://%s/\n", apName.c_str(), SETUP_AP_PASSWORD,
                WiFi.softAPIP().toString().c_str());
  for (;;) {
    dns.processNextRequest();
    server.handleClient();
    delay(2);
  }
}
