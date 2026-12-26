// 给应用内更新签名。只在作者电脑上运行，私钥不离开那台电脑。
// 用法：node sign.mjs <dist 文件夹> <私钥.pem>
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const [dir, pem] = process.argv.slice(2); if (!dir || !pem) { console.error('用法：node sign.mjs <dist 文件夹> <私钥.pem>'); process.exit(1); }
const f = dir + '/version.json', v = JSON.parse(readFileSync(f, 'utf8')), sha = createHash('sha256').update(readFileSync(dir + '/index.html')).digest('hex');
const msg = Buffer.from(`${v.version}\n${v.minShell}\n${sha}`), key = createPrivateKey(readFileSync(pem, 'utf8')); v.sha256 = sha; v.sig = sign('sha256', msg, key).toString('base64');
if (!verify('sha256', msg, createPublicKey(key), Buffer.from(v.sig, 'base64'))) throw new Error('核对失败');
writeFileSync(f, JSON.stringify(v)); console.log(`${v.version} 已签名 ${sha.slice(0, 12)}`);
