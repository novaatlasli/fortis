"""界面操作测试：选择控件、长按菜单、录音手势、归类。用法：python3 build.py && python3 test/ui.py（SHOTS=目录 可存截图）"""
import json, os, pathlib, tempfile
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent; H = (ROOT / 'dist/index.html').read_text(); D = os.environ.get('SHOTS', tempfile.mkdtemp()) + '/u_'; got = {}; errs = []
def put(k, *v): got[k] = v[-1] if len(v) == 1 else list(v); print(k, *v)
INIT="""window.SpeechRecognition=function(){this.start=()=>{};this.stop=()=>{this.onresult({results:[[{transcript:window.__say||'明天下午3点，开会提前19分钟提醒，中午吃了番茄炒蛋盖饭，喝了两杯水，肩膀有点疼'}]]});setTimeout(()=>this.onend(),10)};this.abort=()=>{window.__ab=1}};"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); c=b.new_context(viewport={'width':390,'height':844},timezone_id='Asia/Shanghai',has_touch=True,is_mobile=True); c.add_init_script(INIT); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); g.on('console',lambda m:m.type == 'error' and errs.append(m.text[:300]))
    g.route('**/*',lambda r:r.fulfill(body=H,content_type='text/html') if r.request.url=='https://localhost/' else r.abort()); g.clock.install(time='2026-12-26T14:20:00+08:00'); g.goto('https://localhost/'); g.wait_for_selector('.nav button')
    sh=lambda n:g.screenshot(path=D+n+'.png')
    w=lambda ms:(g.clock.run_for(ms),)
    g.click('.nav [data-tab=agenda]'); w(100); sh('ag')
    g.click('[data-act=agAdd]'); w(100); g.click('#modal .pkf[data-t=date] [data-pk]'); w(100); sh('date'); g.click('.cal [data-d="2026-12-30"]'); put('日期', g.inner_text('#modal .pkf[data-t=date] .pkb b'))
    g.click('#modal .pkf[data-t=time] [data-pk]'); w(100); g.evaluate("document.querySelectorAll('.wheel')[0].scrollTop=15*36"); g.wait_for_timeout(200); w(400); put('时间', g.inner_text('#modal .pkf[data-t=time] .pkb b'),g.evaluate('modal.rows[0].time')); sh('time')
    g.click('#modal .pkf[data-t=remind] [data-pk]'); w(50); g.click('.pkx [data-v=c]'); g.wait_for_timeout(100); g.evaluate("document.querySelectorAll('.wheel')[0].scrollTop=18*36"); g.wait_for_timeout(200); w(400); g.click('.pkx [data-l="2"]'); w(50); sh('rem'); put('提醒', g.evaluate('JSON.stringify(modal.rows[0])'))
    g.click('#modal .pkf[data-t=repeat] [data-pk]'); g.click('.pkx [data-v=weekly]'); w(50); g.click('.pkx [data-w="5"]'); w(400); sh('rep'); put('重复', g.evaluate('modal.rows[0].repeat+modal.rows[0].days'))
    g.fill('#modal [data-f=title]','打球'); g.click('#modal [data-act=agSave]'); w(100); put('存', g.evaluate('JSON.stringify(S.agenda.slice(-1))')); sh('ag2')
    g.evaluate("S.agenda.push({id:'z1',title:'与导师开会',date:today(),time:'15:00',end:'',repeat:'once',days:[],remind:10,note:'行政楼 402'});V.agDate=null;render();scrollTo(0,300)")
    bx=g.locator('[data-press=ev][data-id=z1]').bounding_box(); g.mouse.move(bx['x']+100,bx['y']+15); g.mouse.down(); w(500); sh('press'); g.mouse.up(); w(400); g.click('#press [data-i="1"]'); w(50); put('推迟', g.evaluate("S.agenda.find(x=>x.id=='z1').time")); sh('undo'); g.click('#undo button'); put('撤销', g.evaluate("S.agenda.find(x=>x.id=='z1').time"))
    fb=g.locator('#fab').bounding_box(); X,Y=fb['x']+29,fb['y']+29
    g.mouse.move(X,Y); g.mouse.down(); w(300); w(700); sh('hold'); g.mouse.move(300,560); sh('holdT'); g.mouse.move(80,560); sh('holdC'); g.mouse.move(X,Y); g.mouse.up(); g.wait_for_timeout(100); w(1600); g.wait_for_timeout(200); sh('res'); put('归类', g.evaluate('modal&&modal.rows.map(x=>x.kind+":"+rowTitle(x)).join(" / ")'))
    if g.evaluate('!!modal'): g.click('[data-act=vOpen][data-r="0"]'); w(50); sh('res2'); g.click('[data-act=vSave]'); w(100); put('保存', g.evaluate("JSON.stringify([S.agenda.length,S.logs[today()]])"))
    g.evaluate("window.__ab=0"); g.mouse.move(X,Y); g.mouse.down(); w(300); w(700); g.mouse.move(80,560); g.mouse.up(); w(100); put('取消', g.evaluate('[window.__ab,modal,Rec.on].join()'))
    g.mouse.move(X,Y); g.mouse.down(); g.mouse.up(); w(900); sh('tap'); g.click('[data-rec=cancel]')
    g.mouse.move(X,Y); g.mouse.down(); g.mouse.move(60,500,steps=5); g.mouse.up(); w(50); put('拖动', g.evaluate('JSON.stringify([S.settings.fabSide,S.settings.fabY])')); 
    g.evaluate("V.tab='plan';V.planSub='set';render();scrollTo(0,0)"); w(50); sh('set'); g.evaluate("scrollTo(0,420)"); sh('set2'); g.evaluate("S.previewBand=BANDS.find(b=>b.dark).id;render();scrollTo(0,300)"); sh('dark')
    g.click('.nav [data-tab=agenda]'); g.click('[data-act=agAdd]'); w(100); g.click('#modal .pkf[data-t=remind] [data-pk]'); w(100); sh('dk2'); g.evaluate('modal=null;drawModal()'); g.click('.nav [data-tab=today]'); w(50); sh('home'); g.evaluate('scrollTo(0,900)'); sh('home2')
    b.close()
want = {'日期': '12月30日 周三', '重复': 'weekly3,5', '推迟': '16:00', '撤销': '15:00', '归类': 'event:开会 / body:肩部不适 / food:番茄炒蛋 / food:米饭 / water:500 ml', '取消': '1,,false'}
bad = {k: got.get(k) for k, v in want.items() if got.get(k) != v}
assert not bad and not errs, (bad, errs)
print(f'共 {len(want)} 项，全部通过，没有脚本错误')
