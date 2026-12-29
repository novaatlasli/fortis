// 数据底层的界面：记忆、同步口令、诊断。功能页，等界面按设计稿重做时一起换。
const Base = { hasKey: false, tier: 'core', data: null, diag: null, hits: null, q: '', counts: null };
Object.assign(I, {
  mem: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h11a2 2 0 0 1 2 2v16l-6.5-3.5L6 21V3Z"/><path d="M10 8h5M10 12h5"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
});

/* ---------- 错误留底：只存在手机里，复制诊断信息时带上最近几条 ---------- */
const Errs = {
  list() { try { return JSON.parse(localStorage.getItem('fortis.errors') || '[]'); } catch (e) { return []; } },
  add(msg) { try { const l = this.list(); l.push([Date.now(), String(msg).slice(0, 300)]); localStorage.setItem('fortis.errors', JSON.stringify(l.slice(-20))); } catch (e) {} },
};
window.addEventListener('error', e => Errs.add(`${e.message} @${e.lineno}:${e.colno}`));
window.addEventListener('unhandledrejection', e => Errs.add((e.reason && (e.reason.message || e.reason)) || '未处理的错误'));

/* ---------- 设置里的卡片 ---------- */
function memorySettings() {
  if (!DB.ok) return '';
  if (!Base.counts) loadCounts();
  const c = Base.counts || {};
  return `<section class="sheet"><h2>记忆</h2><p class="muted">永久 ${c.core || 0} 条，阶段 ${c.stage || 0} 条，日常 ${c.daily || 0} 条${c.pending ? `，待确认 ${c.pending} 条` : ''}。</p>
    <button class="btn ghost small ib" data-act="memOpen">${I.mem}<span>管理记忆</span></button></section>`;
}
async function loadCounts() {
  Base.counts = {};
  try {
    (await DB.all("SELECT tier, COUNT(*) AS n FROM memories WHERE status = 'active' GROUP BY tier")).forEach(r => { Base.counts[r.tier] = r.n; });
    Base.counts.pending = (await DB.one("SELECT COUNT(*) AS n FROM proposals WHERE status = 'pending'")).n; Base.hasKey = await Sync.hasKey(); await DB.refresh();
  } catch (e) {}
  rerenderVoice();
}
function diagRows() {
  const d = Base.diag || {}, yes = (v, a, b) => v === undefined ? '' : v ? a : b;
  const db = Store.mode === 'db' ? `正常，${(DB.info.bytes / 1048576).toFixed(1)} MB，备份 ${DB.info.backups} 份` : `没有打开：${Store.note}`;
  const voice = { none: '不可用', web: '浏览器', nofile: '未下载', downloading: '下载中', importing: '导入中', loading: '加载中', ready: `已就绪${Voice.loadMs ? `，加载 ${(Voice.loadMs / 1000).toFixed(1)} 秒` : ''}`, error: '出错：' + Voice.err }[Voice.state];
  return [['手机', d.phone], ['系统', d.android ? `安卓 ${d.android}（${d.sdk}）${d.rom ? '，' + d.rom : ''}` : ''], ['版本', `应用 ${APP_VERSION}，安装包 ${d.shell || ''}（${d.build || ''}）`], ['网页组件', d.webview], ['内存', d.ramGb ? `${d.ramGb} GB，剩余空间 ${d.freeGb} GB` : ''],
    ['通知', yes(d.notify, '已允许', '未允许')], ['准时提醒', yes(d.exact, '已允许', '未允许')], ['电池', yes(d.battery, '不受限制', '受系统限制') + (d.battery !== undefined && S.settings.bgOk ? '（已手动设置后台运行）' : '')], ['悬浮窗', yes(d.overlay, '已允许', '未允许')], ['闹钟音量', d.alarmMax ? `${d.alarmVol}/${d.alarmMax}` : ''], ['免打扰', d.dnd ? (d.dnd > 1 ? '开启' : '关闭') : ''], ['数据库', db], ['离线语音', voice], ['系统动画', d.anim === undefined ? '' : d.anim ? '已开启' : '已关闭']].filter(r => r[1]);
}
/* 各家系统的后台限制没有公开接口，应用只读得到电池优化这一项，其余由用户照着步骤打开后自己确认 */
const BG_GUIDE = [
  [/huawei|honor/, true, ['设置 → 应用和服务 → 应用启动管理，找到 Fortis，关闭自动管理，打开“允许自启动”“允许关联启动”“允许后台活动”。', '设置 → 通知和状态栏 → Fortis，关闭“静默通知”；需要在免打扰时收到普通提醒的，打开“允许打扰”。']],
  [/xiaomi|redmi|poco/, true, ['长按 Fortis 图标 → 应用信息，打开“自启动”，“省电策略”选“无限制”。', '应用信息 → 权限管理 → 其他权限，打开“锁屏显示”和“后台弹出界面”。']],
  [/oppo|realme|oneplus/, true, ['长按 Fortis 图标 → 应用信息 → 耗电管理，打开“允许自启动”和“允许后台行为”。', '应用信息 → 通知管理，打开“锁屏通知”和“横幅通知”。']],
  [/vivo|iqoo/, true, ['长按 Fortis 图标 → 应用信息 → 权限，打开“自启动”“锁屏显示”“后台弹出界面”。', '设置 → 电池 → 后台耗电管理，Fortis 选“允许后台高耗电”。']],
  [/samsung/, false, ['长按 Fortis 图标 → 应用程序信息 → 电池，选“不受限制”。']],
  [/./, false, ['在系统设置的应用信息里，把 Fortis 的电池用量设为“不受限制”。']],
];
const bgGuide = () => { const d = Base.diag || {}; return BG_GUIDE.find(g => g[0].test(`${d.maker || ''} ${d.brand || ''} `)); };
const bgOk = () => { const d = Base.diag || {}; return !!d.battery && !bgGuide()[1] || !!S.settings.bgOk; };
/* 用到时才申请；这里能看到每项的用途和状态 */
function permSettings() {
  if (!N.isNative) return ''; const d = Base.diag || {};
  const L = [['通知', '日程和训练提醒', d.notify, 'notify'], ['准时提醒', '按设定时刻发出', d.exact, 'app'], ['后台运行', '避免提醒被系统拦截', bgOk(), 'bg'], ['悬浮窗', '强提醒显示在屏幕上，免打扰时也有效', d.overlay, 'overlay'], ['麦克风', '仅在录音时使用', d.mic, 'app'], ['全屏通知', '没有悬浮窗权限时，强提醒靠它在锁屏显示', d.fullScreen, 'full']];
  return `<section class="sheet"><h2>权限</h2>${L.map(([n, u, ok, p]) => `<div class="kvr"><span class="pn"><b>${n}</b><small>${u}</small></span>${ok ? (p === 'bg' ? '<button class="btn ghost small" data-act="sysOpen" data-p="bg">已完成</button>' : '<b class="okc">已允许</b>') : `<button class="btn ghost small" data-act="sysOpen" data-p="${p}">设置</button>`}</div>`).join('')}</section>`;
}
function diagSettings() {
  if (!N.isNative) return '';
  if (!Base.diag) { Base.diag = {}; N.diag().then(d => { Base.diag = d || {}; rerenderVoice(); }); }
  return `<section class="sheet"><h2>诊断</h2>${diagRows().map(([k, v]) => `<div class="kvr"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}
    <div class="row wrap" style="margin-top:12px"><button class="btn go small" data-act="diagCopy">复制诊断信息</button><button class="btn ghost small" data-act="notifyTest">测试通知</button><button class="btn ghost small" data-act="sysOpen" data-p="notify">通知设置</button><button class="btn ghost small" data-act="sysOpen" data-p="app">应用信息</button></div></section>`;
}
async function diagText() {
  Base.diag = (await N.diag()) || {}; if (DB.ok) await DB.refresh();
  const errs = Errs.list().slice(-5).map(([t, m]) => `${new Date(t).toLocaleString('zh-CN')} ${m}`);
  const mig = DB.ok && await DB.getKv('migrated'); const rows = diagRows(); if (mig) rows.push(['旧数据', `已迁移 ${mig.days} 天`]);
  const lg = (await remindLog(12)).map(x => `${fmtMs(x.at)} ${lateText(x)} ${LEVELS[x.level]}`); if (lg.length) rows.push(['提醒记录', '\n' + lg.join('\n')]);
  const rg = (Base.diag.rings || []).map(x => `${fmtMs(x.t)} ${x.mode}${x.shown ? '' : '（未显示）'} ${x.sound ? '有声' : '无声'} 音量 ${x.vol}${x.dnd ? ' 免打扰' : ''}`); if (rg.length) rows.push(['强提醒', '\n' + rg.join('\n')]);
  if (Base.diag.channels) rows.push(['通知类别', Base.diag.channels.map(c => `${c.name} ${c.on}`).join('，')]);
  return ['Fortis 诊断信息 ' + new Date().toLocaleString('zh-CN'), ...rows.map(r => r.join('：')), errs.length ? '最近的错误：\n' + errs.join('\n') : '最近的错误：无'].join('\n');
}

/* ---------- 记忆页 ---------- */
const memTabs = () => [['core', '永久'], ['stage', '阶段'], ['daily', '日常'], ['pending', `待确认${Base.counts && Base.counts.pending ? ' ' + Base.counts.pending : ''}`], ['log', '改动记录']];
const dt = ts => { const d = new Date(ts); return `${ymd(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const span = m => m.starts ? `${m.starts} 至 ${m.ends}` : '';
async function memLoad() {
  const t = Base.tier;
  try { Base.data = t === 'pending' ? await Mem.pending() : t === 'log' ? await Mem.log(Date.now() - 30 * 864e5) : await Mem.list(t); } catch (e) { Base.data = []; toast('读取失败：' + e.message); }
  if (Base.hits && Base.q) { try { Base.hits = await Mem.search(Base.q); } catch (e) {} }
  await loadCounts(); if (V.mode === 'memory' && Base.tier === t) render();
}
function modeMemory() {
  const t = Base.tier, L = Base.hits || Base.data || [], d0 = today();
  const row = m => {
    if (m.kind === 'msg') return `<div class="mrow"><p>${esc(m.text)}</p><span class="muted">对话　${dt(m.ts)}</span></div>`;
    const late = m.tier === 'stage' && m.status === 'active' && m.ends < d0;
    return `<button class="mrow" data-act="memEdit" data-press="mem" data-id="${m.id}"><p>${esc(m.text)}</p><span class="muted">${[Base.hits ? TIERS[m.tier] : '', span(m), m.status === 'archived' ? '已归档' : m.status === 'done' ? '已结束' : '', `${ymd(new Date(m.updated))} 更新`].filter(Boolean).join('　')}</span>${late ? '<span class="warn-t">已到期</span>' : ''}</button>`;
  };
  const pend = p => { const n = p.data; return `<div class="mrow"><b>${MEM_OPS[p.op]}　${TIERS[n.tier || p.old_tier] || ''}</b>${p.op !== 'add' ? `<p class="muted">原内容：${esc(p.old_text)}</p>` : ''}${p.op !== 'void' ? `<p>${esc(n.text || p.old_text)}</p>` : ''}${n.ends ? `<span class="muted">${esc(n.starts || '')} 至 ${esc(n.ends)}</span>` : ''}${p.reason ? `<p class="muted">依据：${esc(p.reason)}</p>` : ''}
      <div class="row" style="margin-top:8px"><button class="btn go small" data-act="memYes" data-id="${p.id}">确认</button><button class="btn ghost small" data-act="memNo" data-id="${p.id}">忽略</button></div></div>`; };
  const logr = g => { const a = g.after && JSON.parse(g.after), b = g.before && JSON.parse(g.before); return `<div class="mrow"><b>${MEM_OPS[g.op]}　${TIERS[(a || b).tier]}</b>${b && a && b.text !== a.text ? `<p class="muted">改前：${esc(b.text)}</p>` : ''}<p>${esc((a || b).text)}</p><span class="muted">${{ user: '本人', eva: 'Eva', app: '自动' }[g.actor]}　${dt(g.ts)}</span></div>`; };
  const f = Base.hits ? row : t === 'pending' ? pend : t === 'log' ? logr : row;
  return `${modeTop('记忆')}<div class="tabs-sub">${memTabs().map(([k, n]) => `<button class="chip ${t === k && !Base.hits ? 'on' : ''}" data-act="memTab" data-k="${k}">${n}</button>`).join('')}</div>
    <section class="sheet"><div class="row"><input id="memQ" class="ta" style="flex:1;height:40px" type="search" placeholder="搜索" value="${esc(Base.q)}"><button class="btn ghost small ib" data-act="memFind">${I.search}<span>搜索</span></button></div></section>
    <section class="sheet">${L.length ? L.map(f).join('') : `<p class="muted">${Base.hits ? '没有找到相关内容' : Base.data ? '暂无内容' : '正在读取'}</p>`}</section>
    ${TIERS[t] && !Base.hits ? '<button class="btn go block" data-act="memNew">新建记忆</button>' : ''}`;
}
const baseModals = {
  mem() {
    const m = modal.m; return `<div class="overlay" data-act="closeModal"><div class="panel" data-stop><div class="spread"><b>${m.id ? '编辑记忆' : '新建记忆'}</b><button class="btn ghost small" data-act="closeModal">取消</button></div>
      <div class="seg2">${Object.keys(TIERS).map(k => `<button class="chip ${m.tier === k ? 'on' : ''}" data-act="memTier" data-k="${k}">${TIERS[k]}</button>`).join('')}</div>
      <div class="tin sub ml" style="margin-top:10px"><textarea id="memText" class="ta" rows="4" placeholder="内容" aria-label="内容">${esc(m.text || '')}</textarea>${micBtn()}</div>
      ${m.tier === 'stage' ? `<div class="ag-row">${PK.row('date', '开始', 'id="memS"', m.starts || today())}${PK.row('date', '结束', 'id="memE"', m.ends || addDays(today(), 30))}</div>` : ''}
      ${m.id ? `<div class="row wrap" style="margin-top:10px">${m.tier === 'stage' ? '<button class="btn ghost small" data-act="memDone">结束</button>' : ''}<button class="btn ghost small" data-act="memVoid">作废</button></div>` : ''}
      <button class="btn go block" style="margin-top:12px" data-act="memSave">保存</button></div></div>`;
  },
  pass() {
    return `<div class="overlay" data-act="closeModal"><div class="panel" data-stop><div class="spread"><b>加密口令</b><button class="btn ghost small" data-act="closeModal">取消</button></div>
      <p class="muted">记忆和对话用这个口令加密后上传。口令不会保存，忘记后无法解开云端的数据，手机里的数据不受影响。换手机恢复时要输入同一个口令。</p>
      <div class="field"><label>口令</label><input type="password" id="pass1" autocomplete="new-password" placeholder="至少 8 个字符"></div>
      <div class="field"><label>再次输入</label><input type="password" id="pass2" autocomplete="new-password"></div>
      <button class="btn go block" style="margin-top:12px" data-act="passSave" ${modal.busy ? 'disabled' : ''}>${modal.busy ? '正在验证' : '保存'}</button></div></div>`;
  },
  pull() {
    const p = modal.p; return `<div class="overlay" data-act="closeModal"><div class="panel" data-stop><b>${modal.choose ? '云端有另一台设备的记录' : '从云端恢复'}</b>
      <p>云端有 ${p.days} 天记录、${p.events} 条日程；这台手机有 ${Object.keys(S.logs).length} 天记录、${S.agenda.length} 条日程。</p>
      <p class="muted">恢复会用云端的训练、饮食、日程替换这台手机上的。记忆和对话只会合并，不会覆盖。</p>
      <button class="btn go block" data-act="pullDo">用云端的替换本机</button>${modal.choose ? '<button class="btn ghost block" style="margin-top:8px" data-act="pushDo">用本机的覆盖云端</button>' : ''}
      <button class="btn ghost block" style="margin-top:8px" data-act="closeModal">取消</button></div></div>`;
  },
  bg() {
    const d = Base.diag || {}, g = bgGuide(); return `<div class="overlay" data-act="closeModal"><div class="panel tall" data-stop><div class="spread"><b>后台运行</b><button class="btn ghost small" data-act="closeModal">关闭</button></div>
      <p>系统会限制不常用的应用，导致提醒迟到或不响。按下面的步骤打开后，点“已完成设置”。</p>
      <ol class="steps">${g[2].map(x => `<li>${x}</li>`).join('')}</ol><p class="muted">菜单名称可能因系统版本略有不同。</p>
      <button class="btn go block" data-act="bgGo">前往设置</button>${d.battery ? '' : '<button class="btn ghost block" style="margin-top:8px" data-act="sysOpen" data-p="battery">关闭电池优化</button>'}
      <button class="btn ghost block" style="margin-top:8px" data-act="bgDone">已完成设置</button></div></div>`;
  },
  text() {
    return `<div class="overlay" data-act="closeModal"><div class="panel" data-stop><div class="spread"><b>诊断信息</b><button class="btn ghost small" data-act="closeModal">关闭</button></div>
      <p class="muted">长按文字全选并复制。</p><textarea readonly rows="12" class="ta" style="font-size:12px">${esc(modal.txt)}</textarea></div></div>`;
  },
};
async function syncTap(opt) {
  toast('正在同步'); const r = await Sync.now(S, opt); if (r.ok) syncDone(r);
  if (r.code === 'choose') { await pullOpen(true); return; }
  toast(r.msg); if (!modal) render();
}
async function pullOpen(choose) {
  if (!S.settings.syncToken) { toast('还没填令牌'); return; }
  try { const p = await Sync.peek(S); if (!p) { toast('云端还没有记录'); return; } modal = { kind: 'pull', p, choose }; drawModal(); } catch (e) { toast(e.message); }
}
/* 弹窗重画前，先把正在填的内容收回来 */
function memForm() { const m = modal.m; m.text = $('#memText').value; if ($('#memS')) { m.starts = $('#memS').value; m.ends = $('#memE').value; } return m; }
const memAct = async (fn, msg) => { try { await fn(); modal = null; drawModal(); toast(msg); await memLoad(); } catch (e) { toast(e.message); } };

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  if (el.classList.contains('overlay') && e.target !== el) return;
  switch (el.dataset.act) {
    case 'planSub': if (el.dataset.k === 'set') { Base.counts = null; Base.diag = null; render(); } break;
    case 'settings': Base.counts = null; Base.diag = null; render(); break;
    case 'memOpen': V.mode = 'memory'; Base.tier = 'core'; Base.hits = null; Base.q = ''; Base.data = null; render(); window.scrollTo(0, 0); memLoad(); break;
    case 'memTab': Base.tier = el.dataset.k; Base.hits = null; Base.q = ''; Base.data = null; render(); memLoad(); break;
    case 'memFind': { Base.q = $('#memQ').value.trim(); try { Base.hits = Base.q ? await Mem.search(Base.q) : null; } catch (err) { toast('搜索失败：' + err.message); } render(); break; }
    case 'memNew': modal = { kind: 'mem', m: { tier: Base.tier } }; drawModal(); break;
    case 'memEdit': modal = { kind: 'mem', m: await Mem.get(el.dataset.id) }; drawModal(); break;
    case 'memTier': memForm().tier = el.dataset.k; drawModal(); break;
    case 'memSave': { const m = memForm(); if (m.tier === 'stage') { m.starts = m.starts || today(); m.ends = m.ends || addDays(today(), 30); } const d = { tier: m.tier, text: m.text, starts: m.starts, ends: m.ends }; memAct(() => m.id ? Mem.edit(m.id, d) : Mem.add(d), '已保存'); break; }
    case 'memVoid': { const id = modal.m.id; memAct(() => Mem.discard(id), '已作废，旧内容可在改动记录里查看'); break; }
    case 'memDone': { const id = modal.m.id; memAct(() => Mem.finish(id), '已结束'); break; }
    case 'memYes': case 'memNo': try { await Mem.decide(el.dataset.id, el.dataset.act === 'memYes'); } catch (err) { toast(err.message); } memLoad(); break;
    case 'passOpen': if (!S.settings.syncToken) { toast('先填令牌'); break; } if (!DB.ok) { toast('安装应用后可用'); break; } modal = { kind: 'pass' }; drawModal(); break;
    case 'passSave': { const a = $('#pass1').value, b = $('#pass2').value; if (a !== b) { toast('两次输入不一致'); break; } if (a.length < 8) { toast('口令至少 8 个字符'); break; }
      modal.busy = true; drawModal(); try { const had = await Sync.setPass(S, a); Base.hasKey = true; modal = null; drawModal(); render(); toast(had ? '口令正确，已启用加密同步' : '已启用加密同步'); syncTap(); } catch (err) { modal = { kind: 'pass' }; drawModal(); toast(err.message); } break; }
    case 'syncPull': pullOpen(false); break;
    case 'pullDo': { modal = null; drawModal(); toast('正在恢复'); try { const n = await Sync.hold(async () => { const t = S.settings.syncToken, s = await Sync.pullPlain(S); S = migrate(s); S.settings.syncToken = t; S.lastSync = Date.now(); Store.put(S); await Store.flush(); return Sync.pullPrivate(S); }); scheduleAgenda(); render(); toast(n ? '已恢复，记忆已合并' : '已恢复'); } catch (err) { toast(err.message || '恢复失败'); } break; }
    case 'pushDo': modal = null; drawModal(); syncTap({ overwrite: true }); break;
    case 'diagCopy': { const txt = await diagText(); try { await N.copy(txt); toast('已复制，可以粘贴到微信'); } catch (err) { modal = { kind: 'text', txt }; drawModal(); } break; }
    case 'bgGo': N.openSettings('auto'); break;
    case 'bgDone': S.settings.bgOk = 1; save(); modal = null; drawModal(); render(); toast('已保存'); break;
    case 'notifyTest': if (!(await N.permission())) { toast('通知未允许，请先打开通知设置'); break; } await N.notifyAt(900, Date.now() + 60000, 'Fortis 测试通知', `预定时间 ${fmt(nowMins() + 1)}`, 'event'); toast('1 分钟后发出测试通知，可以锁屏等待'); break;
    case 'sysOpen': if (el.dataset.p === 'full') { const n = N.P('Reminders'); if (n) n.openFullScreen(); } else if (el.dataset.p === 'bg') { modal = { kind: 'bg' }; drawModal(); break; } else N.openSettings(el.dataset.p); Base.diag = null; break;
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'memQ') document.querySelector('[data-act="memFind"]').click(); });
