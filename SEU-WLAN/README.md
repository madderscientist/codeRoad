# 自动连接SEU校园网
核心参看 [SEU_WLAN/README.md](SEU_WLAN/README.md)

状态检查使用 requests，登录和注销使用 Playwright。

Windows 使用已安装的 Microsoft Edge：
```powershell
python -m venv --system-site-packages .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Linux 优先使用系统的 `chromium` 或 `chromium-browser`：
```sh
python3 -m venv --system-site-packages .venv
.venv/bin/python -m pip install -r requirements.txt
# 仅当 PATH 中没有 chromium 或 chromium-browser 时才需要下载 Chromium
.venv/bin/python -m playwright install chromium
```

## 注册为定时任务
机制为：
1. 开机1分钟后检查连接情况，如果没连上就每隔30重试
2. 每天凌晨4点重置登录状态（登出-登入）

要写一个 `.env` 文件！内容如下：
```sh
ACCOUNT=一卡通
PASSWORD=密码
```

Windows 以管理员身份运行 [`reg_shed.ps1`](./reg_shed.ps1) 注册任务，已注册旧版任务的也需重新运行一次。Linux 请按实际情况修改 [`crontab_config_linux`](./crontab_config_linux) 中的项目路径。两端的定时任务都直接调用项目内的虚拟环境，无需手动激活。