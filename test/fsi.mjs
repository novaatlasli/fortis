// 在模拟器（或接了 USB 调试的真机）上测正式安装包。需要 new.apk；UPGRADE=yes 时还要 old.apk；model/ 里放语音模型。
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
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


adb('wait-for-device'); soft(() => adb('root')); await sleep(3000); adb('wait-for-device'); adb('install', '-g', 'new.apk'); await start();

const put = (id, t, level, ms) => js(`N.P('Reminders').put({ id: ${id}, at: Date.now() + ${ms}, title: '${t}', body: '正文', level: ${level}, type: 'event' }).then(() => 1)`);
for (const [t, old] of [['A', 0], ['A', 2], ['G', 2], ['S', 2], ['NG', 2], ['NS', 2]]) {
  for (let i = 0; i < old; i++) await put(951 + i, t.replace(/[GSA]/, '') + '普通' + i, 1, 500); await sleep(6000);
  sh('input keyevent KEYCODE_SLEEP'); await sleep(2000); await put(950, t + '强', 2, 9000); await sleep(17000);
  const up = /AlarmActivity/.test(soft(() => sh('dumpsys activity activities | grep topResumed')));
  const rec = soft(() => sh('dumpsys notification --noredact')).split('NotificationRecord(').filter(x => /id=950/.test(x.slice(0, 200)))[0] || '';
  const dn = soft(() => sh('dumpsys notification')), au = soft(() => sh('dumpsys audio')); const snd = (dn.match(/mSoundNotificationKey=\S+/) || ['无声'])[0], vib = (dn.match(/mVibrateNotificationKey=\S+/) || ['无振'])[0], pl = (au.match(/usage=USAGE_ALARM[^\n]*/g) || []).slice(0, 3);
  console.log(`## ${snd} ${vib}`, JSON.stringify(pl).slice(0, 300), (au.match(/AudioPlaybackConfiguration[^\n]*USAGE_ALARM[^\n]*/g) || []).length);
  console.log(`#### ${t} 已有${old}条 全屏=${up}`, soft(() => sh('dumpsys power | grep mWakefulness=')), (rec.match(/flags=\S+/) || [''])[0], (rec.match(/groupKey=[^\n]*/) || [''])[0], (rec.match(/overrideGroupKey[^\n]*/i) || [''])[0]);
  for (let i = 950; i < 955; i++) await js(`N.P('Reminders').cancel({ id: ${i} }).then(() => 1)`); sh('input keyevent KEYCODE_WAKEUP'); soft(() => sh('wm dismiss-keyguard')); await sleep(2500);
}
process.exit(0);
