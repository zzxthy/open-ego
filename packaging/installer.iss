; Inno Setup script for Open Ego Windows x64 installer
; Build with: iscc /DAppVersion=1.0.0 /DSourceDir="<path-to-portable-Open-Ego>" packaging\installer.iss

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\dist\Open Ego"
#endif

[Setup]
AppId={{8F9F4A5B-7D32-4C61-B9A0-2E1A94B6F0C2}
AppName=Open Ego
AppVersion={#AppVersion}
AppPublisher=Open Ego Contributors
AppPublisherURL=https://github.com/zzxthy/open-ego
AppSupportURL=https://github.com/zzxthy/open-ego/issues
DefaultDirName={localappdata}\Programs\Open Ego
DefaultGroupName=Open Ego
AllowNoIcons=yes
LicenseFile=..\LICENSE
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
OutputBaseFilename=Open-Ego-Setup-{#AppVersion}-x64
SetupIconFile=..\assets\brand\open-ego.ico
UninstallDisplayIcon={app}\assets\brand\open-ego.ico
ChangesEnvironment=yes

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "addpath"; Description: "Add open-ego CLI to user PATH"; GroupDescription: "Developer Integration:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\assets\brand\open-ego.ico"; DestDir: "{app}\assets\brand"; Flags: ignoreversion

[Icons]
Name: "{group}\Open Ego"; Filename: "{app}\Open Ego.exe"; IconFilename: "{app}\assets\brand\open-ego.ico"
Name: "{group}\Open Ego Demo"; Filename: "{app}\Open Ego.exe"; Parameters: "--demo"; IconFilename: "{app}\assets\brand\open-ego.ico"
Name: "{group}\{cm:UninstallProgram,Open Ego}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Open Ego"; Filename: "{app}\Open Ego.exe"; IconFilename: "{app}\assets\brand\open-ego.ico"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Environment"; ValueType: expandsz; ValueName: "Path"; ValueData: "{olddata};{app}"; Tasks: addpath; Check: NeedsAddPath(ExpandConstant('{app}'))

[Run]
Filename: "{app}\Open Ego.exe"; Description: "Launch Open Ego"; Flags: nowait postinstall skipifsilent shellexec

[Code]
function NeedsAddPath(Param: string): boolean;
var
  OrigPath: string;
begin
  if not RegQueryStringValue(HKEY_CURRENT_USER, 'Environment', 'Path', OrigPath) then
  begin
    Result := True;
    exit;
  end;
  Result := Pos(';' + Uppercase(Param) + ';', ';' + Uppercase(OrigPath) + ';') = 0;
end;
