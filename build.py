import pathlib
src=pathlib.Path(__file__).parent/'src'
html=f'''<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#4ea8ee">
<title>Fortis</title>
<meta name="claude:search" content="Fortis 是一个徒手力量训练的每日助手，按计划告诉你今天练什么、吃什么、几点做什么。可以逐组记录次数、组间计时、记体重腰围和测试成绩，看曲线。界面的天空颜色随一天中的时段变化。类似健身打卡和训练日志应用。">
<style>{(src/'style.css').read_text()}</style></head>
<body><div class="bg" aria-hidden="true"></div><main class="app" id="main"></main><nav class="nav" id="nav" aria-label="主导航"></nav><div id="modal"></div>
<script>window.__new=0</script>
<script>var a;window.__new=(a?.b??1)</script>
<script>if(!window.__new)document.body.innerHTML='<p style="padding:80px 28px;font:17px/1.7 sans-serif;color:#fff">系统网页组件版本过低，Fortis 无法运行。<br>请在手机的应用商店更新 Android System WebView（系统网页组件）或升级系统，再重新打开。<br><br>'+navigator.userAgent+'</p>'</script>
<script>{(src/'data.js').read_text()}
{(src/'detail.js').read_text()}
{(src/'native.js').read_text()}
{(src/'db.js').read_text()}
{(src/'memory.js').read_text()}
{(src/'sync.js').read_text()}
{(src/'app.js').read_text()}
{(src/'modes.js').read_text()}
{(src/'food.js').read_text()}
{(src/'parse.js').read_text()}
{(src/'ui.js').read_text()}
{(src/'voice.js').read_text()}
{(src/'remind.js').read_text()}
{(src/'secretary.js').read_text()}
{(src/'base.js').read_text()}
boot();</script></body></html>'''
import re, json, hashlib, base64
# 内容安全策略：只运行这份文件里自带的脚本，只连列出的几个地址
hashes=' '.join("'sha256-"+base64.b64encode(hashlib.sha256(m.encode()).digest()).decode()+"'" for m in re.findall(r'<script>(.*?)</script>', html, re.S))
csp=f"default-src 'none'; script-src {hashes}; style-src 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://cdn.jsdelivr.net https://fastly.jsdelivr.net; base-uri 'none'; form-action 'none'"
html=html.replace('<meta name="viewport"', f'<meta http-equiv="Content-Security-Policy" content="{csp}">\n<meta name="viewport"', 1)
ver=re.search(r"APP_VERSION = '([\d.]+)'", (src/'app.js').read_text()).group(1)
html=html.replace('<!DOCTYPE html>', f'<!DOCTYPE html>\n<!-- FORTIS_BUNDLE {ver} -->', 1)
d=pathlib.Path(__file__).parent/'dist'; d.mkdir(exist_ok=True)
(d/'index.html').write_text(html)
old=json.loads((d/'version.json').read_text()) if (d/'version.json').exists() else {}
new={'version': ver, 'minShell': '0.4.2'}; sha=hashlib.sha256(html.encode()).hexdigest()
if old.get('sha256')==sha and old.get('version')==ver and old.get('minShell')==new['minShell']: new=old  # 内容没变，保留已有签名
(d/'version.json').write_text(json.dumps(new))
print(ver, len(html))
