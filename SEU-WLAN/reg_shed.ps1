$ErrorActionPreference = 'Stop'

# 定义工作目录
$WorkDir = $PSScriptRoot
if (-not $WorkDir) {
    $WorkDir = Get-Location
}

Write-Host "工作目录: $WorkDir" -ForegroundColor Cyan

# 创建批处理文件作为包装器
$BootBat = @"
@echo off
cd /d "$WorkDir"
python "$WorkDir\onboot.py"
"@

$DailyBat = @"
@echo off
cd /d "$WorkDir"
python "$WorkDir\daily.py"
"@

# 保存批处理文件
$BootBatPath = "$WorkDir\run_onboot.bat"
$DailyBatPath = "$WorkDir\run_daily.bat"
$BootBat | Out-File -FilePath $BootBatPath -Encoding ASCII
$DailyBat | Out-File -FilePath $DailyBatPath -Encoding ASCII

# ==============================================================================
# 任务 1 & 2 共用的运行身份与规则（WifiAuth_OnBoot / WifiAuth_Daily）
# ==============================================================================

# 运行身份：以 SYSTEM 最高权限在后台运行（开机未登录也能执行）
$systemPrincipalParams = @{
    UserId    = 'NT AUTHORITY\SYSTEM'  # 系统内置最高权限账号
    LogonType = 'ServiceAccount'       # 服务/系统账号模式，无需用户登录
    RunLevel  = 'Highest'              # 使用最高权限运行
}
$systemPrincipal = New-ScheduledTaskPrincipal @systemPrincipalParams

# 电源与容错规则
$systemSettingsParams = @{
    AllowStartIfOnBatteries    = $true        # 笔记本使用电池时也允许启动
    DontStopIfGoingOnBatteries = $true        # 切换到电池供电时不中止任务
    StartWhenAvailable         = $true        # 错过计划时间时尽快补跑
    MultipleInstances          = 'IgnoreNew'  # 上一个实例未结束时，不启动新实例
}
$systemSettings = New-ScheduledTaskSettingsSet @systemSettingsParams

# ==============================================================================
# 任务 1：WifiAuth_OnBoot（开机 1 分钟后执行登录脚本）
# ==============================================================================
$bootAction = New-ScheduledTaskAction -Execute $BootBatPath -WorkingDirectory $WorkDir

$bootTrigger = New-ScheduledTaskTrigger -AtStartup  # 系统启动时触发
$bootTrigger.Delay = 'PT1M'                         # 延迟 1 分钟（等待网络就绪）

$bootTaskParams = @{
    TaskName    = 'WifiAuth_OnBoot'
    Action      = $bootAction
    Trigger     = $bootTrigger
    Principal   = $systemPrincipal
    Settings    = $systemSettings
    Description = '开机延迟1分钟执行校园网自动登录'
    Force       = $true  # 若同名任务已存在则直接覆盖更新
}
Register-ScheduledTask @bootTaskParams | Out-Null

# ==============================================================================
# 任务 2：WifiAuth_Daily（每天凌晨 4 点执行重置/续期脚本）
# ==============================================================================
$dailyAction = New-ScheduledTaskAction -Execute $DailyBatPath -WorkingDirectory $WorkDir

$dailyTrigger = New-ScheduledTaskTrigger -Daily -At '04:00'  # 每天凌晨 4:00 触发

$dailyTaskParams = @{
    TaskName    = 'WifiAuth_Daily'
    Action      = $dailyAction
    Trigger     = $dailyTrigger
    Principal   = $systemPrincipal
    Settings    = $systemSettings
    Description = '每天凌晨4点执行校园网每日认证脚本'
    Force       = $true  # 若同名任务已存在则直接覆盖更新
}
Register-ScheduledTask @dailyTaskParams | Out-Null

# ==============================================================================
# 任务 3：WifiSwitchWatchdog（每 10 分钟无黑框检测并自动打开 Wi-Fi 开关）
# ==============================================================================
$WifiCheckScript = Join-Path $WorkDir 'check_wifi.ps1'
if (-not (Test-Path $WifiCheckScript)) {
    throw "找不到 Wi-Fi 检测脚本: $WifiCheckScript"
}

# 1. 执行动作：用 GUI 子系统的 conhost.exe --headless 启动 PowerShell，避免每 10 分钟闪黑框
$wifiActionParams = @{
    Execute          = 'conhost.exe'                                                                     # Windows 无头控制台宿主，不会弹出窗口
    Argument         = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$WifiCheckScript`""  # 跳过配置与执行策略限制，运行检测脚本
    WorkingDirectory = $WorkDir                                                                          # 指定工作目录为脚本所在文件夹
}
$wifiAction = New-ScheduledTaskAction @wifiActionParams

# 2. 触发器：从现在开始，每 10 分钟无限循环执行
$wifiTriggerRepeat = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 10)

# 3. 运行身份：必须在当前交互用户会话下运行，WinRT 的 Wi-Fi Radio API 才有权限开关 Wi-Fi
$wifiPrincipalParams = @{
    UserId    = $env:USERNAME  # 以当前登录用户身份运行
    LogonType = 'Interactive'  # 仅在用户登录后的交互会话中运行
    RunLevel  = 'Limited'      # 普通权限（不需要弹窗提权也能注册与运行）
}
$wifiPrincipal = New-ScheduledTaskPrincipal @wifiPrincipalParams

# 4. 电源与容错规则
$wifiSettingsParams = @{
    AllowStartIfOnBatteries    = $true                    # 笔记本使用电池时也允许启动（默认插电才跑）
    DontStopIfGoingOnBatteries = $true                    # 拔掉电源切电池时不中止正在运行的任务
    StartWhenAvailable         = $true                    # 休眠/关机导致错过时间点时，唤醒后尽快补跑一次
    ExecutionTimeLimit         = New-TimeSpan -Minutes 2  # 单次运行超过 2 分钟自动强停，防止卡死
    MultipleInstances          = 'IgnoreNew'              # 上一次还没跑完时忽略新触发，避免重叠并发
}
$wifiSettings = New-ScheduledTaskSettingsSet @wifiSettingsParams

# 5. 注册计划任务（已存在则直接覆盖）
$wifiTaskParams = @{
    TaskName    = 'WifiSwitchWatchdog'                           # 计划任务名称
    Action      = $wifiAction                                    # 绑定上面定义的执行动作
    Trigger     = $wifiTriggerRepeat                             # 绑定每 10 分钟定时触发器
    Principal   = $wifiPrincipal                                 # 绑定运行身份
    Settings    = $wifiSettings                                  # 绑定电源与容错规则
    Description = '每10分钟检测一次Wi-Fi开关状态，若关闭则自动打开'  # 在任务计划程序里显示的说明文字
    Force       = $true                                          # 若同名任务已存在则直接覆盖更新
}
Register-ScheduledTask @wifiTaskParams | Out-Null


Write-Host "定时任务创建成功！" -ForegroundColor Green
Write-Host "  - 开机1分钟后: 执行 $BootBatPath" -ForegroundColor Yellow
Write-Host "  - 每天凌晨4点: 执行 $DailyBatPath" -ForegroundColor Yellow
Write-Host "  - 每10分钟: 无黑框执行 $WifiCheckScript" -ForegroundColor Yellow