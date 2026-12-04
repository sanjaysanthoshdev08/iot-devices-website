# HYKON Monitoring: Customer guide

Watch your HYKON system from your phone or computer: battery, grid, load and history.

## What you need (from the label on your system)

- **Device ID** (example: `halo1200-100`)
- **Serial number** (example: `261100100`)
- **Activation code** (example: `ABCD-2345-WXYZ`, works one time)
- Your home **Wi-Fi name and password**
- A phone or computer with internet

## Part 1: Connect your system to the internet (once)

1. **Switch on** the system. Keep it within reach of your home Wi-Fi.
2. On your phone open **Settings, then Wi-Fi**, and join the network named **`HYKON-` plus four characters**
   (the setup Wi-Fi). Your phone may say "No internet". That is normal, stay connected.
3. The **setup page opens by itself**. If not, open your phone's browser (Chrome or Safari) and type
   `192.168.4.1`.
4. On the setup page:
   - pick your **home Wi-Fi** and type its password;
   - type the **Device ID, Serial number and Activation code** from the label;
   - choose your system type and press **Save and connect**.
5. Wait about **1 minute**. The system restarts, joins your Wi-Fi and connects by itself.

Your Wi-Fi password is typed only into the system itself. It is never entered on our website.

## Part 2: See your system on the website

1. Open the HYKON website on your phone or computer.
2. **Create your account** (Sign up) with your name, email and a password the first time.
   Next time just **Log in**.
3. You will see **Access your device**. Type the **Device ID** and **Serial number** from the label and
   press **Access device**.
4. Your system appears in the **System list**. Tap its name to open **Device Monitoring**.

## What you will see

| Item | Meaning |
|---|---|
| **Online** | The system sent a reading in the last 30 seconds. |
| **Warning** | Online, but it reports a fault or the battery is below 20%. |
| **Offline** | No reading for a while (power off, Wi-Fi problem). Shows when it was last seen. |
| **No data** | The system has never sent a reading yet. |
| **Energy flow** | Live picture of grid, inverter, battery and home load. |
| **Measurements** | Battery voltage, charge and current; grid voltage and power; load power and percent. |
| **Period analysis** | Pick a period (today, 7 days, month, own dates) to see the highest and lowest values. |
| **Reading history** | The saved readings, page by page. |
| **Download CSV** | Pick a period (24 hours, 7, 30 or 90 days) and download the readings as a file for Excel or Google Sheets. |

A dash (—) means that value is not available.

## Alerts

The **Alerts** menu shows a red number when something needs attention. Open it to see **Open** alerts or **All** (including solved ones):

| Alert | Meaning |
|---|---|
| **Battery low** | Battery charge is below 20% (critical below 10%). Solved when it rises above 25%. |
| **Grid lost** | The grid power is off. Solved when it returns. |
| **Offline** | The system has sent nothing for over 10 minutes. Solved when it reports again. |

Alerts are also emailed to the system's customers once the shop's email service is set up.

## If something does not work

| Problem | What to do |
|---|---|
| The `HYKON-` Wi-Fi does not appear | Check the system is on. Hold the BOOT button while switching on for 5 seconds to reset it, then try again. |
| Setup page shows an error | Wi-Fi password is probably wrong, or the activation code is refused. Fix it on the page and save again. |
| Website says **No data** or **Offline** | Wait 1–2 minutes. Check your home Wi-Fi works and the system is on. |
| **Device verification failed** | Check the Device ID and serial number against the label (no extra spaces). If still refused, contact your shop: the system may not be assigned to a branch yet. |
| Activation code refused | It was already used or has expired. Ask your shop for a new one. After 5 wrong tries it is cancelled. |
| Cannot log in | Use **Forget Password** on the login screen. |

## Need help?

Contact your HYKON dealer or use the **Contact** page on the website. Have your Device ID and serial
number ready.

## Sign in with Google

On the Login window, customers can press **Sign in with Google**. A customer whose Google email matches an existing account signs into that account; a new verified email creates a new customer account. Company, distributor and branch administrators always use email and password.

Setup (owner): Google Cloud project "HYKON" → Google Auth Platform → Clients → the Web client. "Authorized JavaScript origins" must list every address the website runs on (`http://localhost:4200` for development; the real `https://` website address after deployment). The Client ID is public and lives in `backend/src/main/resources/application.properties` (`app.google.client-id`, or env `GOOGLE_CLIENT_ID`) and in `src/app/app.ts`. Before real customers use it, press **Publish app** on the OAuth consent screen.
