"""离线识别和提醒计算的测试。用法：python3 build.py && python3 test/parse.py"""
import pathlib
from playwright.sync_api import sync_playwright
HTML = (pathlib.Path(__file__).resolve().parent.parent / 'dist/index.html').read_text()
# 今天固定为 2026-12-26 周六 16:00。每项：标题|日期|开始|结束|重复|星期|提醒|结束日期
C = {
 '明天下午3点，开会提前10分钟提醒': ['开会|2026-12-27|15:00||once||10|'],
 '明天下午三点开会提前10分钟提醒': ['开会|2026-12-27|15:00||once||10|'],
 '每周一三5早上7点跑步': ['跑步|2026-12-28|07:00||weekly|135|10|'],
 '每周1,3,5早上7点跑步': ['跑步|2026-12-28|07:00||weekly|135|10|'],
 '每周三晚上七点打球': ['打球|2026-12-30|19:00||weekly|3|10|'],
 '今天晚上8点开会，提前19分钟提醒': ['开会|2026-12-26|20:00||once||19|'],
 '今天晚上八点和同学视频，提前半小时提醒': ['和同学视频|2026-12-26|20:00||once||30|'],
 '今天晚上8点和同学视频，提前一个半小时提醒我': ['和同学视频|2026-12-26|20:00||once||90|'],
 '后天上午十点半去图书馆还书': ['去图书馆还书|2026-12-28|10:30||once||10|'],
 '明天早上8点提醒我吃药': ['吃药|2026-12-27|08:00||once||0|'],
 '晚上12点睡觉': ['睡觉|2026-12-27|00:00||once||10|'],
 '今晚12点半看比赛': ['看比赛|2026-12-27|00:30||once||10|'],
 '明天凌晨1点抢票': ['抢票|2026-12-27|01:00||once||10|'],
 '下周三下午2点到4点，在图书馆，和小组讨论': ['和小组讨论|2026-12-30|14:00|16:00|once||10|'],
 '周五之前交论文': ['交论文|2027-01-01|||once||1440|'],
 '月底前把简历发给公司': ['简历发给公司|2026-12-31|||once||1440|'],
 '每个月15号交房租': ['交房租|2027-01-15|||monthly||10|'],
 '每两周周三打球': ['打球|2026-12-30|||biweekly|3|10|'],
 '每两周的周三晚上八点打球': ['打球|2026-12-30|20:00||biweekly|3|10|'],
 '明天3点开会，5点吃饭': ['开会|2026-12-27|15:00||once||10|', '吃饭|2026-12-27|17:00||once||10|'],
 '明天下午3点开会，提前一天提醒': ['开会|2026-12-27|15:00||once||1440|'],
 '提前两小时提醒我，明天下午3点开会': ['开会|2026-12-27|15:00||once||120|'],
 '明天上午10点，下午3点，各开一个会': ['开会|2026-12-27|10:00||once||10|', '开会|2026-12-27|15:00||once||10|'],
 '1月3号到5号出差': ['出差|2027-01-03|||once||10|2027-01-05'],
 '大后天早上九点半牙医，那个，不对，是十点': ['牙医|2026-12-29|10:00||once||10|'],
 '下下周一交开题报告，到时候提前两天提醒我': ['交开题报告|2027-01-04|||once||2880|'],
 '元旦那天早上八点升旗': ['升旗|2027-01-01|08:00||once||10|'],
 '三天后下午一点二十的火车去厦门': ['火车去厦门|2026-12-29|13:20||once||10|'],
 '工作日每天早上六点四十起床': ['起床|2026-12-26|06:40||weekdays||10|'],
 '明天10点多有个会，12点和同学吃饭': ['开会|2026-12-27|10:15||once||10|', '和同学吃饭|2026-12-27|12:00||once||10|'],
 '7点起床': ['起床|2026-12-27|07:00||once||10|'],
 '明天在家吃饭': ['在家吃饭|2026-12-27|||once||10|'],
 '明天下午三点在行政楼开会': ['在行政楼开会|2026-12-27|15:00||once||10|'],
 '12月31日晚上11点跨年': ['跨年|2026-12-31|23:00||once||10|'],
 '周末去爬山': ['去爬山|2026-12-26|||once||10|'],
 '每周末打球': ['打球|2026-12-26|||weekly|60|10|'],
 '买5号电池': ['买5号电池|2026-12-26|||once||10|'],
 '三号教学楼开会': ['三号教学楼开会|2026-12-26|||once||10|'],
 '后天出发去北京，记得带身份证': ['出发去北京|2026-12-28|||once||10|'],
 '提前半天提醒我明天考试': ['考试|2026-12-27|||once||720|'],
 '每月1号和15号还信用卡': ['还信用卡|2027-01-01|||monthly||10|', '还信用卡|2027-01-15|||monthly||10|'],
 '两点半开会两点提醒我': ['开会|2026-12-27|14:30||once||30|'],
 '2027年1月5日下午3点答辩': ['答辩|2027-01-05|15:00||once||10|'],
 '下个月3号体检': ['体检|2027-01-03|||once||10|'],
 '周三周五晚上健身': ['健身|2026-12-30|||once||10|', '健身|2027-01-01|||once||10|'],
 '每周三周五晚上八点健身': ['健身|2026-12-30|20:00||weekly|35|10|'],
 '每天晚上十一点提醒我睡觉': ['睡觉|2026-12-26|23:00||daily||0|'],
 '晚上十点到十二点看比赛': ['看比赛|2026-12-26|22:00|00:00|once||10|'],
 '每周一到周三早上八点上课': ['上课|2026-12-28|08:00||weekly|123|10|'],
 '提醒我买药': ['买药|2026-12-26|16:30||once||0|'],
 '半小时后关火': ['关火|2026-12-26|16:30||once||0|'],
 '明天买牛奶，取快递': ['买牛奶|2026-12-27|||once||10|', '取快递|2026-12-27|||once||10|'],
}
n = 0
def ok(c, name, extra=''):
    global n; n += 1
    if not c: print('失败  ' + name, extra); raise SystemExit(1)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome'); c = b.new_context(timezone_id='Asia/Shanghai'); g = c.new_page()
    g.route('**/*', lambda r: r.fulfill(body=HTML, content_type='text/html') if r.request.url == 'https://localhost/' else r.abort())
    g.clock.install(time='2026-12-26T16:00:00+08:00'); g.goto('https://localhost/'); g.wait_for_selector('.nav button')
    bad = 0
    for t, want in C.items():
        got = g.evaluate("t => parseAgenda(t).map(x => [x.title, x.date, x.time, x.end, x.repeat, (x.days || []).join(''), x.remind, x.dateEnd || ''].join('|'))", t); n += 1
        if got != want: bad += 1; print('失败 ', t, '\n   得到', got, '\n   应为', want)
    ok(not bad, '识别', f'{bad} 句不对'); print(f'识别 {len(C)} 句，全部正确')
    g.evaluate("S.settings.reminders = {morning: false, train: false, stretch: false, bed: false}")
    def rem(ev, days=30): return g.evaluate("([ev, d]) => { S.baseEdit = {}; S.agenda = ev.map((e, i) => Object.assign({id: 'e' + i, title: 'X', date: today(), time: '15:00', repeat: 'once', days: [], remind: 10}, e)); return buildReminders(Date.now(), d).map(x => ymd(new Date(x.at)) + ' ' + fmt(new Date(x.at).getHours() * 60 + new Date(x.at).getMinutes()) + ' ' + x.title + '：' + x.body) }", [ev, days])
    r = rem([{'time': '16:05'}]); ok(r == ['2026-12-26 16:05 X：16:05'], '来不及提前的改为准时', r)
    r = rem([{'time': '16:30', 'remind': 19}]); ok(r == ['2026-12-26 16:11 X：16:30，19 分钟后开始'], '任意提前量', r)
    ok(g.evaluate("() => { S.agenda = [{id:'q',title:'X',date:today(),time:'16:05',repeat:'once',days:[],remind:10}]; const at = new Date(2026,11,26,15,55).getTime(); return buildReminders(Date.now(), 1, new Set(['q|2026-12-26|' + at])).length }") == 0, '提前提醒响过后不再补响')
    r = rem([{'repeat': 'daily', 'date': '2027-01-20'}]); ok(len(r) == 6 and r[0].startswith('2027-01-20 14:50'), '以后才开始的不提前响', r)
    r = rem([{'repeat': 'weekly', 'days': [0], 'skip': ['2026-12-27']}]); ok(r[0].startswith('2027-01-03'), '跳过的那次不响', r)
    r = rem([{'repeat': 'weekly', 'days': [3], 'time': '00:20', 'remind': 30}]); ok(r[0].startswith('2026-12-29 23:50'), '跨午夜落在前一天', r)
    r = rem([{'date': '2027-01-31', 'repeat': 'monthly', 'time': '09:00', 'remind': 0}], 70); ok([x[:10] for x in r] == ['2027-01-31', '2027-02-28'], '每月 31 号遇到小月', r)
    r = rem([{'repeat': 'biweekly', 'days': [3], 'date': '2026-12-30'}]); ok([x[:10] for x in r] == ['2026-12-30', '2027-01-13'], '每两周', r)
    r = rem([{'title': '交论文', 'date': '2027-01-01', 'time': '', 'remind': 1440, 'kind': 'deadline', 'note': '截止'}]); ok(r == ['2026-12-31 08:00 交论文：1/1截止'], '截止日前一天提醒', r)
    r = rem([{'date': '2027-02-08', 'remind': 20160}]); ok(r == ['2027-01-25 15:00 X：15:00，2 周后开始'], '提前两周，日期在 30 天以外', r)
    r = rem([{'date': '2027-01-03', 'dateEnd': '2027-01-05', 'time': ''}]); ok(len(r) == 1, '多天事项只提醒一次', r)
    ok(g.evaluate("['2027-01-03','2027-01-05','2027-01-06'].map(d => occurs(S.agenda[0], d)).join()") == 'true,true,false', '多天事项每天都显示')
    B = lambda edit: g.evaluate("e => { S.agenda = []; S.baseEdit = e; S.settings.reminders = {morning: true, train: true, stretch: true, bed: true}; return buildReminders(Date.now(), 1).map(x => fmt(new Date(x.at).getHours() * 60 + new Date(x.at).getMinutes()) + x.title) }", edit)
    r = B({}); ok(r[:4] == ['16:30到训练时间了', '22:30睡前拉伸', '23:00该上床了', '07:05早晨激活 10 分钟'], '每日提醒', r)
    r = B({'evening': {'hidden': True}}); ok('22:30睡前拉伸' not in r, '隐藏的计划项不响', r)
    r = B({'train': {'remind': 0}}); ok(len([x for x in r if x.startswith('16:30')]) == 2, '同一时刻不重复响', r)
    ok(g.evaluate("() => { S.agenda = []; S.baseEdit = {}; const w = S.settings.sleep; S.settings.sleep = '00:30'; const n = new Date(2026,11,27,0,5).getTime(); const r = buildReminders(n, 1).some(x => x.type === 'bed' && x.at === new Date(2026,11,27,0,30).getTime()); S.settings.sleep = w; return r }"), '零点后睡觉提醒还在')
    for t, w in {'10分钟后喝药，强提醒': '喝药|0|2', '明天9点强提醒我吃药': '吃药|0|2', '明天早上八点赶飞机，用强提醒': '赶飞机|10|2', '周三交房租，静默提醒': '交房租|10|0'}.items():
        ok(g.evaluate("t => parseAgenda(t).map(x => [x.title, x.remind, x.level].join('|')).join()", t) == w, '提醒方式：' + t)
    ok(g.evaluate("classifyLocal('明天下午3点去医院看膝盖疼').map(x => x.kind).join()") == 'event', '看医生记成日程')
    ok(g.evaluate("() => { const r = {date:'2027-01-03',dateEnd:'2027-01-05'}; evSet(r,'date','2027-01-10'); return r.dateEnd }") == '2027-01-12', '多天日程改开始日，结束日跟着移')
    r = B({'bed': {'remind': -1}}); ok(not any('床' in x for x in r), '单独关掉某一项', r)
    ok(g.evaluate("() => { modal = null; openAgendaCard([{title:'开会',date:today(),time:'20:00',end:'',repeat:'once',days:[],remind:19,note:''}]); return document.querySelector('.pkf[data-t=remind] .pkb b').textContent }") == '提前 19 分钟', '确认卡显示实际提前量')
    W = lambda t: g.evaluate("t => { const r = estimateMeal(t); return [r.water, r.items.map(x => x.name).join('，')] }", t)
    ok(W('喝了500毫升水和一杯美式') == [500, '美式'], '水计入饮水，不进饮食', W('喝了500毫升水和一杯美式')); ok(W('两杯水，半瓶矿泉水')[0] == 750, '杯和瓶', W('两杯水，半瓶矿泉水')); ok(W('水煮鱼和水果')[0] == 0, '水煮鱼不算水', W('水煮鱼和水果'))
    g.evaluate("modal = null; drawModal(); V.tab = 'today'; S.logs = {}; render()"); g.fill('#foodIn', '喝了两杯水和一杯牛奶'); g.click('[data-act=foodParse]'); g.click('[data-act=fSave]'); ok(g.evaluate("[S.logs[today()].water, S.logs[today()].food.length].join()") == '500,1', '一句话同时记饮水和饮食', g.evaluate("JSON.stringify(S.logs[today()])"))
    g.fill('#foodIn', '喝了300毫升水'); g.click('[data-act=foodParse]'); ok(g.evaluate("S.logs[today()].water") == 800 and g.evaluate('modal') is None, '只说喝水时直接记下')
    b.close()
print(f'共 {n} 项，全部通过')
