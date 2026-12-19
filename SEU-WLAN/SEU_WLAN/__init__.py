"""用 requests 查询校园网认证状态，仅在需要登录或注销时启动 Playwright"""

import re
import shutil
import sys

import requests
from playwright.sync_api import Error, Route, sync_playwright
from playwright.sync_api import TimeoutError as PlaywrightTimeout

HOME = "https://w.seu.edu.cn/"
PROBE = "http://www.msftconnecttest.com/connecttest.txt"


def check_login() -> bool:
    """检查本机是否已登录校园网"""
    response = requests.get(HOME, timeout=5)
    response.raise_for_status()
    if not response.url.startswith(HOME):
        raise ValueError("校园网首页跳转到非认证站点")
    # 服务器返回的原始 HTML 已包含页面类型，无需执行页面 JS
    # 样本中的标记位于 <title> 后，正则按注释内容匹配，不依赖行号或位置
    # <!--Dr.COMWebLoginID_0.htm--> 是未登录时的登录页
    # <!--Dr.COMWebLoginID_1.htm--> 是已登录时的注销页
    markers = re.findall(rb"<!--\s*Dr\.COMWebLoginID_(\d+)\.htm\s*-->", response.content)
    if markers not in ([b"0"], [b"1"]):
        raise ValueError("无法识别校园网首页状态")
    return markers == [b"1"]


def _guard(route: Route) -> None:
    # 限制页面跳转，但放行认证页从其他端口加载的脚本等资源
    if route.request.is_navigation_request() and not route.request.url.startswith(HOME):
        route.abort()
    else:
        route.fallback()


def login(account: str, password: str) -> dict[str, str]:
    """已登录时直接返回成功，否则使用提供的账号密码登录"""
    return _change_session(account, password)


def logout(account: str) -> dict[str, str]:
    """注销本机上的指定账号，若官网提示同时解绑本机 MAC，也会确认"""
    return _change_session(account, None)


def _change_session(account: str, password: str | None) -> dict[str, str]:
    """密码为 None 表示注销，result 用字符串 '1' 和 '0' 表示是否达到目标状态"""
    target = password is not None
    action = "登录" if target else "注销"
    try:
        if check_login() == target:
            return {"result": "1", "msg": "校园网已登录" if target else "校园网已离线"}
    except requests.RequestException as exc:
        return {"result": "0", "msg": f"校园网状态查询失败：{type(exc).__name__}"}
    except ValueError as exc:
        return {"result": "0", "msg": str(exc)}

    step = "启动浏览器"
    try:
        channel = "msedge" if sys.platform == "win32" else None
        executable = None
        if sys.platform == "linux":
            executable = shutil.which("chromium") or shutil.which("chromium-browser")
        with sync_playwright() as pw, pw.chromium.launch(channel=channel, executable_path=executable) as browser:
            page = browser.new_page(service_workers="block", locale="zh-CN")
            page.set_default_timeout(15000)
            failure = f"未确认校园网{action}成功"

            if password is None:
                step = "加载注销页"
                page.route("**/*", _guard)
                response = page.goto(HOME, wait_until="domcontentloaded")

                # 仅注销时核对账号，避免每日任务断开其他账号的连接
                # 从内联脚本的 uid='账号' 取值，不取 NID 中的姓名
                html = response.body() if response else b""
                uid = re.search(rb"""\buid\s*=\s*['"]([^'"]+)['"]""", html)
                if not uid or not uid[1].strip():
                    raise ValueError("无法识别注销页账号")
                # 页面声明的编码为 GB2312，只对账号按兼容的 GB18030 解码
                if uid[1].decode("gb18030").strip() != account:
                    raise ValueError("浏览器中的账号不匹配，取消注销")

                # page.run(1) 先用 pc_1.js 渲染按钮，再异步加载 a40.js 和 Layer
                # 按钮已经可见时，onclick 调用的 wc() 可能还没定义
                step = "等待注销脚本和弹窗组件加载"
                page.wait_for_function("""
                    () => typeof window.wc === 'function'
                        && typeof window.jsVersion !== 'undefined'
                        && typeof window.layer?.confirm === 'function'
                """)
                step = "等待并点击注销按钮"
                page.locator('input[name="logout"]').click()
                step = "等待并确认注销弹窗"
                prompt = page.get_by_text(re.compile(r"^确定注销(?:并解绑\s*Mac)?[?？]$", re.I))
                page.locator(".layui-layer-dialog", has=prompt).locator(".layui-layer-btn0").click()
            else:
                step = "加载登录页"
                # 用 HTTP 探测触发网关重定向，让认证页从跳转 URL 读取 AC 等接入参数
                try:
                    page.goto(PROBE, wait_until="domcontentloaded")
                    page.wait_for_url(HOME + "**", timeout=5000, wait_until="domcontentloaded")
                except Error:
                    # 部分网络放行或屏蔽探测地址，不触发认证重定向
                    page.goto(HOME, wait_until="domcontentloaded")
                page.route("**/*", _guard)
                if not page.url.startswith(HOME):
                    raise ValueError("不是东南大学 HTTPS 认证页面")
                # 隐藏表单 f0 也有同名字段，实际输入框和登录按钮在 f1 中
                form = page.locator('form[name="f1"]')
                try:
                    form.locator('[name="DDDDD"]').fill(account)
                    form.locator('[name="upass"]').fill(password)
                    # 认证可能先于页面跳转完成，不等待跳转，也不重复提交
                    form.locator('[name="0MKKey"]').click(no_wait_after=True)
                except PlaywrightTimeout:
                    failure = "登录表单操作超时，未确认校园网登录成功"

            # 等待期间让浏览器继续处理认证请求和跳转，以首页状态为准
            for remaining in reversed(range(5)):
                page.wait_for_timeout(1000)
                try:
                    if check_login() == target:
                        return {"result": "1", "msg": f"校园网{action}成功"}
                except requests.Timeout:
                    if not remaining:
                        return {"result": "0", "msg": f"校园网{action}后状态查询超时"}
            return {"result": "0", "msg": failure}
    except PlaywrightTimeout:
        return {"result": "0", "msg": f"{step}超时"}
    except ValueError as exc:
        return {"result": "0", "msg": str(exc)}
    except (requests.RequestException, Error) as exc:
        return {"result": "0", "msg": f"校园网{action}失败：{type(exc).__name__}"}
