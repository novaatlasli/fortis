"""界面操作测试：选择控件、长按菜单、录音手势、归类。用法：python3 build.py && python3 test/ui.py（SHOTS=目录 可存截图）"""
import json, os, pathlib, tempfile
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent; H = (ROOT / 'dist/index.html').read_text(); D = os.environ.get('SHOTS', tempfile.mkdtemp()) + '/u_'; got = {}; errs = []
def put(k, *v): got[k] = v[0] if len(v) == 1 else v; print(k, *v)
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
    bx=g.locator('[data-press=ev][data-id=z1]').bounding_box(); g.mouse.move(bx['x']+100,bx['y']+15); g.mouse.down(); w(500); sh('press'); g.mouse.up(); w(400); g.click('#press button:has-text("推迟 1 小时")'); w(50); put('推迟', g.evaluate("S.agenda.find(x=>x.id=='z1').time")); sh('undo'); g.click('#undo button'); put('撤销', g.evaluate("S.agenda.find(x=>x.id=='z1').time"))
    fb=g.locator('#fab').bounding_box(); X,Y=fb['x']+29,fb['y']+29
    g.mouse.move(X,Y); g.mouse.down(); w(300); w(700); sh('hold'); g.mouse.move(300,560); sh('holdT'); g.mouse.move(80,560); sh('holdC'); g.mouse.move(X,Y); g.mouse.up(); g.wait_for_timeout(100); w(1600); g.wait_for_timeout(200); sh('res'); put('归类', g.evaluate('modal&&modal.rows.map(x=>x.kind+":"+rowTitle(x)).join(" / ")'))
    if g.evaluate('!!modal'): g.click('[data-act=vOpen][data-r="0"]'); w(50); sh('res2'); g.click('[data-act=vSave]'); w(100); put('保存', g.evaluate("JSON.stringify([S.agenda.length,S.logs[today()]])"))
    g.evaluate("window.__ab=0"); g.mouse.move(X,Y); g.mouse.down(); w(300); w(700); g.mouse.move(80,560); g.mouse.up(); w(100); put('取消', g.evaluate('[window.__ab,modal,Rec.on].join()'))
    g.mouse.move(X,Y); g.mouse.down(); g.mouse.up(); w(900); sh('tap'); g.click('[data-rec=cancel]')
    g.mouse.move(X,Y); g.mouse.down(); g.mouse.move(60,500,steps=5); g.mouse.up(); w(50); put('拖动', g.evaluate('JSON.stringify([S.settings.fabSide,S.settings.fabY])')); 
    g.evaluate("V.tab='plan';V.planSub='set';render();scrollTo(0,0)"); w(50); sh('set'); g.evaluate("scrollTo(0,420)"); sh('set2'); g.evaluate("S.previewBand=BANDS.find(b=>b.dark).id;render();scrollTo(0,300)"); sh('dark')
    g.click('.nav [data-tab=agenda]'); g.click('[data-act=agAdd]'); w(100); g.click('#modal .pkf[data-t=remind] [data-pk]'); w(100); sh('dk2'); g.evaluate('modal=null;drawModal()'); g.click('.nav [data-tab=today]'); w(50); sh('home'); g.evaluate('scrollTo(0,900)'); sh('home2')
    # 0.4.2：滑动时页面不能被撑宽；只有当天清单会动；改类别；贴边；长按菜单；权限引导
    g.evaluate("S.previewBand=null;V.tab='agenda';V.agDate=null;render();scrollTo(0,0)"); w(50); cd=c.new_cdp_session(g); ty=g.evaluate("document.querySelector('#day').getBoundingClientRect().top+120"); box="[innerWidth,document.documentElement.scrollWidth,Math.round(document.querySelector('.nav-in').getBoundingClientRect().bottom)].join()"
    def drag(x0,x1,end='touchEnd',y=ty):
        cd.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x0,'y':y}]})
        for i in range(1,11): cd.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x0+(x1-x0)*i/10,'y':y}]})
        g.wait_for_timeout(60); m=g.evaluate(box); cd.send('Input.dispatchTouchEvent',{'type':end,'touchPoints':[]}); g.wait_for_timeout(350); w(500); return m
    rest=g.evaluate(box); m1=drag(300,120); d1=g.evaluate('diffDays(today(),agDate())'); m2=drag(80,280); d2=g.evaluate('diffDays(today(),agDate())'); drag(80,280); d3=g.evaluate('diffDays(today(),agDate())'); drag(300,120,'touchCancel'); d4=g.evaluate('diffDays(today(),agDate())')
    put('滑动', m1==rest and m2==rest, d1, d2, d3, d4, g.evaluate("document.querySelectorAll('.daypane').length"))
    g.evaluate('V.agDate=null;render()'); drag(300,120,y=g.evaluate("document.querySelector('.page-title').getBoundingClientRect().top+10")); a=g.evaluate('diffDays(today(),agDate())'); g.evaluate("V.tab='plan';V.planSub='food';render();scrollTo(0,0)"); drag(300,120,y=640); s1=g.evaluate('V.planSub'); drag(110,320,y=640); s2=g.evaluate('V.planSub'); g.evaluate("V.planSub='phase';render()"); drag(110,320,y=640); drag(300,120,y=640); s3=g.evaluate('V.planSub'); g.evaluate("V.planSub='ex';render();scrollTo(0,900)"); drag(300,120,y=640); s4=g.evaluate("V.planSub==='special' && Math.abs(document.querySelector('#day').getBoundingClientRect().top-12)<3"); put('栏目滑动', a, s1, s2, s3, s4)
    g.evaluate("V.agDate=addDays(today(),40);V.tab='agenda';render()"); put('远日期', g.evaluate("document.querySelector('.day-strip .on').dataset.d===agDate() && document.querySelector('.day-strip .chip').textContent.startsWith('今天')")); g.evaluate("V.agDate=null;render()")
    g.evaluate("openVoice('肩膀有点疼')"); ks=[]
    for k in ['event','food','water','mem','body']:
        g.evaluate("modal.open=0;drawModal()"); g.click(f'[data-act=vKind][data-k={k}]'); w(20); ks.append(g.evaluate("modal.rows[0].kind+':'+(modal.rows[0].part||modal.rows[0].text||modal.rows[0].ml||modal.rows[0].r&&(modal.rows[0].r.title||modal.rows[0].r.name))"))
    put('改类别', ' '.join(ks)); g.evaluate("openVoice('嗯嗯')"); g.evaluate("modal.rows=[];drawModal()"); g.click('[data-act=vAdd]'); put('手动添加', g.evaluate("modal.rows.length+modal.rows[0].text")); g.evaluate("modal=null;drawModal()")
    fb=g.locator('#fab').bounding_box(); X,Y=fb['x']+29,fb['y']+29; l=X<195; g.mouse.move(X,Y); g.mouse.down(); g.mouse.move(X+(-30 if l else 30),Y,steps=4); g.mouse.up(); w(50); k1=g.evaluate("S.settings.fabDock"); fb=g.locator('#fab').bounding_box(); g.mouse.click(fb['x']+9,fb['y']+30); w(400); put('贴边', k1, g.evaluate("S.settings.fabDock"), g.evaluate('Rec.on'))
    g.evaluate("S.agenda.push({id:'w1',title:'羽毛球',date:today(),time:'19:00',end:'',repeat:'daily',days:[],remind:10,note:''});render()")
    menu=lambda kind,i:g.evaluate(f"(()=>{{const m=PRESS.{kind}('{i}');return m.map(x=>x[0]).join('/')}})()"); put('菜单', menu('ev','w1')); put('计划菜单', menu('base','bed'))
    g.evaluate("PRESS.base('bed').find(x=>x[0]==='删除')[2]()"); h1=g.evaluate("!!document.querySelector('[data-press=base][data-id=bed]')"); g.click('#undo button'); put('删除计划项', h1, g.evaluate("!!document.querySelector('[data-press=base][data-id=bed]')"))
    g.evaluate("PRESS.ev('w1').find(x=>x[0]==='复制一项')[2]()"); put('复制一项', g.evaluate("S.agenda.slice(-1)[0].repeat+(S.agenda.slice(-1)[0].id!=='w1')"))
    put('引导', g.evaluate("""['huawei','xiaomi','samsung','google'].map(m=>{Base.diag={maker:m,brand:m,battery:true};return bgOk()}).join()+','+(()=>{Base.diag={maker:'huawei',battery:false};Dev.set('bg');return bgOk()&&!JSON.stringify(S).includes('bgOk')})()"""))
    kinds=lambda t,k:g.evaluate(f"[].concat(toKind({{kind:'event',r:{{title:'x'}},src:'{t}'}},'{k}')).map(x=>x.kind==='water'?'水'+x.ml:x.r.name).join('+')"); put('改成饮食', kinds('中午12点吃鸡胸100克和米饭一碗','food'), kinds('今天晚上七点吃牛排和沙拉','food'), kinds('番茄炒蛋盖饭','food'))
    put('改过的字', g.evaluate("toKind({kind:'mem',text:'明天下午三点交报告',src:'嗯嗯'},'event').r.time"))
    g.evaluate("V.agDate=null;render();scrollTo(0,0)"); y=g.evaluate("document.querySelector('#day').getBoundingClientRect().top+120"); P=lambda t,*p:cd.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':[{'x':a,'y':b_,'id':i} for i,(a,b_) in enumerate(p)]})
    P('touchStart',(300,y)); [P('touchMove',(300-i*12,y)) for i in range(1,8)]; P('touchStart',(216,y),(100,y+40)); P('touchMove',(210,y),(110,y+40)); P('touchEnd'); g.wait_for_timeout(400); w(500); put('两指', g.evaluate("document.querySelector('#day').style.transform+document.querySelectorAll('.daypane').length"))
    g.evaluate("scrollTo(0,150)"); y0=g.evaluate('scrollY'); P('touchStart',(300,500)); [P('touchMove',(300-i*12,500)) for i in range(1,6)]; [P('touchMove',(240-i*6,500-i*25)) for i in range(1,9)]; g.wait_for_timeout(60); put('斜滑不滚动', g.evaluate('scrollY')==y0); P('touchEnd'); g.wait_for_timeout(400); w(500); g.evaluate("V.agDate=null;render()")
    g.evaluate("openPress(document.querySelector('[data-press=ev][data-id=w1]'))"); drag(300,120); put('菜单打开时不翻页', g.evaluate('diffDays(today(),agDate())')); g.evaluate("document.querySelector('#press')?.remove();PRESS.ev('w1').find(x=>x[0]==='提醒方式')[2]()"); put('提醒方式', g.evaluate("!!document.querySelector('#modal .pkf[data-t=remind].open')")); g.evaluate("modal=null;drawModal()")
    sv=lambda js:(g.evaluate(f"openVoice('x');modal.rows=[{js}];drawModal();voiceSave()"), g.wait_for_timeout(50), g.evaluate("(()=>{const r=(modal?'拦下':'已存')+$('#toast').textContent;modal=null;drawModal();return r})()"))[2]
    put('保存校验', sv("{kind:'food',meal:'l',r:{name:' ',kcal:'',p:''}}"), sv("{kind:'water',ml:-500}"), sv("{kind:'mem',tier:'daily',text:' '}"), sv("{kind:'mem',tier:'daily',text:' '},{kind:'water',ml:200}"))
    b.close()
want = {'日期': '12月30日 周三', '重复': 'weekly3,5', '推迟': '16:00', '撤销': '15:00', '归类': 'event:开会 / body:肩部不适 / food:番茄炒蛋 / food:米饭 / water:500 ml', '取消': '1,,false', '滑动': (True, 1, 0, -1, -1, 0), '栏目滑动': (0, 'rule', 'food', 'food', True), '远日期': True, '改类别': 'event:肩膀有点疼 food:肩膀有点疼 water:250 mem:肩膀有点疼 body:肩', '手动添加': '1嗯嗯', '贴边': (True, False, False),
  '菜单': '编辑/重复/提醒方式/跳过这一次/复制一项/复制文字/删除全部', '计划菜单': '编辑/推迟 1 小时/提醒方式/跳过这一天/删除', '删除计划项': (False, True), '复制一项': 'oncetrue', '引导': 'false,false,true,true,true', '改过的字': '15:00', '两指': '0', '斜滑不滚动': True, '菜单打开时不翻页': 0, '提醒方式': True, '保存校验': ('拦下请填写食物名称', '拦下请填写饮水量', '拦下没有可保存的内容', '已存已保存 1 项')}
bad = {k: got.get(k) for k, v in want.items() if got.get(k) != v}
assert not bad and not errs, (bad, errs)
print(f'共 {len(want)} 项，全部通过，没有脚本错误')
