<#
.SYNOPSIS
  One-command installer & launcher for "The Sound Response Check" on Windows 10/11.
  Works even on a fresh PC with no Node.js or Git preinstalled (no admin needed).

.EXAMPLE
  Full Studio (Editor + Player + Tracker + Relay):
    $env:SRC_MODE="full"; irm "https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.ps1" | iex

.EXAMPLE
  Experience Only (Player + Tracker + Relay):
    $env:SRC_MODE="player"; irm "https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.ps1" | iex

.EXAMPLE
  Local run from inside the repo:
    .\scripts\install.ps1 -Mode full
    .\scripts\install.ps1 -Mode player
#>

param(
  [ValidateSet('full', 'editor', 'studio', 'player', 'experience', 'run')]
  [string]$Mode = $(if ($env:SRC_MODE) { $env:SRC_MODE } else { 'player' })
)

$ErrorActionPreference = 'Stop'

# Ensure TLS 1.2 on older Windows PowerShell 5.1
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.ServicePointManager]::SecurityProtocol
} catch {
  # Ignore if already configured by OS defaults
}

$RepoOwner = 'Adrianoowo'
$RepoName = 'sound-response-check'
$RepoBranch = if ($env:SRC_BRANCH) { $env:SRC_BRANCH } else { 'main' }
$RepoUrl = if ($env:SRC_REPO_URL) { $env:SRC_REPO_URL } else { "https://github.com/$RepoOwner/$RepoName.git" }
$ZipUrl = "https://github.com/$RepoOwner/$RepoName/archive/refs/heads/$RepoBranch.zip"
$InstallDir = if ($env:SRC_INSTALL_DIR) { $env:SRC_INSTALL_DIR } else { Join-Path $HOME $RepoName }
$PortableNodeDir = Join-Path $HOME '.sound-response-check-node'
$RelayPort = if ($env:RELAY_PORT) { [int]$env:RELAY_PORT } else { 8765 }

$ModeLower = $Mode.ToLowerInvariant()
if ($ModeLower -in @('full', 'editor', 'studio')) {
  $NormalizedMode = 'full'
} else {
  $NormalizedMode = 'player'
}

Write-Host ''
Write-Host '================================================================' -ForegroundColor Cyan
Write-Host '  THE SOUND RESPONSE CHECK -- Site-19 Acoustic Evaluation' -ForegroundColor Cyan
if ($NormalizedMode -eq 'full') {
  Write-Host '  MODE: FULL STUDIO (Editor + Player + Tracker + Relay)' -ForegroundColor White
} else {
  Write-Host '  MODE: EXPERIENCE ONLY (Player + Tracker + Relay)' -ForegroundColor White
}
Write-Host '================================================================' -ForegroundColor Cyan
Write-Host ''

function Test-OurRepoDir {
  param([string]$Dir)
  $pkgPath = Join-Path $Dir 'package.json'
  $vitePath = Join-Path $Dir 'vite.config.js'
  if (-not (Test-Path $pkgPath) -or -not (Test-Path $vitePath)) {
    return $false
  }
  $raw = Get-Content -Path $pkgPath -Raw -ErrorAction SilentlyContinue
  return ($raw -match '"name"\s*:\s*"sound-response-check"')
}

function Get-NodeMajorVersion {
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCmd) { return 0 }
  try {
    $ver = (& node -v 2>$null).Trim()
    if ($ver -match '^v(\d+)') {
      return [int]$Matches[1]
    }
  } catch {
    return 0
  }
  return 0
}

function Get-NpmExecutable {
  # Prefer npm.cmd so default Windows PowerShell ExecutionPolicy (Restricted)
  # never blocks npm.ps1.
  $cmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $fallback = Get-Command npm -ErrorAction SilentlyContinue
  if ($fallback) { return $fallback.Source }
  return 'npm.cmd'
}

function Get-NpxExecutable {
  $cmd = Get-Command npx.cmd -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $fallback = Get-Command npx -ErrorAction SilentlyContinue
  if ($fallback) { return $fallback.Source }
  return 'npx.cmd'
}

function Ensure-Node {
  $major = Get-NodeMajorVersion
  if ($major -ge 18 -and (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    $ver = (& node -v).Trim()
    Write-Host "[ok] Using Node.js $ver" -ForegroundColor Green
    return
  }

  $cachedNode = Join-Path $PortableNodeDir 'node.exe'
  if (Test-Path $cachedNode) {
    $env:Path = "$PortableNodeDir;$env:Path"
    $major = Get-NodeMajorVersion
    if ($major -ge 18) {
      $ver = (& node -v).Trim()
      Write-Host "[ok] Using cached portable Node.js $ver" -ForegroundColor Green
      return
    }
  }

  Write-Host '[i] Node.js 18+ not found. Installing a portable Node.js v22 LTS runtime...' -ForegroundColor Yellow
  Write-Host '    (No administrator password required.)' -ForegroundColor DarkGray

  $archRaw = $env:PROCESSOR_ARCHITECTURE
  if ($env:PROCESSOR_ARCHITEW6432) { $archRaw = $env:PROCESSOR_ARCHITEW6432 }
  $archTag = if ($archRaw -match 'ARM64') { 'arm64' } else { 'x64' }

  $sumsUrl = 'https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt'
  try {
    $sumsText = (Invoke-WebRequest -UseBasicParsing -Uri $sumsUrl).Content
  } catch {
    throw "Could not reach nodejs.org. Please install Node.js 22 LTS from https://nodejs.org/ and re-run."
  }

  $pattern = "node-v22\.\d+\.\d+-win-$archTag\.zip"
  if ($sumsText -notmatch $pattern) {
    throw "Could not find a Node.js v22 download for win-$archTag. Install from https://nodejs.org/ and re-run."
  }
  $zipName = $Matches[0]
  $zipDownloadUrl = "https://nodejs.org/dist/latest-v22.x/$zipName"
  $tmpRoot = Join-Path ([IO.Path]::GetTempPath()) ("src-node-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmpRoot | Out-Null

  try {
    $zipPath = Join-Path $tmpRoot $zipName
    $extractPath = Join-Path $tmpRoot 'extract'
    Write-Host "[i] Downloading $zipName..." -ForegroundColor Cyan
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -UseBasicParsing -Uri $zipDownloadUrl -OutFile $zipPath
    Write-Host '[i] Extracting portable Node.js...' -ForegroundColor Cyan
    Expand-Archive -Path $zipPath -DestinationPath $extractPath -Force

    $inner = Get-ChildItem -Path $extractPath -Directory | Select-Object -First 1
    if (-not $inner) {
      throw 'Downloaded Node.js archive appeared empty.'
    }
    if (Test-Path $PortableNodeDir) {
      Remove-Item -Path $PortableNodeDir -Recurse -Force
    }
    Move-Item -Path $inner.FullName -Destination $PortableNodeDir
  } finally {
    if (Test-Path $tmpRoot) {
      Remove-Item -Path $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  $env:Path = "$PortableNodeDir;$env:Path"
  $ver = (& node -v).Trim()
  Write-Host "[ok] Installed portable Node.js $ver to $PortableNodeDir" -ForegroundColor Green
}

function Download-RepoZip {
  param([string]$Destination)
  $tmpRoot = Join-Path ([IO.Path]::GetTempPath()) ("src-repo-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmpRoot | Out-Null
  try {
    $zipPath = Join-Path $tmpRoot 'repo.zip'
    $extractPath = Join-Path $tmpRoot 'extract'
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -UseBasicParsing -Uri $ZipUrl -OutFile $zipPath
    Expand-Archive -Path $zipPath -DestinationPath $extractPath -Force
    $inner = Get-ChildItem -Path $extractPath -Directory | Select-Object -First 1
    if (-not $inner) {
      return $false
    }
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    Copy-Item -Path (Join-Path $inner.FullName '*') -Destination $Destination -Recurse -Force
    return $true
  } catch {
    return $false
  } finally {
    if (Test-Path $tmpRoot) {
      Remove-Item -Path $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
}

function Has-WorkingGit {
  $gitCmd = Get-Command git -ErrorAction SilentlyContinue
  if (-not $gitCmd) { return $false }
  try {
    & git --version *> $null
    return ($LASTEXITCODE -eq 0)
  } catch {
    return $false
  }
}

function Get-OrUpdateRepo {
  $cwd = (Get-Location).Path
  if (Test-OurRepoDir $cwd) {
    Write-Host "[ok] Using existing project folder: $cwd" -ForegroundColor Green
    return $cwd
  }

  if (Test-OurRepoDir $InstallDir) {
    Write-Host "[i] Project already exists at $InstallDir" -ForegroundColor Cyan
    if ((Test-Path (Join-Path $InstallDir '.git')) -and (Has-WorkingGit)) {
      Write-Host '[i] Checking for latest updates...' -ForegroundColor Cyan
      $prevPref = $ErrorActionPreference
      $ErrorActionPreference = 'Continue'
      & git -C $InstallDir pull --ff-only
      if ($LASTEXITCODE -ne 0) {
        Write-Host '[!] Could not auto-update via git (offline or local changes). Using existing copy.' -ForegroundColor Yellow
      }
      $ErrorActionPreference = $prevPref
    } elseif (-not (Has-WorkingGit)) {
      Write-Host '[i] Updating copy from GitHub archive...' -ForegroundColor Cyan
      if (-not (Download-RepoZip $InstallDir)) {
        Write-Host '[!] Could not reach GitHub; using existing copy.' -ForegroundColor Yellow
      }
    }
    return $InstallDir
  }

  if (Has-WorkingGit) {
    Write-Host "[i] Cloning repository into $InstallDir..." -ForegroundColor Cyan
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & git clone --depth 1 --branch $RepoBranch $RepoUrl $InstallDir
    $cloneExit = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
    if ($cloneExit -eq 0) {
      Write-Host "[ok] Cloned into $InstallDir" -ForegroundColor Green
      return $InstallDir
    }
    Write-Host '[!] git clone failed. Trying direct ZIP download instead...' -ForegroundColor Yellow
  }

  Write-Host "[i] Downloading project archive into $InstallDir..." -ForegroundColor Cyan
  if (-not (Download-RepoZip $InstallDir)) {
    Write-Host ''
    Write-Host '[!] Could not download the repository from GitHub.' -ForegroundColor Red
    Write-Host '    If the repository is PRIVATE:' -ForegroundColor Yellow
    Write-Host '      - Ask the author to make it Public (or invite you as a collaborator), OR'
    Write-Host '      - Download the ZIP from GitHub, unzip it, open PowerShell in that folder, and run:'
    Write-Host "          .\scripts\install.ps1 -Mode $NormalizedMode"
    Write-Host ''
    throw 'Repository download failed (see message above).'
  }
  Write-Host "[ok] Downloaded into $InstallDir" -ForegroundColor Green
  return $InstallDir
}

function Install-Dependencies {
  param([string]$AppDir)
  $npmExe = Get-NpmExecutable
  Push-Location $AppDir
  try {
    Write-Host '[i] Installing dependencies...' -ForegroundColor Cyan
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    if (Test-Path 'package-lock.json') {
      & $npmExe ci --no-audit --no-fund
      if ($LASTEXITCODE -eq 0) {
        $ErrorActionPreference = $prevPref
        Write-Host '[ok] Dependencies installed (npm ci).' -ForegroundColor Green
        return
      }
      Write-Host '[!] Lockfile out of sync -- retrying with npm install...' -ForegroundColor Yellow
    }
    & $npmExe install --no-audit --no-fund
    $installExit = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
    if ($installExit -ne 0) {
      throw "npm install failed with exit code $installExit."
    }
    Write-Host '[ok] Dependencies installed (npm install).' -ForegroundColor Green
  } finally {
    Pop-Location
  }
}

function Test-PortListening {
  param([int]$Port)
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $async = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    $wait = $async.AsyncWaitHandle.WaitOne(400, $false)
    if ($wait -and $client.Connected) {
      $client.Close()
      return $true
    }
    $client.Close()
    return $false
  } catch {
    return $false
  }
}

function Start-Relay {
  param([string]$AppDir)
  $relayPath = Join-Path $AppDir 'server\relay-server.js'
  if (-not (Test-Path $relayPath)) {
    Write-Host '[!] Head-tracking relay (server\relay-server.js) not found -- skipping.' -ForegroundColor Yellow
    return $null
  }
  if (Test-PortListening $RelayPort) {
    Write-Host "[ok] Head-tracking relay already running on port $RelayPort." -ForegroundColor Green
    return $null
  }
  Write-Host "[i] Starting head-tracking WebSocket relay on port $RelayPort..." -ForegroundColor Cyan
  $env:PORT = "$RelayPort"
  $proc = Start-Process -FilePath (Get-Command node).Source -ArgumentList "`"$relayPath`"" -WorkingDirectory $AppDir -NoNewWindow -PassThru
  Start-Sleep -Milliseconds 500
  return $proc
}

function Write-CertTip {
  Write-Host ''
  Write-Host "  TIP: Your browser may show a 'Your connection is not private' warning." -ForegroundColor Yellow
  Write-Host '       That is normal -- it uses a local self-signed HTTPS certificate' -ForegroundColor DarkGray
  Write-Host '       so mobile phone head-tracking works over Wi-Fi.' -ForegroundColor DarkGray
  Write-Host "       Click 'Advanced' -> 'Proceed to localhost' to continue." -ForegroundColor DarkGray
  Write-Host ''
  Write-Host '  PRESS Ctrl+C in this window to stop everything cleanly.' -ForegroundColor White
  Write-Host '----------------------------------------------------------------' -ForegroundColor Cyan
  Write-Host ''
}

Ensure-Node
$AppDir = Get-OrUpdateRepo
Install-Dependencies -AppDir $AppDir

$RelayProc = $null
Push-Location $AppDir
try {
  $npmExe = Get-NpmExecutable
  $npxExe = Get-NpxExecutable
  $NoOpen = ($env:SRC_NO_OPEN -eq '1')

  if ($NormalizedMode -eq 'full') {
    $RelayProc = Start-Relay -AppDir $AppDir
    $viteArgs = @('vite', '--host', '--port', '3000')
    if (-not $NoOpen) { $viteArgs += @('--open', '/src/editor/index.html') }
    Write-Host ''
    Write-Host '----------------------------------------------------------------' -ForegroundColor Cyan
    Write-Host '  FULL STUDIO IS STARTING' -ForegroundColor Green
    Write-Host '    Editor (DAW):    https://localhost:3000/src/editor/index.html'
    Write-Host '    Player (CCTV):   https://localhost:3000/src/player/index.html'
    Write-Host '    Phone Tracker:   https://localhost:3000/src/tracker/index.html'
    Write-Host "    Tracker Relay:   ws://localhost:$RelayPort"
    Write-CertTip
    & $npxExe @viteArgs
  } else {
    Write-Host '[i] Building production experience bundle...' -ForegroundColor Cyan
    & $npmExe run build
    if ($LASTEXITCODE -ne 0) {
      throw "Build failed with exit code $LASTEXITCODE."
    }
    $RelayProc = Start-Relay -AppDir $AppDir
    $viteArgs = @('vite', 'preview', '--host', '--port', '4173')
    if (-not $NoOpen) { $viteArgs += @('--open', '/src/player/index.html') }
    Write-Host ''
    Write-Host '----------------------------------------------------------------' -ForegroundColor Cyan
    Write-Host '  EXPERIENCE (PLAYER ONLY) IS STARTING' -ForegroundColor Green
    Write-Host '    Player (CCTV):   https://localhost:4173/src/player/index.html'
    Write-Host '    Phone Tracker:   https://localhost:4173/src/tracker/index.html'
    Write-Host "    Tracker Relay:   ws://localhost:$RelayPort"
    Write-Host ''
    Write-Host '    Controls: Spacebar (or single arcade button) = THE ONLY INPUT'
    Write-CertTip
    & $npxExe @viteArgs
  }
} finally {
  Pop-Location
  if ($RelayProc -and -not $RelayProc.HasExited) {
    Write-Host ''
    Write-Host "[i] Stopping head-tracking relay (PID $($RelayProc.Id))..." -ForegroundColor Cyan
    Stop-Process -Id $RelayProc.Id -Force -ErrorAction SilentlyContinue
  }
}
