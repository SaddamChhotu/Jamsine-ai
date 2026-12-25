param([string]$FixtureRoot)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Assert-JasmineClosed {
    if (!$FixtureRoot -and (Get-Process -Name 'Jasmine AI' -ErrorAction SilentlyContinue)) {
        throw 'Quit Jasmine AI from the tray before making a backup.'
    }
}
Assert-JasmineClosed
if ($FixtureRoot) {
    $roaming = Join-Path $FixtureRoot 'AppData'
    $docs = Join-Path $FixtureRoot 'Documents'
    $outputDir = Join-Path $FixtureRoot 'Backups'
} else {
    $roaming = [Environment]::GetFolderPath('ApplicationData')
    $docs = [Environment]::GetFolderPath('MyDocuments')
    $outputDir = Join-Path $PSScriptRoot '..\Previous-Updates\Manual-Backups'
}
if (!$docs -or !$roaming) { throw 'Cannot resolve profile directories.' }
$profileDir = Join-Path $roaming 'jasmine_ai'
$memoryDir = Join-Path $roaming 'Jasmine AI\Memory\local'
$personalDir = Join-Path $docs 'Jasmine Data'
$skip = @('Cache','Code Cache','GPUCache','DawnGraphiteCache','DawnWebGPUCache','Crashpad','blob_storage','Session Storage','Local Storage','Network','ShaderCache')
function Get-BackupDigest($stream) {
    $sha256 = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha256.ComputeHash($stream)).Replace('-','') }
    finally { $sha256.Dispose() }
}
function Get-BackupFileDigest($file) {
    $stream = [IO.File]::OpenRead($file)
    try { return Get-BackupDigest $stream }
    finally { $stream.Dispose() }
}
function Add-BackupPath($source,$name,$entries) {
    $item = Get-Item -LiteralPath $source -Force
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw "Linked backup item: $name" }
    if ($item.PSIsContainer) {
        foreach ($child in (Get-ChildItem -LiteralPath $source -Force)) {
            if ($name -eq 'jasmine_ai' -and $skip -contains $child.Name) { continue }
            Add-BackupPath $child.FullName ($name+'/'+$child.Name) $entries
        }
    } else {
        $entries.Add($name,@{ file=$item.FullName; hash=(Get-BackupFileDigest $source); size=$item.Length })
    }
}
function Get-BackupInventory {
    $entries = @{}
    if (!(Test-Path -LiteralPath $profileDir -PathType Container)) { throw 'Missing Jasmine profile.' }
    Add-BackupPath $profileDir 'jasmine_ai' $entries
    if (!$entries.Count) { throw 'Profile is empty.' }
    if (Test-Path -LiteralPath $memoryDir) {
        if (!(Test-Path -LiteralPath $memoryDir -PathType Container)) { throw 'Invalid memory directory.' }
        Add-BackupPath $memoryDir 'Jasmine AI/Memory/local' $entries
    } else { Write-Host 'Optional file memory directory absent.' }
    foreach ($name in @('SOUL.md','USER.md','MEMORY.md')) {
        $file = Join-Path $personalDir $name
        if (Test-Path -LiteralPath $file) {
            if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Invalid bootstrap file: $name" }
            Add-BackupPath $file ('Documents/Jasmine Data/'+$name) $entries
        } else { Write-Host "Optional file absent: $name" }
    }
    return $entries
}
$expected = Get-BackupInventory
[void][IO.Directory]::CreateDirectory($outputDir)
$filename = 'jasmine-profile-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0,8) + '.zip'
$final = Join-Path $outputDir $filename
$partial = $final + '.partial'
$archive = [IO.Compression.ZipFile]::Open($partial,'Create')
try {
    foreach ($name in $expected.Keys) {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$expected[$name].file,$name,'Optimal')
    }
} finally { $archive.Dispose() }
$archive = [IO.Compression.ZipFile]::OpenRead($partial)
try {
    if ($archive.Entries.Count -ne $expected.Count) { throw 'Archive count mismatch.' }
    foreach ($name in $expected.Keys) {
        $entry = $archive.GetEntry($name)
        if (!$entry -or $entry.Length -ne $expected[$name].size) { throw "Missing or short entry: $name" }
        $stream = $entry.Open()
        try { $actual = (Get-BackupDigest $stream) }
        finally { $stream.Dispose() }
        if ($actual -ne $expected[$name].hash) { throw "Archive checksum mismatch: $name" }
    }
} finally { $archive.Dispose() }
$python = Join-Path $PSScriptRoot '..\resources\voice-runtime\venv\Scripts\python.exe'
& $python -I -B (Join-Path $PSScriptRoot 'check-backup.py') $partial
if ($LASTEXITCODE -ne 0) { throw 'Memory database check failed. Backup incomplete.' }
$again = Get-BackupInventory
Assert-JasmineClosed
if ($again.Count -ne $expected.Count) { throw 'Profile changed during backup.' }
foreach ($name in $expected.Keys) {
    if ($expected[$name].hash -ne $again[$name].hash) { throw 'File changed during backup.' }
}
$sha = (Get-BackupFileDigest $partial)
[IO.File]::WriteAllText($final+'.sha256',$sha+'  '+$filename,[Text.Encoding]::ASCII)
[IO.File]::Move($partial,$final)
Write-Host "Verified $($expected.Count) files. Private backup saved to $final"
Write-Host "SHA-256 $sha"
