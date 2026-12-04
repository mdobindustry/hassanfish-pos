# Receipt printers

| Device | How to print |
|---|---|
| Android phone/tablet + **BLE** Bluetooth thermal printer (58/80 mm ESC/POS) | Till → **Printer** → Connect → Print test. Then **Print to …** on each receipt. |
| Android + printer that is **classic Bluetooth only** (not BLE) | Browsers cannot reach these. Install **RawBT** (Play Store), pair the printer in Android settings, set RawBT as the print service, then use **Print** on the receipt. |
| Windows/Mac + USB/network printer with a driver | **Print** on the receipt (system dialog). Set the paper to 58 or 80 mm and the margins to none in the driver once. |
| iPhone/iPad | No Web Bluetooth in Safari. Use **Print** (AirPrint printers) or print from a branch Android phone/PC. |

Notes:
- "Sent to the printer" means the data reached the printer over Bluetooth. Whether paper came out cannot be confirmed by the browser.
- Text is printed in English/ASCII. Most cheap printers have no Urdu font; Urdu would need image (raster) printing, which must be tested on your exact printer model.
- Paper width and "cut after receipt" are saved per device under Till → Printer.
- **Please tell us the printer model** (sticker under the printer, e.g. "Xprinter XP-P300", "GOOJPRT PT-210") so we can test the exact settings.
