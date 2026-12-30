<#
.SYNOPSIS
  Packages the 3 Canvas submission ZIP archives for "The Sound Response Check" into exports/.

.DESCRIPTION
  Produces:
    - exports/demarzo-adriano-setup.zip        (runnable dist + server + package manifests + setup.txt)
    - exports/demarzo-adriano-development.zip  (source code, assets, scripts, docs, tests)
    - exports/demarzo-adriano-design.zip       (raw TTS, misc, foley WAVs, process screenshots + reminder)
#>

param(
  [string]$StudentPrefix = 'demarzo-adriano'
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ExportsDir = Join-Path $RepoRoot 'exports'
$StageRoot = Join-Path ([IO.Path]::GetTempPath()) ("src-pkg-" + [Guid]::NewGuid().ToString('N'))

New-Item -ItemType Directory -Force -Path $ExportsDir | Out-Null
New-Item -ItemType Directory -Force -Path $StageRoot | Out-Null

function Copy-FilteredTree {
  param(
    [string]$Source,
    [string]$Destination,
    [string[]]$ExcludeDirs = @('node_modules', '.git', '__pycache__', 'exports', 'dist')
  )
  New-Item -ItemType Directory -Force -Path $Destination | Out-Null
  Get-ChildItem -Path $Source -Force | ForEach-Object {
    if ($_.PSIsContainer) {
      if ($ExcludeDirs -contains $_.Name) { return }
      Copy-FilteredTree -Source $_.FullName -Destination (Join-Path $Destination $_.Name) -ExcludeDirs $ExcludeDirs
    } else {
      Copy-Item -Path $_.FullName -Destination (Join-Path $Destination $_.Name) -Force
    }
  }
}

try {
  Push-Location $RepoRoot
  Write-Host '[i] Ensuring fresh production build (npm.cmd run build)...' -ForegroundColor Cyan
  & npm.cmd run build
  if ($LASTEXITCODE -ne 0) {
    throw "Production build failed with exit code $LASTEXITCODE"
  }

  # 1. SETUP ZIP
  $SetupStage = Join-Path $StageRoot 'setup'
  New-Item -ItemType Directory -Force -Path $SetupStage | Out-Null
  Copy-Item -Path (Join-Path $RepoRoot 'dist') -Destination (Join-Path $SetupStage 'dist') -Recurse -Force
  Copy-Item -Path (Join-Path $RepoRoot 'server') -Destination (Join-Path $SetupStage 'server') -Recurse -Force
  foreach ($f in @('package.json', 'package-lock.json', 'vite.config.js')) {
    Copy-Item -Path (Join-Path $RepoRoot $f) -Destination (Join-Path $SetupStage $f) -Force
  }
  $SetupTxt = @'
THE SOUND RESPONSE CHECK -- SETUP INSTRUCTIONS
Site-19 // Acoustic Containment Chamber 04

Requirements:
- Node.js 18+ (https://nodejs.org)
- Headphones (required for 3D binaural audio)
- Single button (Spacebar, Enter, or USB arcade button)
- Optional: Smartphone on the same Wi-Fi for live head-tracking

Option A -- Run the built app (recommended):
1. Unzip this folder somewhere simple (e.g. Desktop/sound-response-check-setup).
2. Open Terminal (macOS) or PowerShell (Windows) inside that folder.
3. Run:  npm install
4. Run:  npm run relay      (optional -- keep open in terminal 1 for phone head-tracking)
5. In a second terminal, run:  npm run preview
6. Open the printed URL + /src/player/index.html in Chrome/Edge.
   (If prompted about a self-signed HTTPS certificate, click Advanced -> Proceed.)
7. Put on headphones and click "INITIALIZE AUDIO & FEED" (or press Space).

Option B -- One-command installer (requires internet):
macOS:   curl -fsSL https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.sh | bash -s -- player
Windows: $env:SRC_MODE="player"; irm "https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.ps1" | iex

Notes:
- No Gemini API key is required; all audio is pre-baked inside dist/assets/audio/.
- If no phone tracker connects, the experience runs smoothly in fixed-head fallback mode.
'@
  Set-Content -Path (Join-Path $SetupStage 'setup.txt') -Value $SetupTxt -Encoding ASCII

  $SetupZip = Join-Path $ExportsDir "$StudentPrefix-setup.zip"
  if (Test-Path $SetupZip) { Remove-Item $SetupZip -Force }
  Compress-Archive -Path (Join-Path $SetupStage '*') -DestinationPath $SetupZip -CompressionLevel Optimal
  Write-Host "[ok] Created $SetupZip" -ForegroundColor Green

  # 2. DEVELOPMENT ZIP
  $DevStage = Join-Path $StageRoot 'development'
  New-Item -ItemType Directory -Force -Path $DevStage | Out-Null
  foreach ($dir in @('src', 'public', 'server', 'scripts', 'tests', 'docs')) {
    $srcDir = Join-Path $RepoRoot $dir
    if (Test-Path $srcDir) {
      Copy-FilteredTree -Source $srcDir -Destination (Join-Path $DevStage $dir)
    }
  }
  foreach ($f in @('package.json', 'package-lock.json', 'vite.config.js', 'index.html', 'README.md', 'GEMINI.md', 'checklist.md')) {
    $srcFile = Join-Path $RepoRoot $f
    if (Test-Path $srcFile) {
      Copy-Item -Path $srcFile -Destination (Join-Path $DevStage $f) -Force
    }
  }
  $DevZip = Join-Path $ExportsDir "$StudentPrefix-development.zip"
  if (Test-Path $DevZip) { Remove-Item $DevZip -Force }
  Compress-Archive -Path (Join-Path $DevStage '*') -DestinationPath $DevZip -CompressionLevel Optimal
  Write-Host "[ok] Created $DevZip" -ForegroundColor Green

  # 3. DESIGN ZIP
  $DesignStage = Join-Path $StageRoot 'design'
  New-Item -ItemType Directory -Force -Path $DesignStage | Out-Null
  $ttsSrc = Join-Path $RepoRoot 'public\assets\audio\tts'
  $miscSrc = Join-Path $RepoRoot 'public\assets\audio\misc'
  $foleySrc = Join-Path $RepoRoot 'public\assets\audio\foley'
  $shotsSrc = Join-Path $RepoRoot 'docs\process-screenshots'
  if (Test-Path $ttsSrc) { Copy-Item -Path $ttsSrc -Destination (Join-Path $DesignStage 'raw-tts') -Recurse -Force }
  if (Test-Path $miscSrc) { Copy-Item -Path $miscSrc -Destination (Join-Path $DesignStage 'raw-misc') -Recurse -Force }
  if (Test-Path $foleySrc) { Copy-Item -Path $foleySrc -Destination (Join-Path $DesignStage 'foley') -Recurse -Force }
  if (Test-Path $shotsSrc) { Copy-Item -Path $shotsSrc -Destination (Join-Path $DesignStage 'process-screenshots') -Recurse -Force }

  $DesignNote = @'
THE SOUND RESPONSE CHECK -- DESIGN SOURCE FILES

Included automatically from repository:
- raw-tts/             Original un-mastered Gemini TTS voice WAVs (public/assets/audio/tts/)
- raw-misc/            Raw breathing / miscellaneous source audio (public/assets/audio/misc/)
- foley/               Procedural chamber foley & psychoacoustic WAVs (public/assets/audio/foley/)
- process-screenshots/ CCTV passes 1-3 & before/after tuning screenshots

ADD BEFORE FINAL CANVAS UPLOAD (not stored in git):
- Blender .blend room blockout file(s)
- Affinity / image editing source file(s) for CCTV mockups
- Button stand sketches / CAD / 3D-print files / build photos
- Final blindfolded playtest photos
'@
  Set-Content -Path (Join-Path $DesignStage 'ADD-EXTERNAL-DESIGN-FILES.txt') -Value $DesignNote -Encoding ASCII

  $DesignZip = Join-Path $ExportsDir "$StudentPrefix-design.zip"
  if (Test-Path $DesignZip) { Remove-Item $DesignZip -Force }
  Compress-Archive -Path (Join-Path $DesignStage '*') -DestinationPath $DesignZip -CompressionLevel Optimal
  Write-Host "[ok] Created $DesignZip" -ForegroundColor Green

  Get-ChildItem -Path $ExportsDir -Filter "$StudentPrefix-*.zip" | Select-Object Name, Length
} finally {
  Pop-Location
  if (Test-Path $StageRoot) {
    Remove-Item -Path $StageRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
