// 在模拟器（或接了 USB 调试的真机）上测正式安装包。需要 new.apk；UPGRADE=yes 时还要 old.apk；model/ 里放语音模型。
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const PKG = 'io.github.novaatlasli.fortis', DB = `/data/data/${PKG}/databases/fortis.db`; mkdirSync('shots', { recursive: true });
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, timeout: 180000 }).trim();
const sh = c => adb('shell', c), sleep = ms => new Promise(r => setTimeout(r, ms));
const soft = f => { try { return f(); } catch (e) { return ''; } };
let fails = 0; const ok = (c, name, extra) => { console.log(`${c ? '通过' : '失败'}  ${name}${c || extra === undefined ? '' : '  ' + JSON.stringify(extra)}`); if (!c) fails++; };
let ws = null, seq = 0; const wait = new Map();
async function attach() {
  for (let i = 0; i < 60; i++) {
    try {
      const pid = sh(`pidof ${PKG}`); adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
      const t = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(x => x.type === 'page' && x.url.startsWith('https://localhost'));
      if (t) { ws = new WebSocket(t.webSocketDebuggerUrl.replace('localhost', '127.0.0.1')); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
        ws.onmessage = m => { const d = JSON.parse(m.data); if (wait.has(d.id)) { wait.get(d.id)(d.result || d); wait.delete(d.id); } };
        if (await js("!!document.querySelector('.nav button')")) return; ws.close(); }
    } catch (e) {} await sleep(1000);
  }
  shot('attach-failed'); console.log(soft(() => sh('logcat -d -t 200 *:E')).slice(-6000)); throw new Error('连不上应用');
}
function js(expr) {
  const id = ++seq; ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true, userGesture: true } }));
  return new Promise((r, j) => { const t = setTimeout(() => { shot('timeout'); console.log('连接状态', ws.readyState, '进程', soft(() => sh(`pidof ${PKG}`)), '\n崩溃记录：', soft(() => sh('logcat -d -b crash -t 80')).slice(-5000), '\n最近日志：', soft(() => sh('logcat -d -t 400 | grep -iE "fortis|chromium|cr_|capacitor|ActivityManager|lowmemory"')).slice(-7000)); j(new Error('超时：' + expr.slice(0, 80))); }, 170000); wait.set(id, d => { clearTimeout(t); d.exceptionDetails ? j(new Error(d.exceptionDetails.exception?.description || '脚本错误')) : r(d.result?.value); }); });
}
const start = async () => { sh(`am start -W -n ${PKG}/.MainActivity`); await attach(); await sleep(2500); };
const stop = () => { soft(() => ws.close()); sh(`am force-stop ${PKG}`); };
const shot = n => { try { writeFileSync(`shots/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 })); } catch (e) {} };
const ui = () => { for (let i = 0; i < 4; i++) { const x = soft(() => { sh('uiautomator dump /sdcard/ui.xml'); return sh('cat /sdcard/ui.xml'); }); if (x) return x; } return ''; };
const find = (x, re) => { for (const n of x.match(/<node [^>]*>/g) || []) { const t = (n.match(/ text="([^"]*)"/) || [])[1] || '', d = (n.match(/content-desc="([^"]*)"/) || [])[1] || ''; if (re.test(t) || (d && re.test(d))) { const b = n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number); return [(b[0] + b[2]) >> 1, (b[1] + b[3]) >> 1]; } } return null; };
const tapUi = async (re, long) => { for (let i = 0; i < 12; i++) { const p = find(ui(), re); if (p) { sh(long ? `input swipe ${p[0]} ${p[1]} ${p[0]} ${p[1]} 900` : `input tap ${p[0]} ${p[1]}`); await sleep(1200); return true; } await sleep(1000); } return false; };

const api = +sh('getprop ro.build.version.sdk'); console.log(`安卓 API ${api}`); soft(() => adb('root')); await sleep(3000); adb('wait-for-device');
soft(() => sh('settings put global window_animation_scale 0; settings put global transition_animation_scale 0'));
if (process.env.UPGRADE === 'yes') {
  adb('install', '-g', 'old.apk'); await start(); ok(await js('APP_VERSION') === '0.3.0', '先装 0.3.0');
  await js(`(() => { for (let i = 0; i < 40; i++) { const d = addDays(today(), -i); S.logs[d] = { sets: { a: { lvl: 1, reps: [8, 7, 6] } }, type: 'pushA', done: true, water: 1000 + i, food: [{ id: 'f' + i, name: '米饭', kcal: 230, p: 5 }] }; }
    S.agenda = [{ id: 'e1', title: '开会🏸', date: addDays(today(), 1), time: '10:15', repeat: 'once', remind: 10 }]; S.settings.wake = '06:40'; S.settings.syncToken = 'test-token-xyz'; save(); return 1; })()`);
  await sleep(1500); const before = await js('JSON.stringify([S.logs, S.agenda, S.settings.wake])'); shot('old'); stop();
  console.log(adb('install', '-r', '-g', 'new.apk').split('\n').pop()); await start();
  ok(await js('APP_VERSION') === '0.4.0', '覆盖安装成 0.4.0（同一签名）'); ok(await js('Store.mode') === 'db', '数据库打开', await js('Store.note'));
  ok(await js('JSON.stringify([S.logs, S.agenda, S.settings.wake])') === before, '0.3.0 的数据完整迁移');
  ok(await js('S.settings.syncToken') === 'test-token-xyz', '令牌进了密钥库'); await js("(S.settings.syncToken = '', Secret.set('syncToken', ''))");
  ok(!soft(() => sh(`grep -rl test-token-xyz /data/data/${PKG}/shared_prefs /data/data/${PKG}/databases`)), '磁盘上没有明文令牌（偏好、数据库）');
} else { adb('install', '-g', 'new.apk'); await start(); ok(await js('Store.mode') === 'db', '全新安装，数据库打开', await js('Store.note')); }

console.log(JSON.stringify(await js('DB.info'))); const d0 = await js('N.diag()'); console.log(JSON.stringify(d0)); ok(d0 && d0.exact, '准时提醒的权限装上就有');
const w0 = await js('(S.logs[today()] || {}).water || 0'); await js('(addWater(250), 1)'); await sleep(300); stop(); await start(); ok(await js('S.logs[today()].water') === w0 + 250, '记录后 0.3 秒强行停止，数据还在');
await js("(async () => { await Mem.add({ tier: 'stage', text: '准备三月的羽毛球比赛', starts: today(), ends: addDays(today(), 60) }); await Mem.say('user', '明天下午取快递，顺便买隐形眼镜', 'c'); return 1; })()");
ok(await js("(await Mem.search('眼镜')).length") === 1 && await js("(await Mem.search('羽毛球比赛')).length") === 1, `中文检索（SQLite ${await js('DB.info.sqlite')}）`);
ok(await js("DB.run([{ sql: 'DELETE FROM messages' }]).then(() => 0, () => 1)") === 1, '原话删不掉');
ok(await js("(async () => { const raw = await Sync.derive('测试口令测试口令', 'AAAAAAAAAAAAAAAAAAAAAA==', 600000); const o = await Sync.seal(raw, 'p', '密文测试'); return (await Sync.unseal(raw, 'p', o)) === '密文测试'; })()"), '加密、解密');
const t0 = Date.now(); await js("Sync.derive('a', 'AAAAAAAAAAAAAAAAAAAAAA==', 600000)"); console.log(`口令派生 ${Date.now() - t0} 毫秒`);

// 备份与损坏恢复
await js("N.P('FortisDb').backup()"); stop(); sh(`dd if=/dev/urandom of=${DB} bs=4096 count=6 conv=notrunc`); soft(() => sh(`rm -f ${DB}-wal ${DB}-shm`)); await start();
const inf = await js('DB.info'); ok(/^fortis-/.test(inf.recovered) && await js('S.logs[today()].water') === w0 + 250 && await js("(await Mem.search('眼镜')).length") === 1, '数据库损坏后从备份恢复', inf); ok(!!soft(() => sh(`ls /data/data/${PKG}/databases | grep corrupt`)), '损坏的文件留了底'); shot('recovered');
stop(); sh(`rm -f ${DB} ${DB}-wal ${DB}-shm`); await start(); ok(/^fortis-/.test(await js('DB.info.recovered')) && await js('S.logs[today()].water') === w0 + 250, '数据库文件丢失后从备份恢复', await js('DB.info'));

// 通知
await js("(V.tab = 'plan', V.planSub = 'set', render(), 1)"); await sleep(1500); await js("(document.querySelector('[data-act=notifyTest]').scrollIntoView({ block: 'center' }), 1)"); await sleep(500); shot('diag');
const n0 = Date.now(); await js("(document.querySelector('[data-act=notifyTest]').click(), 1)"); sh('input keyevent KEYCODE_HOME'); let got = 0;
for (let i = 0; i < 60 && !got; i++) { await sleep(2000); if (soft(() => sh('dumpsys notification --noredact')).includes('Fortis 测试通知')) got = Date.now() - n0; } ok(got > 0 && got < 75000, `通知准时到达（${Math.round(got / 1000)} 秒）`, got); soft(() => sh('cmd statusbar expand-notifications')); await sleep(1500); shot('notify'); soft(() => sh('cmd statusbar collapse')); await start();

// 语音模型：先联网下载，再从文件导入
await js("(V.tab = 'plan', V.planSub = 'set', render(), document.querySelector('[data-act=vDown]').scrollIntoView({ block: 'center' }), 1)"); await sleep(500); shot('voice');
await js("(voiceDownload('cn'), 1)"); let st; for (let i = 0; i < 150; i++) { await sleep(2000); st = await js('Voice.state'); if (['ready', 'nofile', 'error'].includes(st)) break; } ok(st === 'ready', '国内源下载、校验、加载', [st, await js('Voice.err')]); console.log('加载耗时', await js('Voice.loadMs'), '毫秒');
await js('(voiceDelete(), 1)'); await sleep(1500); sh('mkdir -p /sdcard/Download'); adb('push', 'model/tokens.txt', '/sdcard/Download/tokens(1).txt'); adb('push', 'model/model.int8.onnx', '/sdcard/Download/model.int8(1).onnx'); sh('head -c 5000 /dev/urandom > /sdcard/Download/other.bin');
soft(() => sh('content call --uri content://media --method scan_volume --arg external_primary')); await sleep(3000);
await js("(document.querySelector('[data-act=vImport]').click(), 1)"); await sleep(3500); shot('picker');
if (!find(ui(), /model\.int8/)) { await tapUi(/^(Show roots|显示根目录)$/); shot('picker2'); await tapUi(/^(Downloads|下载|下载内容)$/); }
if (api <= 30) { // 安卓 11 模拟器的选择器不响应注入的触摸，用键盘逐个选
  for (let k = 1; k <= 4 && await js('Voice.state') !== 'ready'; k++) {
    if (k > 1) { await js("(document.querySelector('[data-act=vImport]')?.click(), 1)"); await sleep(3500); }
    for (let i = 0; i < k; i++) sh('input keyevent KEYCODE_DPAD_DOWN'); sh('input keyevent KEYCODE_ENTER'); await sleep(12000); console.log('逐个导入：', await js('[Voice.state, Voice.err].join(" ")'));
  }
} else { const picked = await tapUi(/model\.int8/, true) && await tapUi(/tokens/); shot('picker3'); console.log('文件选择器多选', picked, await tapUi(/^(Select|Open|SELECT|OPEN|选择|打开)$/)); }
for (let i = 0; i < 90; i++) { await sleep(2000); st = await js('Voice.state'); if (['ready', 'error'].includes(st)) break; if (st === 'nofile' && i > 20) break; } ok(st === 'ready', '改过名的模型文件也能导入', [st, await js('Voice.err')]); shot('voice-ready');
await js("(V.tab = 'today', V.planSub = 'phase', render(), window.scrollTo(0, 0), 1)"); await sleep(600); shot('home'); await js("(V.tab = 'agenda', render(), 1)"); await sleep(600); shot('agenda');
await js("(V.tab = 'plan', V.planSub = 'set', V.mode = 'memory', Base.tier = 'stage', render(), memLoad(), 1)"); await sleep(900); shot('memory');
const errs = await js('Errs.list()'); ok(errs.length === 0, '没有脚本错误', errs); console.log(await js('diagText()'));
console.log(fails ? `有 ${fails} 项失败` : '全部通过'); process.exit(fails ? 1 : 0);
