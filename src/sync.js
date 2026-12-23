// 同步到私有仓库 fortis-data。
// 训练、日程、饮食：明文 data/fortis.json，统计页直接读。
// 记忆、对话：在手机上加密后再传，放在 private/ 下，GitHub 上只有密文。口令不上传，也不保存；手机上只存由它算出的钥匙。
const Sync = (() => {
  const ITER = 600000, PLAIN = 'data/fortis.json', META = 'private/meta.json';
  const te = new TextEncoder(), td = new TextDecoder();
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0));
  const hash = async s => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s))));
  const pipe = async (u8, tr) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(tr)).arrayBuffer());

  /* ---------- 加密 ---------- */
  async function derive(pass, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: iter }, base, 256)));
  }
  const importKey = raw => crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
  /* 文件路径作为附加数据一起校验：密文被挪到别的文件名下就解不开 */
  async function seal(rawKey, path, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12)); const body = await pipe(te.encode(text), new CompressionStream('gzip'));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(path) }, await importKey(rawKey), body);
    return JSON.stringify({ v: 1, alg: 'AES-256-GCM', zip: 'gzip', iv: b64(iv), ct: b64(new Uint8Array(ct)) });
  }
  async function unseal(rawKey, path, json) {
    const o = JSON.parse(json);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv), additionalData: te.encode(path) }, await importKey(rawKey), unb64(o.ct));
    return td.decode(await pipe(new Uint8Array(pt), new DecompressionStream('gzip')));
  }

  /* ---------- GitHub ---------- */
  class SyncError extends Error { constructor(msg, code) { super(msg); this.code = code; } }
  function api(st) {
    const base = `https://api.github.com/repos/${st.syncRepo || 'novaatlasli/fortis-data'}/contents/`;
    const call = async (path, opt, accept) => {
      let r; try { r = await fetch(base + path, Object.assign({ cache: 'no-store' }, opt, { headers: { Authorization: 'Bearer ' + st.syncToken, Accept: accept || 'application/vnd.github.object+json' } })); }
      catch (e) { throw new SyncError('没连上网，下次再同步'); }
      if (r.status === 401 || r.status === 403) throw new SyncError('令牌无效或没有这个仓库的权限');
      return r;
    };
    return {
      async stat(path) { const r = await call(path); if (r.status === 404) return null; if (!r.ok) throw new SyncError(`读取失败（${r.status}）`); return r.json(); },
      async read(path) { const r = await call(path, {}, 'application/vnd.github.raw+json'); if (r.status === 404) return null; if (!r.ok) throw new SyncError(`读取失败（${r.status}）`); return r.text(); },
      async write(path, text, sha) {
        const body = { message: `同步 ${new Date().toISOString().slice(0, 16)}`, content: b64(te.encode(text)) }; if (sha) body.sha = sha;
        const r = await call(path, { method: 'PUT', body: JSON.stringify(body) });
        if (r.status === 409 || r.status === 422) throw new SyncError('云端刚被另一台设备改过', 'conflict');
        if (!r.ok) throw new SyncError(`上传失败（${r.status}）`);
        return (await r.json()).content.sha;
      },
    };
  }
  let memK = {}; // 浏览器里没有数据库，只在这次打开期间记着
  const known = async () => (DB.ok ? (await DB.getKv('sync')) || {} : memK);
  const remember = async k => { if (DB.ok) await DB.putKv('sync', k); else memK = k; };

  /* ---------- 上传 ---------- */
  const plainText = s => JSON.stringify(Object.assign({}, s, { settings: Object.assign({}, s.settings, { syncToken: '' }) }));
  let busy = null, blocked = false, held = false;
  function now(state, opt) {
    if (!state.settings.syncToken) return Promise.resolve({ ok: false, msg: '还没填令牌' });
    if (N.isNative && Store.mode !== 'db') return Promise.resolve({ ok: false, msg: '数据库没有打开，暂不同步' });
    if (held) return Promise.resolve({ ok: false, msg: '正在恢复，稍后再同步' });
    if (!busy) busy = push(state, opt || {}).catch(e => ({ ok: false, code: e.code, msg: e instanceof SyncError ? e.message : '同步出错：' + (e.message || e) })).finally(() => { busy = null; });
    return busy;
  }
  async function push(state, opt) {
    const g = api(state.settings), k = await known(), text = plainText(state);
    const cur = await g.stat(PLAIN);
    // 云端的版本不是这台手机上次传的：先问清楚，不直接覆盖。从 0.3.0 升级上来、以前同步过的，视为同一台（adopt 只在迁移时给一次）
    if (cur && cur.sha !== k.plain && !k.adopt && !opt.overwrite) { blocked = true; throw new SyncError('云端有另一台设备的记录，请选择恢复或覆盖', 'choose'); }
    blocked = false;
    if (!cur || k.plainHash !== await hash(text) || cur.sha !== k.plain) { k.plain = await g.write(PLAIN, text, cur && cur.sha); delete k.adopt; k.plainHash = await hash(text); await remember(k); }
    const raw = await Secret.get('dataKey'); if (raw && DB.ok) await pushPrivate(g, k, raw);
    return { ok: true, msg: '已同步' };
  }
  /* 按月分文件，只传有变化的 */
  async function shards() {
    const d = await Mem.dump(), out = {}; const month = ts => new Date(ts).toISOString().slice(0, 7);
    if (d.memories.length || d.proposals.length) out['private/memories.enc'] = { memories: d.memories, proposals: d.proposals };
    for (const [t, name] of [['messages', 'messages'], ['memory_log', 'memlog']]) for (const r of d[t]) { const p = `private/${name}-${month(r.ts)}.enc`; (out[p] = out[p] || { [t]: [] })[t].push(r); }
    return out;
  }
  async function pushPrivate(g, k, raw) {
    const out = await shards(); k.priv = k.priv || {};
    for (const path of Object.keys(out)) {
      const h = await hash(JSON.stringify(out[path])), last = k.priv[path] || {}; if (last.h === h) continue;
      const cur = await g.stat(path);
      if (cur && cur.sha !== last.sha) { // 云端这一份是别的设备写的：先并进本地再传，两边都不会丢
        const theirs = await g.read(path); let old; try { old = JSON.parse(await unseal(raw, path, theirs)); } catch (e) { throw new SyncError('云端的加密数据用现在的口令解不开'); }
        await Mem.merge(old); out[path] = (await shards())[path];
      }
      const t2 = JSON.stringify(out[path]); const sha = await g.write(path, await seal(raw, path, t2), cur && cur.sha); k.priv[path] = { h: await hash(t2), sha }; await remember(k);
    }
  }

  /* ---------- 口令 ---------- */
  async function setPass(state, pass) {
    if (pass.length < 8) throw new SyncError('口令至少 8 个字符');
    const g = api(state.settings); const had = await g.read(META); let raw;
    if (had) {
      const m = JSON.parse(had); raw = await derive(pass, m.salt, m.iter);
      try { if (await unseal(raw, META, JSON.stringify(m.check)) !== 'fortis') throw 0; } catch (e) { throw new SyncError('口令和云端已有数据的不一致'); }
    } else {
      const salt = b64(crypto.getRandomValues(new Uint8Array(16))); raw = await derive(pass, salt, ITER);
      await g.write(META, JSON.stringify({ v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt, check: JSON.parse(await seal(raw, META, 'fortis')) }));
    }
    if (!(await Secret.set('dataKey', raw))) throw new SyncError('钥匙没能存进手机');
    const k = await known(); k.priv = {}; await remember(k);
    return !!had;
  }

  /* ---------- 恢复 ---------- */
  async function peek(state) {
    const t = await api(state.settings).read(PLAIN); if (!t) return null;
    const s = JSON.parse(t); return { state: s, days: Object.keys(s.logs || {}).length, events: (s.agenda || []).length };
  }
  async function pullPlain(state) {
    const g = api(state.settings), cur = await g.stat(PLAIN), p = await peek(state); if (!p) throw new SyncError('云端还没有记录');
    const k = await known(); k.plain = cur.sha; k.plainHash = null; await remember(k); blocked = false; return p.state;
  }
  async function pullPrivate(state) {
    const raw = await Secret.get('dataKey'); if (!raw) return 0; const g = api(state.settings);
    const dir = await g.stat('private'); let n = 0;
    for (const f of (dir && dir.entries) || []) { if (!f.path.endsWith('.enc')) continue; await Mem.merge(JSON.parse(await unseal(raw, f.path, await g.read(f.path)))); n++; }
    return n;
  }
  let timer = null;
  /* 到点时取当时的 S，不用排定时器那一刻的 */
  function soon(done) { if (!S.settings.syncToken || blocked || held) return; clearTimeout(timer); timer = setTimeout(() => now(S).then(done), 90000); }
  /* 恢复期间不上传，已经在传的先等它结束 */
  async function hold(fn) { clearTimeout(timer); held = true; try { if (busy) await busy; return await fn(); } finally { held = false; } }
  return { now, soon, hold, setPass, peek, pullPlain, pullPrivate, derive, seal, unseal, get blocked() { return blocked; }, hasKey: async () => !!(await Secret.get('dataKey')) };
})();
