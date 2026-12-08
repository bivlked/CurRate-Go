; Установщик «Курсы валют» (Inno Setup 6).
; Ставит программу только для текущего пользователя, в %LOCALAPPDATA%\Programs,
; поэтому права администратора не нужны: на рабочих компьютерах их часто нет.
;
; Сборка (версию передаёт release.yml, локально можно указать любую):
;   ISCC.exe /DAppVersion=2.3.0 installer\CurRate.iss
; Берёт build\bin\CurRate.exe, кладёт build\bin\CurRate-Setup.exe.

#ifndef AppVersion
  #error Передайте версию: ISCC.exe /DAppVersion=X.Y.Z installer\CurRate.iss
#endif

[Setup]
; AppId не менять: по нему новая версия ставится поверх старой,
; а winget и «Приложения» узнают программу
AppId={{DE30CBE7-BBAB-4A6D-B131-3257FD22C0EA}
AppName=Курсы валют
AppVersion={#AppVersion}
AppVerName=Курсы валют {#AppVersion}
AppPublisher=BiV
AppPublisherURL=https://github.com/bivlked/CurRate-Go
AppSupportURL=https://github.com/bivlked/CurRate-Go/issues
AppUpdatesURL=https://github.com/bivlked/CurRate-Go/releases/latest
AppCopyright=© 2025-2026 BiV
VersionInfoVersion={#AppVersion}
VersionInfoDescription=Установка программы «Курсы валют»
VersionInfoProductName=Курсы валют

PrivilegesRequired=lowest
DefaultDirName={autopf}\CurRate
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableWelcomePage=yes
DefaultGroupName=Курсы валют
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0

; закрыть запущенную программу перед обновлением
CloseApplications=yes
RestartApplications=no

SourceDir=..
OutputDir=build\bin
OutputBaseFilename=CurRate-Setup
SetupIconFile=build\windows\icon.ico
UninstallDisplayIcon={app}\CurRate.exe
UninstallDisplayName=Курсы валют
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"

[Tasks]
Name: "desktopicon"; Description: "Создать значок на рабочем столе"

[Files]
Source: "build\bin\CurRate.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "LICENSE"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Курсы валют"; Filename: "{app}\CurRate.exe"
Name: "{autodesktop}\Курсы валют"; Filename: "{app}\CurRate.exe"; Tasks: desktopicon

[UninstallDelete]
; служебная папка WebView2 (движок окна) и файл прежней кнопки «Послать звезду!» (до 2.5.0),
; см. docs/user-guide.md, «Сохраняет ли программа что-нибудь на компьютере»
Type: filesandordirs; Name: "{userappdata}\CurRate.exe"
Type: filesandordirs; Name: "{userappdata}\CurRate"

[Run]
Filename: "{app}\CurRate.exe"; Description: "Запустить «Курсы валют»"; Flags: nowait postinstall skipifsilent
