"""数据底层的自动测试：在浏览器里跑内容层，用 Python 的 SQLite 和一个假的 GitHub 顶替手机外壳和网络。
用法：python3 build.py && python3 test/base.py"""
import base64, hashlib, json, os, pathlib, re, shutil, sqlite3, subprocess, tempfile
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
HTML = (ROOT / 'dist/index.html').read_text()
TMP = pathlib.Path(tempfile.mkdtemp())

class Phone:
    """一台假手机：数据库文件、偏好存储、密钥库。"""
    def __init__(self, name): self.file = TMP / (name + '.db'); self.con = None; self.prefs = {}; self.secrets = {}; self.fail_open = False; self.fail_exec = False; self.notes = []; self.ls = {}
    def call(self, plugin, method, a):
        a = a or {}
        try: return {'ok': getattr(self, plugin + '_' + method, lambda a: {})(a) or {}}
        except Exception as e: return {'err': str(e)}
    def FortisDb_open(self, a):
        if self.fail_open: raise Exception('模拟打不开')
        self.con = sqlite3.connect(self.file, isolation_level=None); return self.FortisDb_info(a)
    def FortisDb_info(self, a): return {'version': self.con.execute('PRAGMA user_version').fetchone()[0], 'bytes': self.file.stat().st_size, 'backups': 0, 'lastBackup': '', 'recovered': ''}
    def FortisDb_backup(self, a): return self.FortisDb_info(a)
    def FortisDb_exec(self, a):
        if self.fail_exec: raise Exception('模拟写入失败')
        self.con.execute('BEGIN')
        try:
            for s in a['statements']: self.con.execute(s['sql'], s.get('args') or [])
            if a.get('version'): self.con.execute(f"PRAGMA user_version = {a['version']}")
            self.con.execute('COMMIT')
        except Exception: self.con.execute('ROLLBACK'); raise
    def FortisDb_query(self, a):
        c = self.con.execute(a['sql'], a.get('args') or []); n = [d[0] for d in c.description]; return {'rows': [dict(zip(n, r)) for r in c.fetchall()]}
    def FortisNative_secretSet(self, a): self.secrets[a['key']] = a['value']
    def FortisNative_secretGet(self, a): return {'value': self.secrets.get(a['key'], '')}
    def FortisNative_diag(self, a): return {'phone': 'samsung SM-G9910', 'android': '14', 'sdk': 34, 'shell': '0.4.1', 'build': 50, 'webview': '140.0', 'ramGb': 7.3, 'freeGb': 60.2, 'notify': True, 'exact': True, 'battery': False}
    def Preferences_get(self, a): return {'value': self.prefs.get(a['key'])}
    def Preferences_set(self, a): self.prefs[a['key']] = a['value']
    def LocalNotifications_checkPermissions(self, a): return {'display': 'granted'}
    def Reminders_put(self, a): self.notes.append(a)
    def Reminders_setAll(self, a): self.sched = a['list']
    def Reminders_log(self, a): return {'list': []}
    def App_getInfo(self, a): return {'version': '0.4.1'}
    def Filesystem_stat(self, a): raise Exception('没有文件')

class GitHub:
    def __init__(self): self.files = {}; self.puts = []
    def handle(self, route):
        r = route.request; path = r.url.split('/contents/')[1].split('?')[0]; raw = 'raw' in r.headers.get('accept', '')
        if r.headers.get('authorization') != 'Bearer good': return route.fulfill(status=401, body='{}')
        sha = lambda t: hashlib.sha1(t).hexdigest(); cur = self.files.get(path)
        if r.method == 'PUT':
            b = json.loads(r.post_data)
            if (sha(cur) if cur else None) != b.get('sha'): return route.fulfill(status=409, body='{}')
            self.files[path] = base64.b64decode(b['content']); self.puts.append(path); return route.fulfill(status=200, body=json.dumps({'content': {'sha': sha(self.files[path])}}))
        if cur is not None: return route.fulfill(status=200, body=cur if raw else json.dumps({'sha': sha(cur), 'size': len(cur)}))
        kids = [p for p in self.files if p.startswith(path + '/')]
        return route.fulfill(status=200, body=json.dumps({'entries': [{'path': p} for p in kids]})) if kids else route.fulfill(status=404, body='{}')

INIT = """(() => { const P = {}; for (const p of ['FortisDb','FortisNative','Preferences','LocalNotifications','App','Reminders','Filesystem','Speech','Haptics','Share'])
  P[p] = new Proxy({}, { get: (t, m) => m === 'addListener' ? () => ({ remove() {} }) : async a => { const r = await window.__call(p, m, a || {}); if (r.err) throw new Error(r.err); return r.ok; } });
  window.Capacitor = { isNativePlatform: () => true, Plugins: P }; })();"""
n = 0
def ok(c, name, extra=''):
    global n; n += 1; print(('通过  ' if c else '失败  ') + name, '' if c else extra)
    if not c: raise SystemExit(1)

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path='/usr/bin/google-chrome'); gh = GitHub(); errs = []
    def start(ph, seed=None):
        ctx = br.new_context(viewport={'width': 390, 'height': 844}, locale='zh-CN'); pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        ctx.expose_function('__call', ph.call); ctx.add_init_script(INIT); ctx.route('**/*', lambda r: r.abort()); ctx.route('https://localhost/', lambda r: r.fulfill(body=HTML, content_type='text/html')); ctx.route('https://api.github.com/**', gh.handle)
        ls = dict(ph.ls); ls.update(seed or {})
        ctx.add_init_script('(()=>{ if (sessionStorage.x) return; sessionStorage.x=1; const o=' + json.dumps(ls) + '; for (const k in o) localStorage.setItem(k,o[k]); })()')
        pg.goto('https://localhost/'); pg.wait_for_selector('.nav button'); pg.wait_for_timeout(250); return pg
    def stop(ph, pg): pg.evaluate('Store.flush()'); ph.ls = pg.evaluate('Object.assign({}, localStorage)'); pg.context.close(); ph.con and ph.con.close(); ph.con = None

    # 旧版本存档：60 天记录、日程、令牌
    old = {'v': 1, 'settings': {'wake': '06:40', 'sleep': '23:00', 'train': '16:30', 'start': '2026-12-09', 'studyMin': 50, 'breakMin': 2, 'reminders': {'morning': False}, 'syncToken': 'good', 'syncRepo': 'novaatlasli/fortis-data'},
           'levels': {'neck': 1}, 'logs': {f'2026-{10 + i // 30}-{i % 30 + 1:02d}': {'sets': {'a': {'lvl': 1, 'reps': [8, 7, 6]}}, 'type': 'pushA', 'done': True, 'water': 1500, 'food': [{'id': f'f{i}', 'name': '米饭', 'kcal': 230, 'p': 5}]} for i in range(60)},
           'agenda': [{'id': 'e1', 'title': '开会', 'date': '2026-12-25', 'time': '10:15', 'repeat': 'once', 'remind': 10}, {'id': 'e2', 'title': "引号'和\"表情🏸", 'date': '2026-12-26', 'repeat': 'weekly', 'days': [1, 3]}],
           'weekly': {'2026-12-14': {'weight': 69}}, 'tests': {'0': {'pushup': 10}}, 'levelHistory': [], 'created': '2026-12-09T00:00:00Z', 'lastSync': 1}
    a = Phone('a'); pg = start(a, {'fortis.v1': json.dumps(old)})
    S = pg.evaluate('S'); ok(pg.evaluate('Store.mode') == 'db', '数据库打开', pg.evaluate('Store.note'))
    ok(S['logs'] == old['logs'] and S['agenda'] == old['agenda'] and S['settings']['wake'] == '06:40' and S['weekly'] == old['weekly'], '旧存档完整搬进数据库')
    ok(a.con.execute('SELECT COUNT(*) FROM logs').fetchone()[0] == 60, '记录按天分行')
    dump = '\n'.join(a.con.iterdump()); ok('good' not in dump and a.secrets['syncToken'] == 'good' and S['settings']['syncToken'] == 'good', '令牌不进数据库，存进密钥库')
    ok('good' not in pg.evaluate("localStorage.getItem('fortis.v1')") and 'good' not in a.prefs['fortis.v1'], '旧存档里的明文令牌已清除')
    before = a.con.total_changes; pg.evaluate('addWater(250)'); pg.evaluate('Store.flush()'); ok(a.con.total_changes - before <= 4, '改一处只写相关的行', str(a.con.total_changes - before))
    pg.evaluate("S.agenda = S.agenda.filter(x => x.id !== 'e1'); save()"); stop(a, pg)
    pg = start(a); ok(pg.evaluate('S.logs[today()].water') == 250 and pg.evaluate('S.agenda.map(x => x.id)') == ['e2'], '重启后改动还在，删除也生效')
    # 写入失败后能补上
    a.fail_exec = True; pg.evaluate('addWater(250)'); pg.wait_for_timeout(150); a.fail_exec = False; pg.evaluate('Store.flush()'); ok(json.loads(a.con.execute("SELECT json FROM logs WHERE json LIKE '%waterLog%'").fetchone()[0])['water'] == 500, '写入失败的改动下次补上')
    stop(a, pg)
    # 数据库暂时打不开
    a.fail_open = True; pg = start(a); ok(pg.evaluate('Store.mode') == 'temp' and pg.evaluate('Object.keys(S.logs).length') == 0, '打不开时用临时本'); pg.evaluate('addWater(300)')
    pg.evaluate("S.agenda.push({id:'e9',title:'临时',date:'2026-12-30'}); save()"); stop(a, pg); a.fail_open = False
    pg = start(a); ok(pg.evaluate('[Object.keys(S.logs).length, S.logs[today()].water, S.agenda.map(x => x.id).join()]') == [61, 800, 'e2,e9'], '恢复后临时本并回，原有数据不丢', str(pg.evaluate('S.logs[today()]')))
    ok(pg.evaluate("localStorage.getItem('fortis.v1.temp')") is None, '临时本只并一次')

    # 日期从今天算，不受正在看的那天影响
    ok(pg.evaluate("(()=>{ const d = addDays(today(), 1); return [parseAgenda('明天下午三点开会', today(), d)[0].date === d, parseAgenda('三点开会', today(), d)[0].date === d, parseAgenda('今天晚上八点视频', today(), d)[0].date === today()].join() })()") == 'true,true,true', '说“明天”按今天算')
    # 记忆
    J = lambda s: pg.evaluate('(async () => { ' + s + ' })()')
    J("await Mem.add({tier:'core', text:'对花生过敏的朋友叫小林'}); await Mem.add({tier:'stage', text:'准备三月的羽毛球男单比赛', starts:'2026-12-23', ends:'2027-03-10'}); await Mem.add({tier:'stage', text:'已经过期的事', starts:'2026-01-01', ends:'2026-02-01'});")
    ok(J("try { await Mem.add({tier:'stage', text:'没有日期'}); return 0 } catch (e) { return 1 }") == 1, '阶段记忆必须有起止日期')
    r = J("return await Mem.propose([{op:'add',tier:'core',text:'喜欢早起'},{op:'add',tier:'daily',text:'今天打了两小时球'},{op:'finish',mem:'x'},{op:'edit',mem:'没有',text:'x'}])")
    ok(r['applied'] == 1 and r['pending'] == 1 and len(r['refused']) == 2, 'Eva 写永久记忆要先确认，日常直接写，其他操作拒绝', str(r))
    ok(J("return (await Mem.list('core')).length") == 1, '确认前不生效')
    J("const p = await Mem.pending(); await Promise.all([Mem.decide(p[0].id, true), Mem.decide(p[0].id, true)])"); ok(J("return (await Mem.list('core')).length") == 2, '确认后生效，连点两次只写一条')
    J("const m = (await Mem.list('daily'))[0]; await Mem.propose([{op:'edit', mem:m.id, tier:'core', text:'常打球'}])"); ok(J("return (await Mem.pending()).length") == 1, '日常改成永久也要确认')
    J("const m = (await Mem.list('stage')).find(x => x.text.includes('羽毛球')); await Mem.edit(m.id, {text:'准备三月十日的羽毛球男单比赛'})")
    lg = J("return await Mem.log(0)"); e = [x for x in lg if x['op'] == 'edit'][0]; ok('准备三月的' in e['before'] and e['actor'] == 'user', '修改前的内容留在改动记录里')
    ctx = J("return await Mem.context('2026-12-24')"); ok('【永久】' in ctx and '2027-03-10' in ctx and '已到期' in ctx, '每次对话带上永久和阶段两层'); ok(J("return (await Mem.due('2026-12-24')).length") == 1, '到期的阶段记忆能查出来')
    J("await Mem.say('user','我明天下午三点要去取快递，顺便买日抛隐形眼镜','c1'); await Mem.say('eva','已记下：明天 15:00 取快递','c1'); await Mem.say('user','Watched the BWF World Tour Finals','c1')")
    s = lambda q: J(f"return (await Mem.search({json.dumps(q)})).map(x => x.text)")
    ok(len(s('快递')) == 2 and len(s('镜')) == 1 and len(s('隐形眼镜')) == 1 and len(s('world tour')) == 1 and s('不存在的词') == [], '中英文、单字检索'); ok('隐形' in s('我上次说要买什么眼镜来着')[0], '整句提问也能找到相关原话', str(s('我上次说要买什么眼镜来着')))
    ok(s('" OR * NEAR( -') == [], '特殊符号不会让检索出错')
    for q in ["DELETE FROM messages", "UPDATE messages SET text='x'", "DELETE FROM memories", "DELETE FROM memory_log"]:
        ok(J(f"try {{ await DB.run([{{sql:{json.dumps(q)}}}]); return 0 }} catch (e) {{ return 1 }}") == 1, '拦下：' + q)
    ok(J("const a = (await Mem.search('快递')).length; await DB.run([{sql:'DELETE FROM fts'}]); await Mem.reindex(); return a === (await Mem.search('快递')).length") is True, '索引删掉后能重建')
    J("const m = await Mem.add({tier:'daily', text:'很久以前的小事'}); await DB.run([{sql:'UPDATE memories SET updated = 1 WHERE id = ?', args:[m.id]}]); await DB.putKv('memDaily', null); await Mem.daily()")
    ok(J("return (await Mem.search('很久以前'))[0].status") == 'archived', '满 30 天的日常记忆归档，仍能搜到')

    # 同步
    ok(pg.evaluate('Sync.now(S)')['ok'] and gh.puts == ['data/fortis.json'], '没设口令时只传训练数据'); ok(b'good' not in gh.files['data/fortis.json'], '上传内容里没有令牌')
    ok(pg.evaluate("Sync.setPass(S, '一段够长的口令 2026')") is False, '首次设置口令'); r = pg.evaluate('Sync.now(S)'); ok(r['ok'], '加密同步', str(r))
    blob = b''.join(v for k, v in gh.files.items() if k.startswith('private/')); ok(all(w.encode() not in blob for w in ['花生', '快递', '羽毛球']) and '一段够长'.encode() not in blob, '云端只有密文'); print('      云端文件：', ', '.join(sorted(gh.files)))
    k = len(gh.puts); pg.evaluate('Sync.now(S)'); ok(len(gh.puts) == k, '没有变化就不重复上传', str(gh.puts[k:]))
    ok('不一致' in J("try { await Sync.setPass(S, '错误的口令啊啊啊') } catch (e) { return e.message }"), '口令错误能识别')
    raw = a.secrets['dataKey']; ok(J(f"const o = await Sync.seal('{raw}','private/a.enc','x'); try {{ await Sync.unseal('{raw}','private/b.enc',o); return 0 }} catch (e) {{ return 1 }}") == 1, '密文换了文件名就解不开')

    # 第二台手机：不能悄悄覆盖云端
    b = Phone('b'); p2 = start(b); ok(p2.evaluate('Store.mode') == 'db', '全新安装，数据库打开', p2.evaluate('Store.note')); p2.evaluate("S.settings.syncToken = 'good'; save()"); r = p2.evaluate('Sync.now(S)'); ok(r.get('code') == 'choose' and len(json.loads(gh.files['data/fortis.json'])['logs']) == 61, '新手机不会把云端记录冲掉', str(r))
    p2.evaluate("syncTap()"); p2.wait_for_selector('[data-act=pullDo]'); p2.evaluate("Sync.setPass(S, '一段够长的口令 2026')"); p2.wait_for_timeout(1500); p2.click('[data-act=pullDo]'); p2.wait_for_timeout(1200)
    ok(p2.evaluate('Object.keys(S.logs).length') == 61 and p2.evaluate("(async()=>(await Mem.search('快递')).length)()") == 2, '第二台手机完整恢复，包括加密部分')
    p2.evaluate("(async()=>{ await Mem.say('user','第二台手机说的话','c2'); S.logs[today()].water = 999; save(); await Store.flush(); })()"); ok(p2.evaluate('Sync.now(S)')['ok'], '第二台手机上传')
    pg.evaluate("(async()=>{ await Mem.say('user','第一台手机说的话','c1'); })()"); r = pg.evaluate('Sync.now(S)'); ok(r.get('code') == 'choose', '两台都改过时让作者选'); r = pg.evaluate('Sync.now(S, {overwrite: true})'); ok(r['ok'], '选择覆盖', str(r))
    ok(pg.evaluate("(async()=>(await Mem.search('手机说的话')).length)()") == 2, '对话两边合并，不会丢')

    # 恢复之后，之前排好的定时上传不能把旧数据传上去
    e = Phone('e'); p5 = start(e); p5.evaluate("window.setTimeout = (f => (fn, t) => f(fn, t === 90000 ? 1500 : t))(window.setTimeout); S.settings.syncToken = 'good'; save()"); cloud = gh.files['data/fortis.json']
    p5.evaluate("pullOpen(false)"); p5.wait_for_selector('[data-act=pullDo]'); p5.click('[data-act=pullDo]'); p5.wait_for_timeout(3000); ok(len(json.loads(gh.files['data/fortis.json'])['logs']) == 61 and p5.evaluate('Object.keys(S.logs).length') == 61, '恢复后云端不会被旧数据盖掉'); gh.files['data/fortis.json'] = cloud
    # 导入带 lastSync 的旧备份，不能当成同一台
    f = Phone('f'); p6 = start(f); p6.evaluate("modal = {kind:'import', data: {logs: {'2026-12-01': {sets: {}}}, lastSync: 5, settings: {}}}; drawModal()"); p6.click('[data-act=doImport]'); p6.evaluate("S.settings.syncToken = 'good'"); ok(p6.evaluate('Sync.now(S)').get('code') == 'choose', '导入旧备份后仍会先询问'); stop(f, p6)
    # 数据库打不开时不同步，令牌不落明文
    f.fail_open = True; f.secrets['syncToken'] = 'good'; p6 = start(f); p6.evaluate('addWater(100)'); ok(p6.evaluate('Store.mode') == 'temp' and p6.evaluate('Sync.now(S)')['ok'] is False and 'good' not in p6.evaluate("localStorage.getItem('fortis.v1.temp')"), '临时本不上传、不含令牌')
    # 迁移核对失败，下次从旧存档重来
    g = Phone('g'); dup = dict(old, agenda=[{'id': 'x', 'title': '甲', 'date': '2026-12-25'}, {'id': 'x', 'title': '乙', 'date': '2026-12-26'}]); q = g.FortisDb_query; g.FortisDb_query = lambda a: {'rows': []} if 'FROM logs' in a['sql'] else q(a)
    p7 = start(g, {'fortis.v1': json.dumps(dup)}); ok(p7.evaluate('Store.mode') == 'local' and p7.evaluate('Object.keys(S.logs).length') == 60, '核对不通过就继续用旧存档'); p7.evaluate('addWater(200)'); stop(g, p7)
    g.FortisDb_query = q; p7 = start(g); ok(p7.evaluate('[Store.mode, S.logs[today()].water, Object.keys(S.logs).length, S.agenda.length].join()') == 'db,200,61,2', '下次重新迁移，期间的记录和重复编号的日程都不丢', p7.evaluate('[Store.mode, JSON.stringify(S.logs[today()]), Object.keys(S.logs).length, S.agenda.length].join()'))
    # 语音模型连续把应用带崩
    p7.evaluate("localStorage.setItem('fortis.asrTries', 2)"); ok(p7.evaluate("(async () => { const c = Capacitor.Plugins; const o = N.P; Capacitor.Plugins.Filesystem = { stat: async a => ({ size: a.path.endsWith('onnx') ? 239233841 : 315894 }), getUri: async () => ({ uri: 'x' }) }; await voiceInit(); return Voice.state })()") == 'error', '语音模型连续加载中断后不再自动加载')

    # 导出、导入
    exp = pg.evaluate("(async()=>{ const f = N.exportFile; N.isNative; let t; const o = Object.assign({}, S, {settings: Object.assign({}, S.settings, {syncToken: ''})}); o.memory = await Mem.dump(); return JSON.stringify(o); })()"); ok('good' not in exp, '备份文件不含令牌')
    c = Phone('c'); p3 = start(c); p3.evaluate("t => { modal = {kind:'import', data: JSON.parse(t)}; drawModal(); }", exp); p3.click('[data-act=doImport]'); p3.wait_for_timeout(500); ok(p3.evaluate("(async()=>[Object.keys(S.logs).length, (await Mem.search('手机说的话')).length].join())()") == '61,2', '备份文件在新手机上能完整导入')

    # 电脑端解密
    d = TMP / 'fd'; [((d / p).parent.mkdir(parents=True, exist_ok=True), (d / p).write_bytes(v)) for p, v in gh.files.items()]
    out = subprocess.run(['node', str(ROOT / 'tools/fortis-open.mjs'), str(d), str(TMP / 'out')], env={**os.environ, 'FORTIS_PASS': '一段够长的口令 2026'}, capture_output=True, text=True); ok(out.returncode == 0 and '第二台手机说的话' in (TMP / 'out/对话.md').read_text() and '花生' in (TMP / 'out/记忆.md').read_text(), '电脑端用口令解开', out.stderr); print('     ', out.stdout.strip().replace('\n', ' | '))
    out = subprocess.run(['node', str(ROOT / 'tools/fortis-open.mjs'), str(d), str(TMP / 'out2')], env={**os.environ, 'FORTIS_PASS': 'wrong password'}, capture_output=True, text=True); ok(out.returncode == 1 and '口令' in out.stderr, '电脑端口令错误有提示')

    # 界面
    shots = pathlib.Path(os.environ.get('SHOTS', TMP)); shots.mkdir(exist_ok=True)
    pg.evaluate("V.tab='plan'; V.planSub='set'; render()"); pg.wait_for_timeout(300); pg.screenshot(path=shots / 'set.png', full_page=True)
    pg.click('[data-act=memOpen]'); pg.wait_for_timeout(300); pg.screenshot(path=shots / 'mem1.png'); 
    for t in ['stage', 'daily', 'pending', 'log']: pg.click(f'[data-act=memTab][data-k={t}]'); pg.wait_for_timeout(200); pg.screenshot(path=shots / f'mem_{t}.png')
    pg.click('[data-act=memTab][data-k=core]'); pg.wait_for_timeout(200); pg.click('[data-act=memNew]'); pg.fill('#memText', '界面上新建的'); pg.click('[data-act=memTier][data-k=stage]'); ok(pg.input_value('#memText') == '界面上新建的', '切换层级不丢已填内容'); pg.screenshot(path=shots / 'mem_new.png'); pg.click('[data-act=memSave]'); pg.wait_for_timeout(300)
    pg.fill('#memQ', '界面'); pg.click('[data-act=memFind]'); pg.wait_for_timeout(200); ok(pg.locator('.mrow').count() == 1, '界面搜索'); pg.click('.mrow'); pg.wait_for_timeout(200); pg.fill('#memText', '界面上改过的'); pg.click('[data-act=memSave]'); pg.wait_for_timeout(400); ok('改过的' in pg.inner_text('.mrow'), '从搜索结果里改完，列表跟着更新'); pg.click('[data-act=modeClose]'); pg.wait_for_timeout(200)
    ok('samsung' in pg.evaluate('diagText()'), '诊断信息'); print(pg.evaluate('diagText()')); pg.click('[data-act=notifyTest]'); pg.wait_for_timeout(200); ok(any(x['id'] == 900 for x in a.notes), '测试通知已排')
    for t in ['today', 'agenda', 'train', 'rec', 'plan']: pg.click(f'.nav [data-tab={t}]'); pg.wait_for_timeout(120)
    ok(not errs, '没有脚本错误', str(errs)); br.close()
shutil.rmtree(TMP, ignore_errors=True); print(f'共 {n} 项，全部通过')
