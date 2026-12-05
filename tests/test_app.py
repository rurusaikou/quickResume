import tempfile, unittest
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
    def test_render(self):
        html=app.document('# 简历\n\n- **技能**\n\n<script>alert(1)</script>')
        self.assertIn('<h1>简历</h1>',html); self.assertIn('<strong>技能</strong>',html); self.assertNotIn('<script>',html)
    def test_exports(self):
        d={'title':'简历','body':'# 简历\n\nPython'}
        self.assertIn(b'<h1>',self.c.post('/api/export/html',json=d).data)
        pdf=self.c.post('/api/export/pdf',json=d).data
        self.assertTrue(pdf.startswith(b'%PDF'))
        self.assertGreater(len(pdf),10_000)  # CJK font data is embedded.
        self.assertEqual(self.c.post('/api/export/md',json=d).data,d['body'].encode())
