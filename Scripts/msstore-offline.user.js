// ==UserScript==
// @name         Microsoft Store 应用下载离线包
// @namespace    https://raw.githubusercontent.com/LuanJian/My-UserScripts/refs/heads/main/Scripts/msstore-offline.user.js
// @version      2.0.0
// @description  在 Microsoft 商店网页版搜索应用，点卡片上的 ⤓ 按钮（或在应用详情页点「获取下载链接」），自动跳到 store.rg-adguard.net（单包直链）或 store.uupdump.cn（离线安装包 / 多通道）取包。支持按本机架构挑出「应用包 + 依赖包」并生成「下载 + 校验 + 依序安装」的 PowerShell 脚本，还能在 uupdump 上对比 Fast / Slow / RP / Retail 四个通道的可用性，解决「只拿到一个链接 / 只有一个通道」导致装不上包的问题。
// @author       -
// @match        https://apps.microsoft.com/*
// @match        https://store.rg-adguard.net/*
// @match        https://store.uupdump.cn/*
// @grant        unsafeWindow
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  var RG_ORIGIN = 'https://store.rg-adguard.net';
  var UUP_ORIGIN = 'https://store.uupdump.cn';

  var PARAM = {
    pid: 'msrg_pid',
    type: 'msrg_type',
    ring: 'msrg_ring',
    lang: 'msrg_lang',
    auto: 'msrg_auto',
    url: 'msrg_url'
  };

  var RINGS = [
    { v: 'WIF', label: 'Fast（快速通道）', short: 'Fast' },
    { v: 'WIS', label: 'Slow（慢速通道）', short: 'Slow' },
    { v: 'RP', label: 'Release Preview（发布预览）', short: 'RP' },
    { v: 'Retail', label: 'Retail（正式零售）', short: 'Retail' }
  ];

  var TYPES = [
    { v: 'url', label: 'URL（完整商店链接）' },
    { v: 'ProductId', label: 'ProductId（产品 ID）' }
  ];

  var SOURCES = [
    { v: 'rg', label: 'rg-adguard（单包直链）' },
    { v: 'uup', label: 'uupdump（离线包 / 多通道）' }
  ];

  var ARCHES = [
    { v: 'auto', label: '自动（按本机架构）' },
    { v: 'x64', label: 'x64（64 位 Intel/AMD）' },
    { v: 'x86', label: 'x86（32 位）' },
    { v: 'arm64', label: 'arm64（ARM64）' },
    { v: 'arm', label: 'arm（ARM32）' },
    { v: 'all', label: '全部架构' }
  ];

  // 可安装的包扩展名（BlockMap / appxu 等元数据不算）
  var PKG_EXT = /\.(appx|msix|appxbundle|msixbundle|exe|msi)$/i;
  // 运行时框架依赖（必须先装，否则应用装不上）
  var DEP_PREFIX = [
    'microsoft.vclibs', 'microsoft.windowsappruntime', 'microsoft.ui.xaml',
    'microsoft.net.native', 'microsoft.vpappruntime', 'microsoft.netcore'
  ];

  function $(sel, root) { return (root || document).querySelector(sel); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function ringLabel(v) {
    var h = RINGS.filter(function (r) { return r.v === v; })[0];
    return h ? h.label : v;
  }

  function ringShort(v) {
    var h = RINGS.filter(function (r) { return r.v === v; })[0];
    return h ? h.short : v;
  }

  /* ------------------------------------------------------------------ */
  /* 通用：URL / ProductId                                              */
  /* ------------------------------------------------------------------ */

  function pageLocale() {
    var q = new URLSearchParams(location.search);
    return {
      hl: q.get('hl') || 'zh-CN',
      gl: (q.get('gl') || 'CN').toUpperCase()
    };
  }

  // 从各种形态的商店链接中提取 ProductId（大小写不敏感的字母数字串）
  function pidFromHref(href) {
    if (!href) return '';
    var m = String(href).match(/\/detail\/([A-Za-z0-9]{6,20})/);
    if (m) return m[1].toUpperCase();
    m = String(href).match(/productid\/([A-Za-z0-9]{6,20})/i);
    if (m) return m[1].toUpperCase();
    m = String(href).match(/[?&](?:productid|ProductId)=([A-Za-z0-9]{6,20})/);
    if (m) return m[1].toUpperCase();
    return '';
  }

  function pidFromLocation() {
    return pidFromHref(location.pathname + location.search);
  }

  function storeUrl(pid, loc) {
    loc = loc || pageLocale();
    return 'https://apps.microsoft.com/detail/' + pid + '?hl=' + loc.hl + '&gl=' + loc.gl;
  }

  function rgUrl(pid, type, ring, lang, auto, exactUrl) {
    var q = new URLSearchParams();
    q.set(PARAM.pid, pid);
    q.set(PARAM.type, type || 'url');
    q.set(PARAM.ring, ring || 'WIF');
    q.set(PARAM.lang, lang || 'zh-CN');
    q.set(PARAM.auto, auto === false ? '0' : '1');
    if (exactUrl) q.set(PARAM.url, exactUrl);
    return RG_ORIGIN + '/?' + q.toString();
  }

  function uupUrl(pid, exactUrl, ring) {
    var loc = pageLocale();
    var q = new URLSearchParams();
    q.set('type', 'URL');
    q.set('value', exactUrl || storeUrl(pid, loc));
    q.set('ring', ring || 'WIF');
    // 不加 submit=1：查询交给脚本自己的驱动面板，避免与站点并发查询触发频率限制
    if (pid) q.set(PARAM.pid, pid);
    if (exactUrl) q.set(PARAM.url, exactUrl);
    return UUP_ORIGIN + '/?' + q.toString();
  }

  /* ------------------------------------------------------------------ */
  /* 包模型：架构 / 依赖 / 版本                                          */
  /* ------------------------------------------------------------------ */

  function archOf(name) {
    var m = String(name).match(/_(x64|x86|arm64|arm|neutral)(?:_|\.|$)/i);
    return m ? m[1].toLowerCase() : 'neutral';
  }

  function isFramework(name) {
    var n = String(name).toLowerCase();
    for (var i = 0; i < DEP_PREFIX.length; i++) {
      if (n.indexOf(DEP_PREFIX[i]) === 0) return true;
    }
    return false;
  }

  // 脚本内使用的 ASCII 标记（避免 PowerShell 5.1 在中文系统上按 GBK 读文件时出问题）
  function psKind(file) {
    var k = kindOf(file);
    return k === '依赖' ? 'dependency' : (k === '应用' ? 'app' : 'installer');
  }

  // 应用包 / 依赖包 / 安装器
  function kindOf(name) {
    if (/\.(exe|msi)$/i.test(name)) return '安装器';
    return isFramework(name) ? '依赖' : '应用';
  }

  // uupdump 的 API 字段（file_name/url/...）→ 统一的包结构
  function normFiles(raw) {
    var out = [];
    for (var i = 0; i < (raw || []).length; i++) {
      var f = raw[i];
      out.push({
        file: f.file_name || f.raw_file_name || f.file || '',
        url: f.url || '',
        expire: f.expire || '',
        sha1: f.sha1 || f.sha256 || '',
        size: f.size_text || f.size || '',
        architecture: f.architecture || ''
      });
    }
    return out;
  }

  function versionOf(name) {
    var m = String(name).match(/_(\d+(?:\.\d+){1,4})_(?:x64|x86|arm64|arm|neutral)/i);
    return m ? m[1].split('.').map(Number) : [];
  }

  function cmpVer(a, b) {
    var n = Math.max(a.length, b.length);
    for (var i = 0; i < n; i++) {
      var x = a[i] || 0, y = b[i] || 0;
      if (x !== y) return x - y;
    }
    return 0;
  }

  // 去重键：包名（去掉版本）+ 架构
  function pkgKey(name) {
    var m = String(name).match(/^(.*?)_(\d+(?:\.\d+){1,4})_(x64|x86|arm64|arm|neutral)/i);
    if (m) return m[1].toLowerCase() + '|' + m[3].toLowerCase();
    return String(name).toLowerCase();
  }

  function hostArch() {
    var ua = navigator.userAgent || '';
    if (/arm64|aarch64/i.test(ua)) return 'arm64';
    if (/wow64|win64|x64/i.test(ua)) return 'x64';
    if (/\barm\b/i.test(ua)) return 'arm';
    if (/win32|x86/i.test(ua)) return 'x86';
    return 'x64';
  }

  // 挑出「真正能装上」的集合：应用包 + 本架构的依赖包，同一包只留最新版本
  function pickInstallSet(files, arch) {
    var keep = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (!PKG_EXT.test(f.file)) continue;
      var a = archOf(f.file);
      if (arch !== 'all' && a !== 'neutral' && a !== arch) continue;
      keep.push(f);
    }
    var best = {};
    keep.forEach(function (f) {
      var k = pkgKey(f.file);
      if (!best[k] || cmpVer(versionOf(f.file), versionOf(best[k].file)) > 0) best[k] = f;
    });
    var out = Object.keys(best).map(function (k) { return best[k]; });
    // 依赖在前、应用在后，保证安装顺序正确
    out.sort(function (x, y) {
      var kx = kindOf(x.file), ky = kindOf(y.file);
      var ox = kx === '应用' ? 2 : (kx === '依赖' ? 0 : 1);
      var oy = ky === '应用' ? 2 : (ky === '依赖' ? 0 : 1);
      if (ox !== oy) return ox - oy;
      return x.file.localeCompare(y.file);
    });
    return out;
  }

  // 收集用户勾选的包：尊重勾选状态，并按「依赖在前、应用在后」排序
  function collectPicked(files, arch, pickedMap) {
    var rec = pickInstallSet(files, arch);
    var recSet = {};
    rec.forEach(function (f) { recSet[f.file] = true; });
    var out = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (!PKG_EXT.test(f.file)) continue;
      var c = pickedMap[f.file] !== undefined ? pickedMap[f.file] : !!recSet[f.file];
      if (c) out.push(f);
    }
    var order = {};
    rec.forEach(function (f, i) { order[f.file] = i; });
    out.sort(function (a, b) {
      var ia = order[a.file] === undefined ? 1e9 : order[a.file];
      var ib = order[b.file] === undefined ? 1e9 : order[b.file];
      if (ia !== ib) return ia - ib;
      return a.file.localeCompare(b.file);
    });
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* 下载驱动：生成「下载 + 校验 + 依序安装」的 PowerShell 脚本          */
  /* ------------------------------------------------------------------ */

  function buildPsScript(meta, pkgs) {
    var L = [];
    L.push('#requires -Version 5.1');
    L.push('# ============================================================');
    L.push('# 由「Microsoft Store 应用下载离线包」生成');
    L.push('# 应用   : ' + meta.title);
    L.push('# ProductID : ' + meta.pid);
    L.push('# 通道   : ' + meta.ringLabel + ' (' + meta.ring + ')');
    L.push('# 架构   : ' + meta.archLabel);
    L.push('# 生成时间 : ' + meta.time);
    L.push('#');
    L.push('# 依赖包先安装、应用包后安装；每个包下载后校验 SHA-1。');
    L.push('# CDN 直链是微软签名链接，有时效，过期后请重新生成脚本。');
    L.push('# ============================================================');
    L.push('');
    L.push('$ErrorActionPreference = "Stop"');
    L.push('$pkgRoot = Join-Path $env:USERPROFILE "Downloads\\MSStore\\' + meta.pid + '"');
    L.push('New-Item -ItemType Directory -Force -Path $pkgRoot | Out-Null');
    L.push('');
    L.push('$packages = @(');
    pkgs.forEach(function (p) {
      L.push('  [pscustomobject]@{');
      L.push('    Kind = "' + p.kind + '";');
      L.push('    File = "' + p.file.replace(/"/g, '') + '";');
      L.push('    Url  = "' + p.url.replace(/"/g, '') + '";');
      L.push('    Sha1 = "' + (p.sha1 || '') + '";');
      L.push('    Size = "' + (p.size || '') + '"');
      L.push('  }');
    });
    L.push(')');
    L.push('');
    L.push('Write-Host "==> 1/3 下载包…" -ForegroundColor Cyan');
    L.push('foreach ($p in $packages) {');
    L.push('  $out = Join-Path $pkgRoot $p.File');
    L.push('  if (-not (Test-Path $out)) {');
    L.push('    Write-Host ("  下载 " + $p.File)');
    L.push('    Invoke-WebRequest -Uri $p.Url -OutFile $out -UseBasicParsing');
    L.push('  }');
    L.push('  if ($p.Sha1) {');
    L.push('    $h = (Get-FileHash -Algorithm SHA1 -Path $out).Hash.ToLower()');
    L.push('    if ($h -ne $p.Sha1.ToLower()) { throw ("SHA-1 校验失败: " + $p.File) }');
    L.push('  }');
    L.push('}');
    L.push('');
    L.push('Write-Host "==> 2/3 install dependencies..." -ForegroundColor Cyan');
    L.push('foreach ($p in $packages | Where-Object { $_.Kind -eq "dependency" }) {');
    L.push('  Add-AppxPackage -Path (Join-Path $pkgRoot $p.File)');
    L.push('}');
    L.push('');
    L.push('Write-Host "==> 3/3 install app..." -ForegroundColor Cyan');
    L.push('foreach ($p in $packages | Where-Object { $_.Kind -eq "app" }) {');
    L.push('  Add-AppxPackage -Path (Join-Path $pkgRoot $p.File)');
    L.push('}');
    L.push('foreach ($p in $packages | Where-Object { $_.Kind -eq "installer" }) {');
    L.push('  Write-Host ("  run it manually: " + (Join-Path $pkgRoot $p.File)) -ForegroundColor Yellow');
    L.push('}');
    L.push('');
    L.push('Write-Host "done" -ForegroundColor Green');
    L.push('# uninstall: Remove-AppxPackage -Package <PackageFamilyName>');
    return L.join('\r\n');
  }

  function saveBlob(filename, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  function saveText(filename, text) {
    // 加 UTF-8 BOM：中文系统上的 PowerShell 5.1 没有 BOM 会按 GBK 读脚本，导致语法错误
    saveBlob(filename, new Blob(['﻿' + text], { type: 'application/x-powershell' }));
  }

  function nowText() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ------------------------------------------------------------------ */
  /* 公共样式                                                            */
  /* ------------------------------------------------------------------ */

  function ensureStyle(id, css) {
    var old = document.getElementById(id);
    if (old) old.remove();
    var st = document.createElement('style');
    st.id = id;
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  }

  var DRIVER_CSS = [
    '.msrg-d-wrap{max-width:1000px;margin:16px auto;background:#fff;border:1px solid #d6d6db;',
    'border-radius:10px;overflow:hidden;font:13px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;color:#1b1b1f}',
    '.msrg-d-head{background:#0f6cbd;color:#fff;padding:9px 12px;font-weight:600;display:flex;',
    'justify-content:space-between;align-items:center;gap:10px}',
    '.msrg-d-head .msrg-d-sub{font-weight:400;font-size:12px;opacity:.9}',
    '.msrg-d-bar{padding:10px 12px;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;',
    'border-bottom:1px solid #ececf1;background:#fafafc}',
    '.msrg-d-bar label{display:block;font-size:11px;color:#61616b;margin-bottom:2px}',
    '.msrg-d-bar select,.msrg-d-bar input[type=text]{height:28px;font:12px "Segoe UI","Microsoft YaHei",sans-serif;',
    'border:1px solid #c8c8cc;border-radius:4px;background:#fff;padding:0 4px;min-width:170px}',
    '.msrg-d-bar input[type=text]{min-width:280px}',
    '.msrg-d-btn{height:28px;padding:0 12px;font:600 12px "Segoe UI","Microsoft YaHei",sans-serif;',
    'border:1px solid #c8c8cc;border-radius:4px;background:#fff;color:#1b1b1f;cursor:pointer}',
    '.msrg-d-btn:hover{background:#f0f0f4}',
    '.msrg-d-btn.primary{background:#0f6cbd;border-color:#0f6cbd;color:#fff}',
    '.msrg-d-btn.primary:hover{background:#115ea3}',
    '.msrg-d-btn:disabled{opacity:.55;cursor:not-allowed}',
    '.msrg-d-status{padding:8px 12px;font-size:12px;background:#f2f8fe;border-bottom:1px solid #ececf1;',
    'white-space:nowrap;overflow-x:auto}',
    '.msrg-d-status.err{background:#fff2f4;color:#c4314b}',
    '.msrg-d-cmp{padding:10px 12px;border-bottom:1px solid #ececf1;overflow-x:auto}',
    '.msrg-d-cmp h4{margin:0 0 6px;font-size:12px;color:#61616b}',
    '.msrg-d-list{padding:8px 12px;max-height:520px;overflow:auto}',
    // 站点全局样式 table{min-width:1050px;table-layout:fixed} + th:nth-child(1){width:50%}
    // 会把表格撑到 1050px、首列占一半、单元格逐字换行，这里必须 !important 全面覆盖
    '.msrg-d-table,.msrg-d-cmp-table{width:100%!important;min-width:0!important;max-width:100%;',
    'table-layout:auto!important;border-collapse:collapse;font-size:12px}',
    '.msrg-d-table th,.msrg-d-cmp-table th{font-size:12px!important;text-align:left!important;',
    'width:auto!important;padding:6px 8px;background:#f3f3f6;font-weight:600}',
    '.msrg-d-table th{position:sticky;top:0;border-bottom:1px solid #e0e0e6}',
    '.msrg-d-table td,.msrg-d-cmp-table td{font-size:12px!important;padding:5px 8px;',
    'border-bottom:1px solid #f0f0f4;word-break:break-all}',
    '.msrg-d-cmp-table th,.msrg-d-cmp-table td{border:1px solid #e6e6ec}',
    '.msrg-d-tag{display:inline-block;padding:0 6px;border-radius:9px;font-size:11px;line-height:17px}',
    '.msrg-d-tag.app{background:#e5f0fb;color:#0b4a80}',
    '.msrg-d-tag.dep{background:#eef6e6;color:#3c6b12}',
    '.msrg-d-tag.exe{background:#f3ecfb;color:#5a2a8a}',
    '.msrg-d-actions{padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;',
    'border-top:1px solid #ececf1;background:#fafafc}',
    '.msrg-d-hint{font-size:12px;color:#61616b}',
    '.msrg-d-empty{padding:14px 4px;color:#61616b;font-size:12px}',
    '.msrg-d-pick{display:flex;gap:12px;align-items:center;font-size:12px;color:#61616b;margin-bottom:6px;',
    'white-space:nowrap;overflow-x:auto}',
    '.msrg-d-ok{color:#0f7b0f;font-weight:600}',
    '.msrg-d-warn{color:#a15c00;font-weight:600}',
    '.msrg-d-bad{color:#c4314b;font-weight:600}',
    '.msrg-d-cmp-table th{background:#f3f3f6}',
    '.msrg-d-mini{padding:1px 7px;font-size:11px;border:1px solid #c8c8cc;border-radius:3px;',
    'background:#fff;color:#1b1b1f;cursor:pointer;white-space:nowrap}',
    '.msrg-d-mini:hover{background:#f0f0f4}',
  ].join('');

  /* ------------------------------------------------------------------ */
  /* 包清单（rg-adguard 与 uupdump 共用）                                */
  /* ------------------------------------------------------------------ */

  function renderPkgTable(host, files, arch, sel) {
    host.innerHTML = '';
    var rec = pickInstallSet(files, arch);
    var recSet = {};
    rec.forEach(function (f) { recSet[f.file] = true; });
    var list = sel.showAll ? files.filter(function (f) { return PKG_EXT.test(f.file); }) : rec;
    if (!list.length) {
      host.innerHTML = '<div class="msrg-d-empty">没有可安装的包。可能该应用未上架，或当前通道没有对应版本 —— 试试「四通道对比」换个通道。</div>';
      return rec;
    }
    var t = document.createElement('table');
    t.className = 'msrg-d-table';
    t.innerHTML = '<thead><tr>' +
      '<th style="width:32px"><input type="checkbox" class="msrg-d-all"></th>' +
      '<th style="width:50px">类型</th><th>文件</th>' +
      '<th style="width:58px">架构</th><th style="width:72px">大小</th>' +
      '<th style="width:146px">过期时间</th></tr></thead>';
    var tb = document.createElement('tbody');
    list.forEach(function (f) {
      var name = f.file;
      var checked = sel.picked[name] !== undefined ? sel.picked[name] : !!recSet[name];
      var kind = kindOf(name);
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td><input type="checkbox" class="msrg-d-ck" data-file="' + esc(name) + '"' + (checked ? ' checked' : '') + '></td>' +
        '<td><span class="msrg-d-tag ' + (kind === '应用' ? 'app' : kind === '依赖' ? 'dep' : 'exe') + '">' + kind + '</span></td>' +
        '<td title="' + esc(name) + '">' + esc(name) + '</td>' +
        '<td>' + esc(f.architecture || archOf(name)) + '</td>' +
        '<td>' + esc(f.size_text || f.size || '') + '</td>' +
        '<td>' + esc(f.expire || '') + '</td>';
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    host.appendChild(t);

    var all = t.querySelector('.msrg-d-all');
    if (all) {
      all.checked = list.every(function (f) {
        var c = sel.picked[f.file] !== undefined ? sel.picked[f.file] : !!recSet[f.file];
        return c;
      });
      all.addEventListener('change', function () {
        list.forEach(function (f) { sel.picked[f.file] = all.checked; });
        renderPkgTable(host, files, arch, sel);
      });
    }
    var cks = t.querySelectorAll('.msrg-d-ck');
    for (var i = 0; i < cks.length; i++) {
      cks[i].addEventListener('change', function () {
        sel.picked[this.getAttribute('data-file')] = this.checked;
      });
    }
    return rec;
  }

  /* ------------------------------------------------------------------ */
  /* 页面 A：apps.microsoft.com                                          */
  /* ------------------------------------------------------------------ */

  function initStorePage() {
    var loc = pageLocale();
    var state = { pid: '', ring: 'WIF', type: 'url', source: 'rg' };

    /* ---------- 悬浮面板 ---------- */

    var panel = document.createElement('div');
    panel.id = 'msrg-panel';
    panel.innerHTML =
      '<div class="msrg-head" id="msrg-head">' +
      '  <span class="msrg-title">⤓ Microsoft Store 应用下载离线包</span>' +
      '  <span class="msrg-actions">' +
      '    <button type="button" class="msrg-mini" id="msrg-toggle" title="收起 / 展开">–</button>' +
      '  </span>' +
      '</div>' +
      '<div class="msrg-body" id="msrg-body">' +
      '  <label class="msrg-label">应用链接 / ProductId</label>' +
      '  <input type="text" id="msrg-input" class="msrg-input" placeholder="https://apps.microsoft.com/detail/XXXXXXXXXXXX" spellcheck="false">' +
      '  <div class="msrg-row">' +
      '    <label class="msrg-label" for="msrg-src">下载源</label>' +
      '    <select id="msrg-src" class="msrg-select"></select>' +
      '  </div>' +
      '  <div class="msrg-row">' +
      '    <label class="msrg-label" for="msrg-ring">通道</label>' +
      '    <select id="msrg-ring" class="msrg-select"></select>' +
      '  </div>' +
      '  <div class="msrg-row">' +
      '    <label class="msrg-label" for="msrg-type">类型</label>' +
      '    <select id="msrg-type" class="msrg-select"></select>' +
      '  </div>' +
      '  <button type="button" id="msrg-go" class="msrg-go">🔗 获取下载链接（Fast 通道）</button>' +
      '  <div class="msrg-hint" id="msrg-hint"></div>' +
      '</div>';

    var st = document.createElement('style');
    st.id = 'msrg-style';
    st.textContent = [
      '#msrg-panel{position:fixed;right:18px;bottom:18px;width:352px;z-index:2147483600;',
      'background:#fff;color:#1b1b1f;border:1px solid #d6d6db;border-radius:10px;',
      'box-shadow:0 8px 28px rgba(0,0,0,.22);font:13px/1.45 "Segoe UI","Microsoft YaHei",sans-serif;overflow:hidden}',
      '#msrg-panel *{box-sizing:border-box}',
      '.msrg-head{display:flex;align-items:center;justify-content:space-between;padding:8px 10px;',
      'background:#0f6cbd;color:#fff;cursor:move;user-select:none}',
      '.msrg-title{font-weight:600;font-size:13px}',
      '.msrg-mini{background:transparent;border:0;color:#fff;font-size:16px;line-height:1;cursor:pointer;padding:0 4px}',
      '.msrg-body{padding:10px}',
      '.msrg-panel.msrg-collapsed .msrg-body{display:none}',
      '.msrg-label{display:block;font-size:11px;color:#61616b;margin:0 0 3px}',
      '.msrg-row{margin-top:8px}',
      '.msrg-select{display:block;width:100%;height:28px;font:12px "Segoe UI","Microsoft YaHei",sans-serif;',
      'border:1px solid #c8c8cc;border-radius:4px;background:#fff;padding:0 4px;text-overflow:ellipsis}',
      '.msrg-input{width:100%;height:28px;font:12px Consolas,monospace;border:1px solid #c8c8cc;border-radius:4px;padding:0 6px}',
      '.msrg-go{width:100%;margin-top:9px;height:30px;border:0;border-radius:5px;background:#0f6cbd;color:#fff;',
      'font:600 13px "Segoe UI","Microsoft YaHei",sans-serif;cursor:pointer}',
      '.msrg-go:hover{background:#115ea3}',
      '.msrg-hint{margin-top:6px;font-size:11px;color:#61616b;min-height:14px;word-break:break-all}',
      '.msrg-hint.msrg-err{color:#c4314b}',
    ].join('');

    (document.head || document.documentElement).appendChild(st);
    document.body.appendChild(panel);

    var input = $('#msrg-input', panel);
    var ringSel = $('#msrg-ring', panel);
    var typeSel = $('#msrg-type', panel);
    var srcSel = $('#msrg-src', panel);
    var hint = $('#msrg-hint', panel);

    RINGS.forEach(function (r) {
      var o = document.createElement('option');
      o.value = r.v; o.textContent = r.label;
      ringSel.appendChild(o);
    });
    TYPES.forEach(function (t) {
      var o = document.createElement('option');
      o.value = t.v; o.textContent = t.label;
      typeSel.appendChild(o);
    });
    SOURCES.forEach(function (s) {
      var o = document.createElement('option');
      o.value = s.v; o.textContent = s.label;
      srcSel.appendChild(o);
    });
    ringSel.value = state.ring;
    typeSel.value = state.type;
    srcSel.value = state.source;

    var goBtn = $('#msrg-go', panel);
    function syncGoLabel() {
      goBtn.textContent = srcSel.value === 'uup'
        ? '🔎 打开取包面板（' + ringShort(ringSel.value) + ' 通道）'
        : '🔗 获取下载链接（' + ringShort(ringSel.value) + ' 通道）';
    }
    ringSel.addEventListener('change', syncGoLabel);
    srcSel.addEventListener('change', syncGoLabel);
    syncGoLabel();

    function setHint(text, isErr) {
      hint.textContent = text || '';
      hint.className = 'msrg-hint' + (isErr ? ' msrg-err' : '');
    }

    // pid: 大写 ProductId；exactUrl: 需要原样填入输入框的链接（缺失时用规范化的商店链接）
    function setPid(pid, exactUrl) {
      state.pid = pid;
      input.value = pid ? (exactUrl || storeUrl(pid, loc)) : '';
      setHint(pid ? '已识别 ProductId：' + pid + (exactUrl ? '（已自动填入当前页面链接）' : '') : '');
    }

    function openDriver(pid, exactUrl) {
      var url = srcSel.value === 'uup'
        ? uupUrl(pid, exactUrl, ringSel.value)
        : rgUrl(pid, typeSel.value, ringSel.value, loc.hl, true, exactUrl);
      window.open(url, '_blank', 'noopener');
      setHint((srcSel.value === 'uup' ? '已打开 store.uupdump.cn（' : '已打开 store.rg-adguard.net（') +
        ringLabel(ringSel.value) + '）：' + pid);
    }

    $('#msrg-go', panel).addEventListener('click', function () {
      var raw = input.value.trim();
      if (!raw) { setHint('请先填写应用链接或 ProductId', true); return; }
      var pid = pidFromHref(raw) || (/^[A-Za-z0-9]{6,20}$/.test(raw) ? raw.toUpperCase() : '');
      if (!pid) { setHint('无法从输入中识别 ProductId', true); return; }
      openDriver(pid, /^https?:\/\//i.test(raw) ? raw : '');
    });

    input.addEventListener('input', function () {
      var pid = pidFromHref(input.value);
      if (pid) { state.pid = pid; setHint('已识别 ProductId：' + pid); }
      else if (/^[A-Za-z0-9]{6,20}$/.test(input.value.trim())) {
        state.pid = input.value.trim().toUpperCase();
        setHint('已识别 ProductId：' + state.pid);
      }
    });

    $('#msrg-toggle', panel).addEventListener('click', function (e) {
      e.stopPropagation();
      panel.classList.toggle('msrg-collapsed');
      this.textContent = panel.classList.contains('msrg-collapsed') ? '▢' : '–';
    });

    /* ---------- 拖动 ---------- */

    (function () {
      var head = $('#msrg-head', panel);
      var sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;
      head.addEventListener('mousedown', function (e) {
        if (e.target.id === 'msrg-toggle') return;
        var r = panel.getBoundingClientRect();
        dragging = true; sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
        panel.style.right = 'auto'; panel.style.bottom = 'auto';
        panel.style.left = r.left + 'px'; panel.style.top = r.top + 'px';
        e.preventDefault();
      });
      document.addEventListener('mousemove', function (e) {
        if (!dragging) return;
        panel.style.left = Math.max(0, ox + e.clientX - sx) + 'px';
        panel.style.top = Math.max(0, oy + e.clientY - sy) + 'px';
      });
      document.addEventListener('mouseup', function () { dragging = false; });
    })();

    /* ---------- 详情页：自动把地址栏的链接原样填入输入框 ---------- */

    function pageUrl() {
      return location.href.split('#')[0];
    }

    function syncFromLocation() {
      var pid = pidFromLocation();
      if (!pid) return false;
      // 详情页直接用地址栏里的原始链接（保留原始大小写与查询参数）
      var exact = /\/detail\/[A-Za-z0-9]{6,20}/.test(location.pathname) ? pageUrl() : '';
      setPid(pid, exact);
      return true;
    }

    if (!syncFromLocation()) {
      setHint('在搜索结果卡片上点 ⤓ 按钮，或在此手动粘贴商店链接');
    }

    // SPA 内部跳转（不刷新页面）时同步 URL
    (function () {
      var last = location.href;
      function check() {
        if (location.href === last) return;
        last = location.href;
        syncFromLocation();
      }
      window.addEventListener('popstate', check);
      try {
        var h = (typeof unsafeWindow !== 'undefined' && unsafeWindow.history) || history;
        ['pushState', 'replaceState'].forEach(function (m) {
          var orig = h[m];
          if (typeof orig === 'function') {
            h[m] = function () { var r = orig.apply(this, arguments); check(); return r; };
          }
        });
      } catch (e) { /* ignore */ }
      setInterval(check, 1000);
    })();

    /* ---------- 搜索结果卡片上的 ⤓ 按钮 ---------- */

    var CHIP_MARK = 'msrgChip';

    function findCardAnchors() {
      var out = [];
      var stack = [document];
      while (stack.length) {
        var root = stack.pop();
        var list;
        try { list = root.querySelectorAll('a[href*="/detail/"]'); } catch (e) { continue; }
        for (var i = 0; i < list.length; i++) out.push(list[i]);
        var hosts;
        try { hosts = root.querySelectorAll('*'); } catch (e) { continue; }
        for (var j = 0; j < hosts.length; j++) if (hosts[j].shadowRoot) stack.push(hosts[j].shadowRoot);
      }
      return out;
    }

    function placeChip(chip, anchor) {
      var card = anchor.getBoundingClientRect();
      if (!card.width) return;
      var left = null;
      var titleEl = anchor.querySelector('p.title, [class*="title"]');
      if (titleEl) {
        try {
          var range = document.createRange();
          range.selectNodeContents(titleEl);
          var tr = range.getBoundingClientRect();
          if (tr.width > 0) left = tr.right - card.left + 6;
        } catch (e) { /* ignore */ }
      }
      var maxLeft = Math.max(6, card.width - 112);
      chip.style.left = Math.min(left === null ? 8 : left, maxLeft) + 'px';
      chip.style.top = '19px';
    }

    function injectChip(anchor) {
      if (anchor.getAttribute(CHIP_MARK)) return;
      var pid = pidFromHref(anchor.getAttribute('href'));
      if (!pid) return;
      anchor.setAttribute(CHIP_MARK, '1');

      if (getComputedStyle(anchor).position === 'static') anchor.style.position = 'relative';

      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'msrg-chip';
      chip.title = '获取该应用的商店安装包（rg-adguard / uupdump）';
      chip.setAttribute('aria-label', chip.title);
      chip.textContent = '⤓';
      var st2 = {
        position: 'absolute', width: '26px', height: '26px', padding: '0',
        borderRadius: '50%', border: '1px solid #0f6cbd', background: '#fff',
        color: '#0f6cbd', fontSize: '15px', lineHeight: '24px', textAlign: 'center',
        cursor: 'pointer', zIndex: '2147483000', opacity: '0.5',
        transition: 'opacity .15s ease', boxShadow: '0 1px 5px rgba(0,0,0,.28)',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center'
      };
      for (var k in st2) chip.style[k] = st2[k];
      chip.addEventListener('mouseenter', function () { this.style.opacity = '1'; });
      chip.addEventListener('mouseleave', function () { this.style.opacity = '0.5'; });
      chip.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        var href = anchor.getAttribute('href');
        var abs = '';
        try { abs = new URL(href, location.origin).href; } catch (err) { abs = ''; }
        setPid(pid, abs);
        openDriver(pid, abs);
      }, true);

      anchor.appendChild(chip);
      placeChip(chip, anchor);
    }

    var pending = null;
    function scan() {
      pending = null;
      var anchors = findCardAnchors();
      for (var i = 0; i < anchors.length; i++) injectChip(anchors[i]);
    }
    function scheduleScan() {
      if (pending) return;
      pending = setTimeout(scan, 250);
    }

    var obs = new MutationObserver(scheduleScan);
    obs.observe(document.documentElement, { childList: true, subtree: true });

    scan();
    setTimeout(scan, 1200);
    setTimeout(scan, 3000);
  }

  /* ------------------------------------------------------------------ */
  /* 页面 B：store.rg-adguard.net                                        */
  /* ------------------------------------------------------------------ */

  function initRgPage() {
    var q = new URLSearchParams(location.search);
    var pid = (q.get(PARAM.pid) || '').trim().toUpperCase();
    if (!pid) return;

    var type = q.get(PARAM.type) || 'url';
    var ring = q.get(PARAM.ring) || 'WIF';
    var lang = q.get(PARAM.lang) || 'zh-CN';
    var auto = q.get(PARAM.auto) !== '0';

    var loc = { hl: lang, gl: 'CN' };
    var exactUrl = (q.get(PARAM.url) || '').trim();
    var value = (type === 'ProductId') ? pid : (exactUrl || storeUrl(pid, loc));

    function fillForm() {
      var t = $('#type'), u = $('#url'), r = $('#ring'), l = $('#lang');
      if (!u) return false;
      if (t) t.value = type;
      if (r) r.value = ring;
      if (l) l.value = lang;
      u.value = value;
      u.dispatchEvent(new Event('input', { bubbles: true }));
      u.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    function submit() {
      var btn = document.querySelector('input[type="button"][onclick*="sumbit"]') ||
        document.querySelector('input[type="button"]');
      if (btn) { btn.click(); return true; }
      try { unsafeWindow.sumbit(); return true; } catch (e) { return false; }
    }

    // 整行宽 + 强制单行：内容用 flex 排成一行，容器不够宽时横向滚动而不是折行
    function banner(parts) {
      var b = document.createElement('div');
      b.id = 'msrg-banner';
      b.style.cssText = 'width:100%;box-sizing:border-box;margin:10px 0 0;padding:8px 12px;' +
        'font:13px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;' +
        'background:#e8f4ff;border:1px solid #0f6cbd;border-radius:6px;color:#0b4a80;' +
        'display:flex;overflow-x:auto;white-space:nowrap;-webkit-overflow-scrolling:touch';
      var inner = document.createElement('div');
      inner.style.cssText = 'display:flex;align-items:center;gap:10px;margin:auto';
      (parts || []).forEach(function (t, i) {
        if (i) {
          var sep = document.createElement('span');
          sep.style.cssText = 'opacity:.45;flex:none';
          sep.textContent = '|';
          inner.appendChild(sep);
        }
        var sp = document.createElement('span');
        sp.style.cssText = 'flex:none';
        sp.textContent = t;
        inner.appendChild(sp);
      });
      b.appendChild(inner);
      var c = document.querySelector('.center');
      if (c) c.appendChild(b); else document.body.appendChild(b);
      return b;
    }

    function addCopyButton() {
      var box = $('#selectBoxInfo');
      if (!box || box.querySelector('.msrg-copy')) return;
      var links = box.querySelectorAll('a[href]');
      if (!links.length) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'msrg-copy';
      btn.textContent = '📋 复制全部链接（' + links.length + '）';
      btn.style.cssText = 'display:block;margin:10px auto 0;padding:7px 16px;font:600 13px "Segoe UI","Microsoft YaHei",sans-serif;' +
        'border:0;border-radius:5px;background:#0f6cbd;color:#fff;cursor:pointer';
      btn.addEventListener('click', function () {
        var text = [];
        for (var i = 0; i < links.length; i++) text.push(links[i].href + '\t' + links[i].textContent.trim());
        var done = function (ok) { btn.textContent = ok ? '✔ 已复制 ' + links.length + ' 条' : '复制失败，请手动选择'; };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text.join('\n')).then(function () { done(true); }, function () { done(false); });
        } else {
          var ta = document.createElement('textarea');
          ta.value = text.join('\n');
          ta.style.cssText = 'position:fixed;left:-9999px';
          document.body.appendChild(ta); ta.select();
          try { done(document.execCommand('copy')); } catch (e) { done(false); }
          document.body.removeChild(ta);
        }
      });
      box.appendChild(btn);
    }

    /* ---------- 下载驱动：把结果整理成可安装集合 ---------- */

    function collectFiles() {
      var out = [];
      var table = document.querySelector('#selectBoxInfo table.tftable') ||
        document.querySelector('table.tftable');
      if (!table) return out;
      var rows = table.querySelectorAll('tbody tr');
      for (var i = 0; i < rows.length; i++) {
        var a = rows[i].querySelector('a[href]');
        if (!a) continue;
        var name = (a.textContent || '').trim();
        if (!PKG_EXT.test(name)) continue;   // 跳过 BlockMap 等元数据
        var tds = rows[i].querySelectorAll('td');
        out.push({
          file: name,
          url: a.href,
          expire: tds[1] ? tds[1].textContent.trim() : '',
          sha1: tds[2] ? tds[2].textContent.trim() : '',
          size: tds[3] ? tds[3].textContent.trim() : '',
          architecture: archOf(name)
        });
      }
      return out;
    }

    function buildRgDriver() {
      if (document.getElementById('msrg-rg-wrap')) return;   // 只建一次，避免观察器自触发
      building = true;
      var files = collectFiles();
      if (!files.length) { building = false; return; }
      ensureStyle('msrg-driver-style', DRIVER_CSS);

      var wrap = document.createElement('div');
      wrap.id = 'msrg-rg-wrap';
      wrap.className = 'msrg-d-wrap';
      wrap.innerHTML =
        '<div class="msrg-d-head"><span>⬇ 下载驱动</span>' +
        '<span class="msrg-d-sub">rg-adguard · ' + esc(ringLabel(ring)) + ' · ' + esc(pid) + '</span></div>' +
        '<div class="msrg-d-bar">' +
        '  <label>架构<select id="msrg-rg-arch"></select></label>' +
        '  <label style="display:flex;align-items:center;gap:6px;padding-top:16px">' +
        '    <input type="checkbox" id="msrg-rg-all" style="height:auto"> 显示全部文件</label>' +
        '  <button type="button" class="msrg-d-btn primary" id="msrg-rg-script">⬇ 生成下载脚本（.ps1）</button>' +
        '  <button type="button" class="msrg-d-btn" id="msrg-rg-download">⬇ 下载选中包</button>' +
        '</div>' +
        '<div class="msrg-d-status" id="msrg-rg-status"></div>' +
        '<div class="msrg-d-list" id="msrg-rg-list"></div>' +
        '<div class="msrg-d-actions"><span class="msrg-d-hint" id="msrg-rg-hint"></span></div>';

      var host = document.querySelector('#selectBoxInfo') || document.querySelector('.center');
      if (!host) return;
      // 插到结果区「外面」，避免 MutationObserver 反复自触发
      if (host.parentNode) host.parentNode.insertBefore(wrap, host.nextSibling);
      else host.appendChild(wrap);

      var archSel = $('#msrg-rg-arch', wrap);
      ARCHES.forEach(function (a) {
        var o = document.createElement('option');
        o.value = a.v; o.textContent = a.label;
        archSel.appendChild(o);
      });
      archSel.value = 'auto';

      var sel = { picked: {}, showAll: false };
      var listBox = $('#msrg-rg-list', wrap);
      var statusBox = $('#msrg-rg-status', wrap);
      var hintBox = $('#msrg-rg-hint', wrap);

      function currentArch() {
        return archSel.value === 'auto' ? hostArch() : archSel.value;
      }

      function refresh() {
        var rec = renderPkgTable(listBox, files, currentArch(), sel);
        var apps = rec.filter(function (f) { return kindOf(f.file) === '应用'; });
        var deps = rec.filter(function (f) { return kindOf(f.file) === '依赖'; });
        statusBox.className = 'msrg-d-status';
        statusBox.textContent = '本通道共 ' + files.length + ' 个文件；当前架构 ' + currentArch() +
          ' 下推荐安装 ' + rec.length + ' 个（应用 ' + apps.length + ' + 依赖 ' + deps.length + '）。';
        hintBox.textContent = '脚本会先装依赖再装应用，并校验 SHA-1。';
      }

      archSel.addEventListener('change', refresh);
      $('#msrg-rg-all', wrap).addEventListener('change', function () {
        sel.showAll = this.checked;
        refresh();
      });

      $('#msrg-rg-script', wrap).addEventListener('click', function () {
        var picked = collectPicked(files, currentArch(), sel.picked);
        if (!picked.length) { statusBox.className = 'msrg-d-status err'; statusBox.textContent = '请至少勾选一个包'; return; }
        var script = buildPsScript({
          title: pid,
          pid: pid,
          ring: ring,
          ringLabel: ringLabel(ring),
          archLabel: currentArch(),
          time: nowText()
        }, picked.map(function (f) {
          return { kind: kindOf(f.file), file: f.file, url: f.url, sha1: f.sha1, size: f.size };
        }));
        saveText('Install_' + pid + '_' + currentArch() + '.ps1', script);
        statusBox.textContent = '✔ 已生成下载脚本（' + picked.length + ' 个包），保存后用 PowerShell 运行即可。';
      });

      $('#msrg-rg-download', wrap).addEventListener('click', function () {
        var picked = collectPicked(files, currentArch(), sel.picked);
        if (!picked.length) { statusBox.className = 'msrg-d-status err'; statusBox.textContent = '请至少勾选一个包'; return; }
        picked.forEach(function (f, i) {
          setTimeout(function () {
            var a = document.createElement('a');
            a.href = f.url; a.download = f.file; a.rel = 'noopener';
            document.body.appendChild(a); a.click(); a.remove();
          }, i * 350);
        });
        statusBox.textContent = '已触发 ' + picked.length + ' 个下载（若浏览器拦截，请允许本站多文件下载）。';
      });

      refresh();
      building = false;
    }

    var tries = 0;
    var building = false;
    var timer = setInterval(function () {
      if (!fillForm()) { if (++tries > 40) clearInterval(timer); return; }
      clearInterval(timer);
      banner([
        '✅ 已自动填入：' + (type === 'ProductId' ? pid : value),
        '通道：' + ringLabel(ring),
        '类型：' + type
      ].concat(auto ? ['即将自动生成链接…'] : []));
      if (auto) setTimeout(submit, 300);

      var obs = new MutationObserver(function () {
        if (building) return;
        addCopyButton();
        buildRgDriver();
      });
      obs.observe($('#selectBoxInfo') || document.body, { childList: true, subtree: true });
      addCopyButton();
      buildRgDriver();
    }, 150);
  }

  /* ------------------------------------------------------------------ */
  /* 页面 C：store.uupdump.cn（下载驱动主战场）                          */
  /* ------------------------------------------------------------------ */

  function initUupPage() {
    ensureStyle('msrg-driver-style', DRIVER_CSS);

    var q = new URLSearchParams(location.search);
    var pid = (q.get(PARAM.pid) || '').trim().toUpperCase();
    var type = (q.get('type') || '').trim();
    var value = (q.get('value') || '').trim();
    var ring = (q.get('ring') || 'WIF').trim();
    var exactUrl = (q.get(PARAM.url) || '').trim();

    if (!type) {
      if (value && /^[A-Za-z0-9]{6,20}$/.test(value)) { type = 'ProductID'; pid = pid || value.toUpperCase(); }
      else if (pid) { type = 'ProductID'; value = pid; }
      else type = 'URL';
    }
    if (!value && pid) { value = pid; if (type === 'URL') type = 'ProductID'; }

    // 预填站点表单（查询由下面的驱动面板负责，站点自身也会渲染官方表格）
    var fType = document.getElementById('queryType');
    var fVal = document.getElementById('queryValue');
    var fRing = document.getElementById('ring');
    if (fType) {
      for (var oi = 0; oi < fType.options.length; oi++) {
        if (fType.options[oi].value.toLowerCase() === type.toLowerCase()) { fType.value = fType.options[oi].value; break; }
      }
    }
    if (fVal) fVal.value = value;
    if (fRing) fRing.value = ring;

    /* ---------- 驱动面板 ---------- */

    var wrap = document.createElement('div');
    wrap.className = 'msrg-d-wrap';
    wrap.innerHTML =
      '<div class="msrg-d-head"><span>⬇ 取包面板</span>' +
      '<span class="msrg-d-sub">store.uupdump.cn</span></div>' +
      '<div class="msrg-d-bar">' +
      '  <label>查询内容<input type="text" id="msrg-u-value"></label>' +
      '  <label>查询类型<select id="msrg-u-type"></select></label>' +
      '  <label>通道<select id="msrg-u-ring"></select></label>' +
      '  <label>架构<select id="msrg-u-arch"></select></label>' +
      '  <button type="button" class="msrg-d-btn primary" id="msrg-u-query">🔍 查询</button>' +
      '  <button type="button" class="msrg-d-btn" id="msrg-u-compare">🔀 四通道对比</button>' +
      '  <button type="button" class="msrg-d-btn" id="msrg-u-official">↗ 官方表格</button>' +
      '</div>' +
      '<div class="msrg-d-status" id="msrg-u-status">等待查询…</div>' +
      '<div class="msrg-d-pick" id="msrg-u-pick"></div>' +
      '<div class="msrg-d-cmp" id="msrg-u-cmp" hidden></div>' +
      '<div class="msrg-d-actions">' +
      '  <button type="button" class="msrg-d-btn primary" id="msrg-u-zip">📦 创建列表安装包</button>' +
      '  <span class="msrg-d-hint" id="msrg-u-hint"></span>' +
      '</div>';

    var anchor = document.querySelector('.query-panel') || document.getElementById('queryPanel');
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
    else document.body.insertBefore(wrap, document.body.firstChild);

    var state = {
      type: type, value: value, ring: ring,
      arch: 'auto', files: [], data: null
    };

    var valInput = $('#msrg-u-value', wrap);
    var typeSel = $('#msrg-u-type', wrap);
    var ringSel = $('#msrg-u-ring', wrap);
    var archSel = $('#msrg-u-arch', wrap);
    var statusBox = $('#msrg-u-status', wrap);
    var cmpBox = $('#msrg-u-cmp', wrap);
    var pickBox = $('#msrg-u-pick', wrap);
    var hintBox = $('#msrg-u-hint', wrap);

    valInput.value = value;
    [['URL', 'URL（商店链接）'], ['ProductID', 'ProductID（产品 ID）'],
     ['PackageFamilyName', 'PackageFamilyName（包族名）'], ['CategoryID', 'CategoryID']]
      .forEach(function (t) {
        var o = document.createElement('option');
        o.value = t[0]; o.textContent = t[1];
        typeSel.appendChild(o);
      });
    typeSel.value = type;
    RINGS.forEach(function (r) {
      var o = document.createElement('option');
      o.value = r.v; o.textContent = r.label;
      ringSel.appendChild(o);
    });
    ringSel.value = RINGS.some(function (r) { return r.v === ring; }) ? ring : 'WIF';
    ARCHES.forEach(function (a) {
      var o = document.createElement('option');
      o.value = a.v; o.textContent = a.label;
      archSel.appendChild(o);
    });
    archSel.value = 'auto';

    function setStatus(text, isErr) {
      statusBox.textContent = text;
      statusBox.className = 'msrg-d-status' + (isErr ? ' err' : '');
    }

    function currentArch() {
      return archSel.value === 'auto' ? hostArch() : archSel.value;
    }

    function uupQuery(t, v, r, tries) {
      tries = tries || 3;
      var fd = new FormData();
      fd.append('type', t);
      fd.append('value', v);
      fd.append('ring', r);
      return fetch(UUP_ORIGIN + '/api.php', {
        method: 'POST',
        body: fd,
        headers: { 'Accept': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store'
      }).then(function (res) { return res.json(); })
        .then(function (j) {
          if (j && j.ok === true) return j;
          var msg = (j && j.message) || '查询失败';
          if (tries > 1 && /频繁|稍后|too many/i.test(msg)) {
            return new Promise(function (r2) { setTimeout(r2, 4000); })
              .then(function () { return uupQuery(t, v, r, tries - 1); });
          }
          throw new Error(msg);
        });
    }

    // 只做摘要：包清单与离线安装包交给站点原生 UI，避免功能重复
    function renderSummary() {
      var rec = pickInstallSet(state.files, currentArch());
      var apps = rec.filter(function (f) { return kindOf(f.file) === '应用'; });
      var deps = rec.filter(function (f) { return kindOf(f.file) === '依赖'; });
      pickBox.innerHTML = '<span>本通道 ' + state.files.length + ' 个文件；按当前架构 ' + currentArch() +
        ' 需要 ' + rec.length + ' 个（应用 ' + apps.length + ' + 依赖 ' + deps.length +
        '）。包清单与离线安装包请用「创建列表安装包」或「官方表格」。</span>';
      hintBox.textContent = '创建列表安装包 = 站点原生的离线安装工具包（含下载、校验、依赖顺序安装、卸载脚本）。';
    }

    function runQuery(r) {
      var v = valInput.value.trim();
      if (!v) { setStatus('请先填写查询内容（商店链接 / ProductId / 包族名）', true); return Promise.resolve(null); }
      state.type = typeSel.value;
      state.value = v;
      state.ring = r || ringSel.value;
      setStatus('正在查询微软商店目录与下载服务…');
      return uupQuery(state.type, state.value, state.ring).then(function (j) {
        state.data = j;
        state.files = normFiles(j.files);
        renderSummary();
        var name = j.title || state.value;
        setStatus('✔ ' + name + (j.product_id ? '（' + j.product_id + '）' : '') +
          '　通道：' + ringLabel(state.ring) + '　文件：' + state.files.length + ' 个');
        return j;
      }, function (e) {
        setStatus('查询失败：' + ((e && e.message) || e), true);
        return null;
      });
    }

    /* ---------- 四通道对比 ---------- */

    function compareAll() {
      var v = valInput.value.trim();
      if (!v) { setStatus('请先填写查询内容', true); return; }
      state.type = typeSel.value;
      state.value = v;
      cmpBox.hidden = false;
      cmpBox.innerHTML = '<h4>正在逐个通道查询（串行，避免触发频率限制）…</h4>';
      var rings = RINGS.map(function (r) { return r.v; });
      var rows = [];
      var i = 0;
      function step() {
        if (i >= rings.length) { renderCompare(rows); return; }
        var r = rings[i++];
        setStatus('正在对比通道 ' + ringLabel(r) + '…（' + i + '/' + rings.length + '）');
        uupQuery(state.type, state.value, r).then(function (j) {
          rows.push({ ring: r, data: j });
        }, function (e) {
          rows.push({ ring: r, error: (e && e.message) || String(e) });
        }).then(function () {
          return new Promise(function (res) { setTimeout(res, 2000); });
        }).then(step);
      }
      step();
    }

    function renderCompare(rows) {
      var html = '<h4>四通道对比：哪个通道真的能拿到可用的包</h4>';
      html += '<table class="msrg-d-cmp-table"><thead><tr>' +
        '<th>通道</th><th>状态</th><th>应用包</th><th>依赖包</th><th>最新应用版本</th><th>操作</th>' +
        '</tr></thead><tbody>';
      rows.forEach(function (row) {
        var r = row.ring;
        if (row.error) {
          html += '<tr><td>' + esc(ringLabel(r)) + '</td><td class="msrg-d-bad">查询失败</td>' +
            '<td colspan="4">' + esc(row.error) + '</td><td></td></tr>';
          return;
        }
        var files = normFiles(row.data.files);
        var apps = files.filter(function (f) { return kindOf(f.file) === '应用'; });
        var deps = files.filter(function (f) { return kindOf(f.file) === '依赖'; });
        var best = '';
        apps.forEach(function (f) {
          if (!best || cmpVer(versionOf(f.file), versionOf(best)) > 0) best = f.file;
        });
        var ver = best ? (versionOf(best).join('.') || '—') : '—';
        var status = apps.length
          ? '<span class="msrg-d-ok">✔ 有应用包</span>'
          : (deps.length ? '<span class="msrg-d-warn">⚠ 仅依赖包</span>' : '<span class="msrg-d-bad">✘ 无包</span>');
        html += '<tr><td>' + esc(ringLabel(r)) + '</td><td>' + status + '</td>' +
          '<td>' + apps.length + '</td><td>' + deps.length + '</td><td>' + esc(ver) + '</td>' +
          '<td><button type="button" class="msrg-d-mini" data-ring="' + esc(r) + '">切到此通道</button></td></tr>';
      });
      html += '</tbody></table>';
      cmpBox.innerHTML = html;
      setStatus('四通道对比完成。点「切到此通道」可切换通道并重新查询。');
      try { cmpBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { /* ignore */ }

      var btns = cmpBox.querySelectorAll('.msrg-d-mini');
      for (var i = 0; i < btns.length; i++) {
        btns[i].addEventListener('click', function () {
          ringSel.value = this.getAttribute('data-ring');
          runQuery(ringSel.value);
        });
      }
    }

    /* ---------- 创建列表安装包（站点原生能力） ---------- */

    function createZip() {
      if (!state.data || !state.data.result_id) {
        setStatus('请先成功查询一次，再创建列表安装包', true);
        return;
      }
      var arch = currentArch();
      setStatus('正在创建列表安装包…');
      fetch(UUP_ORIGIN + '/create-package.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/zip, application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({
          result_id: state.data.result_id,
          architecture: arch === 'all' ? 'all' : arch,
          package_type: 'latest'
        })
      }).then(function (res) {
        if (!res.ok) {
          return res.json().then(function (j) { throw new Error(j.message || ('HTTP ' + res.status)); })
            .catch(function () { throw new Error('HTTP ' + res.status); });
        }
        var name = 'MicrosoftStore_' + (state.data.product_id || 'package') + '_' + arch + '.zip';
        var cd = res.headers.get('Content-Disposition') || '';
        var m = cd.match(/filename\*=UTF-8''([^;]+)/i);
        if (m) name = decodeURIComponent(m[1]);
        return res.blob().then(function (b) {
          saveBlob(name, b);
          setStatus('✔ 已创建列表安装包（' + name + '），解压后按包内说明运行即可离线安装。');
        });
      }, function (e) {
        setStatus('创建失败：' + ((e && e.message) || e), true);
      });
    }

    /* ---------- 按钮 ---------- */

    $('#msrg-u-query', wrap).addEventListener('click', function () {
      runQuery(ringSel.value);
    });

    $('#msrg-u-compare', wrap).addEventListener('click', compareAll);

    $('#msrg-u-official', wrap).addEventListener('click', function () {
      var q2 = new URLSearchParams();
      q2.set('type', typeSel.value);
      q2.set('value', valInput.value.trim());
      q2.set('ring', ringSel.value);
      q2.set('submit', '1');
      window.open(UUP_ORIGIN + '/?' + q2.toString(), '_blank', 'noopener');
    });

    archSel.addEventListener('change', function () {
      if (state.files.length) renderSummary();
    });

    ringSel.addEventListener('change', function () {
      if (state.files.length) runQuery(ringSel.value);
    });

    $('#msrg-u-zip', wrap).addEventListener('click', createZip);

    /* ---------- 自动启动 ---------- */

    if (value) {
      runQuery(state.ring);
    } else {
      setStatus('请填写商店链接 / ProductId 后点「查询」，或从 Microsoft 商店页面点 ⤓ 按钮跳转过来。');
    }
  }

  /* ------------------------------------------------------------------ */

  if (location.hostname === 'store.rg-adguard.net') {
    initRgPage();
  } else if (location.hostname === 'store.uupdump.cn') {
    initUupPage();
  } else if (/(^|\.)apps\.microsoft\.com$/.test(location.hostname)) {
    initStorePage();
  }
})();
