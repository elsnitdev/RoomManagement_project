param(
    [Parameter(Mandatory = $false)]
    [string]$UserName,

    [Parameter(Mandatory = $false)]
    [string]$ConnectionString
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$repositoryRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
Push-Location -LiteralPath $repositoryRoot
try {
    $toolArgs = @('disable')
    if (-not [string]::IsNullOrWhiteSpace($UserName)) {
        $toolArgs += @('--username', $UserName.Trim())
    }
    if (-not [string]::IsNullOrWhiteSpace($ConnectionString)) {
        $toolArgs += @('--connection-string', $ConnectionString.Trim())
    }

    & dotnet run --project backend/tools/AdminAccountTool -- @toolArgs
    exit $LASTEXITCODE
}
finally {
    Pop-Location
}
