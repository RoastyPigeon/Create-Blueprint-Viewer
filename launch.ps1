param([int]$Port = 4173, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$service = $null
$locked = $false
$mutex = $null
try {
    if ($Port -lt 1024 -or $Port -gt 65535) { throw '启动端口无效。' }
    $url = "http://127.0.0.1:$Port"
    $config = $null
    foreach ($name in 'bundled.config.json', 'local.config.json', 'presets.json') {
        $file = Join-Path $root $name
        if (-not (Test-Path -LiteralPath $file)) { continue }
        $candidate = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($candidate.profiles.Count -gt 0) { $config = $candidate.profiles[0]; break }
        if ($name -eq 'local.config.json') { $config = $candidate; break }
    }
    if ($null -eq $config) { throw '未找到资源清单，请检查安装目录。' }
    # Compare installations without exposing the configured folder to the browser.
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        $installation = $root + [char]10 + [string]$config.schematicsDirectory
        $expected = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($installation))).Replace('-', '')
    } finally { $hash.Dispose() }
    function Test-Viewer {
        try {
            $catalog = Invoke-RestMethod -Uri "$url/api/catalog" -TimeoutSec 2
            return $catalog.version -eq $config.version -and $catalog.installation -eq $expected -and $null -ne $catalog.resources
        } catch { return $false }
    }
    $mutex = New-Object System.Threading.Mutex($false, "Local\CreateBlueprintViewer-$Port")
    try { $locked = $mutex.WaitOne(15000) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { throw '另一个启动操作仍在进行，请稍后重试。' }
    if (-not (Test-Viewer)) {
        if (-not (Test-Path -LiteralPath (Join-Path $root 'dist\index.html'))) { throw '找不到网页文件，请先完成项目构建。' }
        $node = Join-Path $root 'runtime\node.exe'
        if (-not (Test-Path -LiteralPath $node -PathType Leaf)) {
            $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
        }
        if (-not $node) { throw '未找到 Node.js。请从 https://nodejs.org/ 安装 Node.js 24 LTS，然后重新启动查看器。' }
        $logDir = Join-Path $root 'test-results\launcher'
        New-Item -ItemType Directory -Force -Path $logDir | Out-Null
        $env:PORT = [string]$Port
        $service = Start-Process -FilePath $node -ArgumentList ('"' + (Join-Path $root 'server.mjs') + '"') -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logDir "$Port-out.log") -RedirectStandardError (Join-Path $logDir "$Port-error.log")
        $ready = $false
        for ($attempt = 0; $attempt -lt 30; $attempt++) {
            if (Test-Viewer) { $ready = $true; break }
            if ($service.HasExited) { break }
            Start-Sleep -Milliseconds 200
        }
        if (-not $ready) { throw "查看器启动失败，端口可能被占用。详情见 test-results\launcher\$Port-error.log。" }
    }
    if (-not $NoBrowser) { Start-Process $url }
    Write-Output "已就绪：$url"
} catch {
    if ($service -and -not $service.HasExited) { $service.Kill() }
    if ($NoBrowser) { Write-Error $_; exit 1 }
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, '蓝图查看器启动失败') | Out-Null
    exit 1
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    if ($mutex) { $mutex.Dispose() }
}
