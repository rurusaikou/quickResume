/* Shared editor and web document settings; no DOM or storage dependencies. */
const QRSettings = (() => {
    'use strict';
    const page = Object.freeze({ width: 210, height: 297, pixelsPerMm: 96 / 25.4 });
    const defaultBodySize = 10.5;
    const themeAliases = { classic: 'minimal', modern: 'business', 'modern-dual': 'minimal' };
    const themeNames = Object.freeze({ minimal: '极简专业', business: '商务蓝' });
    function normalizeTheme(value) {
        const theme = typeof value === 'string' && Object.hasOwn(themeAliases, value) ? themeAliases[value] : value;
        return typeof theme === 'string' && Object.hasOwn(themeNames, theme) ? theme : 'minimal';
    }
    const ranges = Object.freeze({ size: [8,16], name_size: [10,40], h2_size: [8,30],
        h3_size: [8,26], h4_size: [8,24], line_height: [1,2.5], paragraph_gap: [0,24],
        section_gap: [0,36], list_gap: [0,16], margin_top: [5,35], margin_right: [5,35],
        margin_bottom: [5,35], margin_left: [5,35] });
    function numericValue(key, value) {
        const range = ranges[key];
        if (!Object.hasOwn(ranges, key) || !['number', 'string'].includes(typeof value) || String(value).trim() === '') return null;
        const n = Number(value);
        return Number.isFinite(n) && n >= range[0] && n <= range[1] ? n : null;
    }
    const normalizeBodySize = value => numericValue('size', value) ?? defaultBodySize;
    const validFontName = name => typeof name === 'string' && name.length <= 100 && /^[\p{L}\p{N}_ .&()+-]+$/u.test(name);
    const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    function typographyDefaults(theme, size) {
        const business = normalizeTheme(theme) === 'business';
        const round = n => Number(n.toFixed(2));
        return { name_size: round(size * (business ? 1.6 : 1.95)), h2_size: round(size * 1.22),
            h3_size: round(size * 1.03), h4_size: size, line_height: business ? 1.43 : 1.45,
            paragraph_gap: round(size * .4), section_gap: round(size * .85), list_gap: round(size * .2),
            margin_top: business ? 11 : 14, margin_bottom: business ? 11 : 14,
            margin_left: business ? 14 : 16, margin_right: business ? 14 : 16,
            theme_color: business ? '#17457f' : '#161616', text_color: '#222222', rule_color: business ? '#798a9e' : '#333333' };
    }
    function resolvePageSettings(theme, typography = {}) {
        const defaults = typographyDefaults(theme, defaultBodySize);
        const margins = ['top', 'right', 'bottom', 'left'].map(side => {
            const key = 'margin_' + side;
            return numericValue(key, typography[key]) ?? defaults[key];
        });
        return { margin: margins.map(v => v + 'mm').join(' '), contentWidth: page.width - margins[1] - margins[3] };
    }
    return Object.freeze({ page, defaultBodySize, themeNames, normalizeTheme, normalizeBodySize,
        numericValue, validFontName, validColor, typographyDefaults, resolvePageSettings });
})();
