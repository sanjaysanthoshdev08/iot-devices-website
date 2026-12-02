#include "Profiles.h"
#include <math.h>

// Add a new product type by adding one line here. Voltage values are typical examples.
const SystemProfile PROFILES[] = {
  { "halo-1kw",  "Halo 1 kW",  1000.0f, 12.0f },
  { "halo-3kw",  "Halo 3 kW",  3000.0f, 24.0f },
  { "halo-5kw",  "Halo 5 kW",  5000.0f, 48.0f },
  { "halo-6kw",  "Halo 6 kW",  6000.0f, 48.0f },
  { "halo-8kw",  "Halo 8 kW",  8000.0f, 48.0f },
  { "halo-10kw", "Halo 10 kW", 10000.0f, 48.0f },
  { "halo-15kw", "Halo 15 kW", 15000.0f, 96.0f },
  { "halo-20kw", "Halo 20 kW", 20000.0f, 96.0f },
};
const size_t PROFILE_COUNT = sizeof(PROFILES) / sizeof(PROFILES[0]);

const SystemProfile* findProfile(const String& id) {
  for (size_t i = 0; i < PROFILE_COUNT; i++) {
    if (id == PROFILES[i].id) return &PROFILES[i];
  }
  return nullptr;
}

// SIMULATOR: realistic moving values scaled to the system's rating. Replace with the real reader.
bool readSystem(const SystemProfile& p, Reading& r) {
  float t = millis() / 1000.0f;
  float loadW = p.ratedPowerW * (0.45f + 0.1f * sinf(t / 25.0f));

  r.batteryVoltageV   = p.batteryNominalV * (1.06f + 0.03f * sinf(t / 30.0f));
  r.batteryCurrentA   = -(loadW / p.batteryNominalV) * 0.2f + 2.0f * sinf(t / 20.0f);
  r.batterySocPercent = 80.0f + 10.0f * sinf(t / 60.0f);
  r.gridPresent       = 1.0f;
  r.gridVoltageV      = 230.0f + 3.0f * sinf(t / 15.0f);
  r.gridFrequencyHz   = 50.0f;
  r.gridInputPowerW   = loadW * 1.05f;
  r.loadVoltageV      = 230.0f;
  r.loadOutputPowerW  = loadW;
  r.loadCurrentA      = loadW / 230.0f;
  r.loadPercent       = loadW / p.ratedPowerW * 100.0f;
  r.heatsinkTempC     = 38.0f + 6.0f * sinf(t / 40.0f);
  r.simulated         = true;
  return true;
}
