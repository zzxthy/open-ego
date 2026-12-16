"""Rebuild the read-only review workbook from this checkout's measured reports.

Optional documentation tool: Python 3.10+, openpyxl 3.x. No network, macros,
formulas, external workbook links or operating-system account lookups.
"""
import argparse
import csv
import hashlib
import json
import os
import re
import tempfile
import unicodedata
from collections import Counter
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter as col
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.worksheet.page import PageMargins

HERE = Path(__file__).resolve().parent.parent
REPORTS = HERE / "reports"
NAV = "总览"
NAVY, TEAL, BLUE = "122E46", "087D7E", "1E61B3"
INK, MUTED, PAPER = "1A3047", "48617B", "F2F7FB"
WHITE, RED, GOLD = "FFFFFF", "A33732", "956309"
SOFT = {NAVY:"E7EFF6", TEAL:"DEF5EE", BLUE:"E5F0FF", RED:"FDECE9", GOLD:"FFF3D7"}
BLOCKED = {"未提供", "显式拒绝", "受限或未提供", "受限/未验"}
PARTIAL = {"部分验证", "部分实现", "限定实现"}
GOOD = {"范围内实现", "本机验收通过", "已提供入口", "通过"}
FLAGS = BLOCKED | PARTIAL | GOOD
STATUS = {"features":"实施状态", "sdk":"接口状态", "tests":"验收状态"}
FOOT = "Open Ego     /     Windows x64     /     本机验证，不是官方对照"
state_names = dict(home="首页", overview="概览", running="运行", waiting="等待",
                   manual="人工接管", notice="提前交还", resumed="恢复", finished="完成")
sources = {}


def need(condition, message):
    if not condition:
        raise ValueError(message)


def read(name):
    need(re.fullmatch(r"[\w-]+\.(json|csv)", name), "Bad report name")
    f = REPORTS / name
    need(not f.is_symlink() and f.resolve().parent == REPORTS.resolve(), "Linked report")
    raw = f.read_bytes()
    sources[name] = hashlib.sha256(raw).hexdigest()
    text = raw.decode("utf-8-sig")
    if name.endswith(".json"):
        return json.loads(text)
    return list(csv.DictReader(text.splitlines()))


def item(f):
    return read(f + ".json")


def clean(value):
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        return value
    text = str(value)
    need(len(text) <= 30000 and not re.search(r"(?i)(?:[A-Z]:[\\/]+Users[\\/]|BEGIN [^\n]*PRIVATE KEY|Authorization:\s*Bearer\s+\S+)",text), "Private or oversized field")
    return text


def glyphs(text):
    return sum(2 if unicodedata.east_asian_width(c) in "WFA" else 1 for c in str(text))


def fill(color):
    return PatternFill("solid", fgColor=color)


def cell(ws, row, j, value, bg=WHITE, color=INK, bold=False, size=10, center=False, target=None, wrap=True):
    c = ws.cell(row, j)
    value = clean(value)
    if isinstance(value, str):
        # Literal strings, including any user-facing text starting with = or +.
        c.value = value
        c.data_type = "s"
    else:
        c.value = value
    if target:
        c.hyperlink = Hyperlink(ref=c.coordinate, location=target, display=str(value))
    c.font = Font(name="Microsoft YaHei UI", size=size, bold=bold, color=color, underline="single" if target else None)
    c.fill = fill(bg)
    c.alignment = Alignment(vertical="center", horizontal="center" if center else "left",
                            wrap_text=wrap, indent=0 if center else 1)
    return c


def banner(ws, r, left, right, value, bg, color, bold=True, size=11, target=None, center=False):
    if right > left:
        ws.merge_cells(start_row=r, start_column=left, end_row=r, end_column=right)
    return cell(ws, r, left, value, bg, color, bold, size, center=center, target=target)


def surface(ws, widths, tone=BLUE):
    ws.sheet_view.showGridLines = False
    ws.sheet_view.zoomScale = 85
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.sheet_properties.tabColor = tone
    ws.sheet_format.defaultRowHeight = 28
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[col(i)].width = w
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A3
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_margins = PageMargins(left=.30, right=.30, top=.50, bottom=.48, header=.20, footer=.20)
    ws.oddFooter.left.text = FOOT
    ws.oddFooter.right.text = "&P / &N"


def table(wb, title, subtitle, headings, widths, body, *, tone=BLUE, pins=1, target_for=None):
    ws = wb.create_sheet(title)
    surface(ws, widths, tone)
    n = len(headings)
    banner(ws,1,1,n-1, "OPEN EGO    /    " + title, NAVY, WHITE, True, 15)
    banner(ws,1,n,n, "返回总览", TEAL, WHITE, target="'总览'!A1", center=True)
    banner(ws,2,1,n, subtitle, SOFT[tone], tone, False, 10)
    for i,h in enumerate(headings,1):
        cell(ws,3,i,h,tone,WHITE,True,10,center=True)
    ws.freeze_panes = col(pins+1) + "4"
    ws.row_dimensions[1].height = 40
    ws.row_dimensions[2].height = 32
    ws.row_dimensions[3].height = 29
    ws.print_title_rows = "1:3"
    ws.print_title_cols = "A:" + col(pins)
    for r, row in enumerate(body, 4):
        need(len(row)==n, "Shape mismatch: "+title)
        lines = 1
        for i,(value,width) in enumerate(zip(row,widths),1):
            bg = PAPER if r%2 else WHITE
            color = NAVY if i==1 else INK
            if value in FLAGS:
                color = RED if value in BLOCKED else GOLD if value in PARTIAL else TEAL
                bg = SOFT[color]
            jump = target_for.get(value) if i==1 and target_for else None
            c=cell(ws,r,i,value,bg,color,bold=(i==1 or value in FLAGS),center=i==1 or value in FLAGS,target=jump)
            if isinstance(value,float):
                c.number_format="0.000"
            if isinstance(value,str):
                per=max(5,int((width-4)*.86))
                lines=max(lines,sum(max(1,(glyphs(s)+per-1)//per) for s in value.splitlines()))
        ws.row_dimensions[r].height = min(285,max(33,16*lines+11))
    ws.auto_filter.ref = f"A3:{col(n)}{len(body)+3}"
    ws.print_area = f"A1:{col(n)}{len(body)+3}"
    return ws


def overview(wb, summary, gate, history, trial, open_count, preview):
    ws = wb[NAV]
    surface(ws,[17,17,17,17,17,17,17,17],NAVY)
    ws.freeze_panes = "A4"
    ws.sheet_view.zoomScale = 90
    banner(ws,1,1,8,"OPEN EGO     /     WINDOWS   ·   内部验收工作簿",NAVY,WHITE,True,18)
    ws.row_dimensions[1].height=52
    banner(ws,2,1,8,summary["release"]+"     /     "+("临时预览，未结算" if preview else "同摘要本机实测")+"     /     "+gate["finished"][:19].replace("T"," ")+" UTC",TEAL,WHITE)
    banner(ws,3,1,8,"判定：未取得同机官方 Windows 样本。当前是独立实现，不用自动化通过率替代 EgoLite 全量对齐验收。",SOFT[GOLD],GOLD)
    ws.row_dimensions[3].height=38
    for start,number,label in [(1,67,"产品能力"),(3,79,"SDK 明细"),(5,32,"验收场景"),(7,24,"连续检查")]:
        banner(ws,5,start,start+1,number,SOFT[BLUE],BLUE,True,21,center=True)
        banner(ws,6,start,start+1,label,SOFT[BLUE],BLUE,False,11,center=True)
    ws.row_dimensions[4].height=9
    ws.row_dimensions[5].height=40
    banner(ws,7,1,8,"点击下方表名可跳转。各表均可筛选，右上角返回总览。清单口径不同，请勿相加。",PAPER,MUTED,False)
    f,s,t=summary["features"],summary["sdk"],summary["scenarios"]
    links=[
        ("待核对", f"{open_count} 条未完全同义或有条件的记录。含不同口径的交叉项，不是独立缺陷数量。",GOLD),
        ("功能清单",f"范围内实现 {f['范围内实现']}　部分实现 {f['部分实现']}　受限或未提供 {f['受限或未提供']}。",TEAL),
        ("SDK对照",f"提供入口 {s['已提供入口']}　限定 {s['限定实现']}　明确拒绝 {s['显式拒绝']}　未提供 {s['未提供']}。",TEAL),
        ("验收场景",f"本机验收通过 {t['本机验收通过']}　部分验证 {t['部分验证']}　受限或未验 {t['受限/未验']}。",TEAL),
        ("门禁记录",f"同一构建连续 {len(gate['steps'])} 道检查。耗时取实际记录，包括编译、真实窗口、临时宿主、打包和审计。",BLUE),
        ("交互与恢复","24 项桌面交互、11 项观察与动作恢复、4 项 SDK 新行为、2 项宿主发现。只列成功的本机目标。",BLUE),
        ("图像与动效",f"本项目上版与本版 {history['views']} 对原生状态、{history['targets']} 个控件、{history['measuredTimings']} 组动效。没有官方样本。",BLUE),
        ("并发与耐久",f"当前构建 {round(trial['durationMs']/60000)} 分钟，{len(trial['heartbeats'])} 个心跳；不以历史成功替代本版。" if trial else "同摘要耐久尚无完成记录。",BLUE),
        ("补充实测","Windows 辅助功能、宿主协议、预览与撤销、密文传递、离线更新回退及移除恢复。",BLUE),
        ("证据清单","逐份核对生成工作簿所用的本地报告摘要。数据来自同级 reports 目录，无外部数据连接。",NAVY),
    ]
    for r,(title,desc,tone) in enumerate(links,8):
        banner(ws,r,1,2,title,SOFT[tone],tone,target=f"'{title}'!A1",center=True)
        banner(ws,r,3,8,desc,WHITE if r%2 else PAPER,INK,False)
        ws.row_dimensions[r].height=36
    banner(ws,18,1,8,"仍需授权或实机资源",NAVY,WHITE)
    for r,line in enumerate([
        "01  界面与手势：同版本 Windows 客户端、同 DPI 和窗口；实体键鼠、输入法、读屏与多显示器。",
        "02  业务与服务：获批的业务沙箱、模型和外部宿主会话；不把测试替身、目录互传当作云服务接通。",
        "03  发行与平台：正式签名、安装升级和其他设备另验。未提供凭据迁移、通用调试或防护规避能力。",
    ],19):
        banner(ws,r,1,8,line,PAPER,MUTED,False)
        ws.row_dimensions[r].height=31
    banner(ws,23,1,8,"构建 SHA-256   "+summary["build"],SOFT[NAVY],NAVY,False,10)
    ws.row_dimensions[22].height=9
    ws.print_area="A1:H23"
    ws.page_setup.fitToHeight=1

CASE_NAMES = {
    "W": [
        "扫光、暗角、终态淡出及控制层移除", "悬停延迟、分组与受保护页缩略图", "清理排除当前、固定、等待与本人页面",
        "三种入口卸载固定页，重开保留标签身份", "地址栏选择、去敏复制和键盘行为", "同资料迁移、任务页保护、排序与末页策略",
        "独立管理器权限、排序和头像重编码", "Chromium 与 Firefox 压缩书签预览、撤回、过期取消", "单独预览历史并保留后续正常访问",
        "Windows DPAPI、独立选择、加密版本与恢复材料保护", "锁定、错 PIN、修改 PIN、暂停、另一资料手动合并", "较新版本阻断覆盖，解绑保留两端",
        "自有 Chromium MV3 阅读样式经同意后真实加载", "第二份资料不取得扩展或样式", "跨进程重开、更新重审、回退与移除",
        "侧栏重开焦点、预览、演示模式禁止真实模型", "右键经过 Chromium 到达菜单，去敏内容只入草稿", "逐字显示、复制时机和减少动态效果",
        "个人页面默认不共享，显式逐页授权后可撤销", "跨窗传递、未保存编辑和票据防重用", "不同资料与任务页禁止越界传递",
        "临时编号、标签组色、阴影和地址尾部拖动", "两种窗宽的八个固定页、方向键定位与确认", "添加或导入、符号选择，目标明确后仍不自动写入",
    ],
    "R": [
        "快照丢回包，仅复核一次", "持续超时停止，不误报为验证", "两次读取之间接管，不发第二次观察",
        "点击已执行但回执丢失，交还后禁止重放", "读取超时期间出现验证，停在原标签", "表格回包丢失，重新核验后只读原页",
        "具名本地提取前检查失败，不访问网络", "接管废止在途表格结果", "表格持续读取失败，不弹验证提示",
        "等待迟到的同一份回执，不重复点击", "过期输入在隔离页拒绝执行",
    ],
    "G": ["多匹配等待与严格操作分流", "DOM、载入与有界静默期", "导航未提交超时，保留原页编辑", "定向寻址、第五页提示和轮次状态"],
    "H": ["Codex CLI 空白配置发现及移除", "OpenCode CLI 空白配置发现及移除"],
}
STEPS = [
    "编译与类型", "单元测试", "浏览器和窗口端到端", "本机 SDK 契约", "接管、输入与语义", "首次设置与 Windows UIA",
    "动效和控件命中", "软件渲染复跑", "桌面与导入", "本机加密目录", "第一方阅读样式", "本机助手",
    "单页授权和标签传递", "观察恢复与防止动作重放", "SDK 增量", "临时宿主、MCP 清单与只读计数", "资料重启和双目录迁移",
    "四档 DPI 复核", "并发与回收", "双任务焦点压力", "内部便携包", "逐文件校验", "组件核验、离线部署与回退", "原始计划映射",
]
EXTRA = ["desktop-alignment","vault-e2e","extensions-e2e","assistance","tab-consent",
         "read-recovery","sdk-current","host-discovery"]


def checks(build):
    result = []
    for name in EXTRA:
        suite = item(name)
        need(suite["status"]=="passed" and suite["build"]==build, "Mismatch: "+name)
        for i, t in enumerate(suite["tests"]):
            need(t["pass"], "Failed case: "+name)
            k = "H0"+str(i+1) if name=="host-discovery" else t["name"][:3]
            n = int(k[1:])
            label = CASE_NAMES[k[0]][n-1]
            proof = t.get("proof") or t.get("evidence") or {x:t[x] for x in ("host","version","discovered","removed")}
            # Keep measurements and booleans only. Never copy fixture strings or free text.
            excerpt = [f"{x}: {str(v).lower()}" for x,v in proof.items() if isinstance(v,(bool,int,float))]
            if k.startswith("H"):
                excerpt.insert(0, "CLI "+t["version"])
            if k=="W17":
                need(not proof["injectedEvent"] and not proof["physicalPopupShown"],"W17 receipt differs")
                excerpt=["右键按放与菜单事件已到达；不显示系统菜单。", "阻断场景 5，草稿写入 0。"]
            if k=="W20":
                excerpt.insert(0,"双实窗；拖放为合成事件。")
            detail="  ·  ".join(excerpt[:5]) or "复合记录，详见该项原始 JSON。"
            result.append([k,label,"通过",detail,name+".json"])
    result.sort(key=lambda x: ("WRGH".index(x[0][0]), int(x[0][1:])))
    need([r[0] for r in result]==[f"{k}{i:02}" for k in "WRGH" for i in range(1,len(CASE_NAMES[k])+1)],"Unexpected check ids")
    return result


def supporting(release, build):
    def match(report_name, source=None):
        data = item(report_name)
        need(data["status"]=="passed" and data["build"]==build, "Evidence mismatch: "+report_name)
        if source:
            file = HERE/source
            need(file.is_file() and not file.is_symlink() and file.resolve().is_relative_to(HERE), "Unsupported source")
            need(data["source"]==hashlib.sha256(file.read_bytes()).hexdigest(),"Test changed: "+report_name)
        return data
    records=[]
    native=match("accessibility-window","tools/accessibility-window.cjs")
    labels=["home","overview","waiting","manual","running","cancelled"]
    need([f["label"] for f in native["frames"]]==labels, "Accessibility state order")
    need(native["withdrawn"]==dict(hidden=True,inert=True,locked=True,staleDenied=True), "Inactive controls")
    need([(a["keyboardActivations"],a["tabCheck"]) for a in native["keyboard"]]==[(1,False),(1,True),(1,True),(1,False)],"Keyboard decisions")
    for f,name in zip(native["frames"],["首页","空间概览","等待人工","人工接管","交还后运行","停止后"]):
        layer=f["label"] in labels[2:5]
        items=[r for r in f["rows"] if r["label"] in ("任务控制","接管","交还并继续","停止")]
        need(f["overlayVisible"]==layer and len(items)==(3 if layer else 0), "Control exposure")
        need(all(r["enabled"] and r["control"] and not r["offscreen"] for r in items),"Disabled task control")
        effect="控件："+ "、".join(r["label"] for r in items) if items else "任务控制不在可访问树中"
        records.append(["Windows UIA",name,"通过",f"窗口树 {f['elements']} 项，抽查 {len(f['rows'])} 项。{effect}。","本机隔离窗口，不代表实体键鼠、读屏或前台焦点。","accessibility-window.json"])
    step=native["handoff"]
    need(step["sameNativePage"] and step["manualBeforeReturn"] and step["completedLoads"]==1,"Handoff navigation")
    records.append(["Windows UIA","同一浏览器标签","通过","键盘事件打开任务、接管、交还、停止各一次。接管与交还均验证正反向 Tab，停止后过期消息被拒。","只对本机测试页注入；页面确认由夹具完成。","accessibility-window.json"])
    wire=match("host-protocol","tools/host-readonly.cjs")
    agent=match("host-application","tools/host-readonly.cjs")
    need([i["host"] for i in wire["hosts"]]==["codex","opencode"],"Unexpected MCP hosts")
    for h in wire["hosts"]:
        need(h["pass"] and h["ready"] and h["handshakes"]>0 and h["lists"]>0 and h["calls"]==0,"Host evidence")
        records.append(["宿主协议",h["host"]+" "+h["version"],"通过",f"实际 MCP 初始化 {h['handshakes']} 次、请求工具清单 {h['lists']} 次。","此步只发现清单，未调用工具。Codex 后续单独实测。","host-protocol.json"])
    need([(s["state"],s["total"]) for s in agent["observed"]]==[("none",0),("running",1),("waiting",1),("manual",1),("cancelled",1)],"Unexpected state counts")
    need(not agent["mutationCount"] and not agent["views"] and all(agent[k] for k in ["personalHidden","otherClientHidden","unpairedDenied","revocationDenied","defaultBuildOnly","oversizeRejected","unknownOperationDenied"]),"Unexpected MCP access")
    records.append(["宿主协议","独立客户端 → 应用","通过","仅返回本客户端已授权任务的计数。空、运行、等待、人工、停止共 5 次；越界读取拒绝，修改次数为 0。","Node 客户端经 stdio、CLI 和本机管道；并非第三方宿主调用。","host-application.json"])
    actual=match("host-codex-"+build[:10],"tools/host-readonly.cjs")
    need(actual["host"]=="codex" and actual["version"]==wire["hosts"][0]["version"],"Wrong host")
    need(actual["driver"]==hashlib.sha256((HERE/"tools/host-codex.cjs").read_bytes()).hexdigest(),"Codex test changed")
    need(actual["toolCalls"]==dict(runtime=2,summary=7,denied=2) and actual["observations"]==agent["observed"],"Codex calls")
    need(all(actual[k] for k in ["revoked","samePage","ownerOnly","unpairedDenied","isolated","ephemeral","exited"]),"Codex scope")
    need(not any(actual[k] for k in ["modelTurns","providerRequests","mutations","views","queued"]),"Codex side effect")
    records.append(["真实宿主调用","Codex · 只读版本","通过",f"临时上下文各 1 次。版本 {actual['replies'][0]['version']}，修订 {build[:10]}，SDK 1。","直接走应用服务器协议，未启动模型回合。",actual["name"]])
    records.append(["真实宿主调用","Codex · 计数与拒绝","通过","配对任务计数 5 次；未配对和撤销后各拒绝 1 次。检查在原任务、原标签上完成，状态没有意外变化。","任务由夹具建立，不代表模型自主完成业务。",actual["name"]])
    desktop=match("desktop-alignment")
    firefox=next(t["proof"] for t in desktop["tests"] if t["name"].startswith("W08"))
    need([firefox[k] for k in ["compressedImported","compressedDropped","compressedUndone"]]==[1,2,1],"Firefox backup counts")
    need(all(firefox[k] for k in ["firefoxJSONLZ4","malformedReplacementDenied","cancelledReplacementRevoked","latePickerIgnored","fixturePicker"]),"Firefox backup checks")
    records.append(["迁移","Firefox 压缩书签","通过","合成 JSONLZ4 导入 1 条，过滤 2 条，撤回 1 条。换成损坏文件、取消选择或延迟回调均不能提交旧预览。","隔离的文件选择夹具；无真实 Firefox 导出。","desktop-alignment.json"])
    chrome=match("chromium-interop","tools/chromium-interop.cjs")
    need(chrome["product"]=="Chrome" and chrome["normalizedByBrowser"] and chrome["localPageRequests"]==1,"Chrome interop")
    need([chrome[k] for k in ["imported","foldersRetained","datesRetained","duplicatesOnRetry","undone"]]==[3,2,3,3,3],"Chrome migration")
    records.append(["迁移","Chrome "+chrome["version"],"通过","浏览器重写合成样本，导入 3 条、保留 2 层级路径、再导入去重 3 条、撤回 3 条。","未触碰用户资料，未使用原厂导出菜单。","chromium-interop.json"])
    moz=match("mozilla-interop","tools/mozilla-interop.cjs")
    need(moz["lz4Version"]=="1.10.0" and len(moz["results"])==7,"Wrong public input set")
    need([r["imported"] for r in moz["results"]]==[9,2,5,3,5,3,3],"Unexpected migration result")
    for row in moz["results"]:
        need(row["leafs"]==row["dropped"]+row["imported"] and row["imported"]==row["undone"]==row["folders"]==row["dates"],"Lost public bookmark")
        need(not row["additionalOnRetry"] and not row["remaining"],"Retry or cleanup failed")
        need([b["mode"] for b in row["blocks"]]==["default","fast","HC"] and all(b["sameBytes"] and b["truncatedRejected"] for b in row["blocks"]),"Compressed sample")
        records.append(["Mozilla 样本",row["name"],"通过",f"{row['leafs']} 条叶记录，保留路径及时间 {row['imported']} 条、过滤 {row['dropped']} 条。重复导入新增 0，撤回 {row['undone']} 条。","官方公开测试 JSON，另用本机 LZ4 压缩 3 次。并非实际浏览器备份。","mozilla-interop.json"])
    vault=match("vault-transfer","tests/vault-transfer.cjs")
    need([s["revision"] for s in vault["stages"]]==[2,3,4,4] and vault["transferred"]==[2,1,1],"Encrypted transfer")
    need(vault["stages"][1]["wrongRecoveryRejected"] and not vault["stages"][1]["implicitWrites"],"Unexpected import")
    records.append(["同步","同一 Windows 用户，4 个进程","通过","两份独立本机资料。转移 2、1、1 个密文文件，版本 2 → 3 → 4 → 4。错误的恢复密钥被拒，关联不会自动写入。","手动移交，不是云端或两台物理机。","vault-transfer.json"])
    trans=match("portable-transition")
    setup=match("offline-setup","tools/manage-win.cjs")
    need(trans["release"]==setup["release"]==release and trans["previous"]==setup["old"],"Release transition")
    need(trans["transition"]==[setup["old"],release,setup["old"]] and trans["realSelectorUntouched"] and not trans["projectSigned"],"Current selected version")
    need(all(trans[k] for k in ("wrongSignerRefused","interruptedUpdateKeptPrevious","signedButInconsistentManifestRefused","fixtureDataIdentical")),"Transition checks")
    need(setup["versionCount"]==2 and setup["health"]=={"packaged":True,"renderer":True,"views":1},"Deployment check")
    need(setup["bytes"]==item("components")["package"]["totalBytes"],"Application size")
    records.append(["分发","两个真实应用目录","通过"," → ".join(trans["transition"]),"临时签名验证，不是发行证书。","portable-transition.json"])
    items=["仅预览不安装；错误的确认摘要无效","并发安装被独占锁拒绝","初版离线复制和选择","目录中的未知文件阻止移除","已安装文件变化阻止升级","复制完毕后中断仍保留旧选择","过期方案不能继续切换","复用暂存内容，打包程序自检","双向回退只切换应用","可逆移除单独保留资料标记","恢复时保留两个版本及完整摘要"]
    need(len(items)==len(setup["checks"]),"Setup count")
    for i,v in enumerate(items,1):
        records.append(["分发",f"目录管理 {i:02}","通过",v,"仅在隔离目录；无系统注册或彻底卸载。","offline-setup.json"])
    return records


def make(preview=False):
    summary,gate,package=item("summary"),item("validation"),item("package-win")
    build=summary["build"]
    need(gate["status"]=="passed" and gate["buildDigest"]==build and len(gate["steps"])==24, "Run verify:all first")
    need(package["tag"]==summary["release"]==gate["release"] and summary["releaseMatchesBuild"], "Different release")
    need(re.fullmatch(r"[0-9a-f]{64}",build) and package["tag"].endswith(build[:10]),"Different build")
    history=item("visual-history-"+build[:10])
    need(history["build"]==build and history["kind"]=="open-ego-previous-only","Require independent previous-build comparison")
    need(history["matchedRetake"] and history["officialReference"]=="not-available" and history["status"]=="measured-not-approved", "Need a matched retake, not an official reference")
    paired=item("visual-review-"+build[:10])
    need(paired["build"]==build and paired["status"]=="passed" and not paired["officialReference"] and paired["measurement"]["images"]==64, "Missing offline review")
    need(paired["comparison"]==sources["visual-history-"+build[:10]+".json"], "Stale offline review")
    rows={k:read(k+".csv") for k in STATUS}
    expect={"features":[f"F{i:02}" for i in range(1,68)],"sdk":[f"S{i:02}" for i in range(1,75)]+[f"D{i:02}" for i in range(1,6)],"tests":[f"T{i:02}" for i in range(1,33)]}
    for k in rows:
        need([r["编号"] for r in rows[k]]==expect[k], "Register mismatch: "+k)
        need(dict(Counter(r[STATUS[k]] for r in rows[k]))==summary["scenarios" if k=="tests" else k],"Count mismatch")
    if not preview:
        need(summary["releaseSoak"] and summary["releaseSoak"]["status"]=="passed","Require finished hour-long trial")
        trial=item("load-aligned")
        need(trial["status"]=="passed" and trial["build"]==build and trial["durationMs"]>=3600000,"Trial mismatch")
        need(trial["heartbeats"] and len(trial["heartbeats"])>=200 and all(not x["queueDepth"] and x["views"]==5 for x in trial["heartbeats"]),"Queue or view issue")
        need(not any(trial[k] for k in ["focusChanges","clipboardCalls","domBlur","finalTracked","finalViews"]),"Cleanup or focus issue")
    else:
        trial=None
    wb=Workbook()
    wb.active.title=NAV
    wb.properties.creator="Open Ego"
    wb.properties.lastModifiedBy="Open Ego"
    wb.properties.title="Open Ego  /  本地交付审查"
    wb.properties.subject=package["tag"]
    jumps={}
    work=[]
    mappings = [
        ("features","功能清单","能力","交付说明与差距","本地证据标识"),
        ("sdk","SDK对照","入口","边界","参考场景"),
        ("tests","验收场景","场景","限制及后续","证据"),
    ]
    for k,title,label,boundary,ref in mappings:
        for i,r in enumerate(rows[k],4):
            flag=r[STATUS[k]]
            need(flag in FLAGS,"Unknown disposition")
            if flag in GOOD:
                continue
            code=r["编号"]
            jumps[code]=f"'{title}'!A{i}"
            work.append([code,title,r[label],flag,r[boundary],r[ref]])
    table(wb,"待核对","筛选实施边界；点击编号跳到对应原始条目。不同表可能描述同一个限制，不作去重缺陷统计。",
          ["编号","来源","事项","状态","当前边界与待验条件","对应证据或场景"],[10,15,32,20,76,37],work,tone=GOLD,target_for=jumps)
    for key,title,note,widths,order in [
        ("features","功能清单","验收按本地授权范围判定；原计划是目标，不是通过凭据。",[10,17,35,20,68,35,28,24,60],
         ["编号","模块","能力","实施状态","交付说明与差距","本地证据标识","主入口","原计划验收","原完成条件"]),
        ("sdk","SDK对照","74 个公开映射项与 5 个管理项。属性、句柄、拒绝与未提供均单列；不声称兼容全部官方签名。",[10,41,18,14,55,58,25,56],
         ["编号","入口","接口状态","检查","实测","边界","参考场景","参考定义"]),
        ("tests","验收场景","32 项计划级判定。通过用例不能替代缺失的真实环境或许可。",[10,34,19,67,54,44,60],
         ["编号","场景","验收状态","实测或判断","限制及后续","证据","原判定标准"]),
    ]:
        table(wb,title,note,order,widths,[[r[k] for k in order] for r in rows[key]],pins=2,tone=TEAL)
    stages=[]
    for i,t in enumerate(gate["steps"],1):
        need(t["passed"] and t["exit"]==0,"Failed verification step")
        stages.append([i,STEPS[i-1],"通过",t["elapsedMs"]/1000,t["script"],"、".join(x["file"] for x in t["artifacts"]) or "只读复核，不产生新报告"])
    table(wb,"门禁记录","单次连续执行；编译摘要在启动、打包与结束时核验。另行运行的整小时检查不计入这 24 步。",
          ["顺序","项目","结果","耗时 / 秒","执行入口","原始产物"],[10,30,12,17,50,63],stages)
    table(wb,"交互与恢复","证据来自本机隔离示例、临时宿主配置。未将模拟模型、合成拖放或菜单截获计作真实用户操作。",
          ["编号","检查","结果","关键观测（详见原始记录）","记录文件"],[10,50,13,63,35],checks(build))
    visual=[]
    for run in history["runs"]:
        motion=run["motion"]
        for frame in run["frames"]:
            geometry=frame["geometry"]
            visual.append([str(run["dpi"])+"%",state_names[frame["id"]],frame["metric"]["pixels"],frame["metric"]["atLeast12"],
                           frame["metric"]["percentAtLeast12"],sum(g["state"]=="measured" for g in geometry),
                           max((g.get("maxAbsDip",0) for g in geometry),default=0),
                           sum(g.get("sameHit") is False for g in geometry),
                           "visual-"+build[:10]+"/"+str(run["dpi"])+"/"+frame["id"]+".png"])
    need(len(visual)==32,"Unexpected visual set")
    table(wb,"图像与动效",f"本项目两个版本对照，非官方样本。通道差 ≥12/255。共 {history['measuredTimings']} 组动效，缓动或时长变化 {history['changedTimings']}，缺失 {history['missingTimings']}。原图相对 reports 目录。",
          ["缩放","状态","总像素","达阈值像素","占比 / %","控件数","最大差 / DIP","命中变化","实测图像"],[11,16,17,18,15,13,18,15,50],visual)
    quick=item("load-quick")
    need(quick["status"]=="passed" and quick["build"]==build,"Wrong quick measurement")
    metrics=[]
    for report,tag in [(quick,"快测"),(trial,"耐久")]:
        if not report:
            continue
        for m in report["measurements"]:
            metrics.append([tag,m["concurrency"],len(m["samples"]),m["p50"],m["p95"],m["maxMiB"],"多进程工作集总和，不是独占内存"])
    repeat=item("load-comparison")
    need(repeat["build"]==build and repeat["observations"]==270,"Wrong repeat measurement")
    samples=[item("load-repeat-"+str(i)) for i in range(1,4)]
    for i,m in enumerate(repeat["measurements"]):
        for j,sample in enumerate(samples):
            need(sample["status"]=="passed" and sample["build"]==build,"Wrong repeat run")
            raw=sample["measurements"][i]
            need(raw["p95"]==m["retestP95"][j] and raw["maxMiB"]==m["retestPeakMiB"][j],"Wrong serial metric")
            metrics.append([f"串行 {j+1}",m["concurrency"],len(raw["samples"]),raw["p50"],raw["p95"],raw["maxMiB"],
                            "本版耐久同时在运行 · 每档 30 次"])
        flags=("时延 " if m["review"] else "")+("工作集" if m["reviewPeak"] else "")
        metrics.append(["串行摘要",m["concurrency"],90,"",m["medianP95"],max(m["retestPeakMiB"]),
                        f"三轮 P95 中位数，较最早基线 {m['deltaPercent']:+.1f}% · 峰值取三轮最高。" +
                        (" 超过 20% 复查线："+flags if flags else "")])
    pair_name="load-pair-"+build[:10]
    if not preview or (REPORTS/(pair_name+".json")).exists():
        comparison=item(pair_name)
        need(comparison["build"]==build and comparison["status"]=="checked-not-approved","Incomplete performance check")
        need([v["phase"] for v in comparison["phases"]]==["during","after"],"Missing paired phase")
        for name,expected in comparison["inputs"].items():
            read(name)
            need(expected==sources[name],"Paired measurement changed")
        for p in comparison["phases"]:
            period="耐久中" if p["phase"]=="during" else "耐久后"
            for r in p["rows"]:
                for tag,key in [("上版","start"),("本版","end")]:
                    side="before" if key=="start" else "after"
                    note=f"三轮中位数 · 私有字节峰值 {r['peakPrivateMiB'][key]} MiB，单次最大耗时 {max(r['worstMs'][side])} ms"
                    if key=="end":
                        note+=f"。P95 较上版 {r['p95Ms']['percent']:+.1f}%"
                        if any(r[k]["review"] for k in ["p95Ms","peakWorkingSetMiB","peakPrivateMiB"]):
                            note+=" · 超过复查线"
                    metrics.append([period+"·"+tag,r["concurrency"],90,r["p50Ms"][key],r["p95Ms"][key],r["peakWorkingSetMiB"][key],note])
    if trial:
        metrics.extend([["心跳",i+1,h["active"],h["delayMs"],h["probeMs"],h["workingSetMiB"],
                         f"视图 {h['views']}  ·  队列 {h['queueDepth']}  ·  读取恢复 {h['recovered']}"] for i,h in enumerate(trial["heartbeats"])])
    table(wb,"并发与耐久","各行按样本组区分：固定页、三轮复测、交错对照与耐久心跳。20% 为复核线，不据中位数排除尾部抖动。单位：毫秒、MiB。",
          ["样本组","并发或序号","样本量或活跃数","P50 或调度迟到","P95 或观察耗时","工作集 / MiB","记录说明"],
          [18,18,22,22,23,19,55],metrics)
    table(wb,"补充实测","补充检查与前述条目有交叉。摘要均基于当前构建；样本出处、界限及原始记录单列。",
          ["领域","样本或状态","结果","实际观察","边界","原始记录"],[19,32,13,66,42,40],supporting(package["tag"],build))
    overview(wb,summary,gate,history,trial,len(work),preview)
    table(wb,"证据清单","只读输入的 SHA-256；相对本工作簿所在 reports 目录。工作簿本身和 review-integrity 不参与循环引用。",
          ["序号","输入文件","内容 SHA-256"],[12,50,91],[[i,k,v] for i,(k,v) in enumerate(sorted(sources.items()),1)],tone=NAVY)
    wb.active=0
    return wb,summary

def signature(w):
    def norm(x):
        if isinstance(x,float):
            return round(x,7)
        return None if x=="" else x
    return [[sheet.title,sheet.freeze_panes,sheet.auto_filter.ref,
             [[(norm(c.value),c.hyperlink.location if getattr(c,"hyperlink",None) else None)
                for c in row] for row in sheet.iter_rows()]] for sheet in w]


def verify(raw, original):
    with ZipFile(BytesIO(raw)) as parts:
        for name in parts.namelist():
            need("externalLinks" not in name and not name.endswith(".bin"),"Unexpected active data")
            if name.endswith(".rels"):
                need(b'TargetMode="External"' not in parts.read(name),"External hyperlink")
    restored=load_workbook(BytesIO(raw))
    need(len(restored.worksheets)==11 and signature(restored)==signature(original), "Workbook cells or navigation changed")
    for page in restored:
        for row in page.iter_rows():
            for c in row:
                need(c.data_type not in ("f","e"),"Formula or error in workbook")
                if getattr(c,"hyperlink",None):
                    target=c.hyperlink.location
                    need(target and "!" in target and not c.hyperlink.target,"Invalid internal link")
                    target_page,ref=target.split("!",1)
                    need(bool(restored[target_page.strip("'")][ref].value),"Broken internal link")


def run():
    parser=argparse.ArgumentParser()
    parser.add_argument("--preview",action="store_true")
    parser.add_argument("--verify",action="store_true")
    args=parser.parse_args()
    need(not (args.preview and args.verify),"Choose preview or verify")
    need(REPORTS.is_dir() and REPORTS.resolve().parent==HERE and not REPORTS.is_symlink(),"Reports path")
    wb,summary=make(args.preview)
    if args.preview:
        base=Path(os.environ['LOCALAPPDATA'])/'OpenEgoDev'/'qa'
        need(base.is_dir() and not base.is_symlink() and base.resolve()==base,"QA path")
        dest=Path(tempfile.mkdtemp(prefix="run-book-",dir=base))/"Preview.xlsx"
    else:
        dest=REPORTS/("Open-Ego-Review-"+summary["release"]+".xlsx")
    need(not dest.is_symlink(),"Link not allowed")
    if dest.exists() or args.verify:
        verify(dest.read_bytes(),wb)
    else:
        out=BytesIO();wb.save(out);verify(out.getvalue(),wb)
        for name,prior in sources.items():
            need(hashlib.sha256((REPORTS/name).read_bytes()).hexdigest()==prior,"Source changed while preparing review")
        with dest.open("xb") as handle:
            handle.write(out.getvalue())
        verify(dest.read_bytes(),wb)
    print(json.dumps({"workbook":dest.name, "preview":args.preview, "sheets":len(wb.worksheets),
                      "registers":[67,79,32], "checks":41, "supplemental":wb["补充实测"].max_row-3, "evidence":len(sources),
                      "bytes":dest.stat().st_size,"sha256":hashlib.sha256(dest.read_bytes()).hexdigest()}))


if __name__=="__main__":
    run()
