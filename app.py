from flask import Flask, render_template, request, jsonify, send_file
import markdown, bleach, sqlite3, io, re
from pathlib import Path
from datetime import datetime, timezone
import shutil
import os
from playwright.sync_api import sync_playwright
from playwright.sync_api import Error as PlaywrightError
from resume_layout import normalize_theme, layout_resume, normalize_size, typography_css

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

def document(body, theme='minimal', size=10.5, photo='', typography=None):
    theme = normalize_theme(theme)
    size = normalize_size(size)
    content = layout_resume(render_md(body), theme, photo)
    return f'<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>Resume</title><style>{CSS.read_text(encoding="utf-8")} :root{{--font-size:{size:g}pt;}}{typography_css(theme, typography)}</style></head><body class="{theme}"><main class="resume">{content}</main></body></html>'

class BrowserUnavailableError(RuntimeError):
    pass

def generate_pdf(html):
    """
    优先复用本地已安装的浏览器。
    不额外下载 Chromium。
    """

    with sync_playwright() as p:

        browser = None

        # 优先使用本地 Chrome、Edge
        for channel in ['chrome', 'msedge']:
            try:
                browser = p.chromium.launch(
                    channel=channel,
                    headless=True
                )
                app.logger.info(
                    f'PDF renderer: {channel}'
                )
                break

            except PlaywrightError:
                continue

        # 尝试本地 Chromium 或自定义路径
        if browser is None:
            candidates = [
                os.getenv('PDF_BROWSER_PATH'),
                '/Applications/Chromium.app/Contents/MacOS/Chromium',
                shutil.which('chromium'),
                shutil.which('chromium-browser'),
                shutil.which('google-chrome'),
                shutil.which('microsoft-edge'),
            ]

            for path in candidates:
                if not path or not Path(path).is_file():
                    continue

                try:
                    browser = p.chromium.launch(
                        executable_path=path,
                        headless=True
                    )
                    app.logger.info(
                        f'PDF renderer: {path}'
                    )
                    break

                except PlaywrightError:
                    continue

        if browser is None:
            raise BrowserUnavailableError(
                '未找到可用的本地 Chrome、Edge 或 Chromium'
            )

        try:
            page = browser.new_page()

            # 简历生成不需要访问外部网络
            page.context.set_offline(True)

            page.set_content(
                html,
                wait_until='load',
                timeout=15000
            )

            # 使用打印样式
            page.emulate_media(media='print')

            # 等待字体加载完成
            page.evaluate('document.fonts.ready')

            # 使用现有 CSS 中的 A4 和页边距配置
            return page.pdf(
                format='A4',
                print_background=True,
                prefer_css_page_size=True,
                display_header_footer=False
            )

        finally:
            browser.close()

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

@app.post('/api/import/rolemi')
def import_rolemi():
    # This local bridge accepts JSON from the same origin, browser extensions,
    # and local HTTP clients. It does not enable cross-origin access for websites.
    origin = request.headers.get('Origin')
    if request.host != '127.0.0.1:5050' and request.host != 'localhost:5050':
        return jsonify(success=False, message='仅支持本机服务地址'), 403
    if origin and origin not in ('http://127.0.0.1:5050', 'http://localhost:5050') and not re.fullmatch(r'chrome-extension://[a-p]{32}', origin):
        return jsonify(success=False, message='不允许的请求来源'), 403
    if request.mimetype != 'application/json':
        return jsonify(success=False, message='请求必须为 application/json'), 415
    data = request.get_json(silent=True)
    fields = ('jobTitle', 'resumeTitle', 'timestamp', 'markdown')
    if not isinstance(data, dict) or any(not isinstance(data.get(key), str) or not data[key].strip() for key in fields):
        return jsonify(success=False, message='四个字段均为必填的非空字符串'), 400
    job_title, resume_title = (data[key].strip() for key in fields[:2])
    if any(len(name) > 200 or any(ord(ch) < 32 or ord(ch) == 127 for ch in name) for name in (job_title, resume_title)):
        return jsonify(success=False, message='岗位名和简历名须为不超过 200 字的单行文本'), 400
    try:
        timestamp = data['timestamp']
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})', timestamp):
            raise ValueError('invalid timestamp')
        stamp = datetime.fromisoformat(timestamp.replace('Z', '+00:00'))
    except ValueError:
        return jsonify(success=False, message='timestamp 必须为带时区的 ISO 8601 时间'), 400
    base = f'{job_title}_{resume_title}_{stamp:%m%d}'
    title = base
    # Serialize imports (and other SQLite writes) while allocating the name.
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        suffix = 2
        while c.execute('SELECT 1 FROM resumes WHERE title=? LIMIT 1', (title,)).fetchone():
            title = f'{base}_{suffix}'
            suffix += 1
        resume_id = c.execute('INSERT INTO resumes(title,body,updated) VALUES(?,?,?)',
                              (title, data['markdown'], datetime.now(timezone.utc).isoformat())).lastrowid
    return jsonify(success=True, resumeId=resume_id, title=title,
                   url=f'http://127.0.0.1:5050/?resume={resume_id}'), 201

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
    d=request.get_json(); return jsonify(html=document(d['body'],d.get('theme'),d.get('size',10.5),d.get('photo',''),d.get('typography')))

@app.post('/api/export/<kind>')
def export(kind):
    d = request.get_json()

    html = document(
        d['body'],
        d.get('theme'),
        d.get('size', 10.5),
        d.get('photo', ''),
        d.get('typography')
    )

    name = re.sub(
        r'[/\\\x00-\x1f]',
        '_',
        str(d.get('title', 'resume'))
    )[:100] or 'resume'

    if kind == 'pdf':
        try:
            data = generate_pdf(html)
            mime = 'application/pdf'

        except BrowserUnavailableError as e:
            return jsonify(
                code='BROWSER_UNAVAILABLE',
                message=str(e)
            ), 503

        except Exception:
            app.logger.exception('PDF export failed')

            return jsonify(
                code='PDF_EXPORT_FAILED',
                message='PDF 生成失败，请查看服务日志'
            ), 500

    elif kind == 'html':
        data = html.encode('utf-8')
        mime = 'text/html'

    elif kind == 'md':
        data = d['body'].encode('utf-8')
        mime = 'text/markdown'

    else:
        return 'Not found', 404

    return send_file(
        io.BytesIO(data),
        mimetype=mime,
        as_attachment=True,
        download_name=f'{name}.{kind}'
    )
    
if __name__ == '__main__':
    app.config['TEMPLATES_AUTO_RELOAD'] = True
    app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0

    app.run(
        host='127.0.0.1',
        port=5050,
        debug=True,
        use_reloader=True,
        use_debugger=False,
        extra_files=[
            str(CSS),
            str(Path(__file__).with_name('templates') / 'index.html')
        ]
    )