'use strict';

const { execFile } = require('child_process');
const { clipboard } = require('electron');
const { getWindowsPowerShellPath } = require('./command-safety');

const WINDOW_WIN32_CSHARP = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class JasmineWinApi {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@ -ErrorAction SilentlyContinue
`;

function runPsJson(scriptBody, timeout = 12000) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, error: 'Windows automation tools require Windows.' });
      return;
    }
    execFile(
      getWindowsPowerShellPath(),
      ['-NoProfile', '-NonInteractive', '-Command', scriptBody],
      { windowsHide: true, timeout, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, error: (stderr || err.message || 'PowerShell error').trim() });
          return;
        }
        const raw = String(stdout || '').trim();
        if (!raw) {
          resolve({ ok: true, data: null });
          return;
        }
        try {
          resolve({ ok: true, data: JSON.parse(raw) });
        } catch {
          resolve({ ok: true, text: raw });
        }
      },
    );
  });
}

function psStr(val) {
  return `'${String(val || '').replace(/'/g, "''")}'`;
}

const PS_SENSITIVITY_HELPER = `
function Test-JasmineSensitiveWindow([string]$procName, [string]$winTitle) {
  $p = ("" + $procName).ToLowerInvariant()
  $t = ("" + $winTitle).ToLowerInvariant()
  $blockedProcs = @('1password','bitwarden','keepass','keepassxc','keeper','dashlane','lastpass','nordpass','protonpass','enpass','roboform','credentialuibroker','consent')
  foreach ($bp in $blockedProcs) { if ($p -eq $bp -or $p.Contains($bp)) { return $true } }
  if ($t -match '(1password|bitwarden|keepass|lastpass|dashlane|nordpass|proton pass|inprivate|incognito|private browsing|tor browser|master password|seed phrase|recovery phrase|authenticator|two-factor|2fa|windows security)') {
    return $true
  }
  return $false
}
`;

/**
 * Structured Windows Window Management (`list`, `active`, `focus`, `minimize`,
 * `maximize`, `restore`, `snap_left`, `snap_right`, `close`).
 */
async function windowControl({ action = 'list', query = '', pid = 0 } = {}) {
  const act = String(action || 'list').toLowerCase().trim();
  const safeQuery = psStr(query);
  const numPid = Number.isInteger(Number(pid)) ? Number(pid) : 0;

  if (act === 'list') {
    const res = await runPsJson(
      `${WINDOW_WIN32_CSHARP}
      $fg = [JasmineWinApi]::GetForegroundWindow()
      $list = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -ne '' } | ForEach-Object {
        $r = New-Object JasmineWinApi+RECT
        [JasmineWinApi]::GetWindowRect($_.MainWindowHandle, [ref]$r) | Out-Null
        [PSCustomObject]@{
          pid = $_.Id
          process = $_.ProcessName
          title = $_.MainWindowTitle
          active = ($_.MainWindowHandle -eq $fg)
          x = $r.Left; y = $r.Top; width = ($r.Right - $r.Left); height = ($r.Bottom - $r.Top)
        }
      }
      @($list) | ConvertTo-Json -Compress -Depth 3`,
    );
    if (!res.ok) return res;
    const windows = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
    return { ok: true, windows };
  }

  if (act === 'active') {
    const res = await runPsJson(
      `${WINDOW_WIN32_CSHARP}
      $h = [JasmineWinApi]::GetForegroundWindow()
      $sb = New-Object System.Text.StringBuilder 256
      [JasmineWinApi]::GetWindowText($h, $sb, 256) | Out-Null
      $wpid = [uint32]0
      [JasmineWinApi]::GetWindowThreadProcessId($h, [ref]$wpid) | Out-Null
      $p = Get-Process -Id $wpid -ErrorAction SilentlyContinue
      [PSCustomObject]@{ pid = [int]$wpid; process = $p.ProcessName; title = $sb.ToString() } | ConvertTo-Json -Compress`,
    );
    return res.ok ? { ok: true, window: res.data } : res;
  }

  const supported = new Set(['focus', 'minimize', 'maximize', 'restore', 'close', 'snap_left', 'snap_right']);
  if (!supported.has(act)) {
    return { ok: false, error: `Unsupported window action: ${act}` };
  }
  if (!numPid && !String(query || '').trim()) {
    return { ok: false, error: 'Provide query (window title/process) or pid.' };
  }

  const res = await runPsJson(
    `${WINDOW_WIN32_CSHARP}
    Add-Type -AssemblyName System.Windows.Forms
    $q = ${safeQuery}
    $targetPid = ${numPid}
    $procs = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 }
    if ($targetPid -gt 0) {
      $p = $procs | Where-Object { $_.Id -eq $targetPid } | Select-Object -First 1
    } else {
      $p = $procs | Where-Object {
        ($_.MainWindowTitle -and $_.MainWindowTitle.IndexOf($q, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) -or
        ($_.ProcessName -and $_.ProcessName.IndexOf($q, [System.StringComparison]::OrdinalIgnoreCase) -ge 0)
      } | Select-Object -First 1
    }
    if (-not $p) { [PSCustomObject]@{ ok = $false; error = "Window not found" } | ConvertTo-Json -Compress; exit 0 }
    $h = $p.MainWindowHandle
    $act = ${psStr(act)}
    if ($act -eq 'focus') { [JasmineWinApi]::ShowWindowAsync($h, 9) | Out-Null; [JasmineWinApi]::SetForegroundWindow($h) | Out-Null }
    elseif ($act -eq 'minimize') { [JasmineWinApi]::ShowWindowAsync($h, 6) | Out-Null }
    elseif ($act -eq 'maximize') { [JasmineWinApi]::ShowWindowAsync($h, 3) | Out-Null }
    elseif ($act -eq 'restore') { [JasmineWinApi]::ShowWindowAsync($h, 9) | Out-Null }
    elseif ($act -eq 'close') { [JasmineWinApi]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
    elseif ($act -eq 'snap_left' -or $act -eq 'snap_right') {
      [JasmineWinApi]::ShowWindowAsync($h, 9) | Out-Null
      $scr = [System.Windows.Forms.Screen]::FromHandle($h).WorkingArea
      $half = [int]($scr.Width / 2)
      $x = if ($act -eq 'snap_left') { $scr.X } else { $scr.X + $half }
      [JasmineWinApi]::MoveWindow($h, $x, $scr.Y, $half, $scr.Height, $true) | Out-Null
    }
    [PSCustomObject]@{ ok = $true; pid = $p.Id; process = $p.ProcessName; title = $p.MainWindowTitle; action = $act } | ConvertTo-Json -Compress`,
  );
  if (!res.ok) return res;
  if (res.data && res.data.ok === false) return res.data;
  return { ok: true, ...(res.data || {}) };
}

/**
 * Structured Windows UI Automation (`inspect`, `click`, `set_value`, `read_value`)
 * so buttons and inputs inside desktop apps can be driven cleanly without screenshots.
 */
async function uiAutomate({ action = 'inspect', windowTitle = '', controlName = '', controlType = '', automationId = '', value = '' } = {}) {
  const act = String(action || 'inspect').toLowerCase().trim();
  const valid = new Set(['inspect', 'click', 'set_value', 'read_value']);
  if (!valid.has(act)) return { ok: false, error: `Unsupported UIA action: ${act}` };

  const res = await runPsJson(
    `Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    ${PS_SENSITIVITY_HELPER}
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    $wt = ${psStr(windowTitle)}
    $cn = ${psStr(controlName)}
    $ct = ${psStr(controlType)}
    $aid = ${psStr(automationId)}
    $val = ${psStr(value)}
    $win = $null
    if ($wt) {
      $wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
      foreach ($w in $wins) {
        if ($w.Current.Name -and $w.Current.Name.IndexOf($wt, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $win = $w; break }
      }
    } else {
      $win = [System.Windows.Automation.AutomationElement]::FocusedElement
      if ($win) {
        $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
        while ($win -and $walker.GetParent($win) -and $walker.GetParent($win) -ne $root) {
          $win = $walker.GetParent($win)
        }
      }
    }
    if (-not $win) { [PSCustomObject]@{ ok = $false; error = "Target window not found" } | ConvertTo-Json -Compress; exit 0 }
    $winProcName = ''
    try { if ($win.Current.ProcessId -gt 0) { $winProcName = (Get-Process -Id $win.Current.ProcessId -ErrorAction SilentlyContinue).ProcessName } } catch {}
    if (Test-JasmineSensitiveWindow $winProcName $win.Current.Name) {
      [PSCustomObject]@{ ok = $false; error = "UI Automation is blocked on password managers, private browsing, and security dialogs." } | ConvertTo-Json -Compress
      exit 0
    }
    $all = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    $act = ${psStr(act)}
    if ($act -eq 'inspect') {
      $items = @()
      foreach ($el in $all) {
        if ($items.Count -ge 45) { break }
        $c = $el.Current
        if ($c.IsOffscreen -or $c.IsPassword) { continue }
        $typeName = $c.ControlType.ProgrammaticName -replace '^ControlType\\.', ''
        if ($typeName -notin @('Button','Edit','CheckBox','RadioButton','MenuItem','TabItem','ComboBox','Hyperlink','ListItem')) { continue }
        if ($ct -and $typeName -ne $ct) { continue }
        if ($cn -and (-not $c.Name -or $c.Name.IndexOf($cn, [System.StringComparison]::OrdinalIgnoreCase) -lt 0)) { continue }
        $items += [PSCustomObject]@{ name = $c.Name; type = $typeName; automationId = $c.AutomationId }
      }
      [PSCustomObject]@{ ok = $true; window = $win.Current.Name; controls = @($items) } | ConvertTo-Json -Compress -Depth 3
      exit 0
    }
    $target = $null
    foreach ($el in $all) {
      $c = $el.Current
      if ($c.IsOffscreen) { continue }
      $typeName = $c.ControlType.ProgrammaticName -replace '^ControlType\\.', ''
      if ($aid -and $c.AutomationId -eq $aid) { $target = $el; break }
      if ($cn -and $c.Name -and $c.Name.IndexOf($cn, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -and (-not $ct -or $typeName -eq $ct)) { $target = $el; break }
    }
    if (-not $target) { [PSCustomObject]@{ ok = $false; error = "Matching UI control not found" } | ConvertTo-Json -Compress; exit 0 }
    if ($target.Current.IsPassword -and ($act -eq 'read_value' -or $act -eq 'set_value')) {
      [PSCustomObject]@{ ok = $false; error = "Access to password input fields is blocked." } | ConvertTo-Json -Compress; exit 0
    }
    if ($act -eq 'click') {
      $p = $null
      if ($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke() }
      elseif ($target.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) { $p.Select() }
      elseif ($target.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$p)) { $p.Toggle() }
      else { [PSCustomObject]@{ ok = $false; error = "Control does not support click/invoke pattern" } | ConvertTo-Json -Compress; exit 0 }
      [PSCustomObject]@{ ok = $true; action = 'click'; name = $target.Current.Name } | ConvertTo-Json -Compress
    } elseif ($act -eq 'set_value') {
      $p = $null
      if (-not $target.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$p)) {
        [PSCustomObject]@{ ok = $false; error = "Control does not support ValuePattern" } | ConvertTo-Json -Compress; exit 0
      }
      $p.SetValue($val)
      [PSCustomObject]@{ ok = $true; action = 'set_value'; name = $target.Current.Name } | ConvertTo-Json -Compress
    } else {
      $p = $null
      $txt = $target.Current.Name
      if ($target.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$p)) { $txt = $p.Current.Value }
      [PSCustomObject]@{ ok = $true; action = 'read_value'; name = $target.Current.Name; value = $txt } | ConvertTo-Json -Compress
    }`,
    15000,
  );
  if (!res.ok) return res;
  if (res.data && res.data.ok === false) return res.data;
  return { ok: true, ...(res.data || {}) };
}

async function clipboardTool({ action = 'read', text = '' } = {}) {
  const act = String(action || 'read').toLowerCase().trim();
  if (act === 'read') {
    try {
      if (clipboard.has('ExcludeClipboardContentFromMonitorProcessing')) {
        return { ok: false, error: 'Clipboard contains protected credential data and cannot be read.' };
      }
    } catch {}
    if (process.platform === 'win32') {
      const fg = await windowControl({ action: 'active' }).catch(() => null);
      const proc = String(fg?.window?.process || '').toLowerCase();
      const title = String(fg?.window?.title || '').toLowerCase();
      if (/(1password|bitwarden|keepass|lastpass|dashlane|nordpass|proton\s*pass|enpass|roboform|inprivate|incognito|private browsing)/.test(`${proc} ${title}`)) {
        return { ok: false, error: 'Clipboard read is paused while a password manager or private window is active.' };
      }
    }
    return { ok: true, text: clipboard.readText() || '' };
  }
  if (act === 'write') {
    clipboard.writeText(String(text ?? ''));
    return { ok: true, chars: String(text ?? '').length };
  }
  return { ok: false, error: `Unsupported clipboard action: ${act}` };
}

module.exports = {
  windowControl,
  uiAutomate,
  clipboardTool,
};
