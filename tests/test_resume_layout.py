"""Layout regressions using sanitised HTML; no Flask or browser required."""
import base64
import unittest

from resume_layout import THEMES, layout_resume, normalize_theme, split_blocks

SAMPLE = (
    '<h1>示例姓名</h1>\n<p>电话：123 · 邮箱：name@example.com</p>\n'
    '<h2>教育背景</h2><h3>大学 | 硕士 | 2021.09 — 2024.07</h3><p>研究方向</p>'
    '<h2>工作经历</h2><h3>公司 | 系统工程师</h3><p><strong>2024.10 — 至今</strong></p>'
    '<h4>项目 A</h4><p><strong>系统工程师 | 2024.10 — 2025.08</strong></p>'
    '<ul><li>项目内容 <a href="https://example.com">详情</a></li></ul>'
    '<h2>技能</h2><p>Python / 日本語 / English</p>'
    '<h2>论文发表</h2><p>研究成果</p><h2>其他经历</h2><p>额外内容</p>'
)


class ResumeLayoutTest(unittest.TestCase):
    def test_theme_aliases(self):
        self.assertEqual(normalize_theme('classic'), 'minimal')
        self.assertEqual(normalize_theme('modern'), 'business')
        self.assertEqual(normalize_theme(None), 'minimal')
        self.assertEqual(normalize_theme('<script>'), 'minimal')
        for theme in THEMES:
            self.assertEqual(normalize_theme(theme), theme)

    def test_two_themes_keep_content_and_align_dates(self):
        for theme in THEMES:
            with self.subTest(theme=theme):
                html = layout_resume(SAMPLE, theme)
                for word in ('示例姓名', '教育背景', '工作经历', '项目内容', '技能', '论文发表', '其他经历', '额外内容', 'Python / 日本語 / English'):
                    self.assertIn(word, html)
                self.assertIn('<a href="https://example.com">详情</a>', html)
                self.assertEqual(html.count('class="entry-date"'), 3)
                self.assertIn('<span class="entry-role">硕士</span>', html)
                self.assertNotIn('resume-photo', html)
                self.assertIn('class="resume-header"', html)
                self.assertNotIn('resume-aside', html)
                self.assertLess(html.index('论文发表'), html.index('其他经历'))

    def test_nested_blocks_and_unstructured_content_are_preserved(self):
        nested = '<blockquote><h2>技能</h2><p>引用内容</p></blockquote>'
        raw = '前置文本\n<h2>工作经历</h2>' + nested + '<p>普通文字，不是日期</p><hr>结束文本'
        self.assertEqual([b.tag for b in split_blocks(raw)], ['', 'h2', 'blockquote', 'p', 'hr', ''])
        html = layout_resume(raw, 'modern-dual')
        self.assertIn(nested, html)
        self.assertIn('前置文本', html)
        self.assertIn('结束文本', html)
        self.assertNotIn('resume-aside', html)
        self.assertNotIn('resume-header', html)
        # A one-section document stays single-column.
        single = layout_resume('<h2>技能</h2><p>Python</p>', 'modern-dual')
        self.assertNotIn('resume-aside', single)
        self.assertEqual(single.count('Python'), 1)

    def test_intro_flows_beside_photo_before_first_h2(self):
        data = 'data:image/jpeg;base64,' + base64.b64encode(b'\xff\xd8\xff\x00\xff\xd9').decode()
        raw = ('<h1>名字</h1><p>电话：123</p><p>研究方向与个人优势介绍。</p>'
               '<ul><li>补充信息</li></ul><h2>工作经历</h2><p>经历正文</p>')
        for theme in THEMES:
            for photo in ('', data):
                with self.subTest(theme=theme, photo=bool(photo)):
                    html = layout_resume(raw, theme, photo)
                    header, rest = html.split('</header>', 1)
                    self.assertIn('<p class="identity-contact">电话：123</p>', header)
                    self.assertIn('<p>研究方向与个人优势介绍。</p>', header)
                    self.assertIn('<ul><li>补充信息</li></ul>', header)
                    self.assertIn('<h2>工作经历</h2>', rest)
                    self.assertNotIn('经历正文', header)
                    self.assertEqual(html.count('研究方向与个人优势介绍。'), 1)
                    if photo:
                        self.assertLess(header.index('resume-photo'), header.index('class="identity"'))
                    else:
                        self.assertNotIn('resume-photo', header)

    def test_heading_links_are_preserved(self):
        raw = '<h3><a href="https://example.com">项目</a> | 2024.10</h3>'
        self.assertIn(raw, layout_resume(raw, 'minimal'))
        raw = '<h3><a href="https://example.com">项目</a></h3><p>2024.10</p>'
        html = layout_resume(raw, 'business')
        self.assertIn('<a href="https://example.com">项目</a>', html)
        self.assertIn('class="entry-date"', html)

    def test_photo_validation(self):
        # Minimal JPEG-shaped byte fixture; validates the safe embedding contract,
        # not image decoding (which is exercised in the browser smoke test).
        data = 'data:image/jpeg;base64,' + base64.b64encode(b'\xff\xd8\xff\x00\xff\xd9').decode()
        for theme in THEMES:
            self.assertIn(f'src="{data}"', layout_resume(SAMPLE, theme, data))
        for bad in ('https://example.com/photo.jpg', 'file:///private/photo.jpg', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/jpeg;base64,invalid!', data + '" onerror="alert(1)', 'data:image/jpeg;base64,' + 'A' * 250000):
            self.assertNotIn('resume-photo', layout_resume(SAMPLE, 'minimal', bad))

    def test_no_hardcoded_personal_information(self):
        for theme in THEMES:
            self.assertEqual(layout_resume('', theme), '')
            self.assertIn('<p>只有正文</p>', layout_resume('<p>只有正文</p>', theme))

    def test_removed_theme_falls_back_without_reordering(self):
        self.assertEqual(THEMES, ('minimal', 'business'))
        self.assertEqual(normalize_theme('modern-dual'), 'minimal')
        self.assertEqual(layout_resume(SAMPLE, 'modern-dual'), layout_resume(SAMPLE, 'minimal'))
        html = layout_resume(SAMPLE, 'modern-dual')
        self.assertNotIn('resume-columns', html)
        self.assertLess(html.index('工作经历'), html.index('技能'))
