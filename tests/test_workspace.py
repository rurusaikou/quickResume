"""Offline UI smoke test; exercises the real workspace with mock API responses.

Run: python -m unittest discover -s tests -p test_workspace.py
Uses an installed Chrome/Edge/Chromium, without downloading browsers.
"""
import base64
import json
import os
from pathlib import Path
import re
import shutil
import unittest

from playwright.sync_api import Error, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = '# 示例姓名\n\n## 个人优势\n中文、日本語、English\n\n- test'
MOCK = r"""({rows, pdf, css}) => {
  const store = new Map();
  Object.defineProperty(window, 'localStorage', {value: {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: k => store.delete(k)
  }});
  window.testRows = rows;
  window.exportCount = 0;
  window.exportKinds = [];
  window.lastRender = null;
  window.lastExport = null;
  window.unavailable = false;
  const json = (x, status = 200) => new Response(JSON.stringify(x), {
    status, headers: {'Content-Type': 'application/json'}
  });
  const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const render = d => '<!doctype html><html><head><meta charset="utf-8"><style>' + css +
    '</style></head><body class="' + escape(d.theme || '') + '"><main class="resume">' + (d.photo ? '<img class="resume-photo" src="' + d.photo + '">' : '') + d.body.split('\n').map(line => {
      const m = line.match(/^(#{1,6}) (.*)/);
      return m ? `<h${m[1].length}>${escape(m[2])}</h${m[1].length}>` : `<p>${escape(line)}</p>`;
    }).join('') + '</main></body></html>';
  window.fetch = async (url, opts = {}) => {
    const d = opts.body ? JSON.parse(opts.body) : {}, method = opts.method || 'GET';
    if (url === '/api/resumes' && method === 'GET') return json(testRows);
    if (url === '/api/resumes' && method === 'POST') {
      const row = {id: Math.max(0, ...testRows.map(r => r.id)) + 1,
        title: d.title || '新简历', body: d.body || '# 新简历', updated: new Date().toISOString()};
      testRows.push(row); return json(row, 201);
    }
    if (url.startsWith('/api/resumes/')) {
      const id = Number(url.split('/').pop()), row = testRows.find(r => r.id === id);
      if (method === 'GET') return json(row);
      if (method === 'PUT') { Object.assign(row, d); return json({ok: true}); }
      if (method === 'DELETE') { window.testRows = testRows.filter(r => r.id !== id); return json({ok: true}); }
    }
    if (url === '/api/render') { window.lastRender = d; return json({html: render(d)}); }
    if (url.startsWith('/api/export/')) { exportKinds.push(url.split('/').pop()); window.lastExport = d; }
    if (url === '/api/export/pdf') {
      exportCount++;
      if (unavailable) return json({code: 'BROWSER_UNAVAILABLE', message: 'no browser'}, 503);
      return new Response(Uint8Array.from(atob(pdf), x => x.charCodeAt(0)), {
        headers: {'Content-Type': 'application/pdf'}
      });
    }
    if (url === '/api/export/md') return new Response(d.body);
    if (url === '/api/export/html') return new Response(render(d));
    return json({}, 404);
  };
}"""


def launch_local(p):
    candidates = [{'channel': 'chrome'}, {'channel': 'msedge'}]
    paths = [os.environ.get('PDF_BROWSER_PATH'),
             '/Applications/Chromium.app/Contents/MacOS/Chromium',
             shutil.which('chromium'), shutil.which('chromium-browser'),
             shutil.which('google-chrome'), shutil.which('microsoft-edge')]
    candidates += [{'executable_path': path} for path in paths if path and Path(path).is_file()]
    for options in candidates:
        try:
            return p.chromium.launch(headless=True, **options)
        except Error:
            pass
    return None


class WorkspaceTest(unittest.TestCase):
    def test_workspace(self):
        with sync_playwright() as p:
            browser = launch_local(p)
            if browser is None:
                self.skipTest('No installed Chrome, Edge, or Chromium')
            try:
                fixture = browser.new_page()
                fixture.set_content('<h1>Example PDF</h1>')
                pdf = base64.b64encode(fixture.pdf()).decode()
                fixture.close()
                page = browser.new_page(viewport={'width': 1646, 'height': 928}, accept_downloads=True)
                page.set_default_timeout(10000)
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                html = (ROOT / 'templates/index.html').read_text(encoding='utf-8')
                css = (ROOT / 'static/workspace.css').read_text(encoding='utf-8')
                # Inline assets so the smoke test does not require a running Flask server.
                html = re.sub(r'<link rel="icon"[^>]*>', '', html)
                html = re.sub(r'<link rel="stylesheet"[^>]*>', lambda _: '<style>' + css + '</style>', html)
                html = re.sub(r'<script defer[^>]*></script>', '', html)
                logo = base64.b64encode((ROOT / 'static/quickresume.svg').read_bytes()).decode()
                html = html.replace("{{ url_for('static', filename='quickresume.svg') }}", 'data:image/svg+xml;base64,' + logo)
                rows = [dict(id=i, title=title, body=SAMPLE, updated='2026-12-05T05:00:00Z')
                        for i, title in enumerate(['AI产品经理简历', 'AI解决方案顾问简历', 'IT咨询简历', '系统工程师简历'], 1)]
                page.set_content(html)
                page.evaluate(MOCK, {'rows': rows, 'pdf': pdf,
                    'css': (ROOT / 'static/resume.css').read_text(encoding='utf-8')})
                page.add_script_tag(content=(ROOT / 'static/workspace.js').read_text(encoding='utf-8'))
                page.wait_for_function("document.querySelector('#preview').contentDocument?.querySelector('h1')?.textContent === '示例姓名'")
                page.wait_for_function("!document.querySelector('#title').readOnly")
                # Sidebar collapse releases space, retains actions and remembers the choice.
                sidebar = page.locator('#resume-library')
                expanded = sidebar.bounding_box()['width']
                page.locator('#search').fill('IT')
                page.locator('#sidebar-toggle').click()
                page.wait_for_function("document.querySelector('#resume-library').offsetWidth === 48")
                self.assertGreater(expanded, 48)
                self.assertFalse(page.locator('#search').is_visible())
                self.assertEqual(page.locator('.resume-select').count(), 4)
                self.assertTrue(page.locator('#new').is_visible())
                self.assertTrue(page.locator('#import').is_visible())
                self.assertEqual(page.locator('#sidebar-toggle').get_attribute('aria-expanded'), 'false')
                self.assertEqual(page.evaluate("localStorage.getItem('quickresume.sidebar-collapsed')"), 'true')
                page.locator('.resume-select').nth(1).click()
                page.wait_for_function("document.querySelector('#title').value === 'AI解决方案顾问简历' && !document.querySelector('#title').readOnly")
                page.locator('.resume-select').first.click()
                page.wait_for_function("document.querySelector('#title').value === 'AI产品经理简历' && !document.querySelector('#title').readOnly")
                page.locator('#sidebar-toggle').click()
                page.wait_for_function("document.querySelector('#resume-library').offsetWidth > 100")
                self.assertTrue(page.locator('#search').is_visible())
                self.assertEqual(page.locator('.resume-select').count(), 1)
                self.assertEqual(page.evaluate("localStorage.getItem('quickresume.sidebar-collapsed')"), 'false')
                page.locator('#search').fill('')
                # The fixed gutter tracks logical lines, including soft wraps and scrolling.
                editor = page.locator('#body')
                original_body = editor.input_value()
                sample = '# 第一行\n' + 'long text 中文 ' * 150 + '\n' + '\n'.join('line ' + str(i) for i in range(100))
                editor.fill(sample)
                page.wait_for_function("document.querySelectorAll('.line-number').length === 102")
                page.evaluate("fitHighlight()")
                self.assertTrue(page.evaluate("""() => {
                    const lines = document.querySelectorAll('#highlight .line');
                    const numbers = document.querySelectorAll('.line-number');
                    return lines[1].getBoundingClientRect().height > 50 &&
                        [...numbers].every((n, i) => Math.abs(n.getBoundingClientRect().top - lines[i].getBoundingClientRect().top) < 1);
                }"""))
                page.evaluate("editor.setSelectionRange(editor.value.indexOf('long'), editor.value.indexOf('long')); updateActiveLine()")
                self.assertEqual(page.locator('.line-number.current').inner_text(), '2')
                page.evaluate("editor.scrollTop = 500; syncEditorScroll()")
                self.assertTrue(page.evaluate("""() => Math.abs(document.querySelectorAll('.line-number')[30].getBoundingClientRect().top - document.querySelectorAll('#highlight .line')[30].getBoundingClientRect().top) < 1"""))
                page.locator('#wrap').uncheck()
                page.evaluate("fitHighlight(); editor.scrollTop = 0; editor.scrollLeft = 400; syncEditorScroll()")
                self.assertTrue(page.evaluate("""() => {
                    const n = document.querySelector('.line-number'), g = document.querySelector('#line-gutter');
                    return editor.scrollLeft > 0 && n.getBoundingClientRect().right <= g.getBoundingClientRect().right - 10;
                }"""))
                page.locator('#wrap').check()
                editor.fill(original_body)
                page.evaluate("editor.scrollTop = 0; editor.scrollLeft = 0; fitHighlight()")
                # Theme picker changes only layout, not the original Markdown.
                self.assertEqual(page.locator('#theme').input_value(), 'minimal')
                original = page.locator('#body').input_value()
                for theme, label in [('business', '商务蓝'), ('minimal', '极简专业')]:
                    page.locator('#theme-picker').click()
                    self.assertTrue(page.locator('#template-dialog').is_visible())
                    self.assertEqual(page.locator('.template-card').count(), 2)
                    page.locator(f'[data-theme={theme}]').click()
                    self.assertFalse(page.locator('#template-dialog').is_visible())
                    self.assertEqual(page.locator('#theme-label').inner_text(), label)
                    page.wait_for_function(f"lastRender?.theme === '{theme}'")
                    self.assertEqual(page.locator('#body').input_value(), original)
                    self.assertEqual(page.evaluate('exportKinds.length'), 0)
                # Optional photo is compressed locally, included in render/export and removable.
                page.locator('#theme-picker').click()
                png = page.evaluate("""() => {
                    const c = document.createElement('canvas'); c.width = 900; c.height = 1200;
                    const ctx = c.getContext('2d'); ctx.fillStyle = '#a1c6eb'; ctx.fillRect(0, 0, 900, 1200);
                    return c.toDataURL('image/png').split(',')[1];
                }""")
                page.locator('#photo-input').set_input_files({'name': 'sample.png', 'mimeType': 'image/png', 'buffer': base64.b64decode(png)})
                page.wait_for_function("lastRender?.photo?.startsWith('data:image/jpeg;base64,')")
                self.assertTrue(page.locator('#photo-preview').is_visible())
                self.assertLess(len(page.evaluate('lastRender.photo')), 250000)
                self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('quickresume.document.1')).photo"), page.evaluate('lastRender.photo'))
                page.get_by_role('button', name='关闭模板面板').click()
                page.locator('#export-menu').click()
                page.locator('[data-export=html]').click()
                with page.expect_download() as photo_download:
                    page.locator('#export-download').click()
                self.assertTrue(photo_download.value.suggested_filename.endswith('.html'))
                self.assertTrue(page.evaluate("lastExport.photo.startsWith('data:image/jpeg;base64,')"))
                page.locator('#theme-picker').click()
                page.locator('#photo-remove').click()
                page.wait_for_function("lastRender?.photo === ''")
                self.assertFalse(page.locator('#photo-preview').is_visible())
                page.keyboard.press('Escape')
                self.assertFalse(page.locator('#template-dialog').is_visible())
                # Search, edit, autosave, HTML source and formatting.
                page.locator('#search').fill('IT')
                self.assertEqual(page.locator('.resume-row').count(), 1)
                page.locator('#search').fill('')
                self.assertEqual(page.locator('.resume-row').count(), 4)
                page.locator('#body').fill('# 修改后的简历\n\n- test')
                page.wait_for_function("testRows[0].body.startsWith('# 修改')")
                page.wait_for_function("document.querySelector('#preview').contentDocument?.querySelector('h1')?.textContent === '修改后的简历'")
                page.locator('#tab-html').click()
                self.assertIn('<h1>', page.locator('#html-source').input_value())
                page.locator('#tab-md').click()
                page.locator('#body').evaluate('(e) => {e.focus(); e.setSelectionRange(e.value.length-4,e.value.length)}')
                page.locator('[data-format=bold]').click()
                self.assertIn('**test**', page.locator('#body').input_value())
                editor = page.locator('#body')
                bold = page.locator('[data-format=bold]')
                self.assertEqual(bold.get_attribute('aria-pressed'), 'true')
                bold.click()
                self.assertTrue(editor.input_value().endswith('- test'))
                bold.click()
                self.assertTrue(editor.input_value().endswith('- **test**'))
                bold.click()
                self.assertTrue(editor.input_value().endswith('- test'))
                # Recover the duplicated markers produced by the old toolbar.
                editor.fill('******test******')
                editor.evaluate('(e) => {e.focus(); e.setSelectionRange(6,10)}')
                bold.click()
                self.assertEqual(editor.input_value(), 'test')
                # Empty selection must not insert placeholders.
                editor.evaluate('(e) => e.setSelectionRange(0,0)')
                bold.click()
                self.assertEqual(editor.input_value(), 'test')
                # Toggle inline markup and retain the selected content.
                for kind, expected in [('italic', '*test*'), ('code', '`test`')]:
                    editor.evaluate('(e) => {e.focus(); e.select()}')
                    button = page.locator(f'[data-format={kind}]')
                    button.click()
                    self.assertEqual(editor.input_value(), expected)
                    button.click()
                    self.assertEqual(editor.input_value(), 'test')
                # Real links must use the URL provided by the user, not a placeholder.
                editor.evaluate('(e) => {e.focus(); e.select()}')
                page.once('dialog', lambda d: d.accept('https://example.org/'))
                page.locator('[data-format=link]').click()
                self.assertEqual(editor.input_value(), '[test](https://example.org/)')
                page.locator('[data-format=link]').click()
                self.assertEqual(editor.input_value(), 'test')
                for kind, prefix in [('h1','# '),('h2','## '),('h3','### '),('ul','- '),('ol','1. '),('quote','> ')]:
                    editor.evaluate('(e) => {e.focus(); e.select()}')
                    button = page.locator(f'[data-format={kind}]')
                    button.click()
                    self.assertEqual(editor.input_value(), prefix + 'test')
                    button.click()
                    self.assertEqual(editor.input_value(), 'test')
                editor.evaluate('(e) => {e.focus(); e.select()}')
                bold.click()
                page.locator('[data-format=undo]').click()
                self.assertEqual(editor.input_value(), 'test')
                page.locator('[data-format=redo]').click()
                self.assertEqual(editor.input_value(), '**test**')
                # Actual PDF endpoint is called only on demand; changing content marks it stale.
                page.locator('#tab-pdf').click()
                page.wait_for_function("document.querySelector('#pdf-status').textContent === 'PDF 已就绪'")
                self.assertTrue(page.locator('#pdf-frame').get_attribute('src').startswith('blob:'))
                self.assertEqual(page.evaluate('exportCount'), 1)
                page.locator('#body').fill('# Another')
                self.assertIn('刷新', page.locator('#pdf-status').inner_text())
                self.assertEqual(page.evaluate('exportCount'), 1)
                page.locator('#refresh-pdf').click()
                page.wait_for_function("document.querySelector('#pdf-status').textContent === 'PDF 已就绪'")
                self.assertEqual(page.evaluate('exportCount'), 2)
                # Zoom, resizable split and focus mode.
                page.locator('#tab-a4').click()
                page.wait_for_function("document.querySelector('#paper-sheet').getBoundingClientRect().width > 0")
                old = page.locator('#paper-sheet').bounding_box()['width']
                page.locator('#zoom-in').click()
                self.assertGreater(page.locator('#paper-sheet').bounding_box()['width'], old)
                page.locator('#zoom-fit').click()
                page.locator('#splitter').focus()
                page.keyboard.press('ArrowRight')
                self.assertEqual(page.locator('#splitter').get_attribute('aria-valuenow'), '49')
                page.locator('#focus-editor').click()
                self.assertEqual(page.locator('#workspace').get_attribute('data-mode'), 'edit')
                page.locator('#focus-editor').click()
                self.assertEqual(page.locator('#workspace').get_attribute('data-mode'), 'split')
                page.locator('#focus-paper').click()
                self.assertEqual(page.locator('#workspace').get_attribute('data-mode'), 'preview')
                page.keyboard.press('Escape')
                self.assertEqual(page.locator('#workspace').get_attribute('data-mode'), 'split')
                self.assertEqual(page.locator('#layout, #focus-preview').count(), 0)
                # Choosing a format must not download until the main button is clicked.
                main_export = page.locator('#export-download')
                for kind, label in [('pdf', 'PDF'), ('html', 'HTML'), ('md', 'Markdown')]:
                    count = page.evaluate('exportKinds.length')
                    page.locator('#export-menu').click()
                    page.locator(f'[data-export={kind}]').click()
                    self.assertEqual(main_export.inner_text(), '导出 ' + label)
                    self.assertEqual(page.evaluate('exportKinds.length'), count)
                    with page.expect_download() as download:
                        main_export.click()
                    self.assertTrue(download.value.suggested_filename.endswith('.' + kind))
                    self.assertEqual(page.evaluate('exportKinds.length'), count + 1)
                page.locator('#export-menu').click()
                page.locator('[data-export=pdf]').click()
                page.evaluate('unavailable = true')
                main_export.click()
                page.wait_for_selector('#print-fallback')
                self.assertTrue(page.locator('#print-fallback').get_attribute('href').startswith('blob:'))
                page.evaluate('unavailable = false')
                # Document actions and appearance persistence.
                page.locator('.row-menu').first.click()
                page.get_by_role('button', name='复制简历', exact=True).click()
                page.wait_for_function("document.querySelector('#title').value.endsWith('副本') && !document.querySelector('#title').readOnly")
                self.assertEqual(page.evaluate('testRows.length'), 5)
                self.assertIsNone(page.locator('#pdf-frame').get_attribute('src'))
                page.locator('#theme-picker').click()
                page.locator('[data-theme=business]').click()
                page.locator('#typography-toggle').click()
                self.assertTrue(page.locator('#typography-panel').is_visible())
                page.locator('#size').fill('11')
                # Font picker uses our own searchable list, not the native datalist.
                self.assertEqual(page.locator('datalist').count(), 0)
                self.assertNotIn('留空使用模板默认值', page.locator('#typography-panel').inner_text())
                cjk_trigger = page.locator('[data-font-field="type-font_cjk"]')
                latin_trigger = page.locator('[data-font-field="type-font_latin"]')
                cjk_trigger.click()
                self.assertTrue(page.locator('#font-popup').is_visible())
                page.locator('#font-search').fill('PingFang SC')
                page.locator('#font-search').press('Enter')
                self.assertEqual(page.locator('#type-font_cjk').input_value(), 'PingFang SC')
                self.assertFalse(page.locator('#font-popup').is_visible())
                latin_trigger.click()
                page.locator('#font-search').fill('Custom Example Font')
                page.get_by_role('option', name='使用自定义字体：Custom Example Font').click()
                self.assertEqual(page.locator('#type-font_latin').input_value(), 'Custom Example Font')
                latin_trigger.click()
                page.locator('#font-search').fill('Arial')
                page.locator('#font-search').press('Escape')
                self.assertFalse(page.locator('#font-popup').is_visible())
                self.assertTrue(page.locator('#typography-panel').is_visible())
                self.assertEqual(page.locator('#type-font_latin').input_value(), 'Custom Example Font')
                # Local font enumeration stays user-initiated and is mocked here.
                page.evaluate("window.queryLocalFonts = async () => [{family:'Apple SD Gothic Neo'}, {family:'Apple SD Gothic Neo'}, {family:'Example Local Font'}]")
                latin_trigger.click()
                page.locator('#local-fonts').click()
                page.get_by_role('option', name='Apple SD Gothic Neo', exact=True).wait_for()
                self.assertEqual(page.get_by_role('option', name='Apple SD Gothic Neo', exact=True).count(), 1)
                page.locator('#font-search').fill('Apple SD')
                page.get_by_role('option', name='Apple SD Gothic Neo', exact=True).click()
                self.assertEqual(page.locator('#type-font_latin').input_value(), 'Apple SD Gothic Neo')
                latin_trigger.click()
                page.get_by_role('option', name='系统默认', exact=True).click()
                self.assertEqual(page.locator('#type-font_latin').input_value(), '')
                # Direct typing remains available if font enumeration is unsupported.
                page.locator('#type-font_latin').fill('Arial')
                page.locator('#type-font_latin').fill('')
                page.locator('#type-h2_size').fill('14')
                page.locator('#type-margin_left').fill('12')
                page.wait_for_function("lastRender?.typography?.margin_left === 12 && lastRender?.size === 11")
                self.assertEqual(page.evaluate('lastRender.typography.font_cjk'), 'PingFang SC')
                page.locator('#typography-done').click()
                self.assertFalse(page.locator('#typography-panel').is_visible())
                page.locator('.resume-select').first.click()
                page.wait_for_function("document.querySelector('#title').value === 'AI产品经理简历' && !document.querySelector('#title').readOnly")
                page.locator('.resume-select').last.click()
                page.wait_for_function("document.querySelector('#title').value.endsWith('副本') && !document.querySelector('#title').readOnly")
                self.assertEqual(page.locator('#theme').input_value(), 'business')
                self.assertEqual(page.locator('#size').input_value(), '11')
                page.locator('#typography-toggle').click()
                self.assertEqual(page.locator('#type-h2_size').input_value(), '14')
                page.locator('#typography-reset').click()
                page.wait_for_function("lastRender?.size === 10.5 && Object.keys(lastRender?.typography || {}).length === 0")
                self.assertEqual(page.locator('#type-font_cjk').input_value(), '')
                page.locator('#typography-done').click()
                page.on('dialog', lambda dialog: dialog.accept())
                page.locator('.row-menu').last.click()
                page.get_by_role('button', name='删除简历', exact=True).click()
                page.wait_for_function("document.querySelector('#count').textContent === '4'")
                self.assertEqual(page.evaluate('testRows.length'), 4)
                page.set_viewport_size({'width': 850, 'height': 800})
                self.assertFalse(page.locator('#splitter').is_visible())
                self.assertEqual(errors, [])
            finally:
                browser.close()


if __name__ == '__main__':
    unittest.main()
