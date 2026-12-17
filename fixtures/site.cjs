'use strict';
const http = require('node:http');
function listen(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}
const style =
  ':root{font:15px/1.5 system-ui,"Microsoft YaHei UI",sans-serif;color:#202d3b;background:#f7f8fa}*{box-sizing:border-box}body{margin:0}a{color:#245ea6;text-decoration:none}nav{display:flex;align-items:center;gap:24px;height:60px;padding:0 6vw;background:white;border-bottom:1px solid #e8ebef}nav span{margin-left:auto;color:#667789;font-size:13px}.logo{font-size:19px;color:#10365e;font-weight:730;letter-spacing:-.6px}.logo b{color:#4e7fd5}.wrap{max-width:1090px;margin:42px auto;padding:0 4vw}.tag{font-size:12px;letter-spacing:1px;color:#52718e;font-weight:650}h1{font-size:30px;letter-spacing:-.5px;margin:8px 0}p{color:#667789;margin:8px 0 24px}.tools{display:flex;align-items:center;gap:10px;margin-bottom:20px;flex-wrap:wrap}input,button,select{min-height:36px;font:inherit;border-radius:8px;border:1px solid #cdd6df;background:white;color:inherit;padding:6px 14px}button{cursor:pointer}button:hover{background:#eef4fc}input{max-width:100%}.primary{color:white;background:#275798;border:1px solid #275798}.primary:hover{background:#153e75}.panel{border:1px solid #dfe6ec;background:white;border-radius:14px;padding:22px;margin:18px 0}.plate{padding:0;overflow:auto}table{width:100%;border-collapse:collapse;text-align:left;white-space:nowrap}td,th{padding:15px 22px;border-bottom:1px solid #edf1f5}th{font-size:12px;color:#61778d;background:#fcfdfe}tr:last-child td{border:0}td:first-child{font-weight:600;font-variant-numeric:tabular-nums;color:#244d81}.status{background:#e3f3e9;color:#27704c;border-radius:20px;padding:3px 10px;font-size:12px}.waiting{background:#fff3dd;color:#98611e}body.frame{background:white;padding:12px}iframe{width:100%;height:110px;border:1px solid #d0dce8;border-radius:10px;margin:8px 0}.verify{margin:12vh auto;max-width:465px;padding:36px}.verify i{display:grid;place-items:center;width:48px;height:48px;background:#dfebfb;color:#204e86;border-radius:50%;font-size:26px;font-style:normal}.verify small{color:#718198}#note{font-size:14px;color:#316ba4}.sm{font-size:13px}@media(max-width:760px){.wrap{margin-top:22px}nav{gap:15px}nav a:not(.logo){display:none}}';
function shell(title, body, script = '', className = '') {
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="open-ego-identity" content="demo-team"><title>' +
    title +
    '</title><style>' +
    style +
    '</style></head><body class="' +
    className +
    '">' +
    body +
    '<script>' +
    script +
    '</script></body></html>'
  );
}
const nav =
  '<nav><a href="/" class="logo">Atlas<b>·</b> Desk</a><a href="/">资料库</a><a href="/lab">交互实验室</a><a href="/verify">人工确认</a><span>本机演练 · 仅示例数据</span></nav>';
function library() {
  const names = [
    '星图排版规范',
    '站内搜索访谈纪要',
    '多端体验走查',
    '翻译词表',
    '图标组件指引',
    '默认值复盘',
    '数字可读性研究',
    '布局验收清单',
    '归档策略',
  ];
  const records = names.map((n, i) => ({
    id: 'AT-' + (1401 + i),
    name: n,
    owner: ['陶宁', '陈安', '周岚'][i % 3],
    state: i % 3 === 1 ? '复核中' : '已整理',
  }));
  let page = 0;
  const $ = (s) => document.querySelector(s);
  function display() {
    const value = $('#query').value.toLowerCase();
    const type = $('#type').value;
    const items = records.filter(
      (x) => (!type || x.state === type) && (x.name.toLowerCase().includes(value) || x.id.toLowerCase().includes(value))
    );
    const box = $('tbody');
    box.replaceChildren();
    for (const r of items.slice(page * 5, page * 5 + 5)) {
      const tr = document.createElement('tr');
      tr.dataset.key = r.id;
      for (const v of [r.id, r.name, r.owner, r.state]) {
        const cell = document.createElement('td');
        const span = document.createElement('span');
        span.textContent = v;
        if (v === r.state) span.className = 'status' + (v === '复核中' ? ' waiting' : '');
        cell.append(span);
        tr.append(cell);
      }
      box.append(tr);
    }
    $('#note').textContent = '第 ' + (page + 1) + ' 页 · 共 ' + items.length + ' 条';
    $('#prev').disabled = !page;
    $('#next').disabled = items.length <= (page + 1) * 5;
  }
  $('#prev').onclick = () => {
    page--;
    display();
  };
  $('#next').onclick = () => {
    page++;
    display();
  };
  $('#find').onclick = () => {
    page = 0;
    display();
  };
  $('#type').onchange = () => {
    page = 0;
    display();
  };
  $('#query').onkeydown = (e) => {
    if (e.key === 'Enter') {
      page = 0;
      display();
    }
  };
  $('#inc').onclick = () => {
    $('#counter').textContent = String(1 + Number($('#counter').textContent));
  };
  $('#session').onclick = () => {
    localStorage.setItem('oe-local-demo', 'saved');
    $('#marker').textContent = 'saved';
  };
  $('#marker').textContent = localStorage.getItem('oe-local-demo') || 'fresh';
  display();
}
function grid() {
  let index = 0;
  const body = document.querySelector('#rows');
  const table = document.querySelector('[role=grid]');
  const next = document.querySelector('#next');
  const render = () => {
    const items = Array.from({ length: 8 }, (_, n) => n + 1).slice(index, index + 3);
    body.innerHTML = items
      .map(
        (n) =>
          '<div role="row" aria-rowindex="' +
          (n + 1) +
          '"><span role="gridcell">LX-' +
          n +
          '</span><span role="gridcell">示例 ' +
          n +
          '</span></div>'
      )
      .join('');
    table.setAttribute('aria-busy', 'false');
    next.disabled = index + 3 >= 8;
  };
  next.onclick = () => {
    next.disabled = true;
    index += 3;
    table.setAttribute('aria-busy', 'true');
    setTimeout(render, 140);
  };
  render();
}
function lab() {
  const $ = (s) => document.querySelector(s);
  $('#replace').onclick = () => $('#old').replaceWith($('#old').cloneNode(true));
  $('#old').onclick = () => ($('#result').textContent = 'clicked');
  $('#upload').onchange = () => ($('#count').textContent = $('#upload').files.length + ' files');
  $('#shadow').attachShadow({ mode: 'open' }).innerHTML = '<button id="inside">内部按钮</button>';
  $('#shadow').shadowRoot.querySelector('button').onclick = () => ($('#result').textContent = 'shadow done');
  $('#dest').ondragover = (e) => e.preventDefault();
  $('#dest').ondrop = (e) => {
    e.preventDefault();
    $('#drop').textContent = 'dropped';
  };
  $('#alert').onclick = () => alert('资料已整理');
  $('#confirm').onclick = () => confirm('请人工决定');
  $('#bridge').textContent = typeof require + ':' + typeof process + ':' + typeof window.openEgo;
  const over = $('#over');
  const mask = document.createElement('div');
  mask.id = 'mask';
  const cover = () => {
    const b = over.getBoundingClientRect();
    mask.style.cssText =
      'position:absolute;left:' +
      (b.x + scrollX) +
      'px;top:' +
      (b.y + scrollY) +
      'px;width:' +
      b.width +
      'px;height:' +
      b.height +
      'px;background:#dde3ea88;z-index:9';
  };
  document.body.append(mask);
  cover();
  addEventListener('resize', cover);
}
async function fixture() {
  const stats = { writes: 0, downloads: 0, entries: 0, manualChecks: 0, redirects: 0, uploads: [] };
  let first;
  let other;
  const accepted = new Set();
  const handler = (req, res) => {
    if (req.headers.host !== '127.0.0.1:' + req.socket.localPort) {
      res.writeHead(400);
      return res.end();
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; media-src blob:; connect-src 'self'; frame-src http://127.0.0.1:*; form-action 'self'; base-uri 'none'"
    );
    switch (url.pathname) {
      case '/favicon.ico':
        res.writeHead(204);
        return res.end();
      case '/ordinary-error':
        res.writeHead(503);
        return res.end(shell('服务暂不可用', '<h1>服务暂不可用</h1><p>请稍后再试。登录验证说明可在帮助中心找到。</p>'));
      case '/article':
        return res.end(
          shell(
            '验证码帮助',
            '<h1>验证码帮助与安全验证说明</h1><p>登录验证常见问题。</p><input hidden type="password"><div hidden data-oe-challenge>验证码</div>'
          )
        );
      case '/network-fail':
        return req.socket.destroy();
      case '/slow': {
        const t = setTimeout(() => res.end(shell('稍后加载', '<h1>完成</h1>')), 5000);
        res.on('close', () => clearTimeout(t));
        return;
      }
      case '/redirect':
        stats.redirects++;
        res.writeHead(302, { Location: other + '/local-signin' });
        return res.end();
      case '/local-signin':
        return res.end(
          shell(
            '人工登录演练',
            nav +
              '<main class="panel verify" data-oe-challenge><h1>登录验证</h1><p>仅模拟受控身份站点，不输入任何真实凭据。</p><button id="human">由本人完成</button></main>',
            "document.getElementById('human').onclick=()=>{document.getElementById('human').disabled=true;location.href='/local-complete'};setInterval(()=>{const e=document.querySelector('main');e.dataset.oeChallenge=Date.now()},260)"
          )
        );
      case '/local-complete':
        stats.manualChecks++;
        res.writeHead(302, {
          'Set-Cookie': 'oe_fixture_marker=confirmed; Path=/; HttpOnly; SameSite=Lax; Max-Age=900',
          Location: first + '/account',
        });
        return res.end();
      case '/account': {
        const ok = String(req.headers.cookie || '')
          .split('; ')
          .includes('oe_fixture_marker=confirmed');
        return res.end(
          shell(
            '本机测试状态',
            nav +
              '<main class="wrap"><h1>模拟会话</h1><p id="account">' +
              (ok ? 'confirmed' : 'fresh') +
              '</p><button id="inc">计数</button><span id="counter">0</span></main>',
            "document.querySelector('#inc').onclick=()=>{const x=document.querySelector('#counter');x.textContent=String(Number(x.textContent)+1)}"
          )
        );
      }
      case '/download':
      case '/slow-download': {
        stats.downloads++;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="atlas-report.csv"');
        if (url.pathname === '/slow-download') {
          res.setHeader('Content-Length', 16392);
          res.write('W'.repeat(16384));
          const t = setTimeout(() => res.end('complete'), 12000);
          res.on('close', () => clearTimeout(t));
          return;
        }
        const b = Buffer.from(
          'record,revision\r\nAT-1401,' + stats.downloads + '\r\nAT-1402,' + stats.downloads + '\r\n'
        );
        res.setHeader('Content-Length', b.length);
        return res.end(b);
      }
      case '/unintegrated':
        return res.end(
          shell(
            '未签约服务',
            '<form method="post" action="/manual-only"><input name="record" value="TEST-22"><button id="save">提交本地记录</button></form>'
          )
        );
      case '/manual-only':
        stats.unintegrated = (stats.unintegrated || 0) + 1;
        return res.end(shell('已记录', '<h1>手工保存</h1>'));
      case '/lost-receipt':
        return res.end(
          shell(
            '模拟断开的业务回执',
            '<form method="post" action="/saved-then-closed"><input name="record" value="TEST-42"><button id="save">提交测试记录</button></form>'
          )
        );
      case '/saved-then-closed': {
        if (req.method !== 'POST') {
          res.writeHead(405);
          return res.end();
        }
        req.resume();
        req.on('end', () => {
          stats.transportAttempts = (stats.transportAttempts || 0) + 1;
          const key = req.headers['idempotency-key'];
          if (!/^submission_[A-Za-z0-9_-]{16}$/.test(key || '')) {
            res.writeHead(412);
            return res.end();
          }
          if (!accepted.has(key)) {
            accepted.add(key);
            stats.lostReceiptWrites = (stats.lostReceiptWrites || 0) + 1;
          }
          req.socket.destroy();
        });
        return;
      }
      case '/write': {
        const key = req.headers['idempotency-key'];
        if (!key || !accepted.has(key)) {
          stats.writes++;
          if (key) accepted.add(key);
        }
        res.writeHead(200);
        return res.end(shell('已记录', '<h1>本机写入完成</h1>'));
      }
      case '/nested':
        return res.end(
          shell(
            'Nested view',
            '<h1>容器</h1><iframe style="height:340px" src="' + other + '/second" title="层级二"></iframe>'
          )
        );
      case '/second':
        return res.end(
          shell(
            'Middle view',
            '<h2>第二层</h2><iframe style="height:180px" src="' + first + '/frame" title="层级三"></iframe>'
          )
        );
      case '/form-change':
        return res.end(
          shell(
            'Approval mismatch',
            '<form method="post" action="/write"><input name="description" value="original"><button id="send">提交本地样例</button></form>',
            "document.querySelector('form').onsubmit=()=>{document.querySelector('input').value='different'}"
          )
        );
      case '/upload-receipt': {
        // This endpoint accepts only two fixed, non-user fixture values, never file names or data.
        if (req.method !== 'POST' || +req.headers['content-length'] > 128) {
          res.writeHead(400);
          return res.end();
        }
        let text = '';
        req.setEncoding('utf8');
        req.on('data', (x) => {
          text += x;
          if (text.length > 128) req.destroy();
        });
        req.on('end', () => {
          if (!/^QA sample [01]$/.test(text)) {
            res.writeHead(400);
            return res.end();
          }
          const hash = require('node:crypto').createHash('sha256').update(text).digest('hex');
          stats.uploads.push(hash);
          res.setHeader('Content-Type', 'text/plain');
          res.end(hash);
        });
        return;
      }
      case '/frame':
        return res.end(
          shell(
            'Frame',
            '<button id="child">框架操作</button> <span id="state">待操作</span><span id="bridge"></span>',
            "document.querySelector('#child').onclick=()=>document.querySelector('#state').textContent='已操作';document.getElementById('bridge').textContent=typeof require+':'+typeof process+':'+typeof window.openEgo",
            'frame'
          )
        );
      case '/reader':
        return res.end(
          shell(
            '本机阅读测试',
            nav +
              '<main class="wrap"><article data-open-ego-reader="on" id="reader"><h1>让每一行更容易读</h1><p>这篇本机示例文章主动接受阅读样式。启用扩展，再刷新页面，就能看到更舒展的段落间距和受控的文字宽度。</p><a href="/">回到资料库</a></article><article id="outside">不接受扩展样式的对照区域。</article></main>'
          )
        );
      case '/verify':
      case '/login':
        return res.end(
          shell(
            '需要你确认',
            nav +
              '<main class="panel verify" data-oe-challenge><i>✓</i><h1>' +
              (url.pathname === '/login' ? '登录验证' : '验证码演练') +
              '</h1><p>请在当前标签页由本人完成本地确认。这里不收集账号、密码、验证码或其他真实信息。</p><button class="primary" id="human">我已人工确认</button><p><small>本地模拟 · 不连接任何认证服务</small></p></main>',
            "document.querySelector('#human').onclick=()=>{sessionStorage.setItem('oe-local-manual','done');location.replace('/verified')}"
          )
        );
      case '/verified':
        return res.end(
          shell(
            '人工确认完成',
            nav +
              '<main class="panel verify"><i>✓</i><h1>已由本人确认</h1><p id="proof"></p><a href="/">返回资料库</a></main>',
            "document.getElementById('proof').textContent=sessionStorage.getItem('oe-local-manual')==='done'?'同一会话已保留，请从控制栏交还。':'尚未确认'"
          )
        );
      case '/protected':
        return res.end(shell('受保护内容', nav + '<meta name="open-ego-protected"><h1>受保护的媒体样例</h1>'));
      case '/identity':
        return res.end(shell('身份变化', '<h1>另一组织</h1>').replace('demo-team', 'different-team'));
      case '/grid':
        return res.end(
          shell(
            '分页核验实验',
            nav +
              '<main class="wrap"><h1>分页核验实验</h1><p>共 8 个行键。仅显示已载入的数据。</p><section class="panel" role="grid" aria-rowcount="9"><div role="row" aria-rowindex="1"><b role="columnheader">行键</b><b role="columnheader">标题</b></div><div id="rows"></div><div hidden role="row"><i role="gridcell">hidden-row</i></div></section><button id="next">下一页</button><style>[role=row]:not([hidden]){display:grid;grid-template-columns:1fr 2fr;padding:12px}</style><table hidden><tr><td>hidden-table</td></tr></table><table><tr><td>no-header</td><td>first</td></tr></table></main>',
            '(' + grid.toString() + ')()'
          )
        );
      case '/lab':
        return res.end(
          shell(
            '交互实验室',
            nav +
              '<main class="wrap"><span class="tag">ATLAS · QA</span><h1>交互实验室</h1><div class="panel"><div class="tools"><button id="old">替换目标</button><button id="replace">重新渲染</button><button>同名</button><button>同名</button><button disabled>不可用</button><button id="over">遮挡测试</button><button id="alert">信息提示</button><button id="confirm">需要人工确认</button></div><div id="shadow"></div><iframe title="不同来源" src="' +
              other +
              '/frame"></iframe><div class="tools"><a href="/download" download>下载 A</a><a href="/download" download>下载 B</a><a href="/slow-download" download>慢速下载</a><a href="/?popup" target="_blank">新页面</a></div><input id="upload" type="file" multiple><p id="count">0 files</p><div class="tools"><input placeholder="输入内容" id="text"><div contenteditable="true" id="rich">富文本</div><button draggable="true" id="source">拖动</button><button id="dest">放下</button><span id="drop">待放置</span></div><form method="post" action="/write"><input name="description" value="local"><button id="send">提交本地样例</button></form><p id="result"></p><p id="bridge"></p></div></main>',
            '(' + lab.toString() + ')()'
          )
        );
      default:
        stats.entries++;
        return res.end(
          shell(
            '资料库 · Atlas Desk',
            nav +
              '<main class="wrap"><span class="tag">ATLAS / LIBRARY</span><h1>团队资料库</h1><p>检索资料、核对负责人和整理状态。</p><div class="tools"><input id="query" placeholder="搜索名称或编号" aria-label="搜索资料"><select id="type" aria-label="整理状态"><option value="">全部状态</option><option>已整理</option><option>复核中</option></select><button class="primary" id="find">检索</button></div><div class="panel plate"><table><thead><tr><th>编号</th><th>文档名称</th><th>负责人</th><th>状态</th></tr></thead><tbody></tbody></table></div><div class="tools"><button id="prev">上一页</button><button id="next">下一页</button><span id="note"></span></div><div class="tools sm"><button id="inc">计数</button><span id="counter">0</span><button id="session">保存本地标记</button><span id="marker"></span><a href="/lab">更多交互</a><a href="/grid">分页实验</a></div></main>',
            '(' + library.toString() + ')()'
          )
        );
    }
  };
  const a = await listen(handler);
  const b = await listen(handler);
  first = 'http://127.0.0.1:' + a.address().port;
  other = 'http://127.0.0.1:' + b.address().port;
  return {
    base: first,
    other,
    stats,
    origins: [first, other],
    approvedWrites: [first + '/write', first + '/saved-then-closed'],
    close() {
      a.closeAllConnections();
      b.closeAllConnections();
      a.close();
      b.close();
    },
  };
}
module.exports = { fixture };
