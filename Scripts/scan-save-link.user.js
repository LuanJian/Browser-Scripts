// ==UserScript==
// @name         扫码转存链接
// @namespace    https://raw.githubusercontent.com/LuanJian/browser-scripts/refs/heads/main/Scripts/scan-save-link.user.js
// @version      1.1
// @description  识别「手机扫码转存」里的二维码，并在按钮下方标出可点击的网址
// @author       LuanJian
// @match        https://sidhub.cc/*
// @match        https://seedog.cc/*
// @match        https://seeduck.cc/*
// @match        https://hubdog.cc/*
// @match        https://哈巴狗.com/*
// @match        https://xn--qvr66slqr.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const MARK = 'data-qr-save-marked';

    function safeUrl(text) {
        try {
            const url = new URL(text);
            if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
            return url.href;
        } catch (e) {
            return '';
        }
    }

    function ensureStyle() {
        if (document.getElementById('qr-save-link-style')) return;
        const style = document.createElement('style');
        style.id = 'qr-save-link-style';
        style.textContent = [
            '.qr-save-link { display: block; clear: both; margin: 10px 0 0; padding: 0;',
            'max-width: 36em; background: transparent; border-radius: 0; color: #333;',
            'font-size: 13px; font-weight: 400; line-height: 1.5; text-align: left;',
            'word-break: break-all; }',
            '.qr-save-link a { color: #1677ff; font-weight: 400; text-decoration: underline; }'
        ].join('');
        document.documentElement.appendChild(style);
    }

    function alreadyMarked(button) {
        if (button.getAttribute(MARK) === '1') return true;
        const next = button.nextElementSibling;
        return !!(next && next.classList.contains('qr-save-link'));
    }

    function mark(button, href) {
        if (alreadyMarked(button)) return;
        ensureStyle();
        const box = document.createElement('div');
        box.className = 'qr-save-link';
        const label = document.createElement('span');
        label.textContent = '转存链接：';
        const link = document.createElement('a');
        link.href = href;
        link.textContent = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        box.appendChild(label);
        box.appendChild(link);
        button.insertAdjacentElement('afterend', box);
        button.setAttribute(MARK, '1');
    }

    function findBlocks() {
        const blocks = new Set();
        document.querySelectorAll('.mobile-pan').forEach((el) => blocks.add(el));
        const qr = document.getElementById('qrcode');
        if (qr) blocks.add(qr.closest('.mobile-pan') || qr.parentElement || qr);
        document.querySelectorAll('span, p, div').forEach((el) => {
            if (el.children.length > 1) return;
            if (!(el.textContent || '').includes('手机扫码转存')) return;
            const box = el.closest('.mobile-pan') || el.parentElement;
            if (box) blocks.add(box);
        });
        return [...blocks];
    }

    function waitImage(img) {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
        });
    }

    async function decodeNode(node) {
        if (typeof BarcodeDetector === 'undefined') return '';
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        const codes = await detector.detect(node);
        return codes[0] ? codes[0].rawValue : '';
    }

    async function scan() {
        const blocks = findBlocks();
        for (const block of blocks) {
            if (alreadyMarked(block)) continue;
            const img = block.querySelector('img');
            const canvas = block.querySelector('canvas');
            try {
                let href = '';
                if (img) {
                    await waitImage(img);
                    if (img.naturalWidth) href = safeUrl(await decodeNode(img));
                }
                if (!href && canvas && canvas.width) href = safeUrl(await decodeNode(canvas));
                if (href) mark(block, href);
            } catch (e) {
                // 二维码还没画完，等下一次页面变化再试
            }
        }
    }

    let scheduled = 0;
    function schedule() {
        clearTimeout(scheduled);
        scheduled = setTimeout(scan, 200);
    }

    function start() {
        schedule();
        const root = document.body || document.documentElement;
        new MutationObserver(schedule).observe(root, { childList: true, subtree: true });
    }

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
})();
