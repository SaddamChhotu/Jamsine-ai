; Jasmine AI Windows Setup Script (Personal Local Build)

#define MyAppName "Jasmine AI"
#define MyAppVersion "3.20.0"
#define MyAppPublisher "Jasmine AI"
#define MyAppExeName "Jasmine AI.exe"
#define MyAppSource ".."
#include "jasmine-320-pins.isi"

[Setup]
AppId={{8E9A7B2C-4F1D-4E8A-9C3B-7A1F2D6E9B01}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppCopyright=
VersionInfoCompany={#MyAppPublisher}
VersionInfoCopyright=
VersionInfoDescription={#MyAppName} Setup
VersionInfoProductName={#MyAppName}
VersionInfoVersion=3.20.0.0
VersionInfoProductVersion=3.20.0.0
DefaultDirName={localappdata}\Programs\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
UsePreviousAppDir=yes
UsePreviousTasks=yes
SetupMutex=JasmineAI_FullSetup_8E9A7B2C
DisableDirPage=yes
AllowNoIcons=yes
SetupIconFile={#MyAppSource}\resources\public\jasmine.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
#ifdef JasmineTestDir
OutputDir={#JasmineTestDir}
#else
OutputDir=candidates
#endif
OutputBaseFilename=Jasmine-AI-Setup-{#MyAppVersion}-TEST
Compression=lzma2/fast
SolidCompression=yes
LZMAUseSeparateProcess=yes
LZMANumBlockThreads=4
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=no
RestartApplications=no
DirExistsWarning=auto

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "startupicon"; Description: "Start Jasmine AI automatically on Windows startup (minimized to tray)"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
; Core Electron executable & runtime DLLs/assets
Source: "bundle-320\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion
; chrome_100_percent.pak is installed after the program verification hook.
Source: "{#MyAppSource}\chrome_200_percent.pak"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\d3dcompiler_47.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\ffmpeg.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\icudtl.dat"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\libEGL.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\libGLESv2.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\resources.pak"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\snapshot_blob.bin"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\v8_context_snapshot.bin"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\vk_swiftshader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\vk_swiftshader_icd.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\vulkan-1.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#MyAppSource}\locales\*"; DestDir: "{app}\locales"; Flags: ignoreversion recursesubdirs createallsubdirs

; Packaged application resources (excludes dev source\, mobile\, debug logs, .bat, and root __pycache__)
; Install app.asar after the companion files are in place.

Source: "{#MyAppSource}\resources\wake_word_bg.py"; DestDir: "{app}\resources"; Flags: ignoreversion
Source: "{#MyAppSource}\resources\app.asar.unpacked\*"; DestDir: "{app}\resources\app.asar.unpacked"; Excludes: "*darwin*,*linux*,*.log,*.tmp"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#MyAppSource}\resources\computer-runtime\*"; DestDir: "{app}\resources\computer-runtime"; Excludes: "*.log,*.tmp"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#MyAppSource}\resources\jasmine-computer\*"; DestDir: "{app}\resources\jasmine-computer"; Excludes: "*.log,*.tmp,__pycache__,*.pyc"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#MyAppSource}\resources\jasmine-voice\*"; DestDir: "{app}\resources\jasmine-voice"; Excludes: "*.log,*.tmp,voice-lab,__pycache__,*.pyc,*.env,*.key,*.db"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#MyAppSource}\resources\mobile\*"; DestDir: "{app}\resources\mobile"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#MyAppSource}\resources\public\*"; DestDir: "{app}\resources\public"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#MyAppSource}\resources\python-embedded\*"; DestDir: "{app}\resources\python-embedded"; Excludes: "*.log,*.tmp"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#MyAppSource}\resources\python-runtime\*"; DestDir: "{app}\resources\python-runtime"; Excludes: "*.log,*.tmp"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#MyAppSource}\resources\voice-runtime\*"; DestDir: "{app}\resources\voice-runtime"; Excludes: "*.log,*.tmp"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#MyAppSource}\resources\app.asar"; DestDir: "{app}\resources"; Flags: ignoreversion
Source: "{#MyAppSource}\chrome_100_percent.pak"; DestDir: "{app}"; Flags: ignoreversion; BeforeInstall: VerifyFullInstall

[Icons]
Name: "{autoprograms}\{#MyAppName}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\resources\public\jasmine.ico"
Name: "{autoprograms}\{#MyAppName}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\resources\public\jasmine.ico"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "JasmineAI"; ValueData: """{app}\{#MyAppExeName}"" --hidden"; Flags: uninsdeletevalue; Tasks: startupicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent; Check: CanLaunchJasmine

[UninstallDelete]
Type: filesandordirs; Name: "{app}\resources\__pycache__"
Type: filesandordirs; Name: "{app}\resources\jasmine-voice\__pycache__"
Type: filesandordirs; Name: "{app}\resources\jasmine-computer\__pycache__"

[Code]
const
  UninstallKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{8E9A7B2C-4F1D-4E8A-9C3B-7A1F2D6E9B01}_is1';
  PatchedArchive = '{#PatchedDesktopHash}';
  PriorDesktopArchive = '{#PriorDesktopHash}';
  EarlierSetupArchive = '{#EarlierSetupHash}';
  Approved315Archive = '{#Approved315Hash}';
  CurrentArchive = '{#AppHash}';
  VoiceCfg = 'resources\voice-runtime\venv\pyvenv.cfg';
  ComputerCfg = 'resources\computer-runtime\venv\pyvenv.cfg';

var
  VerifiedInstall: Boolean;

function CanLaunchJasmine(): Boolean;
begin
  Result := VerifiedInstall;
end;

function CheckJasmineClosed(): Boolean;
var
  Locator, Services, Items: Variant;
begin
  Result := False;
  try
    Locator := CreateOleObject('WbemScripting.SWbemLocator');
    Services := Locator.ConnectServer('.', 'root\CIMV2');
    Items := Services.ExecQuery('SELECT ProcessId FROM Win32_Process WHERE Name = ''Jasmine AI.exe''');
    Result := Items.Count = 0;
  except
    Log('Cannot confirm that Jasmine has exited. ' + GetExceptionMessage);
  end;
end;

function AppFile(const RelativeName: String): String;
begin
  Result := AddBackslash(ExpandConstant('{app}')) + RelativeName;
end;

function SameFolder(const A, B: String): Boolean;
begin
  Result := CompareText(RemoveBackslashUnlessRoot(ExpandFileName(A)),
    RemoveBackslashUnlessRoot(ExpandFileName(B))) = 0;
end;

procedure PreserveFile(const BackupDir, RelativeName: String);
var
  SourceName, DestName: String;
begin
  SourceName := AppFile(RelativeName);
  if not FileExists(SourceName) then Exit;
  DestName := AddBackslash(BackupDir) + RelativeName;
  if not ForceDirectories(ExtractFileDir(DestName)) then
    RaiseException('Cannot create the Jasmine backup directory.');
  if not CopyFile(SourceName, DestName, True) then
    RaiseException('Cannot back up ' + RelativeName);
  if CompareText(GetSHA256OfFile(SourceName), GetSHA256OfFile(DestName)) <> 0 then
    RaiseException('Backup verification failed for ' + RelativeName);
end;

procedure CheckProgramFile(const BackupDir, RelativeName, Expected: String);
begin
  if BackupDir <> '' then
    PreserveFile(BackupDir, RelativeName)
  else if CompareText(GetSHA256OfFile(AppFile(RelativeName)), Expected) <> 0 then
    RaiseException('Installed file verification failed for ' + RelativeName);
end;

procedure ProgramFilesForSetup(const BackupDir: String);
begin
#ifdef JasmineTestDir
#include "jasmine-320-files.isi"
#else
#error Run Build-Desktop-Setup.cmd to verify and insert program file hashes
#endif
end;

function CheckTarget(): String;
var
  RegisteredDir, TargetDir, ArchiveHash, BackupDir, DefaultDir: String;
begin
  TargetDir := ExpandConstant('{app}');
  DefaultDir := ExpandConstant('{localappdata}\Programs\Jasmine AI');
  Result := 'A machine-wide Jasmine installation exists. This per-user Setup cannot safely replace it.';
  if RegKeyExists(HKLM64, UninstallKey) or RegKeyExists(HKLM32, UninstallKey) then Exit;

  if not RegKeyExists(HKCU, UninstallKey) then
  begin
    Result := 'Cannot confirm the existing Jasmine registration or destination. Setup has not changed Jasmine.';
    if not SameFolder(TargetDir, DefaultDir) or DirExists(TargetDir) then Exit;
    Result := '';
    Exit;
  end;

  Result := 'The registered Jasmine folder does not match the destination. Check the current installation.';
  if not RegQueryStringValue(HKCU, UninstallKey, 'Inno Setup: App Path', RegisteredDir) then
    if not RegQueryStringValue(HKCU, UninstallKey, 'InstallLocation', RegisteredDir) then Exit;
  if (RegisteredDir = '') or not SameFolder(TargetDir, RegisteredDir) then Exit;
  if not SameFolder(TargetDir, DefaultDir) and FileExists(AddBackslash(DefaultDir) + 'Jasmine AI.exe') then Exit;
  Result := 'The registered Jasmine installation is incomplete. No program files have been replaced.';
  if not FileExists(AppFile('Jasmine AI.exe')) or not FileExists(AppFile('resources\app.asar')) then Exit;
  { A patch can change app.asar without changing Windows DisplayVersion. }
  ArchiveHash := GetSHA256OfFile(AppFile('resources\app.asar'));
  Result := 'Unrecognized Jasmine build. Setup requires a verified base or the matching 3.20.0 build.';
  if (CompareText(ArchiveHash, PatchedArchive) <> 0) and
     (CompareText(ArchiveHash, EarlierSetupArchive) <> 0) and
     (CompareText(ArchiveHash, PriorDesktopArchive) <> 0) and
     (CompareText(ArchiveHash, Approved315Archive) <> 0) and
     (CompareText(ArchiveHash, CurrentArchive) <> 0) then Exit;

  BackupDir := ExpandConstant('{localappdata}\JasmineSetupBackups\') +
    GetDateTimeString('yyyymmdd-hhnnss', '-', ':');
  Result := 'Cannot reserve a new backup directory. Retry Setup.';
  if DirExists(BackupDir) or not ForceDirectories(BackupDir) then Exit;
  Log('Saving selected Jasmine program files to ' + BackupDir);
  ProgramFilesForSetup(BackupDir);
  PreserveFile(BackupDir, VoiceCfg);
  PreserveFile(BackupDir, ComputerCfg);
  if CompareText(GetSHA256OfFile(AddBackslash(BackupDir) + 'resources\app.asar'), ArchiveHash) <> 0 then
    RaiseException('Jasmine changed during backup. Retry Setup.');
  Result := '';
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  try
    if FileExists(AppFile('Jasmine Update Backup\pending.json')) then
      Result := 'An interrupted patch is pending. Recover that update before running Setup.'
    else if not CheckJasmineClosed() then
      Result := 'Cannot confirm Jasmine has exited. Save work, quit both copies from the tray, then retry. If already closed, check Windows Management Instrumentation.'
    else
    begin
      Result := CheckTarget();
      if Result = '' then
        if FileExists(AppFile('Jasmine Update Backup\pending.json')) or not CheckJasmineClosed() then
          Result := 'Jasmine or its updater may have restarted. Close Jasmine and retry.';
    end;
  except
    Result := 'Jasmine pre-installation check failed. ' + GetExceptionMessage;
  end;
end;

function InitializeUninstall(): Boolean;
begin
  Result := CheckJasmineClosed();
  if not Result then MsgBox('Cannot verify that Jasmine AI is closed. Quit from the tray and check WMI.', mbInformation, MB_OK);
end;

procedure UpdatePyVenvHome(const CfgFile, HomeDir: String);
var
  Lines: TArrayOfString;
  I: Integer;
  Trimmed: String;
  Updated: Boolean;
begin
  if not LoadStringsFromFile(CfgFile, Lines) then RaiseException('Cannot read ' + CfgFile);
  Updated := False;
  for I := 0 to GetArrayLength(Lines) - 1 do
  begin
    Trimmed := Lowercase(Trim(Lines[I]));
    if (Pos('home=', Trimmed) = 1) or (Pos('home =', Trimmed) = 1) then
    begin
      Lines[I] := 'home = ' + HomeDir;
      Updated := True;
    end;
  end;
  if not Updated then RaiseException('Missing Python home in ' + CfgFile);
  if not SaveStringsToUTF8FileWithoutBOM(CfgFile, Lines, False) then
    RaiseException('Cannot configure ' + CfgFile);
end;

procedure VerifyFullInstall();
var
  PyHome: String;
begin
  VerifiedInstall := False;
  ProgramFilesForSetup('');
  PyHome := AppFile('resources\python-runtime\python');
  if not FileExists(AddBackslash(PyHome) + 'python.exe') then RaiseException('Missing Python runtime.');
  UpdatePyVenvHome(AppFile(VoiceCfg), PyHome);
  UpdatePyVenvHome(AppFile(ComputerCfg), PyHome);
  VerifiedInstall := True;
end;
