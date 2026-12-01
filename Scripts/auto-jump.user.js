// ==UserScript==
// @name         自动跳转目标网站
// @namespace    https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/auto-jump.user.js
// @version      1.1
// @description  自动跳转到 URL 中 target 参数指定的网站，绕过二次确认页面
// @author       LuanJian
// @match        *://*/*?*target=*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    document.open();
    document.write('');
    document.close();

    const urlParams = new URLSearchParams(window.location.search);
    const targetUrl = urlParams.get('target');

    if (targetUrl) {
        try {
            const next = new URL(targetUrl);
            if (next.protocol !== 'http:' && next.protocol !== 'https:') {
                throw new Error('只允许 http 或 https');
            }
            window.stop();
            window.location.replace(next.href);
        } catch (e) {
            console.error('无效的目标URL:', e);
        }
    }
})();