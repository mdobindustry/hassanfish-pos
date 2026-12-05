; HFS POS for Windows — installs a desktop app that opens the live POS (https://pos.hassanfishstore.com)
; in its own window using Microsoft Edge (built into Windows 10/11) or Google Chrome.
; Same server, database and logins as the browser version: nothing is stored locally except the sign-in cookie.
; Build: makensis -DVERSION=1.2.0 hfs-pos.nsi   (see docs/WINDOWS_APP.md)

Unicode true
!ifndef VERSION
  !define VERSION "1.2.0"
!endif
!define APPNAME "HFS POS"
!define COMPANY "Hassan Fish Store"
!define URL "https://pos.hassanfishstore.com/pos"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\HFS-POS"

Name "${APPNAME}"
OutFile "HFS-POS-Setup-${VERSION}.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\HFS POS"
InstallDirRegKey HKCU "Software\HFS-POS" "InstallDir"
SetCompressor /SOLID lzma
Icon "hfs-pos.ico"
UninstallIcon "hfs-pos.ico"
BrandingText "${COMPANY}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "CompanyName" "${COMPANY}"
VIAddVersionKey "FileDescription" "${APPNAME} installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "${COMPANY}"

!include "MUI2.nsh"
!include "LogicLib.nsh"
!define MUI_ICON "hfs-pos.ico"
!define MUI_UNICON "hfs-pos.ico"
!define MUI_WELCOMEPAGE_TITLE "Install ${APPNAME} ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "HFS POS opens the Hassan Fish Store POS in its own window.$\r$\n$\r$\nIt uses the same server, logins and data as pos.hassanfishstore.com, so the web and the app always show the same sales, stock and orders.$\r$\n$\r$\nAn internet connection is needed to sign in."
!define MUI_COMPONENTSPAGE_SMALLDESC
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Open HFS POS now"
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchApp
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var Browser
Var Args

Function FindBrowser
  StrCpy $Browser ""
  ${If} ${FileExists} "$PROGRAMFILES32\Microsoft\Edge\Application\msedge.exe"
    StrCpy $Browser "$PROGRAMFILES32\Microsoft\Edge\Application\msedge.exe"
  ${ElseIf} ${FileExists} "$PROGRAMFILES64\Microsoft\Edge\Application\msedge.exe"
    StrCpy $Browser "$PROGRAMFILES64\Microsoft\Edge\Application\msedge.exe"
  ${ElseIf} ${FileExists} "$PROGRAMFILES64\Google\Chrome\Application\chrome.exe"
    StrCpy $Browser "$PROGRAMFILES64\Google\Chrome\Application\chrome.exe"
  ${ElseIf} ${FileExists} "$PROGRAMFILES32\Google\Chrome\Application\chrome.exe"
    StrCpy $Browser "$PROGRAMFILES32\Google\Chrome\Application\chrome.exe"
  ${ElseIf} ${FileExists} "$LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
    StrCpy $Browser "$LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ${EndIf}
FunctionEnd

Function .onInit
  Call FindBrowser
  ${If} $Browser == ""
    MessageBox MB_ICONSTOP "HFS POS needs Microsoft Edge or Google Chrome. Please install one of them and run this setup again."
    Abort
  ${EndIf}
FunctionEnd

Section "HFS POS (required)" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"
  File "hfs-pos.ico"
  ; The app runs in its own browser profile so its sign-in and printer settings stay separate from normal browsing.
  StrCpy $Args '--app=${URL} --user-data-dir="$INSTDIR\Profile" --no-first-run --no-default-browser-check'
  WriteRegStr HKCU "Software\HFS-POS" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\HFS-POS" "Browser" "$Browser"
  WriteRegStr HKCU "Software\HFS-POS" "Version" "${VERSION}"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "${COMPANY}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\hfs-pos.ico"
  WriteRegStr HKCU "${UNINSTKEY}" "URLInfoAbout" "https://pos.hassanfishstore.com/download"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section /o "Print bills without the print dialog (counter PC)" SecKiosk
  StrCpy $Args '$Args --kiosk-printing'
  WriteRegDWORD HKCU "Software\HFS-POS" "SilentPrinting" 1
SectionEnd

Section "Desktop shortcut" SecDesktop
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$Browser" "$Args" "$INSTDIR\hfs-pos.ico" 0
SectionEnd

Section "-Start menu"
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$Browser" "$Args" "$INSTDIR\hfs-pos.ico" 0
  CreateShortcut "$SMPROGRAMS\${APPNAME}\Uninstall ${APPNAME}.lnk" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\HFS-POS" "Args" "$Args"
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} "The HFS POS app window and Start menu entry."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecKiosk} "Bills print straight to the default Windows printer with no dialog. Make the receipt printer the default printer first."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "An HFS POS icon on the desktop."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Function LaunchApp
  Exec '"$Browser" $Args'
FunctionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  Delete "$INSTDIR\hfs-pos.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR\Profile"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\HFS-POS"
SectionEnd
