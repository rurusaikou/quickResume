"""Layout-only transformations of already sanitised Markdown HTML.

No new parser dependency, no network resources, and no mutation of the source
Markdown. Top-level H2 sections retain their original order.
"""
import base64
import binascii
import re
from html import escape
from html.parser import HTMLParser
from typing import NamedTuple

THEMES = ('minimal', 'business')
# Preserve the intended single-column layout of documents using the old themes.
ALIASES = {'classic': 'minimal', 'modern': 'business', 'modern-dual': 'minimal'}


def normalize_theme(theme):
    if not isinstance(theme, str):
        return 'minimal'
    theme = ALIASES.get(theme, theme)
    return theme if theme in THEMES else 'minimal'


class Block(NamedTuple):
    tag: str
    html: str
    text: str


class _Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)

    def handle_starttag(self, tag, attrs):
        if tag == 'br':
            self.parts.append('\n')


def _text(html):
    parser = _Text()
    parser.feed(html)
    parser.close()
    return ''.join(parser.parts).strip()


class _TopLevel(HTMLParser):
    """Collect source ranges of top-level elements, leaving nested HTML intact."""
    VOID = {'br', 'hr', 'img', 'input', 'wbr', 'meta', 'link', 'area', 'base',
            'col', 'embed', 'param', 'source', 'track'}

    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.line_offsets = [0] + [m.end() for m in re.finditer('\n', source)]
        self.ranges = []
        self.stack = []
        self.start = 0

    def _position(self):
        line, column = self.getpos()
        return self.line_offsets[line - 1] + column

    def handle_starttag(self, tag, attrs):
        pos = self._position()
        if tag in self.VOID:
            if not self.stack:
                self.ranges.append((pos, pos + len(self.get_starttag_text()), tag))
            return
        if not self.stack:
            self.start = pos
        self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        if not self.stack:
            pos = self._position()
            self.ranges.append((pos, pos + len(self.get_starttag_text()), tag))

    def handle_endtag(self, tag):
        if not self.stack or self.stack[-1] != tag:
            # Sanitised HTML should be balanced. If not, split_blocks will
            # preserve the unmatched source as an ordinary content block.
            return
        self.stack.pop()
        if not self.stack:
            self.ranges.append((self.start, self.source.index('>', self._position()) + 1, tag))


def split_blocks(source):
    parser = _TopLevel(source)
    parser.feed(source)
    parser.close()
    blocks, offset = [], 0
    for start, end, tag in parser.ranges:
        gap = source[offset:start]
        if gap.strip():
            blocks.append(Block('', gap, _text(gap)))
        raw = source[start:end]
        blocks.append(Block(tag, raw, _text(raw)))
        offset = end
    if source[offset:].strip():
        raw = source[offset:]
        blocks.append(Block('', raw, _text(raw)))
    return blocks


_DATE_PART = r'(?:\d{4}\s*年(?:\s*\d{1,2}\s*月)?|\d{4}(?:[./-]\d{1,2})?)'
_DATE = re.compile(rf'{_DATE_PART}(?:\s*(?:[-–—~～－―]+|至|到|to)\s*(?:{_DATE_PART}|至今|现在|目前|Present|Current|現在))?', re.I)
_CONTACT = re.compile(r'@|邮箱|邮件|电话|手机|联系方式|意向|求职|应聘|地址|城市|毕业时间|在职|email|phone|tel[:：]|location|連絡先|メール|電話', re.I)
def _fields(text):
    return [part.strip() for part in re.split(r'[|｜]', text)]


def _simple_fields(block):
    # Splitting a text field must not discard interactive or semantic markup.
    return not re.search(r'<(?:a|code|br)\b', block.html, re.I)


def _entry_rows(blocks):
    """Align dates when explicit pipe-delimited fields or a date-only next paragraph exist."""
    result = []
    i = 0
    while i < len(blocks):
        block = blocks[i]
        i += 1
        if block.tag not in ('h3', 'h4'):
            result.append(block.html)
            continue
        parts = _fields(block.text)
        title = role = date = ''
        title_html = ''
        if _simple_fields(block) and 2 <= len(parts) <= 3 and all(parts) and _DATE.fullmatch(parts[-1]):
            title, date = parts[0], parts[-1]
            role = parts[1] if len(parts) == 3 else ''
            title_html = escape(title)
        elif i < len(blocks) and blocks[i].tag == 'p':
            following = _fields(blocks[i].text)
            if _simple_fields(blocks[i]) and 1 <= len(following) <= 2 and all(following) and _DATE.fullmatch(following[-1]):
                date = following[-1]
                role = following[0] if len(following) == 2 else ''
                # Preserve heading markup unless splitting explicitly delimited fields.
                if _simple_fields(block) and len(parts) == 2 and all(parts) and not role:
                    title_html, role = escape(parts[0]), parts[1]
                else:
                    title_html = re.sub(rf'^<{block.tag}\b[^>]*>|</{block.tag}>$', '', block.html)
                i += 1
        if not date:
            result.append(block.html)
            continue
        # HTML-escape user text. The retained heading HTML is already sanitised.
        fields = f'<span class="entry-title">{title_html}</span>'
        if role:
            fields += f'<span class="entry-role">{escape(role)}</span>'
        fields += f'<span class="entry-date">{escape(date)}</span>'
        cls = 'entry-heading with-role' if role else 'entry-heading'
        result.append(f'<{block.tag} class="{cls}">{fields}</{block.tag}>')
    return '\n'.join(result)


def _photo_tag(photo):
    # A local, compressed JPEG data URL is the only accepted image source.
    # Never allow user-provided attributes, SVG, external URLs or local file URLs.
    prefix = 'data:image/jpeg;base64,'
    if not isinstance(photo, str) or not photo.startswith(prefix) or len(photo) > 250_000:
        return ''
    try:
        data = base64.b64decode(photo[len(prefix):], validate=True)
    except (ValueError, binascii.Error):
        return ''
    if not data.startswith(b'\xff\xd8\xff') or not data.endswith(b'\xff\xd9'):
        return ''
    return f'<img class="resume-photo" src="{escape(photo, quote=True)}" alt="证件照">'


def layout_resume(safe_html, theme, photo=''):
    """Render a theme-specific layout from sanitised HTML, keeping every section."""
    theme = normalize_theme(theme)
    blocks = split_blocks(safe_html)
    header = []
    if blocks and blocks[0].tag == 'h1':
        header.append(blocks.pop(0).html)
        # Everything before the first H2 is personal information / introductory
        # content. Preserve its original order and markup beside the photo.
        while blocks and blocks[0].tag != 'h2':
            block = blocks.pop(0)
            if block.tag == 'p' and _CONTACT.search(block.text):
                header.append(re.sub(r'^<p>', '<p class="identity-contact">', block.html))
            else:
                header.append(block.html)
    image = _photo_tag(photo)
    output = ''
    if header or image:
        cls = 'resume-header has-photo' if image else 'resume-header'
        output += f'<header class="{cls}">{image}<div class="identity">{"".join(header)}</div></header>'

    section = []
    for block in blocks:
        if block.tag == 'h2' and section:
            output += '<section class="resume-section">' + _entry_rows(section) + '</section>'
            section = []
        section.append(block)
    if section:
        output += '<section class="resume-section">' + _entry_rows(section) + '</section>'
    return output


# Only explicitly customised values override the existing template CSS.
# Whitelisting and numeric bounds prevent arbitrary CSS/HTML injection.
TYPOGRAPHY_NUMBERS = {
    'name_size': (10, 40), 'h2_size': (8, 30), 'h3_size': (8, 26),
    'h4_size': (8, 24), 'line_height': (1, 2.5),
    'paragraph_gap': (0, 24), 'section_gap': (0, 36), 'list_gap': (0, 16),
    'margin_top': (5, 35), 'margin_bottom': (5, 35),
    'margin_left': (5, 35), 'margin_right': (5, 35),
}
FONT_FALLBACK = "'Noto Sans CJK SC','Source Han Sans SC','PingFang SC','Hiragino Sans GB','Heiti SC','Microsoft YaHei','Noto Sans CJK JP','Yu Gothic',sans-serif"


def _bounded_number(value, limits):
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    try:
        number = float(value)
    except (ValueError, TypeError, OverflowError):
        return None
    return number if limits[0] <= number <= limits[1] else None


def normalize_size(size):
    value = _bounded_number(size, (8, 16))
    return value if value is not None else 10.5


def typography_css(theme, settings=None):
    """Safe CSS shared by live preview, standalone HTML and PDF export."""
    if not isinstance(settings, dict):
        return ''
    theme = normalize_theme(theme)
    values = {}
    for key, limits in TYPOGRAPHY_NUMBERS.items():
        value = _bounded_number(settings.get(key), limits)
        if value is not None:
            values[key] = value
    variables, rules = [], []
    # Family names are quoted CSS strings; no URLs or user-supplied declarations.
    fonts = []
    for key in ('font_latin', 'font_cjk'):
        name = settings.get(key)
        if isinstance(name, str):
            name = name.strip()
            if 0 < len(name) <= 100 and re.fullmatch(r"[\w .&()+-]+", name):
                fonts.append('"' + name + '"')
    if fonts:
        variables.append('--qr-font-family:' + ','.join(fonts + [FONT_FALLBACK]))
        rules.append('body{font-family:var(--qr-font-family)}')
    for key, selector in [('name_size', 'body h1,body.business .identity h1'),
                          ('h2_size', 'body h2'), ('h3_size', 'body h3'),
                          ('h4_size', 'body h4')]:
        if key in values:
            variables.append(f'--qr-{key}:{values[key]:g}pt')
            rules.append(f'{selector}{{font-size:var(--qr-{key})}}')
    for key, selector, property_name, unit in [
        ('line_height', 'body,body.business', 'line-height', ''),
        ('paragraph_gap', 'body p,body .identity .identity-contact', 'margin-block', 'pt'),
        ('section_gap', 'body h2', 'margin-top', 'pt'),
        ('list_gap', 'body li', 'margin-block', 'pt'),
    ]:
        if key in values:
            variables.append(f'--qr-{key}:{values[key]:g}{unit}')
            # Gap means the total vertical margin, not a gap on each side.
            expression = f'calc(var(--qr-{key}) / 2)' if property_name == 'margin-block' else f'var(--qr-{key})'
            rules.append(f'{selector}{{{property_name}:{expression}}}')
    for key, selector, property_name in [
        ('theme_color', 'body h1,body.business .identity h1,body h2,body.business h2,body.business .entry-date', 'color'),
        ('text_color', 'body,body.minimal .identity p', 'color'),
        ('rule_color', 'body h2,body.business h2', 'border-color'),
    ]:
        color = settings.get(key)
        if isinstance(color, str) and re.fullmatch(r'#[0-9a-fA-F]{6}', color):
            variables.append(f'--qr-{key}:{color}')
            rules.append(f'{selector}{{{property_name}:var(--qr-{key})}}')
            if key == 'theme_color' and theme == 'business':
                rules.append('body.business .resume::before{background:var(--qr-theme_color)}')
    if any(key.startswith('margin_') for key in values):
        vertical, horizontal = (11, 14) if theme == 'business' else (14, 16)
        top, right, bottom, left = [values.get('margin_' + side, default) for side, default in
                                   [('top', vertical), ('right', horizontal), ('bottom', vertical), ('left', horizontal)]]
        margins = f'{top:g}mm {right:g}mm {bottom:g}mm {left:g}mm'
        # @page needs literal lengths for dependable print support.
        rules += [f'@page{{margin:{margins}}}', f'@page business{{margin:{margins}}}',
                  f'body .resume,body.business .resume{{max-width:{210-left-right:g}mm}}',
                  f'@media screen{{body,body.business{{padding:{margins}}}}}']
    return (':root{' + ';'.join(variables) + '}' if variables else '') + '\n'.join(rules)
