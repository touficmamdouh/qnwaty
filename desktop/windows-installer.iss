[Setup]
AppId={{6EA41F5B-9B42-4AAB-825C-4D8B2387A53C}
AppName=Qanaaty
AppVersion={#AppVersion}
AppPublisher=Qanaaty
AppPublisherURL=https://github.com/touficmamdouh/qnwaty
AppSupportURL=https://github.com/touficmamdouh/qnwaty/issues
DefaultDirName={localappdata}\Programs\Qanaaty
DefaultGroupName=Qanaaty
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir={#ReleaseDir}
OutputBaseFilename=Qanaaty-{#AppVersion}-windows-x64-setup
SetupIconFile=qanaaty.ico
UninstallDisplayIcon={app}\Qanaaty.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked

[Files]
Source: "{#AppSource}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Qanaaty"; Filename: "{app}\Qanaaty.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Qanaaty"; Filename: "{app}\Qanaaty.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\Qanaaty.exe"; Description: "Open Qanaaty"; Flags: nowait postinstall skipifsilent
