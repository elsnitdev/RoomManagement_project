param(
  [switch]$SelfContained,
  [string]$EnvFile = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$apiProject = Join-Path $repoRoot "backend\src\RoomManagement.API\RoomManagement.API.csproj"
$publishDir = Join-Path $repoRoot "publish_api"
$zipPath = Join-Path $repoRoot "publish_api.zip"

if (Test-Path $publishDir) {
  Remove-Item $publishDir -Recurse -Force
}
if (Test-Path $zipPath) {
  Remove-Item $zipPath -Force
}

$publishArgs = @("publish", $apiProject, "-c", "Release", "-o", $publishDir)
if ($SelfContained) {
  Write-Host "Publishing self-contained win-x64..." -ForegroundColor Cyan
  $publishArgs += @("-r", "win-x64", "--self-contained", "true")
} else {
  Write-Host "Publishing framework-dependent..." -ForegroundColor Cyan
}

& dotnet @publishArgs
if ($LASTEXITCODE -ne 0) {
  throw "dotnet publish failed with exit code $LASTEXITCODE"
}

if (-not [string]::IsNullOrWhiteSpace($EnvFile)) {
  if (-not (Test-Path $EnvFile)) {
    throw "Khong tim thay file env: $EnvFile"
  }
  Copy-Item $EnvFile (Join-Path $publishDir ".env") -Force
  Write-Host "Da copy $EnvFile -> publish_api/.env" -ForegroundColor Green
} else {
  Write-Host "Luu y: Hay dat file .env (cau hinh SmarterASP.NET) vao thu muc publish_api truoc khi upload, hoac truyen -EnvFile." -ForegroundColor Yellow
}

Compress-Archive -Path (Join-Path $publishDir "*") -DestinationPath $zipPath -Force
Write-Host "Hoan tat! File zip san sang upload len SmarterASP.NET: $zipPath" -ForegroundColor Green
