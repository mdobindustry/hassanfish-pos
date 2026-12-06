# Receipt printers (58 / 80 mm thermal)

Bills and delivery slips print **directly as receipt text**, not as a PDF. Each device remembers its own printer.

To set up a device, open **Till → Printer** (`/pos/printer`) and choose how it prints:

| Choice | Use it for | Browser |
|---|---|---|
| **Bluetooth printer** | Portable BLE thermal printers (Xprinter, GOOJPRT, MUNBYN …) on an Android phone or tablet | Chrome / Edge on Android, Windows, Mac, ChromeOS |
| **USB printer (direct)** | USB thermal printers that show up as a serial / COM port, on a PC | Chrome / Edge on a desktop |
| **System printer** | Any printer with a Windows/Mac driver (USB, network, Wi-Fi), AirPrint on iPhone/iPad | All browsers |

On the same page:
- set the paper width (**58 mm** or **80 mm**) and the paper cut;
- press **Print test**;
- check the receipt in **Preview**. The same preview is under **Preview slip** on every delivery order.

## How printing works
- **Save & Print** saves the sale, then sends the receipt straight to the device's printer.
  - Bluetooth and USB printers get raw ESC/POS commands. No dialog appears.
  - With **System printer**, the browser print window opens already sized to the paper width.
- If the direct printer cannot be reached (switched off, out of range, cable pulled), the system print window opens instead, so the bill is never lost.
- **Reprint:**
  - **Reprint bill** on the till prints the last bill again.
  - Any old bill prints from **Bills → (bill) → Print bill**. Edited bills print with **(rev N)** after the receipt number.
  - Delivery slips reprint from the order page with **Reprint slip** (also right after **Save & Print Order**).
- **Choose printer…** opens the system print window, e.g. to print once on another printer.

## Setting up each kind
### Bluetooth (Android)
1. Switch the printer on. You do **not** need to pair it in Android settings.
2. Till → Printer → **Bluetooth printer** → **Connect** → choose the printer → **Print test**.
3. Some printers only support "classic" Bluetooth (not BLE), and browsers cannot reach those. Install **RawBT** from the Play Store, pair the printer in Android settings, and choose **System printer** on this page. Android's print window then sends the bill through RawBT.

### USB (direct, Windows/Mac PC)
1. Install the printer's USB driver so it appears as a COM / serial port. On Windows, check *Device Manager → Ports*. Many printers ship a "USB virtual COM" driver.
2. Till → Printer → **USB printer** → **Connect** → choose the port → **Print test**.
3. If nothing prints or the output is garbled, try a different **speed** (9600 is the default; 19200, 38400 and 115200 are common).
4. If the printer only installs as a Windows printer (no COM port), use **System printer** instead.

### System printer and silent printing (counter PC)
1. Install the printer driver once. Set the paper to 58 or 80 mm and the margins to none.
2. Till → Printer → **System printer** → **Print test**.
3. **Optional, no dialog at all:** start Chrome or Edge with the `--kiosk-printing` flag. Then every bill prints at once on the default printer.
   - Windows: right-click the browser shortcut → Properties → Target. Add `--kiosk-printing` after `chrome.exe"`.
   - Make the thermal printer the Windows default printer.
   - Close every Chrome window and open the shortcut again.

### iPhone / iPad
Safari has no Bluetooth or USB access. Use **System printer** with an AirPrint printer, or print from a branch Android phone or a PC.

## Notes
- "Sent to the printer" means the data reached the printer. The browser cannot tell whether paper came out.
- Receipts are printed in English/ASCII. Most low-cost printers have no Urdu font.
- Paper width, cut and connection are saved per device. Each till sets up its own printer once.
- These flows were tested with a software print recorder in automated tests. **Test each real printer model once** with *Print test* before going live.
- Tell us the model if one does not work. It is on the sticker under the printer, e.g. "Xprinter XP-P300" or "GOOJPRT PT-210".
