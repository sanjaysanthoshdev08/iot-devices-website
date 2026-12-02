#pragma once
#include "Settings.h"

// First-time (or repair) setup. The ESP32 creates its own Wi-Fi network "HYKON-XXXX"; the customer
// joins it with a phone, a setup page opens, and they fill in their home Wi-Fi and the label details.
// This function never returns: after saving, the ESP32 restarts and starts normally.
void runSetupPortal(DeviceSettings& settings, const String& message);
