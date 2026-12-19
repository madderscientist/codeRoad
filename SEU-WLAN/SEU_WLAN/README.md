# SEU 校园网自动登录
网站为: w.seu.edu.cn

## 旧版抓包记录
登出很容易，抓包就好了。发现所有的流程都在一个js文件中。

登录有些麻烦。最大的问题是会跳转，导致抓不到包。解决方法是插入断点：
```js
// 在页面即将跳转前自动进入 debugger
window.addEventListener('beforeunload', function(e) {
    debugger;
    // 可以在这里查看调用堆栈，找到是谁触发的跳转
    console.trace('页面即将跳转，调用栈如下：');
    return '页面即将离开，是否确认？';
});
```

抓包发现请求的密码竟然是明文。不过用了https，倒也没事，省得我逆向了。

## 新版
后来校园网换了接口，登录和登出就改用 Playwright 操作网页了，免得每次改接口都要重新抓包。

检查有没有登录倒是不用开浏览器。用 requests 访问首页，看返回的 HTML 就知道了：有 `<!--Dr.COMWebLoginID_0.htm-->` 的是登录页，有 `<!--Dr.COMWebLoginID_1.htm-->` 的是注销页。

注销页的原始 HTML 里没有按钮。`page.run(1)` 会加载 `pc_1.js` 渲染按钮，等 `a40.js` 中的 `wc()` 和 Layer 弹窗组件就绪后才能点击。确认注销时可能同时解绑本机 MAC。

## Usage
先按[安装说明](../README.md)装好依赖，在本文件夹的上一级目录激活虚拟环境（Windows PowerShell：`.\.venv\Scripts\Activate.ps1`，Linux：`source .venv/bin/activate`），然后运行：
- 登录: `python -m SEU_WLAN login -a 213210137 -p 123456`
- 登出: `python -m SEU_WLAN logout -a 213210137`
- 查看帮助: `python -m SEU_WLAN -h`, `python -m SEU_WLAN login -h`, `python -m SEU_WLAN logout -h`