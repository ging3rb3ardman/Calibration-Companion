# Generates the Doxygen documentation: docs/html/index.html at the project root (git-ignored).
# Usage (from anywhere): powershell -ExecutionPolicy Bypass -File "HTML Utility Files\doxygen\docs.ps1"
# Needs Doxygen (the portable copy in .tools\doxygen, else doxygen on PATH) and Node (the portable copy in
# .tools\node, else node on PATH), which runs the input filter doxy-filter.js.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = (Resolve-Path (Join-Path $here '..\..')).Path

$node = Join-Path $root '.tools\node'
if (Test-Path (Join-Path $node 'node.exe')) { $env:Path = "$node;$env:Path" }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js not found (portable copy: .tools\node, see README.md).' }

$doxygen = Join-Path $root '.tools\doxygen\doxygen.exe'
if (-not (Test-Path $doxygen)) {
  $cmd = Get-Command doxygen -ErrorAction SilentlyContinue
  if (-not $cmd) { throw 'Doxygen not found. Unzip doxygen-<version>.windows.x64.bin.zip from https://www.doxygen.nl/download.html into .tools\doxygen.' }
  $doxygen = $cmd.Source
}

# The version in the docs header (Doxyfile PROJECT_NUMBER): CC_REVISION if it's already set (the GitHub
# workflow sets it from the release tag), else the latest git tag, else nothing.
if (-not $env:CC_REVISION) {
  $tag = $null
  try {
    $ErrorActionPreference = 'Continue'   # no git, no repository or no tag yet: leave it blank
    $tag = & git -C $root describe --tags --abbrev=0 2>$null
    if ($LASTEXITCODE -ne 0) { $tag = $null }
  } catch { $tag = $null } finally { $ErrorActionPreference = 'Stop' }
  $env:CC_REVISION = if ($tag) { "$tag" } else { '' }
}

Push-Location $here
try {
  & $doxygen Doxyfile
  if ($LASTEXITCODE -ne 0) { throw "Doxygen failed ($LASTEXITCODE)." }
} finally { Pop-Location }

# The design & development notes (shown on the docs page notes.md) go next to the docs, as they are.
$notes = Join-Path $root 'Design & Development Notes'
if (Test-Path $notes) {
  $dest = Join-Path $root 'docs\html\notes'
  if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
  Copy-Item $notes $dest -Recurse
}
Write-Host "Docs: $(Join-Path $root 'docs\html\index.html')"
