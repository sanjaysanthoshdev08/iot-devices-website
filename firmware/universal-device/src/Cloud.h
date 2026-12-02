#pragma once
#include "Settings.h"
#include "Profiles.h"

// Talking to the HYKON website's Spring Boot API.

enum class ActivateResult { Ok, Refused, NetworkError };

// One-time activation: sends Device ID, serial number and the label's activation code to
// POST /api/v1/device/activate and saves the key and secret it receives.
ActivateResult activateDevice(DeviceSettings& settings);

// Internet clock (needed for reading timestamps).
void clockStart();
bool clockIsReady();

enum class TelemetryAction { None, KeyRejected };

// Call often. Every 5 seconds it sends one reading to POST /api/v2/telemetry/readings, retrying the
// SAME reading until the server confirms it.
void telemetryInit();
TelemetryAction telemetryTick(DeviceSettings& settings, const SystemProfile& profile);
