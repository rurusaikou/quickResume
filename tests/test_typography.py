import unittest
from resume_layout import typography_css, normalize_size


class TypographyTest(unittest.TestCase):
    def test_defaults_keep_original_css(self):
        self.assertEqual(typography_css('minimal', {}), '')
        self.assertEqual(typography_css('business', None), '')
        self.assertEqual(normalize_size(None), 10.5)
        self.assertEqual(normalize_size(11.5), 11.5)

    def test_all_overrides(self):
        css = typography_css('business', dict(font_latin='Arial', font_cjk='思源黑体', name_size=24,
            h2_size=14, h3_size=12, h4_size=10, line_height=1.6, paragraph_gap=4,
            section_gap=8, list_gap=2, margin_top=10, margin_bottom=12, margin_left=13,
            margin_right=15, theme_color='#24518e', text_color='#111111', rule_color='#aaaaaa'))
        for expected in ['"Arial","思源黑体"', '--qr-name_size:24pt', '--qr-h2_size:14pt',
                         '--qr-h3_size:12pt', '--qr-h4_size:10pt', '--qr-line_height:1.6',
                         '--qr-paragraph_gap:4pt', '--qr-section_gap:8pt', '--qr-list_gap:2pt',
                         '@page business{margin:10mm 15mm 12mm 13mm}', 'max-width:182mm',
                         'padding:10mm 15mm 12mm 13mm', '--qr-theme_color:#24518e',
                         '--qr-text_color:#111111', '--qr-rule_color:#aaaaaa']:
            self.assertIn(expected, css)

    def test_invalid_values_ignored(self):
        css = typography_css('minimal', {'font_cjk': '</style><script>alert(1)</script>',
            'font_latin': 'url(https://x)', 'h2_size': float('nan'), 'margin_top': -1,
            'line_height': True, 'theme_color': 'red;display:none', 'unknown': 1})
        self.assertEqual(css, '')
        self.assertEqual(normalize_size(float('inf')), 10.5)

    def test_margins_partial_preserve_theme_defaults(self):
        self.assertIn('@page{margin:14mm 16mm 14mm 10mm}', typography_css('minimal', {'margin_left':10}))
        self.assertIn('@page business{margin:11mm 14mm 11mm 10mm}', typography_css('business', {'margin_left':10}))
