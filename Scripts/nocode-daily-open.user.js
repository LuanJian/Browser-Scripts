// ==UserScript==
// @name         NoCode.cn 签到
// @namespace    https://raw.githubusercontent.com/LuanJian/Browser-Scripts/refs/heads/main/Scripts/nocode-daily-open.user.js
// @version      1.0
// @description  每天自动打开 NoCode 网站一次，领取每日 10 次对话次数
// @author       LuanJian
// @crontab      1-59 * once * *
// @grant        GM_openInTab
// ==/UserScript==

(function () {
    'use strict';
    // 定时打开 NoCode 网站
    GM_openInTab('https://nocode.cn/');
})();
