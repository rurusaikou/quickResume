import tempfile, unittest
from unittest.mock import patch
from pathlib import Path
import app

class ResumeTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.old=app.DB
        app.DB=Path(self.tmp.name)/'test.db'; self.c=app.app.test_client()
    def tearDown(self):
        app.DB=self.old; self.tmp.cleanup()
    def test_crud(self):
        r=self.c.post('/api/resumes',json={'title':'AI PM','body':'# Test'}); self.assertEqual(r.status_code,201); i=r.json['id']
        self.assertEqual(self.c.get(f'/api/resumes/{i}').json['body'],'# Test')
        self.assertEqual(self.c.put(f'/api/resumes/{i}',json={'title':'New','body':'# Updated'}).status_code,200)
        self.assertEqual(self.c.get('/api/resumes').json[0]['title'],'New')
        self.c.delete(f'/api/resumes/{i}'); self.assertEqual(self.c.get(f'/api/resumes/{i}').status_code,404)
    def test_rolemi_import(self):
        data = dict(jobTitle='AI产品经理', resumeTitle='基础简历',
                    timestamp='2026-12-05T00:15:32+09:00', markdown='# 姓名\n\n- **经历**  \n')
        for suffix in ('', '_2', '_3'):
            response = self.c.post('/api/import/rolemi', json=data, base_url='http://127.0.0.1:5050')
            self.assertEqual(response.status_code, 201)
            self.assertTrue(response.json['success'])
            resume_id = response.json['resumeId']
            self.assertEqual(response.json['title'], 'AI产品经理_基础简历_1205' + suffix)
            self.assertEqual(response.json['url'], f'http://127.0.0.1:5050/?resume={resume_id}')
            self.assertEqual(self.c.get(f'/api/resumes/{resume_id}').json['body'], data['markdown'])
        self.assertEqual(len(self.c.get('/api/resumes').json), 3)

    def test_rolemi_import_validation(self):
        data = dict(jobTitle='PM', resumeTitle='Resume', timestamp='2026-12-05T12:00:00Z', markdown='# Name')
        def post(payload, **kwargs):
            return self.c.post('/api/import/rolemi', json=payload, base_url='http://127.0.0.1:5050', **kwargs)
        for key in data:
            for value in (None, '', 123):
                self.assertEqual(post({**data, key: value}).status_code, 400)
        for timestamp in ('1205', '2026-02-30T00:00:00Z', '2026-12-05T12:00:00'):
            self.assertEqual(post({**data, 'timestamp': timestamp}).status_code, 400)
        self.assertEqual(post(data, headers={'Origin': 'https://example.com'}).status_code, 403)
        self.assertEqual(self.c.post('/api/import/rolemi', json=data, base_url='http://evil.example:5050').status_code, 403)
        self.assertEqual(self.c.post('/api/import/rolemi', data='{}', content_type='text/plain', base_url='http://127.0.0.1:5050').status_code, 415)
        self.assertEqual(len(self.c.get('/api/resumes').json), 0)
        self.assertEqual(post(data, headers={'Origin': 'chrome-extension://' + 'a' * 32}).status_code, 201)

    def test_render(self):
        html=app.document('# 简历\n\n- **技能**\n\n<script>alert(1)</script>')
        self.assertIn('<h1>简历</h1>',html); self.assertIn('<strong>技能</strong>',html); self.assertNotIn('<script>',html)
    def test_exports(self):
        d={'title':'简历','body':'# 简历\n\nPython'}
        self.assertIn(b'<h1>',self.c.post('/api/export/html',json=d).data)
        self.assertEqual(self.c.post('/api/export/md',json=d).data,d['body'].encode())
        response=self.c.post('/api/export/pdf',json=d)
        if response.status_code == 503:
            self.skipTest('No installed Chrome, Edge or Chromium')
        self.assertEqual(response.status_code,200)
        self.assertTrue(response.data.startswith(b'%PDF'))
        self.assertLess(len(response.data),1_000_000)

    def test_template_render_and_export_use_same_document(self):
        body='# 示例姓名\n\n电话：123\n\n## 工作经历\n\n### 项目 | 系统工程师 | 2024.10 — 至今\n\n项目内容\n\n## 技能\n\nPython'
        for theme in ('minimal','business'):
            d={'title':'简历','body':body,'theme':theme,'size':10.5}
            html=self.c.post('/api/render',json=d).json['html']
            self.assertIn(f'<body class="{theme}">',html)
            self.assertIn('class="entry-date"',html)
            self.assertEqual(self.c.post('/api/export/html',json=d).data.decode(),html)
            with patch('app.generate_pdf', return_value=b'%PDF-mock') as renderer:
                self.assertEqual(self.c.post('/api/export/pdf',json=d).data,b'%PDF-mock')
                renderer.assert_called_once_with(html)
            self.assertEqual(self.c.post('/api/export/md',json=d).data.decode(),body)

    def test_typography_shared_by_render_and_exports(self):
        d = {'title': '简历', 'body': '# 简历\n\n## 教育背景', 'theme': 'business', 'size': 11.5,
             'typography': {'font_cjk': 'PingFang SC', 'font_latin': 'Arial', 'h2_size': 14,
                            'margin_left': 12, 'line_height': 1.6, 'theme_color': '#24518e'}}
        html = self.c.post('/api/render', json=d).json['html']
        self.assertIn('--font-size:11.5pt', html)
        self.assertIn('--qr-h2_size:14pt', html)
        self.assertIn('@page business{margin:11mm 14mm 11mm 12mm}', html)
        self.assertEqual(self.c.post('/api/export/html', json=d).data.decode(), html)
        with patch('app.generate_pdf', return_value=b'%PDF-mock') as renderer:
            self.assertEqual(self.c.post('/api/export/pdf', json=d).data, b'%PDF-mock')
            renderer.assert_called_once_with(html)
        self.assertEqual(self.c.post('/api/export/md', json=d).data.decode(), d['body'])

    def test_markdown_export_does_not_render_html(self):
        body = '# 原始简历\n\n- 内容  \n'
        with patch('app.render_document', side_effect=AssertionError('unexpected rendering')):
            response = self.c.post('/api/export/md', json={'title': '简历', 'body': body})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data, body.encode())

    def test_preview_and_formatted_exports_share_rendering(self):
        data = {'title': '简历', 'body': '# 原文', 'theme': 'business', 'size': 12}
        with patch('app.render_document', return_value='<h1>共享渲染</h1>') as render:
            self.assertEqual(self.c.post('/api/render', json=data).json['html'], '<h1>共享渲染</h1>')
            self.assertEqual(self.c.post('/api/export/html', json=data).data.decode(), '<h1>共享渲染</h1>')
            with patch('app.generate_pdf', return_value=b'%PDF-mock') as pdf:
                self.assertEqual(self.c.post('/api/export/pdf', json=data).data, b'%PDF-mock')
                pdf.assert_called_once_with('<h1>共享渲染</h1>')
            self.assertEqual(render.call_count, 3)
