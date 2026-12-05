# browser-scripts

个人自用的油猴脚本合集。

## 安装插件
    
这些脚本按 [ScriptCat](https://docs.scriptcat.org/) 编写，请优先使用它。

[Tampermonkey](https://www.tampermonkey.net/) 和 [Violentmonkey](https://violentmonkey.github.io/) 可作为备选。[Greasemonkey](https://addons.mozilla.org/en-US/firefox/addon/greasemonkey/) 与 [Userscripts](https://apps.apple.com/us/app/userscripts/id1463298887) 对 `GM_*`、`@crontab` 支持不完整，定时签到等脚本可能无法运行。  
    
## 安装脚本
    
若使用当前浏览器安装，可复制脚本链接并粘贴到浏览器地址栏，按下回车键即可通过已安装的插件识别并完成脚本安装；若使用非当前浏览器安装，可复制链接后在指定浏览器的脚本管理器中找到“导入链接”功能，通过该功能导入并安装脚本。  
    
| 脚本名称 | 脚本功能 | 脚本链接 |
| :----: | :----: | :----: |  
| **视频解析器** | 在视频网站左上角添加“解析视频”按钮，可解析观看会员视频 | **[安装](https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/video-parser.user.js)** |    
| **自动播放下一集** | 观影网站视频播放结束后自动播放下一集 | **[安装](https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/gying-auto-next.user.js)** |   
| **跳转目标网站** | 自动跳转到 URL 中 target 参数指定的网站，绕过二次确认页面 | **[安装](https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/auto-jump.user.js)** |    
| **转换为超链接** | 自动识别页面中的 URL 并将其转换为可点击的超链接 | **[安装](https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/url-auto-link.user.js)** |
| **NoCode.cn 签到** | 每日默认打开 1 次网站完成签到，能够领取 10 次对话次数 | **[安装](https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/nocode-daily-open.user.js)** |
| **VS Code 插件下载** | 在 VS Marketplace 插件页添加下载按钮 | **[安装](https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/download-vsix.user.js)** |
| **京东搜索自营** | 搜索完成后自动勾选「自营/旗舰 → 京东自营」并确定，只看自营商品 | **[安装](https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/jd-search-self.user.js)** |
| **MS 离线包下载** | 在商店网页搜索应用并获取离线安装包，支持按架构挑选依赖并生成安装脚本 | **[安装](https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/msstore-offline.user.js)** |
| **扫码转存链接** | 识别「手机扫码转存」里的二维码，并在按钮下方标出可点击的网址 | **[安装](https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/scan-save-link.user.js)** |
    
> **提示**：安装后可在脚本控制台中的"已安装脚本"列表中找到并管理此脚本。
    
## 补充说明
    
部分脚本因调用第三方接口，可能会展示广告内容，请注意此类广告均不可信，务必提高警惕以避免遭受诈骗！
    
这些脚本仅供学习交流使用，严禁用于任何商业用途。不保证脚本稳定可用，会尽量抽时间进行维护，请耐心等待！

## 其他脚本库

    
**OpenUserJS** - [https://openuserjs.org/](https://openuserjs.org/)  
**ScriptCat** - [https://scriptcat.org/zh-CN/search](https://scriptcat.org/zh-CN/search)  
**Greasy Fork** - [https://greasyfork.org/zh-CN/scripts](https://greasyfork.org/zh-CN/scripts)
