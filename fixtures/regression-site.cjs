'use strict';
const http = require('node:http');
const { once } = require('node:events');
const cases = [
  ['知识库搜索', '输入 Atlas 后按 Enter，返回两条匹配记录', 'ATLAS:2'],
  ['商品筛选', '选择显示器，筛选有货商品，选中唯一货号', 'SKU-M24'],
  ['订单分页', '切换到第二页，读取第六笔订单的金额', 'R106:680'],
  ['工单草稿', '填写中文主题、选择优先级并勾选回访，核对预览', 'EXPORT:P2:YES'],
  ['异步联想', '输入 sha，等待 120 ms 的候选列表并选择上海', 'CITY:SHA'],
  ['设置弹窗', '在模态框内切换每周摘要并保存本页状态', 'WEEKLY:ON'],
  ['富文本编辑', '聚焦可编辑区，键入 Sprint 24 并预览', 'SPRINT:24'],
  ['跨域组件', '通过另一个端口的 iframe 内按钮切换物流站点', 'DEPOT:B'],
  ['新标签详情', '打开订单详情新页，读取编号并返回原页', 'ORDER:881'],
  ['看板拖拽', '将任务 K17 从待办拖入进行中，检查目标列和载荷', 'K17:DOING'],
].map(([title, goal, expected], i) => ({ n: i + 1, title, goal, expected }));

// Each scenario uses the same deterministic page for both clients. No POST,
// accounts, external resources or environment-specific waits.
function content(n, peer) {
  switch (n) {
    case 1:
      return [
        '<form><input id="query" placeholder="输入关键词" aria-label="检索"><button>搜索</button></form><div id="hits">Atlas 工作手册 · Atlas 入门 · 基础指南</div>',
        "q('form').onsubmit=e=>{e.preventDefault();const rows=['Atlas 工作手册','Atlas 入门','基础指南'].filter(s=>s.includes(q('#query').value));q('#hits').textContent=rows.join(' • ');finish(q('#query').value.toUpperCase()+':'+rows.length)}",
      ];
    case 2:
      return [
        '<select id="kind" aria-label="商品类别"><option value="all">所有商品</option><option value="display">显示器</option></select><label><input id="stock" type="checkbox">仅有货</label><div id="list"></div>',
        "function update(){const rows=[['M24','display','24 英寸显示器',1],['M27','display','27 英寸显示器',0],['K20','keyboard','蓝牙键盘',1]].filter(r=>(q('#kind').value==='all'||q('#kind').value===r[1])&&(!q('#stock').checked||r[3]));q('#list').replaceChildren(...rows.map(r=>{const b=document.createElement('button');b.textContent=r[2]+' · '+r[0];b.id=r[0];b.onclick=()=>{if(rows.length===1)finish('SKU-'+r[0])};return b}))}q('#kind').onchange=q('#stock').onchange=update;update()",
      ];
    case 3:
      return [
        '<table><thead><tr><th>订单</th><th>客户</th><th>金额</th></tr></thead><tbody></tbody></table><button id="next">下一页</button>',
        "function render(start){q('tbody').innerHTML=[0,1,2].map(i=>'<tr><td>R'+(101+start+i)+'</td><td>团队 '+(start+i+1)+'</td><td>'+[110,200,320,440,520,680][start+i]+'</td></tr>').join('')}render(0);q('#next').onclick=()=>{render(3);const t=q('tbody').lastElementChild.cells;finish(t[0].textContent+':'+t[2].textContent)}",
      ];
    case 4:
      return [
        '<input id="subject" placeholder="工单主题" aria-label="主题"><select id="level" aria-label="优先级"><option>P1</option><option>P2</option></select><label><input id="follow" type="checkbox">需要回访</label><br><button id="preview">预览草稿</button>',
        "q('#preview').onclick=()=>{if(q('#subject').value==='导出异常')finish('EXPORT:'+q('#level').value+':'+(q('#follow').checked?'YES':'NO'))}",
      ];
    case 5:
      return [
        '<input id="city" placeholder="输入城市拼音" aria-label="目的地"><div id="suggestions"></div>',
        "let timer;q('#city').oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(q('#city').value==='sha'){q('#suggestions').innerHTML='<button id=\"shanghai\">上海 · SHA</button><button>厦门 · XMN</button>';q('#shanghai').onclick=()=>{q('#city').value='上海';finish('CITY:SHA')}}},120)}",
      ];
    case 6:
      return [
        '<button id="settings">摘要设置</button><dialog><h2>邮件摘要</h2><label><input type="checkbox" id="weekly">每周摘要</label><button id="apply">保存设置</button></dialog>',
        "q('#settings').onclick=()=>q('dialog').showModal();q('#apply').onclick=()=>{q('dialog').close();finish('WEEKLY:'+(q('#weekly').checked?'ON':'OFF'))}",
      ];
    case 7:
      return [
        '<div class="editor" id="editor" role="textbox" aria-label="迭代标题" contenteditable="true"></div><button id="proof">预览标题</button>',
        "q('#proof').onclick=()=>finish(q('#editor').innerText.trim().toUpperCase().replace(' ',':'))",
      ];
    case 8:
      return [
        '<iframe title="物流站点" src="' + peer + '/component"></iframe>',
        "window.onmessage=e=>{if(e.origin==='" +
          peer +
          "'&&e.source===q('iframe').contentWindow&&e.data==='DEPOT:B')finish(e.data)}",
      ];
    case 9:
      return ['<a id="detail" target="_blank" href="/order/881">查看订单 881</a><p>订单列表 · 880 / 881 / 882</p>', ''];
    case 10:
      return [
        '<div class="board"><section>待办<div id="ticket" draggable="true" role="button">K17 · 校对月报</div></section><section id="doing" role="group" aria-label="进行中">进行中</section></div>',
        "q('#ticket').ondragstart=e=>e.dataTransfer.setData('text/plain','K17');q('#doing').ondragover=e=>e.preventDefault();q('#doing').ondrop=e=>{e.preventDefault();const k=e.dataTransfer.getData('text/plain');if(k==='K17'){q('#doing').append(q('#ticket'));if(q('#doing #ticket'))finish(k+':DOING')}}",
      ];
  }
}
const css =
  '*{box-sizing:border-box}body{font:16px/1.5 Segoe UI,Microsoft YaHei,sans-serif;background:#f3f5f9;color:#162e48;margin:0}main,dialog{max-width:800px;border:1px solid #dae3ed;border-radius:16px;margin:6vh auto;padding:30px;background:#fff}dialog{margin:auto}h1{font-size:28px;margin:12px 0}small{font-weight:700;letter-spacing:.15em;color:#236d67}p{color:#51667c}button,a,input,select,label,.editor,#ticket{font:inherit;border:1px solid #ccdae9;border-radius:8px;padding:10px 14px;margin:8px 8px 8px 0}input[type=checkbox]{margin:0 6px 0 0}button,a,#ticket{display:inline-block;background:#255fac;color:#fff;cursor:pointer;text-decoration:none}.editor{min-height:80px}table,iframe{width:100%;border:0}th,td{text-align:left;padding:8px;border-bottom:1px solid #ddd}#result{font:600 18px Consolas;padding:18px;background:#e3f6ed;color:#146052}.board{display:flex;gap:10px}.board section{display:flex;flex-direction:column;background:#eff4fa;padding:16px;border-radius:12px;min-height:156px;flex:1}';
async function start() {
  let peer;
  let active = null;
  const receipts = [];
  async function serve(handler) {
    const server = http.createServer((req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/html;charset=utf-8');
      const path = new URL(req.url, 'http://127.0.0.1');
      if (req.method !== 'GET') {
        res.writeHead(405);
        res.end();
        return;
      }
      handler(path, res);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
  }
  const component = await serve((u, res) => {
    if (u.pathname !== '/component') {
      res.writeHead(404);
      res.end();
      return;
    }
    res.end(
      '<!doctype html><meta charset="utf-8"><style>' +
        css +
        "</style><h3>物流站点 A</h3><button id=\"depB\" onclick=\"document.querySelector('h3').textContent='物流站点 B';parent.postMessage('DEPOT:B','" +
        base +
        '\')">Depot B</button>'
    );
  });
  peer = 'http://127.0.0.1:' + component.address().port;
  const server = await serve((u, res) => {
    if (u.pathname === '/observe') {
      const n = Number(u.searchParams.get('n'));
      const value = u.searchParams.get('v');
      const ok = !!active && value === cases[n - 1]?.expected;
      receipts.push({ ...active, n, ok, value: value?.slice(0, 32), time: Date.now() });
      res.end(ok ? 'ok' : 'fail');
      return;
    }
    const detail = u.pathname === '/order/881';
    const n = detail ? 9 : Number(u.pathname.slice(1));
    const item = cases[n - 1];
    if (!item) {
      res.writeHead(404);
      res.end();
      return;
    }
    const [html, script] = detail ? ['<h2>订单 881</h2><p>已出库 · 西区</p>', "finish('ORDER:881')"] : content(n, peer);
    res.end(
      '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>' +
        item.title +
        '</title><style>' +
        css +
        '</style><main><small>ATLAS / LAB &nbsp; ' +
        String(n).padStart(2, '0') +
        ' / 10</small><h1>' +
        item.title +
        '</h1><p>' +
        item.goal +
        '</p>' +
        html +
        '<p id="result" hidden></p></main><script>const q=s=>document.querySelector(s);async function finish(v){const reply=await fetch("/observe?n=' +
        n +
        '&v="+encodeURIComponent(v));const el=q("#result");el.textContent=v;el.hidden=false;if(await reply.text()==="ok")el.setAttribute("data-ok","1")}' +
        script +
        '</script></html>'
    );
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    base,
    peer,
    receipts,
    set(client, round) {
      active = { client, round };
    },
    close() {
      for (const s of [component, server]) {
        s.closeAllConnections();
        s.close();
      }
    },
  };
}
module.exports = { start, cases };
