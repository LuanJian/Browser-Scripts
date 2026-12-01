// ==UserScript==
// @name         京东搜索自营商品
// @namespace    https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/jd-search-self.user.js
// @version      1.0
// @description  搜索结果出现后，自动打开「自营/旗舰」，勾选「京东自营」并点击确定
// @author       LuanJian
// @match        *://search.jd.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const TRIGGER = '自营/旗舰';
    const OPTION = '京东自营';
    let keyword = '';
    let attempts = 0;
    let busy = false;

    function ownText(el) {
        let text = '';
        for (const node of el.childNodes) {
            if (node.nodeType === Node.TEXT_NODE) text += node.textContent;
        }
        return text.replace(/\s+/g, ' ').trim();
    }

    function panelOf(el) {
        let node = el;
        for (let i = 0; i < 8 && node; i++) {
            const text = node.innerText || '';
            if (text.includes(OPTION) && text.includes('旗舰店') && text.includes('京喜自营') && text.includes('确定')) {
                return node;
            }
            node = node.parentElement;
        }
        return null;
    }

    function findSpan(text, inPanel) {
        return [...document.querySelectorAll('span')].find((el) => {
            if (ownText(el) !== text) return false;
            return inPanel ? !!panelOf(el) : !panelOf(el);
        }) || null;
    }

    function isApplied() {
        return !!findSpan(OPTION, false);
    }

    function findConfirm(panel) {
        return [...panel.querySelectorAll('div, button, span')].find((el) => ownText(el).startsWith('确定')) || null;
    }

    function activate(el) {
        const opts = { bubbles: true, cancelable: true, view: window };
        el.dispatchEvent(new PointerEvent('pointerdown', opts));
        el.dispatchEvent(new MouseEvent('mousedown', opts));
        el.dispatchEvent(new PointerEvent('pointerup', opts));
        el.dispatchEvent(new MouseEvent('mouseup', opts));
        el.dispatchEvent(new MouseEvent('click', opts));
    }

    function waitFor(read, timeout) {
        return new Promise((resolve) => {
            const start = Date.now();
            const timer = setInterval(() => {
                const value = read();
                if (value || Date.now() - start > timeout) {
                    clearInterval(timer);
                    resolve(value || null);
                }
            }, 120);
        });
    }

    async function applyFilter() {
        const current = new URLSearchParams(location.search).get('keyword') || '';
        if (!current || busy || attempts >= 6 || isApplied()) return;

        if (current !== keyword) {
            keyword = current;
            attempts = 0;
        }

        const trigger = findSpan(TRIGGER, false);
        const openPanel = [...document.querySelectorAll('span')].map(panelOf).find(Boolean) || null;
        if (!trigger && !openPanel) return;

        busy = true;
        try {
            if (!openPanel && trigger) activate(trigger);
            const option = await waitFor(() => findSpan(OPTION, true), 2000);
            if (!option) return;

            const item = option.closest('div') || option.parentElement;
            const checked = item && [...item.querySelectorAll('img')].some((img) => /check/i.test(img.className));
            if (!checked) activate(item || option);

            const confirm = await waitFor(() => {
                const current = findSpan(OPTION, true);
                const panel = current ? panelOf(current) : null;
                return panel ? findConfirm(panel) : null;
            }, 1500);
            if (!confirm) return;
            attempts += 1;
            activate(confirm);
        } finally {
            setTimeout(() => {
                busy = false;
            }, 800);
        }
    }

    let scheduled = 0;
    const observer = new MutationObserver(() => {
        clearTimeout(scheduled);
        scheduled = setTimeout(applyFilter, 300);
    });

    function start() {
        applyFilter();
        if (document.body) observer.observe(document.body, { childList: true, subtree: true });
    }

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
})();
