param(
    [string]$AdapterName = 'WLAN',
    [string]$LogFile = (Join-Path $PSScriptRoot 'wifi_check.log')
)

$ErrorActionPreference = 'Stop'

function Write-WifiLog([string]$Message) {
    $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Message"
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) {
        (Get-Content $LogFile -Tail 500 -Encoding UTF8) | Set-Content $LogFile -Encoding UTF8
    }
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

try {
    # 1. 若无线网卡适配器被禁用则尝试启用
    $adapter = Get-NetAdapter -Name $AdapterName -ErrorAction SilentlyContinue
    if (-not $adapter) {
        $adapter = Get-NetAdapter -ErrorAction SilentlyContinue |
            Where-Object { $_.MediaType -eq 'Native 802.11' -or $_.InterfaceDescription -match 'Wi-Fi|Wireless|802\.11' } |
            Select-Object -First 1
    }
    if ($adapter -and ($adapter.Status -eq 'Disabled' -or $adapter.AdminStatus -ne 'Up')) {
        try {
            Enable-NetAdapter -Name $adapter.Name -Confirm:$false
            Start-Sleep -Seconds 2
            Write-WifiLog "无线网卡 [$($adapter.Name)] 曾被禁用，已重新启用。"
        } catch {
            Write-WifiLog "无线网卡 [$($adapter.Name)] 被禁用且启用失败: $_"
        }
    }

    # 2. 通过 WinRT Radio API 检查 Wi-Fi 开关，关闭时自动打开
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]
    function Await($Op, $Type) { $t = $asTask.MakeGenericMethod($Type).Invoke($null, @($Op)); $t.Wait(-1) | Out-Null; $t.Result }

    [void][Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
    [void][Windows.Devices.Radios.RadioAccessStatus, Windows.System.Devices, ContentType = WindowsRuntime]

    $access = Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
    if ($access -ne 'Allowed') { throw "请求 Wi-Fi Radio 控制权限被拒绝: $access" }

    $radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
    $wifiRadios = @($radios | Where-Object { $_.Kind -eq 'WiFi' })
    if (-not $wifiRadios) { throw '未找到任何 Wi-Fi 无线电设备' }

    foreach ($radio in $wifiRadios) {
        if ($radio.State -ne 'On') {
            $res = Await ($radio.SetStateAsync('On')) ([Windows.Devices.Radios.RadioAccessStatus])
            Start-Sleep -Seconds 1
            Write-WifiLog "Wi-Fi [$($radio.Name)] 曾关闭，已尝试打开 (Result=$res, CurrentState=$($radio.State))"
        }
    }
} catch {
    Write-WifiLog "检测或打开 Wi-Fi 异常: $_"
    exit 1
}
