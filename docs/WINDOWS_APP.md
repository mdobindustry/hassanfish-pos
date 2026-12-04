# Windows desktop app

**Download:** https://pos.hassanfishstore.com/download → *Download for Windows*. The stable link is `/download/windows`.

`HFS-POS-Setup-<version>.exe` is a small installer (about 280 KB).
- It installs **HFS POS** for the current Windows user. No administrator rights are needed.
- It adds a Start-menu entry, an optional desktop icon, and an uninstaller in *Settings → Apps*.

The app opens `https://pos.hassanfishstore.com/pos` in its own window, with no address bar or tabs. It uses Microsoft Edge (built into Windows 10/11) or Google Chrome in app mode.
- It is the **same POS**: the same server, database and logins as the browser, so data is always in sync.
- USB (Web Serial), Bluetooth and system printers work as in the browser.
- The app has its own browser profile (`%LOCALAPPDATA%\HFS POS\Profile`). Its sign-in and printer choice stay separate from normal browsing.
- POS updates arrive automatically. Reinstall only when the Download page shows a higher version.

## Installing
1. Download and run the installer.
   - Windows SmartScreen may say *"Windows protected your PC"* because the installer is not code-signed yet.
   - Click **More info → Run anyway**.
2. Choose the options:
   - **Desktop shortcut** (on by default).
   - **Print bills without the print dialog**: only on a counter PC. First make the thermal printer the **default Windows printer**. Bills then print at once. This uses Edge/Chrome `--kiosk-printing`.
3. Finish, then open **HFS POS** and sign in.
4. In the till, open **Printer** and choose USB, Bluetooth or the system printer (see `PRINTER_SETUP.md`).

**Uninstall:** Settings → Apps → HFS POS → Uninstall. This also removes the app's sign-in data. No POS data is lost, because it is all on the server.

## Building
Built with NSIS (`makensis`, available on Linux and Windows):
```bash
cd windows
makensis -DVERSION=1.1.0 hfs-pos.nsi     # → HFS-POS-Setup-1.1.0.exe
```
Then copy the `.exe` to `public/downloads/` and update `src/lib/app-release.ts` (version, size, SHA-256, notes).

**Optional:** sign the installer with a code-signing certificate (`signtool`) so SmartScreen does not warn.
