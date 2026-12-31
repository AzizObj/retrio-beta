; The installer of the app: for one person, without administrator rights. Needs Inno Setup 6.4 or newer.
;
;   sh shell/make-app.sh shell/target/app --release
;   ISCC shell\setup\Retrio.iss
;
; Everything in that folder goes into the installer, so it has to be a fresh one and never the folder of an app that
; somebody uses. --release stops when a part must not be given to other people.

#if Ver < EncodeVer(6, 4, 0)
  #error Inno Setup 6.4 or newer is needed
#endif

#define AppName "Retrio"
#define AppExe "Retrio.exe"
#define AppAuthors "The Retrio Authors"
#define Shell SourcePath + "..\"
#define App Shell + "target\app"
#define Capabilities "Software\" + AppName + "\Capabilities"
#define ProgId "Retrio"
#define OpenCommand '"{app}\' + AppExe + '" "%1"'
; The same inside the quotes of the sections below.
#define QuotedCommand StringChange(OpenCommand, '"', '""')
#define WebView2 "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

#if !FileExists(App + "\" + AppExe)
  #error Make the folder of the app first
#endif
#if DirExists(App + "\" + AppExe + ".WebView2")
  #error This folder was used, and holds the sign-in of somebody
#endif

#define Major
#define Minor
#define Patch
#define Build
#expr GetVersionComponents(App + "\" + AppExe, Major, Minor, Patch, Build)
#define AppVersion Str(Major) + "." + Str(Minor) + "." + Str(Patch)

[Setup]
AppId={{95DF00B7-9F05-44ED-8588-4BD4117BF1FC}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppAuthors}
VersionInfoVersion={#AppVersion}
DefaultDirName={autopf}\{#AppName}
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
SetupMutex=RetrioSetup
CloseApplications=yes
RestartApplications=no
ChangesAssociations=yes
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
WizardStyle=modern
SetupIconFile={#Shell}images\retrio.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
OutputDir={#Shell}target
OutputBaseFilename=RetrioSetup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
#ifdef SIGN
SignTool=sign
SignedUninstaller=yes
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "arabic"; MessagesFile: "compiler:Languages\Arabic.isl"

[CustomMessages]
english.OpenTorrents=Open torrent files and magnet links with {#AppName}
arabic.OpenTorrents=فتح ملفات التورنت وروابط Magnet في {#AppName}
english.RemoveData=Remove your settings, your sign-in and everything the app keeps on this computer too?
arabic.RemoveData=هل تريد أيضًا حذف إعداداتك وتسجيل دخولك وكل ما يحفظه التطبيق على هذا الجهاز؟
english.DataLeft=Some of it could not be removed. Restart the computer, then delete this folder yourself:%n%n%1
arabic.DataLeft=تعذّر حذف بعضها. أعد تشغيل الجهاز، ثم احذف هذا المجلد بنفسك:%n%n%1
english.GetWebView2=Getting WebView2 from Microsoft, which draws the app
arabic.GetWebView2=جارٍ إحضار WebView2 من Microsoft، وهو ما يعرض التطبيق
english.NoWebView2=WebView2 from Microsoft could not be installed, and the app needs it. Check the internet connection and try again.
arabic.NoWebView2=تعذّر تثبيت WebView2 من Microsoft، ولا يعمل التطبيق بدونه. تحقق من اتصال الإنترنت ثم حاول مرة أخرى.

[Tasks]
; The app starts its update with /MERGETASKS=runapp, so this name must stay.
Name: "runapp"; Description: "{cm:LaunchProgram,{#AppName}}"
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"
Name: "torrents"; Description: "{cm:OpenTorrents}"

[Files]
; The page of every version has a folder of its own, and index.html names it. It goes last, so an update that is cut off leaves
; a version that opens.
Source: "{#App}\*"; Excludes: "\webui\index.html"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#App}\webui\index.html"; DestDir: "{app}\webui"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Registry]
; What Windows shows in Settings under the default apps. The person chooses there, and no choice of theirs is changed.
Root: HKCU; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "{#AppName}"; ValueData: "{#Capabilities}"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\{#AppName}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "{#Capabilities}"; ValueType: string; ValueName: "ApplicationName"; ValueData: "{#AppName}"
Root: HKCU; Subkey: "{#Capabilities}"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "{#AppName}"
Root: HKCU; Subkey: "{#Capabilities}\URLAssociations"; ValueType: string; ValueName: "stremio"; ValueData: "{#ProgId}.Link"
Root: HKCU; Subkey: "{#Capabilities}\URLAssociations"; ValueType: string; ValueName: "magnet"; ValueData: "{#ProgId}.Link"; Tasks: torrents
Root: HKCU; Subkey: "{#Capabilities}\URLAssociations"; ValueType: none; ValueName: "magnet"; Flags: deletevalue; Tasks: not torrents
Root: HKCU; Subkey: "{#Capabilities}\FileAssociations"; ValueType: string; ValueName: ".torrent"; ValueData: "{#ProgId}.Torrent"; Tasks: torrents
Root: HKCU; Subkey: "{#Capabilities}\FileAssociations"; ValueType: none; ValueName: ".torrent"; Flags: deletevalue; Tasks: not torrents

Root: HKCU; Subkey: "Software\Classes\{#ProgId}.Link"; ValueType: string; ValueData: "{#AppName}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\{#ProgId}.Link"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCU; Subkey: "Software\Classes\{#ProgId}.Link\DefaultIcon"; ValueType: string; ValueData: "{app}\{#AppExe},0"
Root: HKCU; Subkey: "Software\Classes\{#ProgId}.Link\shell\open\command"; ValueType: string; ValueData: "{#QuotedCommand}"
Root: HKCU; Subkey: "Software\Classes\{#ProgId}.Torrent"; ValueType: string; ValueData: "Torrent"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\{#ProgId}.Torrent\DefaultIcon"; ValueType: string; ValueData: "{app}\{#AppExe},0"
Root: HKCU; Subkey: "Software\Classes\{#ProgId}.Torrent\shell\open\command"; ValueType: string; ValueData: "{#QuotedCommand}"
Root: HKCU; Subkey: "Software\Classes\.torrent\OpenWithProgids"; ValueType: string; ValueName: "{#ProgId}.Torrent"; ValueData: ""; Flags: uninsdeletevalue; Tasks: torrents
Root: HKCU; Subkey: "Software\Classes\.torrent\OpenWithProgids"; ValueType: none; ValueName: "{#ProgId}.Torrent"; Flags: deletevalue; Tasks: not torrents

[Code]
var
  Download: TDownloadWizardPage;

procedure InitializeWizard;
begin
  Download := CreateDownloadPage(SetupMessage(msgWizardPreparing), CustomMessage('GetWebView2'), nil);
end;

{ The oldest one that knows all that the page uses. }
function HasWebView2: Boolean;
var
  Version: String;
  Packed: Int64;
begin
  Result := (RegQueryStringValue(HKLM32, 'SOFTWARE\{#WebView2}', 'pv', Version) or
    RegQueryStringValue(HKCU, 'Software\{#WebView2}', 'pv', Version)) and
    StrToVersion(Version, Packed) and (ComparePackedVersion(Packed, PackVersionComponents(120, 0, 0, 0)) >= 0);
end;

{ The folders of the versions before. }
procedure DeleteOldPages;
var
  Page: AnsiString;
  Found: TFindRec;
begin
  if not LoadStringFromFile(ExpandConstant('{app}\webui\index.html'), Page) then
    Exit;
  if FindFirst(ExpandConstant('{app}\webui\*'), Found) then
  try
    repeat
      if (Found.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0) and (Length(Found.Name) = 40) and (Pos(Found.Name, String(Page)) = 0) then
        DelTree(ExpandConstant('{app}\webui\') + Found.Name, True, True, True);
    until not FindNext(Found);
  finally
    FindClose(Found);
  end;
end;

{ Every Windows 11 has WebView2 already, and most computers with Windows 10. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  if HasWebView2 then
    Exit;
  Download.Clear;
  Download.Add('https://go.microsoft.com/fwlink/p/?LinkId=2124703', 'webview2.exe', '');
  Download.Show;
  try
    try
      Download.Download;
      Exec(ExpandConstant('{tmp}\webview2.exe'), '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, Code);
    except
      Log(GetExceptionMessage);
    end;
  finally
    Download.Hide;
  end;
  if not HasWebView2 then
    Result := CustomMessage('NoWebView2');
end;

{ A scheme without any program is given to the app. One that belongs to another program stays with it. }
function IsOurs(const Scheme: String): Boolean;
var
  Command: String;
begin
  Result := RegQueryStringValue(HKCU, 'Software\Classes\' + Scheme + '\shell\open\command', '', Command) and
    (CompareText(Command, ExpandConstant('{#OpenCommand}')) = 0);
end;

procedure TakeScheme(const Scheme: String);
var
  Key: String;
begin
  if RegKeyExists(HKCR, Scheme) and not IsOurs(Scheme) then
    Exit;
  Key := 'Software\Classes\' + Scheme;
  RegWriteStringValue(HKCU, Key, '', 'URL:' + Scheme);
  RegWriteStringValue(HKCU, Key, 'URL Protocol', '');
  RegWriteStringValue(HKCU, Key + '\DefaultIcon', '', ExpandConstant('{app}\{#AppExe},0'));
  RegWriteStringValue(HKCU, Key + '\shell\open\command', '', ExpandConstant('{#OpenCommand}'));
end;

procedure LeaveScheme(const Scheme: String);
begin
  if IsOurs(Scheme) then
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\' + Scheme);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if CurStep = ssPostInstall then begin
    DeleteOldPages;
    TakeScheme('stremio');
    if WizardIsTaskSelected('torrents') then
      TakeScheme('magnet')
    else
      LeaveScheme('magnet');
  end;
  if (CurStep = ssDone) and WizardIsTaskSelected('runapp') then
    Exec(ExpandConstant('{app}\{#AppExe}'), '', '', SW_SHOW, ewNoWait, Code);
end;

{ With the app about to open there is nothing left to say. }
function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = wpFinished) and WizardIsTaskSelected('runapp');
end;

{ WebView2 can still be closing, so a folder that stays gets a second chance. }
procedure RemoveFolder(const Folder: String; var Left: String);
var
  Tries: Integer;
begin
  for Tries := 1 to 5 do begin
    if not DirExists(Folder) or DelTree(Folder, True, True, True) then
      Exit;
    Sleep(1000);
  end;
  Left := Left + Folder + #13#10;
end;

{ A silent uninstall keeps the data. The other two are the names that the app had before, and a computer that has their
  folders still uses them. The web view puts its folder beside the program when it can't have the one of the person. }
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Left: String;
begin
  if CurUninstallStep = usUninstall then begin
    LeaveScheme('stremio');
    LeaveScheme('magnet');
  end;
  if (CurUninstallStep = usPostUninstall) and not UninstallSilent and
    (MsgBox(CustomMessage('RemoveData'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES) then begin
    RemoveFolder(ExpandConstant('{userappdata}\{#AppName}'), Left);
    RemoveFolder(ExpandConstant('{localappdata}\{#AppName}'), Left);
    RemoveFolder(ExpandConstant('{userappdata}\Stremio Noir'), Left);
    RemoveFolder(ExpandConstant('{localappdata}\Stremio Noir'), Left);
    RemoveFolder(ExpandConstant('{localappdata}\My Stremio'), Left);
    RemoveFolder(ExpandConstant('{app}\{#AppExe}.WebView2'), Left);
    if Left <> '' then
      MsgBox(FmtMessage(CustomMessage('DataLeft'), [Left]), mbInformation, MB_OK);
  end;
end;
