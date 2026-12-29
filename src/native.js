// 安卓外壳的桥接层：浏览器里打开时这些功能都会安静地跳过
const N = (() => {
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const P = name => (isNative && Cap.Plugins && Cap.Plugins[name]) || null;
  // 国内连不上第一个时换镜像。内容由外壳核对签名，来自哪个镜像都一样安全
  const SRC = ['https://raw.githubusercontent.com/novaatlasli/fortis/main/dist/', 'https://cdn.jsdelivr.net/gh/novaatlasli/fortis@main/dist/', 'https://fastly.jsdelivr.net/gh/novaatlasli/fortis@main/dist/'];
  const grab = async (u, ms) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(u, { cache: 'no-store', signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r.text(); } finally { clearTimeout(t); } };
  let saveT = null, wakeLock = null;
  const cmpVer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

  async function restore() {
    const pref = P('Preferences'); if (!pref) return null;
    try { const r = await pref.get({ key: 'fortis.v1' }); return r && r.value ? JSON.parse(r.value) : null; } catch (e) { return null; }
  }
  function persist(state) { // 只在数据库打不开时用
    const pref = P('Preferences'); if (!pref) return;
    clearTimeout(saveT); saveT = setTimeout(() => { pref.set({ key: 'fortis.v1', value: JSON.stringify(state) }).catch(() => {}); }, 400);
  }
  /* 0.3.0 留下的旧存档：迁移后保留作最后的备份，但去掉里面的明文令牌 */
  async function scrubLegacy(text) { const pref = P('Preferences'); if (pref) await pref.set({ key: 'fortis.v1', value: text }).catch(() => {}); }

  /* ask 为 false 时只看状态，不弹系统窗口 */
  async function permission(ask) {
    const r = P('Reminders'); if (!r) return false;
    try { let p = await r.notifyState(); if (!p.ok && ask !== false) p = await r.askNotify(); return p.ok; } catch (e) { return false; }
  }
  /* 手机上走系统剪贴板；网页自己的复制要求紧跟着点按，先查数据再复制会被拒绝 */
  async function copy(text) { const f = P('FortisNative'); if (f) return f.copy({ text }); return navigator.clipboard.writeText(text); }
  /* 计时类提醒：按绝对时刻，换时区不变。type 决定强度 */
  async function notifyAt(id, when, title, body, type) {
    const r = P('Reminders'); if (!r || !(await permission(false))) return;
    await r.put({ id, at: when, title, body, type: type || 'study', level: levelOf(type || 'study') }).catch(() => {});
  }
  async function cancel(id) { const r = P('Reminders'); if (r) await r.cancel({ id }).catch(() => {}); }

  async function keepAwake(on) {
    const f = P('FortisNative');
    if (f) return f.keepAwake({ on }).catch(() => {});
    try { if (on && navigator.wakeLock && !wakeLock) wakeLock = await navigator.wakeLock.request('screen'); else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; } } catch (e) {}
  }
  async function setAlarm(t) {
    const f = P('FortisNative'); if (!f) throw new Error('只有装成安卓应用后才能自动设闹钟');
    const [h, m] = t.split(':').map(Number);
    return f.setAlarm({ hour: h, minute: m, label: 'Fortis 起床', daily: true, skipUi: true });
  }
  let barKey = '';
  function bars(top, bottom, dark) { const f = P('FortisNative'), k = top + bottom + dark; if (f && k !== barKey) { barKey = k; f.setBars({ top, bottom, dark }).catch(() => {}); } }
  function widget(info) { const f = P('FortisNative'); if (f) f.updateWidget(info).catch(() => {}); }
  function buzz(ms) { const h = P('Haptics'); if (h) h.vibrate({ duration: ms || 400 }).catch(() => {}); else try { navigator.vibrate && navigator.vibrate(ms || 400); } catch (e) {} }

  async function checkUpdate(current, onReady, onNone) {
    const fs = P('Filesystem'), f = P('FortisNative'); if (!fs || !f) return;
    try {
      let best = null; for (const u of SRC) { try { const v = JSON.parse(await grab(u + 'version.json?t=' + Date.now(), 8000)); if (v && v.version && (!best || cmpVer(v.version, best.v.version) > 0)) best = { u, v }; if (u === SRC[0]) break; } catch (e) {} }
      if (!best || cmpVer(best.v.version, current) <= 0) { onNone && onNone(!!best); return; } const v = best.v;
      if (v.minShell && cmpVer(v.minShell, SHELL_VERSION()) > 0) { onReady && onReady(v.version, true); return; }
      let html = ''; for (const u of [best.u, ...SRC.filter(x => x !== best.u)]) { try { html = await grab(u + 'index.html?t=' + Date.now(), 40000); if (html.includes('FORTIS_BUNDLE ' + v.version)) break; html = ''; } catch (e) {} }
      if (!html) return;
      const path = `updates/${v.version}/index.html`; // 先放临时位置，外壳核对签名后才挪到生效的位置
      await fs.writeFile({ path, data: html, directory: 'DATA', encoding: 'utf8', recursive: true });
      const uri = (await fs.getUri({ path: `updates/${v.version}`, directory: 'DATA' })).uri;
      await f.applyBundle({ path: uri, version: v.version, minShell: v.minShell || '', sig: v.sig || '' });
      onReady && onReady(v.version, false);
    } catch (e) { Errs.add('更新：' + (e && e.message)); /* 签名不对或没网，都不更新 */ }
  }
  let shellVer = '0.0.0';
  const SHELL_VERSION = () => shellVer;
  async function bootOk() {
    const f = P('FortisNative'); if (!f) return {};
    try { const a = P('App'); if (a) shellVer = (await a.getInfo()).version || shellVer; } catch (e) {}
    try { return await f.bootOk(); } catch (e) { return {}; }
  }
  async function resetBundle() { const f = P('FortisNative'); if (f) await f.resetBundle(); }

  async function exportFile(name, txt) {
    const fs = P('Filesystem'), sh = P('Share'); if (!fs || !sh) return false;
    await fs.writeFile({ path: 'share/' + name, data: txt, directory: 'CACHE', encoding: 'utf8', recursive: true });
    const uri = (await fs.getUri({ path: 'share/' + name, directory: 'CACHE' })).uri;
    await sh.share({ title: 'Fortis 备份', url: uri }); return true;
  }
  function onResume(fn) { const a = P('App'); if (a) a.addListener('appStateChange', s => { if (s.isActive) fn(); }); }
  async function diag() { const f = P('FortisNative'); if (!f) return null; try { return await f.diag(); } catch (e) { return null; } }
  function openSettings(page) { const f = P('FortisNative'); if (f) f.openSettings({ page }).catch(() => {}); }
  function onPause(fn) { const a = P('App'); if (a) a.addListener('appStateChange', s => { if (!s.isActive) fn(); }); }
  function onBack(fn) { const a = P('App'); if (a) a.addListener('backButton', fn); }
  function exitApp() { const a = P('App'); if (a) a.exitApp(); }

  /* 导出的备份没有加密，分享完下次打开就清掉 */
  function cleanShare() { const fs = P('Filesystem'); if (fs) fs.rmdir({ path: 'share', directory: 'CACHE', recursive: true }).catch(() => {}); }
  return { bars, copy, cleanShare, P, isNative, restore, persist, scrubLegacy, notifyAt, cancel, keepAwake, setAlarm, widget, buzz, checkUpdate, bootOk, resetBundle, exportFile, onResume, onPause, onBack, exitApp, permission, diag, openSettings };
})();
