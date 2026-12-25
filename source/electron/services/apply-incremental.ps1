param(
    [Parameter(Mandatory=$true)][string]$ResourcesDir,
    [string]$StageDir,
    [string]$PlanHash,
    [int]$ParentPid = 0,
    [string]$AppExe,
    [switch]$Restore,
    [switch]$WatchStartup,
    [switch]$RequireClosed,
    [string]$ReleaseHash
)
$ErrorActionPreference = 'Stop'
$env:PSModulePath = (Join-Path $PSHOME 'Modules') + ';' + $env:PSModulePath
$ResourcesDir = (Resolve-Path -LiteralPath $ResourcesDir).Path
$history = Join-Path (Split-Path -Parent $ResourcesDir) 'Jasmine Update Backup'
$record = Join-Path $history 'last.json'
$pending = Join-Path $history 'pending.json'
$installed = $false

function Get-FileDigest([string]$File) {
    if (Test-Path -LiteralPath $File -PathType Leaf) {
        $stream = [IO.File]::OpenRead($File)
        $hash = [Security.Cryptography.SHA256]::Create()
        try { return [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
        finally { $stream.Dispose(); $hash.Dispose() }
    }
    return $null
}
function Get-ResourcePath([string]$Root, [string]$Name) {
    if ($Name -notmatch '^(app\.asar|wake_word_bg\.py|mobile/jasmine-mobile\.apk|(jasmine-voice|jasmine-computer|public)/[\w@+ ./-]+\.(py|toml|txt|md|onnx|ico|png|svg|jpg|webp|wav|json))$') {
        throw "Unexpected update file $Name"
    }
    $file = $Root
    foreach ($part in $Name.Split('/')) {
        if ($part -notmatch '^[\w@+-]' -or $part -match '[ .]$') { throw 'Invalid update path' }
        $file = Join-Path $file $part
        if ((Test-Path -LiteralPath $file) -and ((Get-Item -Force -LiteralPath $file).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Cannot update a linked path $Name"
        }
    }
    return $file
}
function Copy-Verified([string]$Source, [string]$Destination, [string]$Expected) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Destination))
    $temp = $Destination + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    try {
        [IO.File]::Copy($Source, $temp)
        if ((Get-FileDigest $temp) -ne $Expected) { throw "Checksum mismatch for $Destination" }
        if ([IO.File]::Exists($Destination)) { [IO.File]::Replace($temp, $Destination, [NullString]::Value) }
        else { [IO.File]::Move($temp, $Destination) }
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
}
function Restore-Files($Data, [string]$Backup) {
    foreach ($item in $Data.files) {
        $file = Get-ResourcePath $ResourcesDir $item.name
        $current = Get-FileDigest $file
        if ($current -eq $item.before) { continue }
        if ($current -ne $item.after) { throw "File changed since patch: $file" }
        if ($null -ne $item.before -and (Get-FileDigest (Get-ResourcePath $Backup $item.name)) -ne $item.before) {
            throw "Invalid backup for $file"
        }
    }
    foreach ($item in $Data.files) {
        $file = Get-ResourcePath $ResourcesDir $item.name
        if ((Get-FileDigest $file) -eq $item.before) { continue }
        if ($null -eq $item.before) { [IO.File]::Delete($file) }
        else { Copy-Verified (Get-ResourcePath $Backup $item.name) $file $item.before }
    }
}

# Run outside Electron so a broken main process cannot suppress its own rollback.
# Never terminate a slow process. Only two abnormal exits in one window qualify.
function Watch-UpdatedJasmine {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $exits = @()
    for ($attempt=0; $attempt -lt 2; $attempt++) {
        try {
            $child = Start-Process -FilePath $AppExe -WorkingDirectory (Split-Path -Parent $AppExe) -WindowStyle Hidden -PassThru
        } catch {
            # A launch failure also leaves the program unusable. Never roll
            # back while another instance might be using its files.
            if (Get-Process -Name 'Jasmine AI' -ErrorAction SilentlyContinue) { throw }
            $exits += 'launch-failed'
            if (!$attempt) { Start-Sleep -Milliseconds 600 }
            continue
        }
        $remaining = 300000 - $watch.ElapsedMilliseconds
        if ($remaining -le 0 -or !$child.WaitForExit([int]$remaining)) { return }
        # Successful quit, CTRL+C, machine shutdown and user cancellation are not crashes.
        if ($null -eq $child.ExitCode -or $child.ExitCode -in @(0,-1073741510,1223,1115)) { return }
        $exits += $child.ExitCode
        if (!$attempt) { Start-Sleep -Milliseconds 600 }
    }
    if ($watch.ElapsedMilliseconds -gt 300000) { return }
    if ($RequireClosed -and (Get-Process -Name 'Jasmine AI' -ErrorAction SilentlyContinue)) { throw 'Another Jasmine instance is running.' }
    if ((Get-FileDigest $record) -ne $recordDigest) { throw 'Recovery record changed during startup' }
    Restore-Files $data $backup
    $report = @{reason='twice'; base=$data.base; version=$data.version; hash=$ReleaseHash;
        at=[DateTime]::UtcNow.ToString('o'); exitCodes=$exits}
    [IO.File]::WriteAllText((Join-Path $history 'recovery.json'),($report | ConvertTo-Json -Compress))
    [IO.File]::Delete($record)
    Start-Process -FilePath $AppExe -WorkingDirectory (Split-Path -Parent $AppExe) -WindowStyle Hidden
}

if ($ParentPid -gt 0) {
    $parent = Get-Process -Id $ParentPid -ErrorAction SilentlyContinue
    if ($parent -and -not $parent.WaitForExit(30000)) { throw 'Quit Jasmine before updating.' }
}
[void][IO.Directory]::CreateDirectory($history)
$lock = [IO.File]::Open((Join-Path $history 'update.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    if ($RequireClosed -and (Get-Process -Name 'Jasmine AI' -ErrorAction SilentlyContinue)) { throw 'Quit Jasmine first.' }
    if ($Restore) {
        $state = if (Test-Path -LiteralPath $pending) { $pending } else { $record }
        if (!(Test-Path -LiteralPath $state)) { throw 'No local patch backup available.' }
        $data = Get-Content -LiteralPath $state -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($data.id -notmatch '^[a-f0-9]{32}$') { throw 'Invalid backup reference' }
        Restore-Files $data (Join-Path $history $data.id)
        [IO.File]::Delete($state)
        Write-Output "Restored Jasmine $($data.base)"
    } else {
        if (Test-Path -LiteralPath $pending) { throw 'Restore the interrupted patch first.' }
        $manifest = Join-Path $StageDir 'install.json'
        if (!$PlanHash -or (Get-FileDigest $manifest) -ne $PlanHash) { throw 'Invalid install plan' }
        $data = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
        $id = [Guid]::NewGuid().ToString('N')
        $backup = Join-Path $history $id
        $data | Add-Member -NotePropertyName id -NotePropertyValue $id
        foreach ($item in $data.files) {
            $file = Get-ResourcePath $ResourcesDir $item.name
            $source = Get-ResourcePath $StageDir $item.name
            if ((Get-FileDigest $file) -ne $item.before -or (Get-FileDigest $source) -ne $item.after) {
                throw "File changed after staging: $file"
            }
            if ($null -ne $item.before) { Copy-Verified $file (Get-ResourcePath $backup $item.name) $item.before }
        }
        $data | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $pending -Encoding UTF8
        try {
            if ($RequireClosed -and (Get-Process -Name 'Jasmine AI' -ErrorAction SilentlyContinue)) { throw 'Jasmine reopened during verification.' }
            # Commit the version-bearing ASAR last.
            for ($i = $data.files.Count - 1; $i -ge 0; $i--) {
                $item = $data.files[$i]
                if ((Get-FileDigest (Get-ResourcePath $ResourcesDir $item.name)) -ne $item.before) { throw 'Program changed during backup.' }
                Copy-Verified (Get-ResourcePath $StageDir $item.name) (Get-ResourcePath $ResourcesDir $item.name) $item.after
            }
            if ([IO.File]::Exists($record)) { [IO.File]::Replace($pending, $record, [NullString]::Value) }
            else { [IO.File]::Move($pending, $record) }
        } catch {
            Restore-Files $data $backup
            [IO.File]::Delete($pending)
            throw
        }
        $recordDigest = Get-FileDigest $record
        $installed = $true
        foreach ($item in $data.files) { [IO.File]::Delete((Get-ResourcePath $StageDir $item.name)) }
        Write-Output "Updated Jasmine $($data.version)"
    }
} catch {
    $_.Exception.Message | Add-Content -LiteralPath (Join-Path $history 'error.log')
    throw
} finally {
    try {
        if ($AppExe -and (!$RequireClosed -or $installed) -and !(Test-Path -LiteralPath $pending)) {
            if ($WatchStartup -and $installed -and !$Restore) {
                Watch-UpdatedJasmine
            } else {
                Start-Process -FilePath $AppExe -WorkingDirectory (Split-Path -Parent $AppExe) -WindowStyle Hidden
            }
        }
    } finally { $lock.Dispose() }
}
