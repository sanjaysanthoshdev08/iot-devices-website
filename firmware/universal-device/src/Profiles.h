#pragma once
#include <Arduino.h>

// A "system profile" describes one product type. The ESP32 program is the same for all of them;
// the profile chosen on the setup page tells it which system it is attached to.
struct SystemProfile {
  const char* id;            // saved in settings, e.g. "halo-5kw"
  const char* name;          // shown on the setup page
  float ratedPowerW;         // rated output power in watts
  float batteryNominalV;     // nominal battery voltage
};

extern const SystemProfile PROFILES[];
extern const size_t PROFILE_COUNT;
const SystemProfile* findProfile(const String& id);

// One set of readings. NAN means "not available" and is sent as null (never as 0).
struct Reading {
  float batteryVoltageV = NAN;
  float batteryCurrentA = NAN;
  float batterySocPercent = NAN;
  float gridPresent = NAN;          // 1 = mains present, 0 = absent
  float gridVoltageV = NAN;
  float gridFrequencyHz = NAN;
  float gridInputPowerW = NAN;
  float loadVoltageV = NAN;
  float loadCurrentA = NAN;
  float loadOutputPowerW = NAN;
  float loadPercent = NAN;
  float heatsinkTempC = NAN;        // not a standard name: stored by the website as an extra reading
  bool simulated = true;            // true while the values are made up
};

// Reads the attached system. TODAY this is a SIMULATOR so everything else can be tested.
// When the real inverter's protocol is known, a real reader for that profile goes here and
// sets reading.simulated = false. Nothing else in the program or on the website changes.
bool readSystem(const SystemProfile& profile, Reading& reading);
