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
<script>{(src/'data.js').read_text()}
{(src/'app.js').read_text()}</script></body></html>'''
out=pathlib.Path(__file__).parent/'dist'/'index.html'
out.write_text(html); print(out, len(html))
