// 在电脑上解开 fortis-data 里的加密部分（记忆、对话）。需要 Node 20 以上。
// 用法：node fortis-open.mjs <fortis-data 文件夹> [输出文件夹]
// 口令在提示后输入，不会保存；输出是明文，只放在自己的电脑上，不要提交到仓库。
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pbkdf2Sync, createDecipheriv } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const [src, outArg] = process.argv.slice(2);
if (!src) { console.error('用法：node fortis-open.mjs <fortis-data 文件夹> [输出文件夹]'); process.exit(1); }
const out = resolve(outArg || 'fortis-明文'), dir = join(src, 'private');
if (!existsSync(join(dir, 'meta.json'))) { console.error('这个文件夹里没有加密数据（缺 private/meta.json）'); process.exit(1); }

function ask() {
  if (process.env.FORTIS_PASS) return Promise.resolve(process.env.FORTIS_PASS);
  return new Promise(done => { const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true }); rl.question('加密口令：', a => { rl.close(); console.log(); done(a); }); rl._writeToOutput = () => {}; });
}
function open(key, path, o) {
  const ct = Buffer.from(o.ct, 'base64'), d = createDecipheriv('aes-256-gcm', key, Buffer.from(o.iv, 'base64'));
  d.setAAD(Buffer.from(path)); d.setAuthTag(ct.subarray(-16));
  return gunzipSync(Buffer.concat([d.update(ct.subarray(0, -16)), d.final()])).toString('utf8');
}
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const meta = read(join(dir, 'meta.json'));
const key = pbkdf2Sync((await ask()).normalize('NFKC'), Buffer.from(meta.salt, 'base64'), meta.iter, 32, 'sha256');
try { if (open(key, 'private/meta.json', meta.check) !== 'fortis') throw 0; } catch { console.error('口令不对'); process.exit(1); }

const all = { messages: [], memories: [], memory_log: [], proposals: [] };
for (const f of readdirSync(dir).filter(f => f.endsWith('.enc')).sort()) { const o = JSON.parse(open(key, 'private/' + f, read(join(dir, f)))); for (const k of Object.keys(o)) all[k].push(...o[k]); }
all.messages.sort((a, b) => a.ts - b.ts);
const time = ts => new Date(ts).toLocaleString('zh-CN'), T = { core: '永久', stage: '阶段', daily: '日常' }, live = all.memories.filter(m => m.status !== 'void');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, '全部数据.json'), JSON.stringify(all, null, 1));
writeFileSync(join(out, '对话.md'), all.messages.map(m => `**${m.role === 'user' ? '我' : 'Eva'}**　${time(m.ts)}\n\n${m.text}\n`).join('\n'));
writeFileSync(join(out, '记忆.md'), Object.keys(T).map(t => `## ${T[t]}\n\n` + live.filter(m => m.tier === t).map(m => `- ${m.text}${m.ends ? `（${m.starts} 至 ${m.ends}）` : ''}`).join('\n')).join('\n\n') + '\n');
console.log(`已解开：对话 ${all.messages.length} 条，记忆 ${live.length} 条\n位置：${out}`);
