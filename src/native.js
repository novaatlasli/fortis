// 安卓外壳的桥接层：浏览器里打开时这些功能都会安静地跳过
const N = (() => {
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const P = name => (isNative && Cap.Plugins && Cap.Plugins[name]) || null;
  const RAW = 'https://raw.githubusercontent.com/novaatlasli/fortis/main/dist/';
  let saveT = null, syncT = null, wakeLock = null;
  const cmpVer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

  async function restore() {
    const pref = P('Preferences'); if (!pref) return null;
    try { const r = await pref.get({ key: 'fortis.v1' }); return r && r.value ? JSON.parse(r.value) : null; } catch (e) { return null; }
  }
  function persist(state) {
    const pref = P('Preferences'); if (!pref) return;
    clearTimeout(saveT); saveT = setTimeout(() => { pref.set({ key: 'fortis.v1', value: JSON.stringify(state) }).catch(() => {}); }, 400);
  }

  async function permission() {
    const ln = P('LocalNotifications'); if (!ln) return false;
    try { let p = await ln.checkPermissions(); if (p.display !== 'granted') p = await ln.requestPermissions(); return p.display === 'granted'; } catch (e) { return false; }
  }
  const hm = m => { m = ((m % 1440) + 1440) % 1440; return { hour: Math.floor(m / 60), minute: m % 60 }; };
  async function scheduleDaily(st) {
    const ln = P('LocalNotifications'); if (!ln || !(await permission())) return;
    const ids = [1, 2, 3, 4];
    try { await ln.cancel({ notifications: ids.map(id => ({ id })) }); } catch (e) {}
    const W = mins(st.wake), T = mins(st.train), Sl = mins(st.sleep), r = st.reminders || {};
    const list = [];
    if (r.morning !== false) list.push({ id: 1, title: '早晨激活 10 分钟', body: '颈部活动度、猫牛式、髋屈肌拉伸、臀桥。打开 Fortis 跟着做。', at: W + 5 });
    if (r.train !== false) list.push({ id: 2, title: '到训练时间了', body: '打开 Fortis 看今天练什么。今天有事的话顺延就好。', at: T });
    if (r.stretch !== false) list.push({ id: 3, title: '睡前拉伸', body: '10 分钟跟练，再填一下今天的打卡。', at: Sl - 30 });
    if (r.bed !== false) list.push({ id: 4, title: '该上床了', body: '睡满 8 小时，明天练得动。睡前在 Fortis 点“去睡了”。', at: Sl });
    if (!list.length) return;
    await ln.schedule({ notifications: list.map(n => ({ id: n.id, title: n.title, body: n.body, smallIcon: 'ic_stat_fortis',
      schedule: { on: hm(n.at), allowWhileIdle: true } })) }).catch(() => {});
  }
  async function notifyAt(id, when, title, body) {
    const ln = P('LocalNotifications'); if (!ln || !(await permission())) return;
    await ln.schedule({ notifications: [{ id, title, body, smallIcon: 'ic_stat_fortis', schedule: { at: new Date(when), allowWhileIdle: true } }] }).catch(() => {});
  }
  async function cancel(id) { const ln = P('LocalNotifications'); if (ln) await ln.cancel({ notifications: [{ id }] }).catch(() => {}); }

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
  function widget(info) { const f = P('FortisNative'); if (f) f.updateWidget(info).catch(() => {}); }
  function buzz(ms) { const h = P('Haptics'); if (h) h.vibrate({ duration: ms || 400 }).catch(() => {}); else try { navigator.vibrate && navigator.vibrate(ms || 400); } catch (e) {} }

  async function checkUpdate(current, onReady) {
    const fs = P('Filesystem'), f = P('FortisNative'); if (!fs || !f) return;
    try {
      const v = await fetch(RAW + 'version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.json());
      if (!v || !v.version || cmpVer(v.version, current) <= 0) return;
      if (v.minShell && cmpVer(v.minShell, SHELL_VERSION()) > 0) { onReady && onReady(v.version, true); return; }
      const html = await fetch(RAW + 'index.html?t=' + Date.now(), { cache: 'no-store' }).then(r => r.text());
      if (!html.includes('FORTIS_BUNDLE ' + v.version)) return;
      const path = `bundles/${v.version}/index.html`;
      await fs.writeFile({ path, data: html, directory: 'DATA', encoding: 'utf8', recursive: true });
      const uri = (await fs.getUri({ path: `bundles/${v.version}`, directory: 'DATA' })).uri;
      await f.applyBundle({ path: uri, version: v.version });
      onReady && onReady(v.version, false);
    } catch (e) { /* 没网就下次再查 */ }
  }
  let shellVer = '0.0.0';
  const SHELL_VERSION = () => shellVer;
  async function bootOk() {
    const f = P('FortisNative'); if (!f) return {};
    try { const a = P('App'); if (a) shellVer = (await a.getInfo()).version || shellVer; } catch (e) {}
    try { return await f.bootOk(); } catch (e) { return {}; }
  }
  async function resetBundle() { const f = P('FortisNative'); if (f) await f.resetBundle(); }

  // 同步到私有仓库 fortis-data/data/fortis.json
  const b64 = s => btoa(unescape(encodeURIComponent(s)));
  async function syncNow(state) {
    const st = state.settings; if (!st.syncToken) return { ok: false, msg: '还没填令牌' };
    const repo = st.syncRepo || 'novaatlasli/fortis-data';
    const url = `https://api.github.com/repos/${repo}/contents/data/fortis.json`;
    const H = { Authorization: 'Bearer ' + st.syncToken, Accept: 'application/vnd.github+json' };
    try {
      let sha; const g = await fetch(url, { headers: H, cache: 'no-store' });
      if (g.status === 200) sha = (await g.json()).sha; else if (g.status === 401 || g.status === 403) return { ok: false, msg: '令牌无效或没有这个仓库的权限' };
      const body = { message: `同步 ${new Date().toISOString().slice(0, 16)}`, content: b64(JSON.stringify(Object.assign({}, state, { settings: Object.assign({}, st, { syncToken: '' }) }))) };
      if (sha) body.sha = sha;
      const p = await fetch(url, { method: 'PUT', headers: H, body: JSON.stringify(body) });
      if (!p.ok) return { ok: false, msg: '上传失败（' + p.status + '）' };
      return { ok: true, msg: '已同步' };
    } catch (e) { return { ok: false, msg: '没连上网，下次再同步' }; }
  }
  function syncSoon(state, done) { if (!state.settings.syncToken) return; clearTimeout(syncT); syncT = setTimeout(() => syncNow(state).then(done), 90000); }

  async function exportFile(name, txt) {
    const fs = P('Filesystem'), sh = P('Share'); if (!fs || !sh) return false;
    await fs.writeFile({ path: name, data: txt, directory: 'CACHE', encoding: 'utf8' });
    const uri = (await fs.getUri({ path: name, directory: 'CACHE' })).uri;
    await sh.share({ title: 'Fortis 备份', url: uri }); return true;
  }
  function onResume(fn) { const a = P('App'); if (a) a.addListener('appStateChange', s => { if (s.isActive) fn(); }); }
  function onPause(fn) { const a = P('App'); if (a) a.addListener('appStateChange', s => { if (!s.isActive) fn(); }); }
  function onBack(fn) { const a = P('App'); if (a) a.addListener('backButton', fn); }
  function exitApp() { const a = P('App'); if (a) a.exitApp(); }

  return { P, isNative, restore, persist, scheduleDaily, notifyAt, cancel, keepAwake, setAlarm, widget, buzz, checkUpdate, bootOk, resetBundle, syncNow, syncSoon, exportFile, onResume, onPause, onBack, exitApp, permission };
})();
