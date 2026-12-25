# The only operations are reading an approved app's outer rectangle and restoring
# that rectangle. No capture of pixels, document text, input, mouse or key events.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class RecorderWindow {
 [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left,Top,Right,Bottom; }
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr w,IntPtr after,string cls,string title);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w,out uint pid);
 public static bool IsCalculatorFrame(IntPtr frame, int processId) {
   uint pid;
   IntPtr core = FindWindowEx(frame,IntPtr.Zero,"Windows.UI.Core.CoreWindow",null);
   return frame!=IntPtr.Zero && core!=IntPtr.Zero && GetWindowThreadProcessId(core,out pid)!=0
       && pid==processId && FindWindowEx(frame,core,"Windows.UI.Core.CoreWindow",null)==IntPtr.Zero;
 }
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
 [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr w);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr w);
 [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr w);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr w,out Rect r);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr w,IntPtr z,int x,int y,int width,int height,uint flags);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr w);
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
}
"@
[void][RecorderWindow]::SetThreadDpiAwarenessContext([IntPtr](-4))
$bound = $null
function Read-RecorderRect([IntPtr]$Handle) {
    $rect = New-Object RecorderWindow+Rect
    if (![RecorderWindow]::GetWindowRect($Handle,[ref]$rect)) { throw 'rect' }
    @($rect.Left,$rect.Top,($rect.Right-$rect.Left),($rect.Bottom-$rect.Top))
}
function Test-RecorderBounds($box,$area) {
    if ($box.Count -ne 4 -or $box[2] -lt 160 -or $box[3] -lt 100 -or
        $box[0] -lt $area.Left-12 -or $box[1] -lt $area.Top-12 -or
        ($box[0]+$box[2]) -gt $area.Right+12 -or ($box[1]+$box[3]) -gt $area.Bottom+12) { throw 'bounds' }
}
function Get-RecorderState($request) {
    $names = @{notepad='notepad'; paint='mspaint'; calculator='CalculatorApp'}
    if (!$names.ContainsKey($request.app)) { throw 'app' }
    $candidates = @(Get-Process -Name $names[$request.app] -ErrorAction SilentlyContinue |
        Where-Object { $_.MainWindowHandle -ne 0 })
    $calculator = $null
    if ($request.app -eq 'calculator') {
        # Some Windows builds give CalculatorApp a child HWND under a system frame.
        $apps = @(Get-Process -Name CalculatorApp -ErrorAction SilentlyContinue)
        if ($apps.Count -ne 1) { throw 'ambiguous' }
        if ($candidates.Count -eq 0) {
            $calculator = $apps[0]
            $candidates = @(Get-Process -Name ApplicationFrameHost -ErrorAction SilentlyContinue |
                Where-Object { $_.MainWindowHandle -ne 0 -and
                    $_.Path -eq "$env:SystemRoot\System32\ApplicationFrameHost.exe" -and
                    [RecorderWindow]::IsCalculatorFrame($_.MainWindowHandle,$calculator.Id) })
        }
    }
    if ($candidates.Count -ne 1) { throw 'selection' }
    $proc = $candidates[0]
    $handle = $proc.MainWindowHandle
    $front = [RecorderWindow]::GetForegroundWindow()
    $hostHandle = [IntPtr]([long]$request.hostWindow)
    if ($front -ne $hostHandle -and $front -ne $handle) { throw 'foreground' }
    if ($request.next -and $front -ne $hostHandle) { throw 'focus' }
    $path = if ($calculator) { $calculator.Path } else { $proc.Path }
    $leaf = $names[$request.app]+'.exe'
    $allowed = @("$env:SystemRoot\System32\$leaf","$env:SystemRoot\$leaf")
    $packages = @{notepad='Microsoft.WindowsNotepad';paint='Microsoft.Paint';calculator='Microsoft.WindowsCalculator'}
    $pattern = [regex]::Escape("$env:ProgramFiles\WindowsApps\"+$packages[$request.app]+'_')
    if ($path -notin $allowed -and $path -notmatch ('^'+$pattern+'[^\\]+__8wekyb3d8bbwe\\(?:[a-z0-9.]+\\)?'+[regex]::Escape($leaf)+'$')) { throw 'binary' }
    if (![RecorderWindow]::IsWindowVisible($handle) -or ![RecorderWindow]::IsWindowEnabled($handle) -or
        [RecorderWindow]::IsIconic($handle) -or [RecorderWindow]::IsZoomed($handle)) { throw 'window' }
    # Titles are checked locally and never sent to the app or written to disk.
    $title = $proc.MainWindowTitle
    if (!$title -or $title -match 'password|passcode|secret|private|incognito|credential|pin entry|sign.in|otp|authenticat|inprivate') { throw 'sensitive' }
    $el = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    $pw = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::IsPasswordProperty,$true)
    if (!$el -or $el.Current.IsPassword -or $el.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$pw)) { throw 'password' }
    $focus = [System.Windows.Automation.AutomationElement]::FocusedElement
    if (!$focus -or $focus.Current.IsPassword) { throw 'focus' }
    $screen = [System.Windows.Forms.Screen]::FromHandle($handle)
    $area = $screen.WorkingArea
    $dpi = [int][RecorderWindow]::GetDpiForWindow($handle)
    if (!$dpi) { throw 'dpi' }
    $identity = @($proc.Id,$proc.StartTime.Ticks,$handle,$title,$screen.DeviceName,$dpi,$area.ToString()) -join '|'
    if ($calculator) { $identity += '|'+$calculator.Id+'|'+$calculator.StartTime.Ticks }
    if (!$script:bound) { $script:bound = $identity }
    if ($identity -cne $script:bound) { throw 'changed' }
    $box = @(Read-RecorderRect $handle)
    Test-RecorderBounds $box $area
    $display = @($area.Left,$area.Top,$area.Width,$area.Height,$dpi)
    if ($request.next) {
        if (($request.display -join ',') -cne ($display -join ',') -or
            ($request.before -join ',') -cne ($box -join ',')) { throw 'changed' }
        $n = $request.next
        Test-RecorderBounds $n $area
        $proc.Refresh()
        if ($calculator -and ($calculator.HasExited -or
            ![RecorderWindow]::IsCalculatorFrame($handle,$calculator.Id))) { throw 'frame' }
        if ($proc.MainWindowHandle -ne $handle -or $proc.MainWindowTitle -cne $title -or
            [RecorderWindow]::GetForegroundWindow() -ne $hostHandle -or
            ((Read-RecorderRect $handle) -join ',') -cne ($box -join ',')) { throw 'changed' }
        # SWP_NOZORDER | SWP_NOACTIVATE. The target is never focused and never receives input.
        if (![RecorderWindow]::SetWindowPos($handle,[IntPtr]::Zero,$n[0],$n[1],$n[2],$n[3],20)) { throw 'failed' }
        $box = @(Read-RecorderRect $handle)
        if (($box -join ',') -cne ($n -join ',')) { throw 'unconfirmed' }
    }
    @{ok=$true;box=$box;display=$display;active=($front -eq $handle)}
}
while ($null -ne ($line = [Console]::ReadLine())) {
    try {
        $request = $line | ConvertFrom-Json
        $result = Get-RecorderState $request
        [Console]::WriteLine(($result | ConvertTo-Json -Depth 4 -Compress))
    } catch {
        [Console]::WriteLine('{"ok":false}')
        break
    }
}
