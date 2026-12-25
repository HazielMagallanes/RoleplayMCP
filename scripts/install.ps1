param(
  [switch]$Uninstall,
  [switch]$Purge,
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ExtraArgs = @()
)

$ErrorActionPreference = "Stop"
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {
  # .NET Core / newer PowerShell already enables modern TLS by default.
}

$repo = "HazielMagallanes/RoleplayMCP"
if ($env:ROLEPLAY_BUNDLE_BASE_URL) {
  $baseUrl = $env:ROLEPLAY_BUNDLE_BASE_URL
} elseif ($env:ROLEPLAY_VERSION) {
  $baseUrl = "https://github.com/$repo/releases/download/$($env:ROLEPLAY_VERSION)"
} else {
  $baseUrl = "https://github.com/$repo/releases/latest/download"
}

if ($env:ROLEPLAY_INSTALL_DIR) {
  $root = $env:ROLEPLAY_INSTALL_DIR
} else {
  $root = Join-Path $env:LOCALAPPDATA "RoleplayMCP"
}
$appDir = Join-Path $root "app"
$dataDir = Join-Path $root "data"
$binDir = Join-Path $root "bin"
$psWrapper = Join-Path $binDir "roleplaymcp.ps1"
$cmdWrapper = Join-Path $binDir "roleplaymcp.cmd"

if ($Uninstall) {
  $oldNode = Join-Path $appDir "node\bin\node.exe"
  $oldCli = Join-Path $appDir "scripts\opencode\cli.js"
  if ((Test-Path -LiteralPath $oldNode) -and (Test-Path -LiteralPath $oldCli)) {
    $env:ROLEPLAY_DATA_DIR = $dataDir
    $env:ROLEPLAY_PACKAGED = "1"
    Write-Host "Removing RoleplayMCP from OpenCode and stopping its local database..."
    & $oldNode $oldCli uninstall "--data-dir=$dataDir" @ExtraArgs
    if ($LASTEXITCODE -ne 0) {
      throw "RoleplayMCP uninstall failed with exit code $LASTEXITCODE. Quit OpenCode (or pass --force-running) and retry."
    }
  }
  if (Test-Path -LiteralPath $appDir) {
    Remove-Item -LiteralPath $appDir -Recurse -Force
  }
  foreach ($wrapper in @($psWrapper, $cmdWrapper)) {
    if (Test-Path -LiteralPath $wrapper) {
      Remove-Item -LiteralPath $wrapper -Force
    }
  }
  if (Test-Path -LiteralPath $binDir) {
    $remainingBin = Get-ChildItem -LiteralPath $binDir -Force
    if (-not $remainingBin) {
      Remove-Item -LiteralPath $binDir -Force
    }
  }
  try {
    $startMenu = [Environment]::GetFolderPath("Programs")
    $shortcutPath = Join-Path $startMenu "RoleplayMCP.lnk"
    if (Test-Path -LiteralPath $shortcutPath) {
      Remove-Item -LiteralPath $shortcutPath -Force
    }
  } catch {
    Write-Warning "Could not remove the Start Menu shortcut: $($_.Exception.Message)"
  }
  try {
    $desktopFolder = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
    if ($desktopFolder) {
      $desktopShortcutPath = Join-Path $desktopFolder "RoleplayMCP.lnk"
      if (Test-Path -LiteralPath $desktopShortcutPath) {
        Remove-Item -LiteralPath $desktopShortcutPath -Force
      }
    }
  } catch {
    Write-Warning "Could not remove the Desktop shortcut: $($_.Exception.Message)"
  }
  if ($Purge) {
    if (Test-Path -LiteralPath $dataDir) {
      Remove-Item -LiteralPath $dataDir -Recurse -Force
    }
    if ((Test-Path -LiteralPath $root) -and -not (Get-ChildItem -LiteralPath $root -Force)) {
      Remove-Item -LiteralPath $root -Force
    }
    Write-Host "RoleplayMCP was uninstalled and its local data was deleted."
  } else {
    Write-Host "RoleplayMCP was uninstalled. Local campaign data was preserved at:"
    Write-Host "  $dataDir"
    Write-Host "Delete that folder manually (or reinstall to keep using it)."
  }
  return
}

$architecture = if ($env:PROCESSOR_ARCHITECTURE) { $env:PROCESSOR_ARCHITECTURE.ToLowerInvariant() } else { "" }
if ($architecture -ne "amd64") {
  throw "RoleplayMCP installer: Windows x64 is required; detected '$architecture'."
}
$target = "windows-x64"
$tempDir = Join-Path ([IO.Path]::GetTempPath()) ("roleplaymcp-install-" + [Guid]::NewGuid().ToString("N"))

function Download-ReleaseFile {
  param([string]$Url, [string]$Destination)
  if ($Url.StartsWith("file://")) {
    Copy-Item -LiteralPath ([Uri]$Url).LocalPath -Destination $Destination -Force
  } elseif ($Url -notmatch '^https?://') {
    Copy-Item -LiteralPath $Url -Destination $Destination -Force
  } else {
    Invoke-WebRequest -Uri $Url -OutFile $Destination -UseBasicParsing -Headers @{
      "User-Agent" = "RoleplayMCP installer"
    }
  }
}

function ConvertTo-PsSingleQuoted {
  param([string]$Value)
  return $Value.Replace("'", "''")
}

function New-RoleplayMCPShortcut {
  param([string]$ShortcutPath, [string]$TargetPath, [string]$WorkingDirectory)
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($ShortcutPath)
  $shortcut.TargetPath = $TargetPath
  $shortcut.WorkingDirectory = $WorkingDirectory
  $shortcut.IconLocation = $TargetPath
  $shortcut.Description = "RoleplayMCP campaign codex and AI roleplay memory"
  $shortcut.Save()
}

try {
  New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
  $asset = "roleplaymcp-$target.zip"
  Write-Host "Downloading RoleplayMCP for $target..."
  $archivePath = Join-Path $tempDir $asset
  $checksumPath = "$archivePath.sha256"
  Download-ReleaseFile "$baseUrl/$asset" $archivePath
  Download-ReleaseFile "$baseUrl/$asset.sha256" $checksumPath
  $expected = ((Get-Content -LiteralPath $checksumPath -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
  $actual = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($expected -ne $actual) {
    throw "RoleplayMCP installer: downloaded archive checksum does not match."
  }

  $oldNode = Join-Path $appDir "node\bin\node.exe"
  $oldCli = Join-Path $appDir "scripts\opencode\cli.js"
  if ((Test-Path -LiteralPath $oldNode) -and (Test-Path -LiteralPath $oldCli)) {
    $oldDataDir = $env:ROLEPLAY_DATA_DIR
    try {
      $env:ROLEPLAY_DATA_DIR = $dataDir
      & $oldNode $oldCli stop 2>$null | Out-Null
    } catch {
      # Best effort while replacing an existing install.
    } finally {
      $env:ROLEPLAY_DATA_DIR = $oldDataDir
    }
  }

  $unpacked = Join-Path $tempDir "unpacked"
  Expand-Archive -LiteralPath $archivePath -DestinationPath $unpacked -Force
  $cliPath = Join-Path $unpacked "scripts\opencode\cli.js"
  $newNode = Join-Path $unpacked "node\bin\node.exe"
  $newDesktop = Join-Path $unpacked "desktop\RoleplayMCP.exe"
  if (-not (Test-Path -LiteralPath $cliPath) -or -not (Test-Path -LiteralPath $newNode)) {
    throw "RoleplayMCP installer: release archive is incomplete."
  }
  if (-not (Test-Path -LiteralPath $newDesktop)) {
    throw "RoleplayMCP installer: release archive is missing the desktop app."
  }
  New-Item -ItemType Directory -Path $root -Force | Out-Null
  New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
  if (Test-Path -LiteralPath $appDir) {
    Remove-Item -LiteralPath $appDir -Recurse -Force
  }
  Move-Item -LiteralPath $unpacked -Destination $appDir

  $cliPath = Join-Path $appDir "scripts\opencode\cli.js"
  $nodePath = Join-Path $appDir "node\bin\node.exe"
  $env:ROLEPLAY_DATA_DIR = $dataDir
  $env:ROLEPLAY_PACKAGED = "1"
  Write-Host "Configuring the local database and OpenCode..."
  # TODO(agents): configure additional MCP agents (Claude Code, Codex CLI, Cursor, Windsurf) here.
  & $nodePath $cliPath setup "--data-dir=$dataDir" @ExtraArgs
  if ($LASTEXITCODE -ne 0) {
    throw "RoleplayMCP setup failed with exit code $LASTEXITCODE."
  }

  New-Item -ItemType Directory -Path $binDir -Force | Out-Null
  $quotedDataDir = ConvertTo-PsSingleQuoted $dataDir
  $quotedNodePath = ConvertTo-PsSingleQuoted $nodePath
  $quotedCliPath = ConvertTo-PsSingleQuoted $cliPath
  @"
`$env:ROLEPLAY_DATA_DIR = '$quotedDataDir'
`$cliArgs = @(`$args)
if (`$cliArgs.Count -eq 0) { `$cliArgs = @('start') }
& '$quotedNodePath' '$quotedCliPath' @cliArgs
exit `$LASTEXITCODE
"@ | Set-Content -LiteralPath $psWrapper -Encoding UTF8
  @"
@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0roleplaymcp.ps1" %*
"@ | Set-Content -LiteralPath $cmdWrapper -Encoding ASCII

  $desktopExe = Join-Path $appDir "desktop\RoleplayMCP.exe"
  try {
    $startMenu = [Environment]::GetFolderPath("Programs")
    $shortcutPath = Join-Path $startMenu "RoleplayMCP.lnk"
    New-RoleplayMCPShortcut -ShortcutPath $shortcutPath -TargetPath $desktopExe -WorkingDirectory $appDir
    Write-Host "  Start Menu: RoleplayMCP"
  } catch {
    Write-Warning "Could not create the Start Menu shortcut: $($_.Exception.Message)"
  }
  try {
    $desktopFolder = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
    if ($desktopFolder) {
      $desktopShortcutPath = Join-Path $desktopFolder "RoleplayMCP.lnk"
      New-RoleplayMCPShortcut -ShortcutPath $desktopShortcutPath -TargetPath $desktopExe -WorkingDirectory $appDir
      Write-Host "  Desktop:    $desktopShortcutPath"
    }
  } catch {
    Write-Warning "Could not create the Desktop shortcut: $($_.Exception.Message)"
  }

  Write-Host ""
  Write-Host "RoleplayMCP is installed."
  Write-Host "  App:      $appDir"
  Write-Host "  Data:     $dataDir"
  Write-Host "  Launcher: $cmdWrapper"
  Write-Host "Run '$cmdWrapper start' to open the desktop app, '$cmdWrapper web' for browser hosting, or '$cmdWrapper stop' to stop the database."
} finally {
  if (Test-Path -LiteralPath $tempDir) {
    Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
