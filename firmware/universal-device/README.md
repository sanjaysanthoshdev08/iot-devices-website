# HYKON universal device firmware

One program for **every** ESP32. Whatever system an ESP32 is wired to (1 kW, 3 kW, 5 kW, 8 kW, 10 kW …),
the program file is identical. What makes a device different is saved in the chip's own memory
by a setup page, not in the program:

| Saved on each ESP32 | Example |
|---|---|
| Home Wi-Fi name and password | `HomeWiFi` |
| Server address | `https://api.yourdomain.com` |
| Device ID and serial number | `halo1200-100`, `261100100` |
| Activation code (used once) | `VW9K-8WUB-PL8P` |
| System type | `Halo 5 kW` |

## How a customer or installer sets a device up

1. Power on the ESP32. With no settings saved it creates its own Wi-Fi network named `HYKON-XXXX`
   (password `hykon-setup` unless you change `SETUP_AP_PASSWORD`).
2. Join that network with a phone. The setup page opens by itself (otherwise open `http://192.168.4.1`).
3. Choose your Wi-Fi, type its password, the server address, the Device ID, serial number and
   activation code from the label, pick the system, and press **Save and connect**.
4. The device restarts, joins your Wi-Fi, activates itself (it receives its own key from the server
   and stores it), then sends a reading every 5 seconds.
5. On the website, open the device: the connection steps tick off and the live readings appear.

If anything goes wrong (wrong Wi-Fi password, activation refused, server not reachable) the device
opens the setup page again and shows what to correct.

**Factory reset:** hold the BOOT button while powering on and keep holding for 5 seconds.

## Built-in server address (recommended for customer units)

Add this to `build_flags` in `platformio.ini` before flashing, with your real address:

```
'-DDEFAULT_SERVER_URL="https://api.yourdomain.com"'
```

The setup page then already knows the server and hides the field under **Advanced: server address**, so the
customer only chooses the Wi-Fi, types its password and the activation code from the label. Without this
line, the setup page asks for the server address as before.

## What the program does

- `Settings` keeps the saved values. `Portal` is the setup Wi-Fi and page.
- `Cloud` activates the device (`POST /api/v1/device/activate`) and sends readings
  (`POST /api/v2/telemetry/readings`). A reading is retried **unchanged** until the server accepts it.
- `Profiles` lists the system types and contains `readSystem()`.

## Important: the reader is a simulator today

`readSystem()` in `src/Profiles.cpp` creates realistic **simulated** values scaled to the chosen
system, and every reading is marked `simulated: true` (the website shows "Simulated data").
When the real inverter's port and protocol are known, a real reader for that system type replaces
the simulator and sets `simulated = false`. Nothing else here and nothing on the website changes.

## Add a new system type

Add one line to `PROFILES` in `src/Profiles.cpp` (id, name, rated power, battery voltage).
It then appears in the setup page's System list.

## Build and upload (PlatformIO)

```
pio run                 # build
pio run -t upload       # flash the ESP32 over USB
pio device monitor      # read its messages (115200)
```

## Before real customers use it

- Remove `-DALLOW_INSECURE_TLS=1` in `platformio.ini` and put the server's root certificate in
  `ROOT_CA_PEM` in `src/Cloud.cpp`, so the device only trusts your real server.
- Change the setup Wi-Fi password (`SETUP_AP_PASSWORD`), for example derive it from the serial
  number printed on the label.
- Over-the-air updates are not included yet (the program space is already sized for them).

## Status

Compiles for the `esp32dev` board (about 64% of the program space). It has **not yet been run on
real hardware** or against a deployed server; the server side it talks to is tested.
