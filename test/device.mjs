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
  return new Promise((r, j) => { const t = setTimeout(() => j(new Error('超时：' + expr.slice(0, 80))), 170000); wait.set(id, d => { clearTimeout(t); d.exceptionDetails ? j(new Error(d.exceptionDetails.exception?.description || '脚本错误')) : r(d.result?.value); }); });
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

let st;
await js("(V.tab = 'plan', V.planSub = 'set', render(), 1)");
await js('(voiceDelete(), 1)'); await sleep(1500); sh('mkdir -p /sdcard/Download'); adb('push', 'model/tokens.txt', '/sdcard/Download/tokens(1).txt'); adb('push', 'model/model.int8.onnx', '/sdcard/Download/model.int8(1).onnx'); sh('head -c 5000 /dev/urandom > /sdcard/Download/other.bin');
soft(() => sh('content call --uri content://media --method scan_volume --arg external_primary')); await sleep(3000);
await js("(document.querySelector('[data-act=vImport]').click(), 1)"); await sleep(3500); shot('picker');
if (!find(ui(), /model\.int8/)) { await tapUi(/^(Show roots|显示根目录)$/); shot('picker2'); await tapUi(/^(Downloads|下载|下载内容)$/); }

const dbg = t => { console.log('----', t); console.log(soft(() => sh("dumpsys activity activities | grep -E 'ResumedActivity|Hist #' | head -8"))); };
dbg('打开选择器后'); const x = ui(); for (const n of x.match(/<node [^>]*(model\.int8|tokens)[^>]*>/g) || []) console.log(n);
sh('logcat -c'); const p1 = find(x, /model\.int8/); sh(`input tap ${p1[0]} ${p1[1]}`); await sleep(3000); dbg('点一下之后'); console.log(await js('[Voice.state, Voice.err].join()')); console.log(sh('logcat -d -t 80').slice(-5000)); shot('t1');
sh(`input swipe ${p1[0]} ${p1[1]} ${p1[0]} ${p1[1]} 120`); await sleep(6000); dbg('按 120 毫秒'); console.log(await js('[Voice.state, Voice.err].join()')); shot('t2');
sh(`input tap 90 ${p1[1]}`); await sleep(6000); dbg('点图标'); console.log(await js('[Voice.state, Voice.err].join()')); shot('t3');
sh('input keyevent KEYCODE_DPAD_DOWN'); sh('input keyevent KEYCODE_DPAD_DOWN'); sh('input keyevent KEYCODE_ENTER'); await sleep(8000); dbg('键盘选'); console.log(await js('[Voice.state, Voice.err].join()')); shot('t4');
process.exit(0);
for (let i = 0; i < 90; i++) { await sleep(2000); st = await js('Voice.state'); if (['ready', 'error'].includes(st)) break; if (st === 'nofile' && i > 20) break; } ok(st === 'ready', '改过名的模型文件也能导入', [st, await js('Voice.err')]); shot('voice-ready');
await js("(V.tab = 'today', V.planSub = 'phase', render(), window.scrollTo(0, 0), 1)"); await sleep(600); shot('home'); await js("(V.tab = 'agenda', render(), 1)"); await sleep(600); shot('agenda');
await js("(V.tab = 'plan', V.planSub = 'set', V.mode = 'memory', Base.tier = 'stage', render(), memLoad(), 1)"); await sleep(900); shot('memory');
const errs = await js('Errs.list()'); ok(errs.length === 0, '没有脚本错误', errs); console.log(await js('diagText()'));
console.log(fails ? `有 ${fails} 项失败` : '全部通过'); process.exit(fails ? 1 : 0);
