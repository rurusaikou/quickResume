from flask import Flask, render_template, request, jsonify, send_file
import markdown, bleach, sqlite3, io, re
from pathlib import Path
from weasyprint import HTML
from datetime import datetime, timezone

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 2 * 1024 * 1024
DB = Path(__file__).with_name('resumes.db')
CSS = Path(__file__).with_name('static') / 'resume.css'
SAMPLE = '# 姓名 / Your Name\n邮箱：name@example.com · 城市：东京\n\n## 个人简介\n计算机专业背景，具备软件开发和项目实践经验。\n\n## 工作经历\n### 公司名称 | 软件工程师\n2024.10 – 至今\n- 描述业务背景、个人贡献与可量化成果。\n\n## 项目经历\n### 项目名称\n- 问题、方案、结果。\n\n## 教育背景\n大学名称 | 计算机科学 硕士\n\n## 技能\nPython · SQL · Git'

def db():
    c = sqlite3.connect(DB)
    c.row_factory = sqlite3.Row
    c.execute('CREATE TABLE IF NOT EXISTS resumes (id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, updated TEXT NOT NULL)')
    return c

def render_md(body):
    return bleach.clean(markdown.markdown(body, extensions=['extra','sane_lists']), tags=['h1','h2','h3','h4','h5','h6','p','ul','ol','li','strong','em','a','blockquote','pre','code','hr','br','table','thead','tbody','tr','th','td'], attributes={'a':['href','title']}, protocols=['http','https','mailto'], strip=True)

def document(body, theme='classic', size=10.5):
    theme = theme if theme in ('classic','modern') else 'classic'
    size = max(9, min(13, float(size)))
    return f'<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>Resume</title><style>{CSS.read_text()} :root{{--font-size:{size}pt;}}</style></head><body class="{theme}"><main class="resume">{render_md(body)}</main></body></html>'

@app.get('/')
def index(): return render_template('index.html')

@app.get('/api/resumes')
def list_resumes():
    with db() as c: return jsonify([dict(r) for r in c.execute('SELECT id,title,updated FROM resumes ORDER BY updated DESC,id DESC')])

@app.get('/api/resumes/<int:id>')
def get_resume(id):
    with db() as c: r = c.execute('SELECT * FROM resumes WHERE id=?',(id,)).fetchone()
    return (jsonify(dict(r)) if r else ('Not found',404))

@app.post('/api/resumes')
def create():
    d=request.get_json(); title=str(d.get('title','新简历')).strip() or '新简历'; body=str(d.get('body',SAMPLE))
    with db() as c: id=c.execute('INSERT INTO resumes(title,body,updated) VALUES(?,?,?)',(title,body,datetime.now(timezone.utc).isoformat())).lastrowid
    return jsonify(id=id,title=title,body=body),201

@app.put('/api/resumes/<int:id>')
def save(id):
    d=request.get_json()
    with db() as c:
        r=c.execute('UPDATE resumes SET title=?,body=?,updated=? WHERE id=?',(str(d['title']).strip() or '新简历',str(d['body']),datetime.now(timezone.utc).isoformat(),id))
        if not r.rowcount: return 'Not found',404
    return jsonify(ok=True)

@app.delete('/api/resumes/<int:id>')
def delete(id):
    with db() as c: c.execute('DELETE FROM resumes WHERE id=?',(id,))
    return jsonify(ok=True)

@app.post('/api/render')
def preview():
    d=request.get_json(); return jsonify(html=document(d['body'],d.get('theme'),d.get('size',10.5)))

@app.post('/api/export/<kind>')
def export(kind):
    d=request.get_json(); html=document(d['body'],d.get('theme'),d.get('size',10.5)); name=re.sub(r'[/\\\x00-\x1f]','_',str(d.get('title','resume')))[:100] or 'resume'
    # Embed complete font files instead of subsets. This keeps CJK glyph maps
    # intact in PDF viewers that do not handle subsetted TTC fonts correctly.
    if kind=='pdf': data=HTML(string=html, base_url=app.root_path).write_pdf(full_fonts=True); mime='application/pdf'
    elif kind=='html': data=html.encode(); mime='text/html'
    elif kind=='md': data=d['body'].encode(); mime='text/markdown'
    else: return 'Not found',404
    return send_file(io.BytesIO(data),mimetype=mime,as_attachment=True,download_name=f'{name}.{kind}')

if __name__=='__main__': app.run(host='127.0.0.1',port=5050)
