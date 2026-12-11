param(
    [Parameter(Mandatory)] [string] $OutputPath,
    [string] $CacheDirectory = (Join-Path $env:LOCALAPPDATA 'AlgoPulse\build-cache')
)

$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$nodeVersion = '24.21.0'
$pythonVersion = '3.13.9'
$nodeHash = 'BA4E6D110E8C1592A1ECD390F6B05F3DA124B13871A5BE62B341A07A853C6C32'
$pythonHash = '91D828C2DA3A029B41699E918674A0CB379C02CF20DAB9C501306885F837402A'
$pythonArchive = "python-$pythonVersion-embed-amd64.zip"

function Get-CheckedFile([string] $Path, [string] $Url, [string] $Sha256) {
    if (!(Test-Path -LiteralPath $Path)) {
        Invoke-WebRequest -UseBasicParsing $Url -OutFile $Path
    }
    if ((Get-FileHash -LiteralPath $Path).Hash -ne $Sha256) {
        throw "SHA-256 校验失败 $Path"
    }
}

$OutputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
New-Item -ItemType Directory -Force -Path $CacheDirectory, (Split-Path $OutputPath -Parent) | Out-Null
$CacheDirectory = (Resolve-Path -LiteralPath $CacheDirectory).Path
$pythonZip = Join-Path $CacheDirectory $pythonArchive
Get-CheckedFile $pythonZip "https://www.python.org/ftp/python/$pythonVersion/$pythonArchive" $pythonHash

$node = (Get-Command node.exe -ErrorAction Stop).Source
if ((Get-FileHash -LiteralPath $node).Hash -ne $nodeHash) {
    $node = Join-Path $CacheDirectory "node-$nodeVersion-win-x64.exe"
    Get-CheckedFile $node "https://nodejs.org/dist/v$nodeVersion/win-x64/node.exe" $nodeHash
}
$nodeLicense = Join-Path $CacheDirectory 'NODE-LICENSE.txt'
if (!(Test-Path -LiteralPath $nodeLicense)) {
    Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/nodejs/node/v$nodeVersion/LICENSE" -OutFile $nodeLicense
}

Push-Location -LiteralPath $project
try {
    & npm.cmd --prefix server ci --omit=dev
    if ($LASTEXITCODE) { throw '后端依赖安装失败' }
    & npm.cmd --prefix client ci
    if ($LASTEXITCODE) { throw '前端依赖安装失败' }
    & npm.cmd run build
    if ($LASTEXITCODE) { throw '画布构建失败' }
} finally { Pop-Location }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$scratch = Join-Path $CacheDirectory ([Guid]::NewGuid().ToString('N'))
$payload = Join-Path $scratch 'payload'
$runtime = Join-Path $payload 'runtime'
$python = Join-Path $runtime 'python'
try {
    New-Item -ItemType Directory -Path $python, (Join-Path $payload 'server'), (Join-Path $payload 'client'), (Join-Path $payload 'tracer') -Force | Out-Null
    [IO.Compression.ZipFile]::ExtractToDirectory($pythonZip, $python)
    $pythonPathFile = Get-ChildItem -LiteralPath $python -Filter '*._pth' | Select-Object -First 1
    [IO.File]::AppendAllText($pythonPathFile.FullName, "`r`n..\..\tracer`r`n")
    Copy-Item -LiteralPath $node -Destination (Join-Path $runtime 'node.exe')
    Copy-Item -LiteralPath $nodeLicense -Destination (Join-Path $runtime 'NODE-LICENSE.txt')
    foreach ($item in 'index.js', 'routes', 'services', 'node_modules') {
        Copy-Item -LiteralPath (Join-Path $project "server/$item") -Destination (Join-Path $payload 'server') -Recurse
    }
    Copy-Item -LiteralPath (Join-Path $project 'client/dist') -Destination (Join-Path $payload 'client') -Recurse
    Get-ChildItem -LiteralPath (Join-Path $project 'tracer') -Filter '*.py' -File |
        Copy-Item -Destination (Join-Path $payload 'tracer')

    $zip = Join-Path $scratch 'payload.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($payload, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 `
        /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
        /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll `
        "/resource:$zip,AlgoPulsePayload" "/out:$OutputPath" (Join-Path $PSScriptRoot 'Launcher.cs')
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $OutputPath)) { throw '启动器编译失败' }
    Get-Item -LiteralPath $OutputPath
} finally {
    if (Test-Path -LiteralPath $scratch) {
        $resolvedScratch = (Resolve-Path -LiteralPath $scratch).Path
        if ((Split-Path $resolvedScratch -Parent) -eq $CacheDirectory) {
            Remove-Item -LiteralPath $resolvedScratch -Recurse -Force
        }
    }
}
