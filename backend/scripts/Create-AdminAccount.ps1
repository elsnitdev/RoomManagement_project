param(
    [Parameter(Mandatory = $false)]
    [string]$UserName,

    [Parameter(Mandatory = $false)]
    [string]$Password,

    [Parameter(Mandatory = $false)]
    [string]$ConnectionString
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

function ConvertFrom-SecureStringPlainText {
    param([System.Security.SecureString]$SecureValue)
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureValue)
    try {
        return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    }
    finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

if ([string]::IsNullOrWhiteSpace($UserName)) {
    $UserName = (Read-Host 'Nhập tên đăng nhập Admin mới').Trim()
}
else {
    $UserName = $UserName.Trim()
}

if ([string]::IsNullOrWhiteSpace($UserName)) {
    [Console]::Error.WriteLine('Tên đăng nhập không được để trống.')
    exit 2
}

$plainPassword = $Password
if ([string]::IsNullOrEmpty($plainPassword)) {
    $securePassword = Read-Host 'Nhập mật khẩu Admin mới' -AsSecureString
    $secureConfirm = Read-Host 'Xác nhận lại mật khẩu Admin mới' -AsSecureString

    $plainPassword = ConvertFrom-SecureStringPlainText $securePassword
    $plainConfirm = ConvertFrom-SecureStringPlainText $secureConfirm

    if ($plainPassword -cne $plainConfirm) {
        [Console]::Error.WriteLine('Mật khẩu xác nhận không khớp.')
        exit 2
    }
}

if ([string]::IsNullOrEmpty($plainPassword)) {
    [Console]::Error.WriteLine('Mật khẩu không được để trống.')
    exit 2
}

$repositoryRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
$previousPasswordEnv = $env:RM_ADMIN_PASSWORD

Push-Location -LiteralPath $repositoryRoot
try {
    $env:RM_ADMIN_PASSWORD = $plainPassword

    $toolArgs = @('create', '--username', $UserName)
    if (-not [string]::IsNullOrWhiteSpace($ConnectionString)) {
        $toolArgs += @('--connection-string', $ConnectionString.Trim())
    }

    & dotnet run --project backend/tools/AdminAccountTool -- @toolArgs
    exit $LASTEXITCODE
}
finally {
    if ($null -eq $previousPasswordEnv) {
        Remove-Item Env:RM_ADMIN_PASSWORD -ErrorAction SilentlyContinue
    }
    else {
        $env:RM_ADMIN_PASSWORD = $previousPasswordEnv
    }
    Pop-Location
}
