'use strict';
const $ = id => document.getElementById(id);
const editor = $('body');
const workspace = $('workspace');
const webRuntime = typeof QuickResumeWeb === 'undefined' ? null : QuickResumeWeb;
const { page, defaultBodySize, themeNames, normalizeTheme, normalizeBodySize, validFontName, validColor, numericValue } = QRSettings;
const A4_WIDTH = page.width * page.pixelsPerMm;
const A4_HEIGHT = page.height * page.pixelsPerMm;
let current = null, rows = [], dirty = false, revision = 0;
let saveTimer, renderTimer, saveQueue = Promise.resolve(), renderVersion = 0;
let navigating = false, exporting = false, editorMode = 'md';
let zoom = null, sheetHeight = A4_HEIGHT, split = 46, frameObserver;
let pdfUrl = '', pdfKey = '', pdfTask = null, pdfTaskKey = '', pdfVersion = 0;
let fallbackUrl = '', rowMenu = null, rowMenuTrigger = null;
let photoData = '', typography = {}, bodySize = defaultBodySize, typographyPreviousLayout = null;
const documentContent = () => ({ title: $('title').value, body: editor.value });
const payload = () => ({ ...documentContent(), ...appearanceSettings() });
const pdfFingerprint = d => JSON.stringify([d.body, d.theme, d.size, d.photo, d.typography]);
// Local preferences and API helpers
function readSetting(key, fallback) { try {
    return JSON.parse(localStorage.getItem('quickresume.' + key)) ?? fallback;
}
catch {
    return fallback;
} }
function writeSetting(key, value) { try {
    localStorage.setItem('quickresume.' + key, JSON.stringify(value));
    return true;
}
catch { return false; } }
function svg(name) { const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); const use = document.createElementNS(el.namespaceURI, 'use'); use.setAttribute('href', '#i-' + name); el.append(use); return el; }
async function api(url, method = 'GET', data) {
    if (webRuntime) return webRuntime.api(url, method, data);
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    if (!r.ok)
        throw Error(await r.text());
    return r.json();
}
function setSaveStatus(message, kind = '') {
    const el = $('status');
    el.className = 'status ' + kind;
    el.replaceChildren();
    if (kind === 'saved')
        el.append(svg('check'));
    el.append(document.createTextNode(message));
}
function savedStatus() { setSaveStatus('已自动保存 · ' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }), 'saved'); }
let notificationTimer;
function notify(message, kind = '') {
    const el = $('operation-notice');
    clearTimeout(notificationTimer);
    el.className = 'operation-notice ' + kind;
    el.textContent = message;
    el.hidden = false;
    notificationTimer = setTimeout(() => { el.hidden = true; }, kind === 'error' ? 6000 : 3000);
}
function fail(e) { notify('操作失败：' + e.message, 'error'); }
function act(fn) { Promise.resolve().then(fn).catch(fail); }
function timeLabel(value) {
    const d = new Date(value);
    if (!Number.isFinite(d.getTime()))
        return '';
    const time = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    return (d.toDateString() === new Date().toDateString() ? '今天' : d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })) + ' ' + time;
}
// Resume library
function closeRowMenu(restore = false) {
    if (rowMenu)
        rowMenu.remove();
    if (rowMenuTrigger) {
        rowMenuTrigger.setAttribute('aria-expanded', 'false');
        if (restore && rowMenuTrigger.isConnected)
            rowMenuTrigger.focus();
    }
    rowMenu = rowMenuTrigger = null;
}
function showRowMenu(row, trigger) {
    const wasOpen = rowMenuTrigger === trigger;
    closeRowMenu();
    if (wasOpen)
        return;
    const menu = document.createElement('div');
    menu.className = 'menu row-popover';
    const actions = [['重命名', async () => { if (current !== row.id)
                await openResume(row.id); $('title').focus(); $('title').select(); }], ['复制简历', () => copyResume(row.id)], ['删除简历', () => deleteResume(row.id)]];
    for (const [label, fn] of actions) {
        const b = document.createElement('button');
        b.textContent = label;
        if (label === '删除简历')
            b.className = 'danger';
        b.onclick = () => { closeRowMenu(); act(fn); };
        menu.append(b);
    }
    document.body.append(menu);
    rowMenu = menu;
    rowMenuTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');
    const r = trigger.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8)) + 'px';
    menu.firstElementChild.focus();
}
function renderList() {
    closeRowMenu();
    $('count').textContent = rows.length;
    const query = workspace.dataset.sidebar === 'collapsed' ? '' : $('search').value.trim().toLowerCase();
    const filtered = rows.filter(r => r.title.toLowerCase().includes(query));
    const fragment = document.createDocumentFragment();
    for (const row of filtered) {
        const item = document.createElement('div');
        item.className = 'resume-row' + (row.id === current ? ' active' : '');
        const select = document.createElement('button');
        select.className = 'resume-select';
        select.title = row.title;
        select.setAttribute('aria-label', row.title);
        if (row.id === current)
            select.setAttribute('aria-current', 'true');
        const icon = document.createElement('span');
        icon.className = 'resume-icon';
        icon.append(svg('file'));
        const info = document.createElement('span');
        info.className = 'resume-info';
        const title = document.createElement('strong');
        title.textContent = row.title;
        const date = document.createElement('small');
        date.textContent = timeLabel(row.updated);
        info.append(title, date);
        select.append(icon, info);
        select.onclick = () => { if (row.id !== current)
            act(() => openResume(row.id)); };
        const more = document.createElement('button');
        more.className = 'icon quiet row-menu';
        more.title = '简历操作';
        more.setAttribute('aria-label', row.title + '的操作');
        more.setAttribute('aria-expanded', 'false');
        more.append(svg('more'));
        more.onclick = () => showRowMenu(row, more);
        item.append(select, more);
        fragment.append(item);
    }
    if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = query ? '没有匹配的简历' : '暂无简历，点击 + 新建';
        fragment.append(empty);
    }
    $('list').replaceChildren(fragment);
}
async function list() { rows = await api('/api/resumes'); renderList(); return rows; }
// Save queue and document navigation
function save() {
    clearTimeout(saveTimer);
    if (!dirty || current === null)
        return saveQueue;
    const id = current, data = documentContent(), version = revision;
    saveQueue = saveQueue.catch(() => { }).then(async () => {
        // A queued duplicate of an already saved revision does not need a write.
        if (current === id && revision === version && !dirty)
            return;
        if (current === id && revision === version) setSaveStatus('正在保存…');
        try {
            await api('/api/resumes/' + id, 'PUT', data);
        } catch (e) {
            if (current === id && revision === version) setSaveStatus('保存失败 · 尚未保存', 'error');
            throw e;
        }
        if (current === id && revision === version) {
            dirty = false;
            savedStatus();
        }
        // The database write has succeeded even if refreshing the list fails.
        try {
            await list();
        }
        catch (e) {
            console.warn('Resume list refresh failed', e);
        }
    });
    return saveQueue;
}
function setNavigationBusy(value) {
    navigating = value;
    if (value) closeFontPopup();
    editor.readOnly = value;
    $('title').readOnly = value;
    for (const id of ['new', 'import', 'save', 'rename', 'theme-picker', 'typography-toggle', 'size'])
        $(id).disabled = value;
}
async function navigate(fn) {
    if (navigating)
        return;
    setNavigationBusy(true);
    try {
        await save();
        await fn();
    }
    finally {
        setNavigationBusy(false);
    }
}
async function load(data) {
    current = data.id;
    $('title').value = data.title;
    editor.value = data.body;
    const settings = readSetting('document.' + current, {});
    $('theme').value = normalizeTheme(settings.theme);
    photoData = typeof settings.photo === 'string' && settings.photo.startsWith('data:image/jpeg;base64,') && settings.photo.length <= 250000 ? settings.photo : '';
    updateTemplateUI();
    $('photo-status').textContent = '';
    bodySize = normalizeBodySize(settings.size);
    typography = sanitizeTypography(settings.typography);
    syncTypographyInputs();
    dirty = false;
    revision++;
    renderVersion++;
    clearTimeout(renderTimer);
    editor.scrollTop = editor.scrollLeft = 0;
    $('paper').scrollTop = 0;
    clearPdf();
    clearPrintFallback();
    $('preview').srcdoc = '';
    $('html-source').value = '';
    updateEditor();
    renderList();
    savedStatus();
    // Do not show a PDF from the previously selected resume.
    switchPreview('a4');
    await Promise.all([list(), renderPreview()]);
}
function openResume(id) { return navigate(async () => load(await api('/api/resumes/' + id))); }
function createResume(data) { return navigate(async () => { $('search').value = ''; await load(await api('/api/resumes', 'POST', data)); }); }
function copyResume(id) {
    return navigate(async () => {
        const data = await api('/api/resumes/' + id);
        const created = await api('/api/resumes', 'POST', { title: data.title + ' - 副本', body: data.body });
        writeSetting('document.' + created.id, readSetting('document.' + id, {}));
        $('search').value = '';
        await load(created);
    });
}
function deleteResume(id) {
    return navigate(async () => {
        const row = rows.find(r => r.id === id);
        if (!confirm('确定删除「' + (row?.title || '该简历') + '」？'))
            return;
        await api('/api/resumes/' + id, 'DELETE');
        try {
            localStorage.removeItem('quickresume.document.' + id);
        }
        catch { }
        const remaining = await list();
        if (id === current) {
            current = null;
            await load(remaining.length ? await api('/api/resumes/' + remaining[0].id) : await api('/api/resumes', 'POST', {}));
        }
    });
}
function schedulePreview() { clearTimeout(renderTimer); renderVersion++; renderTimer = setTimeout(() => act(renderPreview), 160); }
function changed() { if (navigating)
    return; dirty = true; revision++; setSaveStatus('正在编辑 · 尚未保存'); clearTimeout(saveTimer); saveTimer = setTimeout(() => act(save), 500); updateEditor(); markPdfStale(); schedulePreview(); }
function appearanceSettings() { return { theme: $('theme').value, size: bodySize, photo: photoData, typography: { ...typography } }; }
function appearanceChanged() {
    if (current !== null && !writeSetting('document.' + current, appearanceSettings()))
        notify('本地存储空间不足，当前样式可能无法记忆', 'error');
    updateTemplateUI(); updateTypographyDefaults(); updateMeta(); markPdfStale(); schedulePreview();
}
// Typography overrides are optional. Empty fields inherit the current template.
function typographyValue(field, value) {
    if (value === '' || value == null) return undefined;
    if (field.type === 'number') {
        return numericValue(field.dataset.typography, value) ?? undefined;
    }
    if (typeof value !== 'string') return undefined;
    const text = value.trim();
    if (field.dataset.typography.startsWith('font_'))
        return validFontName(text) ? text : undefined;
    return validColor(text) ? text : undefined;
}
function sanitizeTypography(raw) {
    const result = {};
    for (const field of $('typography-fields').querySelectorAll('[data-typography]')) {
        const key = field.dataset.typography, value = typographyValue(field, raw?.[key]);
        if (value !== undefined) result[key] = value;
    }
    return result;
}
function updateTypographyDefaults() {
    const defaults = QRSettings.typographyDefaults($('theme').value, bodySize);
    for (const field of $('typography-fields').querySelectorAll('[data-typography]')) {
        const key = field.dataset.typography;
        if (key in defaults) field.placeholder = String(defaults[key]);
        const picker = $('typography-fields').querySelector(`[data-color-for="${key}"]`);
        if (picker) picker.value = typography[key] || defaults[key];
    }
}
function syncTypographyInputs() {
    $('size').value = bodySize;
    for (const field of $('typography-fields').querySelectorAll('[data-typography]')) {
        field.setCustomValidity(''); field.value = typography[field.dataset.typography] ?? '';
        if (field.dataset.typography.startsWith('font_')) field.title = field.value || '系统默认';
    }
    updateTypographyDefaults();
}
function acceptTypographyField(field) {
    if (navigating || current === null) return;
    const key = field.dataset.typography, value = typographyValue(field, field.value);
    field.setCustomValidity('');
    if (field.value.trim() && (value === undefined || !field.validity.valid)) {
        field.setCustomValidity('请输入有效的字体名、数值或 #RRGGBB 颜色'); return;
    }
    if (!field.validity.valid) return;
    if (value === undefined) delete typography[key]; else typography[key] = value;
    if (key.startsWith('font_')) field.title = value || '系统默认';
    appearanceChanged();
}
function openTypography() {
    if (navigating || current === null) return;
    typographyPreviousLayout = null;
    if (workspace.dataset.mode === 'split' && workspace.querySelector('.preview-panel').clientWidth < 800) {
        typographyPreviousLayout = 'split'; setLayout('preview');
    }
    switchPreview('a4'); syncTypographyInputs();
    $('typography-panel').hidden = false;
    $('typography-toggle').setAttribute('aria-expanded', 'true');
    requestAnimationFrame(fitPaper);
}
function closeTypography(restore = true) {
    closeFontPopup();
    syncTypographyInputs();
    $('typography-panel').hidden = true;
    $('typography-toggle').setAttribute('aria-expanded', 'false');
    const previous = typographyPreviousLayout; typographyPreviousLayout = null;
    if (restore && previous && workspace.dataset.mode === 'preview') setLayout(previous);
    if (restore) $('typography-toggle').focus();
    requestAnimationFrame(fitPaper);
}
function updateTemplateUI() {
    const theme = normalizeTheme($('theme').value);
    $('theme-label').textContent = themeNames[theme];
    for (const card of $('template-dialog').querySelectorAll('[data-theme]'))
        card.setAttribute('aria-pressed', String(card.dataset.theme === theme));
    $('photo-preview').hidden = !photoData;
    $('photo-remove').hidden = !photoData;
    if (photoData) $('photo-preview').src = photoData;
    else $('photo-preview').removeAttribute('src');
}
function changePhoto(value) {
    // Persist before accepting the change; a quota failure must not silently lose a photo.
    if (current === null) return;
    if (!writeSetting('document.' + current, { ...appearanceSettings(), photo: value }))
        throw Error('本地存储空间不足，请移除其他简历的照片后重试');
    photoData = value;
    updateTemplateUI(); markPdfStale(); schedulePreview();
}
async function compressPhoto(file) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024)
        throw Error('请选择 15 MB 以内的 JPG、PNG 或 WebP 照片');
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        if (!image.naturalWidth || !image.naturalHeight) throw Error('无法读取照片');
        const canvas = document.createElement('canvas');
        const factor = Math.min(1, 480 / Math.max(image.naturalWidth, image.naturalHeight));
        canvas.width = Math.max(1, Math.round(image.naturalWidth * factor));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * factor));
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        let result = canvas.toDataURL('image/jpeg', .85);
        if (result.length > 250000) result = canvas.toDataURL('image/jpeg', .65);
        if (!result.startsWith('data:image/jpeg;base64,') || result.length > 250000)
            throw Error('照片压缩失败，请选择较小的图片');
        return result;
    } finally { URL.revokeObjectURL(url); }
}

async function renderPreview() {
    clearTimeout(renderTimer);
    const version = ++renderVersion;
    const data = await api('/api/render', 'POST', payload());
    if (version !== renderVersion)
        return;
    $('html-source').value = data.html;
    $('preview').srcdoc = data.html;
}
// Markdown workspace and source preview
function updateMeta() { $('document-meta').textContent = `A4 · ${bodySize} pt · ${$('theme').selectedOptions[0]?.textContent || '极简专业'}模板`; }
function highlightLine(line, number) {
    const div = document.createElement('div');
    div.className = 'line';
    div.dataset.line = number;
    if (/^\s*#{1,6}\s/.test(line)) {
        div.classList.add('heading');
        div.textContent = line;
    }
    else {
        // Lightweight highlighting, not a second Markdown parser. All content is text nodes.
        const pattern = /\[[^\]]+\]\([^)]*\)|\*\*[^*]+\*\*|__[^_]+__|(?<!\*)\*[^*]+\*(?!\*)|`[^`]+`|^\s*(?:[-+*]|\d+\.|>)\s/g;
        let offset = 0;
        for (const match of line.matchAll(pattern)) {
            div.append(document.createTextNode(line.slice(offset, match.index)));
            const span = document.createElement('span');
            span.className = match[0].startsWith('**') || match[0].startsWith('__') ? 'strong' : 'syntax';
            span.textContent = match[0];
            div.append(span);
            offset = match.index + match[0].length;
        }
        div.append(document.createTextNode(line.slice(offset)));
    }
    if (!line.length)
        div.append(document.createTextNode('\u200b'));
    return div;
}
let activeLineNumber = null;
function updateActiveLine() {
    const number = editor.value.slice(0, editor.selectionStart).split('\n').length;
    const next = $('line-numbers').children[number - 1];
    if (next === activeLineNumber) return;
    activeLineNumber?.classList.remove('current');
    next?.classList.add('current');
    activeLineNumber = next;
}
function syncEditorScroll() {
    const h = $('highlight');
    h.scrollTop = editor.scrollTop;
    h.scrollLeft = editor.scrollLeft;
    $('line-numbers').style.transform = `translateY(${-editor.scrollTop}px)`;
}
function fitHighlight() {
    if (!editor.clientWidth || !editor.clientHeight) return;
    const h = $('highlight');
    h.style.width = editor.clientWidth + 'px';
    h.style.height = editor.clientHeight + 'px';
    const numbers = $('line-numbers').children;
    // Logical line heights come from the same wrapping layer as Markdown text.
    // The gutter scrolls vertically only; horizontal scrolling never moves numbers.
    const top = h.getBoundingClientRect().top;
    const scroll = h.scrollTop;
    const positions = Array.from(h.children, line => line.getBoundingClientRect().top - top + scroll);
    const lineHeight = getComputedStyle(h).lineHeight;
    $('line-numbers').style.lineHeight = lineHeight;
    positions.forEach((y, i) => { if (numbers[i]) numbers[i].style.top = `${y}px`; });
    syncEditorScroll();
}
function updateEditor() {
    const lines = editor.value.split('\n');
    const fragment = document.createDocumentFragment();
    const numbers = document.createDocumentFragment();
    lines.forEach((line, i) => {
        fragment.append(highlightLine(line, i + 1));
        const number = document.createElement('div');
        number.className = 'line-number';
        number.textContent = i + 1;
        numbers.append(number);
    });
    $('editor-surface').style.setProperty('--gutter-width', `${44 + Math.max(0, String(lines.length).length - 3) * 8}px`);
    $('highlight').replaceChildren(fragment);
    $('line-numbers').replaceChildren(numbers);
    updateActiveLine();
    $('stats').textContent = `字数：${Array.from(editor.value.replace(/\s/g, '')).length.toLocaleString()}　行数：${lines.length}`;
    updateMeta();
    updateFormatState();
    fitHighlight();
    requestAnimationFrame(fitHighlight);
}
function setEditorMode(mode) {
    editorMode = mode;
    $('editor-surface').hidden = mode !== 'md';
    $('format').hidden = mode !== 'md';
    $('html-source').hidden = mode !== 'html';
    $('wrap').disabled = mode !== 'md';
    for (const [id, active] of [['tab-md', mode === 'md'], ['tab-html', mode === 'html']]) {
        $(id).classList.toggle('active', active);
        $(id).setAttribute('aria-pressed', String(active));
    }
    if (mode === 'md')
        requestAnimationFrame(fitHighlight);
    else
        act(renderPreview);
}
function setWrap(value) { $('wrap').checked = value; editor.wrap = value ? 'soft' : 'off'; $('editor-surface').classList.toggle('no-wrap', !value); writeSetting('wrap', value); requestAnimationFrame(fitHighlight); }
// Detect existing inline markup, including when only its inner text is selected.
const inlinePatterns = {
    bold: /(?<!\*)(\*{2,})([^*\n]+)\1(?!\*)/g,
    italic: /(?<!\*)\*([^*\n]+)\*(?!\*)/g,
    code: /(?<!`)`([^`\n]+)`(?!`)/g,
    link: /\[([^\]\n]+)\]\(([^)\n]+)\)/g,
};
const prefixes = { h1: '# ', h2: '## ', h3: '### ', ul: '- ', ol: '1. ', quote: '> ' };
function inlineMatch(kind, value, a, b) {
    const pattern = inlinePatterns[kind];
    if (!pattern) return null;
    for (const match of value.matchAll(pattern)) {
        const start = match.index, end = start + match[0].length;
        const text = kind === 'bold' ? match[2] : match[1];
        const inner = start + (kind === 'bold' ? match[1].length : 1);
        if ((a === start && b === end) || (a >= inner && b <= inner + text.length))
            return { index: start, length: match[0].length, text };
    }
    return null;
}
function lineRange(value, a, b) {
    const last = b > a && value[b - 1] === '\n' ? b - 1 : b;
    const start = a === 0 ? 0 : value.lastIndexOf('\n', a - 1) + 1;
    const end = value.indexOf('\n', last);
    return [start, end < 0 ? value.length : end];
}
function hasPrefix(line, kind) {
    return kind === 'ol' ? /^\d+\.\s+/.test(line) : kind === 'ul' ? /^[-+*]\s+/.test(line) : line.startsWith(prefixes[kind]);
}
function updateFormatState() {
    const a = editor.selectionStart, b = editor.selectionEnd, value = editor.value;
    for (const button of $('format').querySelectorAll('[data-format]')) {
        const kind = button.dataset.format;
        if (kind === 'undo' || kind === 'redo') continue;
        const [start, end] = lineRange(value, a, b);
        const lines = value.slice(start, end).split('\n').filter(line => line.trim());
        const active = kind in prefixes ? lines.length > 0 && lines.every(line => hasPrefix(line, kind)) : Boolean(inlineMatch(kind, value, a, b));
        button.setAttribute('aria-pressed', String(active));
    }
}
function editFormat(kind) {
    if (navigating || editorMode !== 'md') return;
    editor.focus();
    if (kind === 'undo' || kind === 'redo') {
        document.execCommand(kind);
        updateFormatState();
        return;
    }
    let a = editor.selectionStart, b = editor.selectionEnd;
    const old = editor.value;
    let replacement, selectionStart, selectionEnd;
    if (kind in prefixes) {
        [a, b] = lineRange(old, a, b);
        const lines = old.slice(a, b).split('\n');
        const nonempty = lines.filter(line => line.trim());
        const remove = nonempty.length > 0 && nonempty.every(line => hasPrefix(line, kind));
        if (!nonempty.length) { notify('请先输入需要设置格式的文字'); return; }
        let number = 0;
        replacement = lines.map(line => {
            if (!line.trim() && lines.length > 1) return line;
            const cleaned = line.replace(/^\s*(?:#{1,6}|[-+*]|\d+\.|>)\s+/, '');
            return remove ? cleaned : (kind === 'ol' ? `${++number}. ` : prefixes[kind]) + cleaned;
        }).join('\n');
        selectionStart = a;
        selectionEnd = a + replacement.length;
    } else {
        const existing = inlineMatch(kind, old, a, b);
        if (existing) {
            a = existing.index; b = a + existing.length;
            replacement = existing.text; selectionStart = a; selectionEnd = a + replacement.length;
        } else {
            // Do not add repeated delimiters or placeholder text on an empty selection.
            const selected = old.slice(a, b);
            if (!selected.trim()) { notify('请先选中需要设置格式的文字'); return; }
            if (selected.includes('\n')) { notify('请逐行选择文字设置行内格式'); return; }
            const leading = selected.match(/^\s*/)[0], trailing = selected.match(/\s*$/)[0];
            a += leading.length; b -= trailing.length;
            const text = old.slice(a, b);
            // Avoid invalid nested asterisks and accidental partial reformatting.
            if ((kind === 'bold' || kind === 'italic') && /\*/.test(text)) { notify('请先取消已有的星号格式，再设置新格式'); return; }
            if (kind === 'code' && text.includes('`')) { notify('所选文字包含反引号，请先调整选择'); return; }
            let left, right;
            if (kind === 'link') {
                const input = prompt('请输入链接地址（https://、http:// 或 mailto:）', 'https://');
                if (input === null) return;
                let url;
                try { url = new URL(input.trim()); } catch { notify('链接地址无效'); return; }
                if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) { notify('不支持此链接类型'); return; }
                left = '['; right = '](' + url.href.replaceAll('(', '%28').replaceAll(')', '%29') + ')';
            } else {
                left = right = {bold: '**', italic: '*', code: '`'}[kind];
                if (!left) return;
            }
            replacement = left + text + right;
            selectionStart = a + left.length; selectionEnd = selectionStart + text.length;
        }
    }
    if (old.slice(a, b) === replacement) return;
    editor.focus(); editor.setSelectionRange(a, b);
    if (!document.execCommand('insertText', false, replacement)) {
        editor.setRangeText(replacement, a, b, 'select');
        if (editor.value !== old) changed();
    }
    editor.setSelectionRange(selectionStart, selectionEnd);
    updateFormatState();
}
// Compact library: keep every resume accessible, without reserving the full sidebar width.
function setSidebarCollapsed(collapsed) {
    workspace.dataset.sidebar = collapsed ? 'collapsed' : 'expanded';
    const button = $('sidebar-toggle');
    button.title = collapsed ? '展开侧边栏' : '收起侧边栏';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', String(!collapsed));
    writeSetting('sidebar-collapsed', collapsed);
    renderList();
    requestAnimationFrame(() => { fitPaper(); fitHighlight(); });
}
$('sidebar-toggle').onclick = () => setSidebarCollapsed(workspace.dataset.sidebar !== 'collapsed');
// Resizable workspace and A4 scaling
function applySplit(value) {
    split = Math.max(25, Math.min(75, Number(value) || 46));
    workspace.style.setProperty('--editor-fraction', split / 100);
    $('splitter').setAttribute('aria-valuenow', String(Math.round(split)));
    writeSetting('split', split);
    requestAnimationFrame(() => { fitPaper(); fitHighlight(); });
}
function setLayout(mode) {
    if (mode === 'edit' && !$('typography-panel').hidden) closeTypography(false);
    workspace.dataset.mode = mode;
    for (const [id, target, label] of [['focus-editor', 'edit', '编辑区'], ['focus-paper', 'preview', '预览区']]) {
        const button = $(id), active = mode === target;
        button.setAttribute('aria-pressed', String(active));
        button.title = active ? '恢复双栏 (Esc)' : '最大化' + label;
        button.setAttribute('aria-label', button.title);
    }
    requestAnimationFrame(() => { fitPaper(); fitHighlight(); });
}
function toggleLayout(mode) { setLayout(workspace.dataset.mode === mode ? 'split' : mode); }
function fitPaper() {
    const paper = $('paper');
    if (!paper.clientWidth || paper.hidden)
        return;
    const style = getComputedStyle(paper);
    const available = paper.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const factor = zoom === null ? Math.min(1, Math.max(.1, available / A4_WIDTH)) : zoom;
    $('preview').style.height = sheetHeight + 'px';
    $('preview').style.transform = `scale(${factor})`;
    $('paper-sheet').style.width = A4_WIDTH * factor + 'px';
    $('paper-sheet').style.height = sheetHeight * factor + 'px';
    $('zoom-fit').textContent = Math.round(factor * 100) + '%';
}
function measureSheet() {
    try {
        const doc = $('preview').contentDocument;
        if (!doc?.body)
            return;
        const body = doc.body;
        const style = doc.defaultView.getComputedStyle(body);
        const main = body.querySelector('.resume');
        const contentHeight = (main?.getBoundingClientRect().bottom || body.scrollHeight) + parseFloat(style.paddingBottom || '0');
        sheetHeight = Math.max(A4_HEIGHT, Math.ceil(contentHeight));
        fitPaper();
    }
    catch {
        sheetHeight = A4_HEIGHT;
        fitPaper();
    }
}
$('preview').addEventListener('load', () => {
    frameObserver?.disconnect();
    try {
        const doc = $('preview').contentDocument;
        if (doc?.body) {
            frameObserver = new ResizeObserver(measureSheet);
            frameObserver.observe(doc.body);
            const main = doc.querySelector('.resume');
            if (main)
                frameObserver.observe(main);
            doc.addEventListener('click', e => { if (e.target.closest('a'))
                e.preventDefault(); });
            doc.fonts?.ready.then(measureSheet);
        }
    }
    catch { }
    measureSheet();
});
function zoomBy(delta) { const currentZoom = zoom === null ? Number($('zoom-fit').textContent.replace('%', '')) / 100 : zoom; zoom = Math.max(.25, Math.min(1.5, Math.round((currentZoom + delta) * 100) / 100)); fitPaper(); }
// On-demand PDF preview and export
function clearPdf() { if (webRuntime) return; pdfVersion++; if (pdfUrl)
    URL.revokeObjectURL(pdfUrl); pdfUrl = ''; pdfKey = ''; pdfTask = null; pdfTaskKey = ''; $('pdf-frame').removeAttribute('src'); $('open-pdf').hidden = true; $('pdf-status').textContent = '点击刷新生成实际 PDF'; $('refresh-pdf').disabled = false; }
function markPdfStale() { if (!webRuntime && pdfKey && pdfKey !== pdfFingerprint(payload()))
    $('pdf-status').textContent = '内容或样式已更新，请刷新 PDF'; }
function switchPreview(mode) {
    if (webRuntime) {
        requestAnimationFrame(fitPaper);
        return;
    }
    $('paper').hidden = mode !== 'a4';
    $('pdf-pane').hidden = mode !== 'pdf';
    $('zoom-controls').hidden = mode === 'pdf';
    for (const [id, active] of [['tab-a4', mode === 'a4'], ['tab-pdf', mode === 'pdf']]) {
        $(id).classList.toggle('active', active);
        $(id).setAttribute('aria-pressed', String(active));
    }
    $('preview-footer').textContent = mode === 'a4' ? '实时 HTML · A4 宽度 · 实际分页请切换 PDF 预览' : '实际 PDF · 页数、缩放和分页由浏览器 PDF 阅读器显示';
    if (mode === 'a4')
        requestAnimationFrame(fitPaper);
    else
        act(() => refreshPdf(false));
}
async function fetchExport(kind, data) {
    if (webRuntime) return webRuntime.exportBlob(kind, data);
    const response = await fetch('/api/export/' + kind, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!response.ok) {
        let error;
        try {
            error = await response.json();
        }
        catch {
            error = { message: `HTTP ${response.status}` };
        }
        const e = new Error(error.message || `HTTP ${response.status}`);
        e.code = error.code;
        throw e;
    }
    return response.blob();
}
async function refreshPdf(force = false) {
    const data = payload(), key = pdfFingerprint(data);
    if (!force && pdfUrl && pdfKey === key) {
        $('pdf-status').textContent = 'PDF 已就绪';
        return;
    }
    if (pdfTask && pdfTaskKey === key)
        return pdfTask;
    // A new request supersedes any older preview request.
    const token = ++pdfVersion;
    $('pdf-status').textContent = '正在生成 PDF…';
    $('refresh-pdf').disabled = true;
    const task = (async () => {
        try {
            const blob = await fetchExport('pdf', data);
            if (token !== pdfVersion)
                return;
            const url = URL.createObjectURL(blob);
            if (pdfUrl)
                URL.revokeObjectURL(pdfUrl);
            pdfUrl = url;
            pdfKey = key;
            $('pdf-frame').src = url;
            $('open-pdf').href = url;
            $('open-pdf').hidden = false;
            $('pdf-status').textContent = key === pdfFingerprint(payload()) ? 'PDF 已就绪' : '内容已更新，请刷新 PDF';
        }
        catch (e) {
            if (token === pdfVersion) {
                $('pdf-status').textContent = e.code === 'BROWSER_UNAVAILABLE' ? '未找到本地兼容浏览器，请使用导出 PDF 的打印降级' : 'PDF 预览失败：' + e.message;
            }
        }
        finally {
            if (token === pdfVersion) {
                pdfTask = null;
                pdfTaskKey = '';
                $('refresh-pdf').disabled = false;
            }
        }
    })();
    pdfTask = task;
    pdfTaskKey = key;
    return task;
}
function clearPrintFallback() {
    if (webRuntime) return;
    if (fallbackUrl)
        URL.revokeObjectURL(fallbackUrl);
    fallbackUrl = '';
    $('print-fallback').hidden = true;
    $('print-fallback').removeAttribute('href');
}
async function offerPrint(data) {
    const result = await api('/api/render', 'POST', data);
    // This link has its own state so an autosave cannot remove the print fallback.
    clearPrintFallback();
    notify('未找到本地兼容浏览器');
    fallbackUrl = URL.createObjectURL(new Blob([result.html], { type: 'text/html;charset=utf-8' }));
    $('print-fallback').href = fallbackUrl;
    $('print-fallback').hidden = false;
}
async function exportResume(kind) {
    if (exporting)
        return;
    exporting = true;
    clearPrintFallback();
    $('export-download').disabled = true;
    const data = payload(), sourceId = current;
    try {
        if (webRuntime && kind === 'pdf') {
            await webRuntime.print(data);
            return;
        }
        const blob = await fetchExport(kind, data);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = (data.title || 'resume') + '.' + kind;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify('已发起文件下载');
    }
    catch (e) {
        if (kind === 'pdf' && e.code === 'BROWSER_UNAVAILABLE' && current === sourceId)
            await offerPrint(data);
        else
            throw e;
    }
    finally {
        exporting = false;
        $('export-download').disabled = false;
    }
}
// Event bindings
function closeExportMenu() { $('export-options').hidden = true; $('export-menu').setAttribute('aria-expanded', 'false'); }
$('title').oninput = changed;
editor.oninput = changed;
for (const event of ['select', 'keyup', 'mouseup', 'focus']) editor.addEventListener(event, () => { updateFormatState(); updateActiveLine(); });
editor.onscroll = syncEditorScroll;
editor.addEventListener('compositionstart', () => $('editor-surface').classList.add('composing'));
editor.addEventListener('compositionend', () => { $('editor-surface').classList.remove('composing'); updateEditor(); });
$('theme').onchange = appearanceChanged;
$('theme-picker').onclick = () => { updateTemplateUI(); $('template-dialog').showModal(); };
$('template-dialog').addEventListener('click', e => {
    const card = e.target.closest('[data-theme]');
    if (!card) return;
    $('theme').value = normalizeTheme(card.dataset.theme);
    appearanceChanged();
    $('template-dialog').close();
});
$('photo-upload').onclick = () => $('photo-input').click();
$('photo-input').onchange = async () => {
    const file = $('photo-input').files[0], id = current;
    $('photo-input').value = '';
    if (!file) return;
    $('photo-upload').disabled = $('photo-remove').disabled = true;
    $('photo-status').textContent = '正在处理照片…';
    try {
        const value = await compressPhoto(file);
        if (current !== id) return;
        changePhoto(value);
        $('photo-status').textContent = '已保存照片';
    } catch (e) {
        if (current === id) $('photo-status').textContent = e.message;
    } finally { $('photo-upload').disabled = $('photo-remove').disabled = false; }
};
$('photo-remove').onclick = () => {
    try { changePhoto(''); $('photo-status').textContent = '已移除照片'; }
    catch (e) { $('photo-status').textContent = e.message; }
};
$('size').addEventListener('input', () => {
    const field = $('size');
    if (!field.validity.valid || !field.value) return;
    bodySize = normalizeBodySize(field.value); appearanceChanged();
});
$('size').addEventListener('blur', () => { $('size').value = bodySize; });
// Shared, searchable font picker. The actual typography inputs remain editable.
const recommendedFonts = ['PingFang SC', 'Source Han Sans SC', 'Noto Sans CJK SC', 'Noto Serif CJK SC', 'Microsoft YaHei', 'SimSun', 'Hiragino Sans', 'Yu Gothic', 'Yu Mincho', 'Arial', 'Helvetica Neue', 'Inter', 'Aptos', 'Calibri', 'Times New Roman'];
let localFontNames = [], fontTrigger = null, fontField = null, fontChoices = [], fontActive = -1;
const fontPopup = $('font-popup'), fontSearch = $('font-search');
function positionFontPopup() {
    if (!fontTrigger) return;
    const rect = fontTrigger.closest('.font-combobox').getBoundingClientRect();
    const width = Math.min(290, innerWidth - 16);
    fontPopup.style.width = width + 'px';
    fontPopup.style.left = Math.max(8, Math.min(rect.right - width, innerWidth - width - 8)) + 'px';
    const below = innerHeight - rect.bottom - 8, above = rect.top - 8;
    const upward = below < 300 && above > below;
    fontPopup.style.maxHeight = Math.max(80, upward ? above - 4 : below - 4) + 'px';
    fontPopup.style.top = upward ? 'auto' : rect.bottom + 4 + 'px';
    fontPopup.style.bottom = upward ? innerHeight - rect.top + 4 + 'px' : 'auto';
}
function closeFontPopup(restore = false) {
    const trigger = fontTrigger;
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    fontTrigger = fontField = null;
    fontPopup.hidden = true;
    fontSearch.removeAttribute('aria-activedescendant');
    if (restore && trigger?.isConnected) trigger.focus();
}
function setFontActive(index, scroll = false) {
    fontActive = index;
    fontChoices.forEach((option, i) => option.classList.toggle('keyboard-active', i === index));
    const active = fontChoices[index];
    if (active) {
        fontSearch.setAttribute('aria-activedescendant', active.id);
        if (scroll) active.scrollIntoView({ block: 'nearest' });
    } else fontSearch.removeAttribute('aria-activedescendant');
}
function chooseFont(value) {
    if (!fontField || navigating) return;
    fontField.value = value;
    acceptTypographyField(fontField);
    closeFontPopup(true);
}
function renderFontOptions() {
    if (!fontField) return;
    const query = fontSearch.value.trim(), needle = query.toLocaleLowerCase();
    const list = $('font-options');
    list.replaceChildren(); fontChoices = [];
    const currentValue = fontField.value.trim();
    const matches = name => name.toLocaleLowerCase().includes(needle);
    const seen = new Set();
    function option(value, label = value, sample = true) {
        const row = document.createElement('div');
        row.id = 'font-option-' + fontChoices.length;
        row.className = 'font-option'; row.setAttribute('role', 'option');
        const selected = value === currentValue;
        row.setAttribute('aria-selected', String(selected));
        row.title = label;
        const text = document.createElement('span'); text.textContent = label;
        if (sample && value) text.style.fontFamily = '"' + value + '", system-ui, sans-serif';
        row.append(text);
        if (selected) { const tick = document.createElement('span'); tick.className = 'font-tick'; tick.textContent = '✓'; row.append(tick); }
        row.addEventListener('pointerdown', e => e.preventDefault());
        row.addEventListener('click', () => chooseFont(value));
        list.append(row); fontChoices.push(row);
        seen.add(value.toLocaleLowerCase());
    }
    function group(title, names) {
        const filtered = names.filter(name => matches(name) && !seen.has(name.toLocaleLowerCase()));
        if (!filtered.length) return;
        const heading = document.createElement('div'); heading.className = 'font-group-label'; heading.textContent = title; heading.setAttribute('role', 'presentation'); list.append(heading);
        filtered.forEach(name => option(name));
    }
    if (!needle || '系统默认'.includes(needle)) option('', '系统默认', false);
    if (currentValue && matches(currentValue) && !recommendedFonts.includes(currentValue) && !localFontNames.includes(currentValue)) group('当前字体', [currentValue]);
    group('推荐字体', recommendedFonts);
    group('本机字体（' + localFontNames.length + '）', localFontNames);
    if (query && !seen.has(needle) && typographyValue(fontField, query) !== undefined) option(query, '使用自定义字体：' + query, false);
    if (!fontChoices.length) { const empty = document.createElement('div'); empty.className = 'font-group-label'; empty.textContent = '没有匹配的字体'; list.append(empty); }
    const selected = fontChoices.findIndex(row => row.getAttribute('aria-selected') === 'true');
    setFontActive(needle ? (fontChoices.length ? 0 : -1) : selected);
    list.scrollTop = 0;
    if (!needle && selected >= 0) fontChoices[selected].scrollIntoView({ block: 'nearest' });
    positionFontPopup();
}
function openFontPopup(trigger) {
    if (navigating || current === null) return;
    if (fontTrigger === trigger) { closeFontPopup(true); return; }
    closeFontPopup(); fontTrigger = trigger; fontField = $(trigger.dataset.fontField);
    trigger.setAttribute('aria-expanded', 'true');
    fontSearch.value = ''; fontPopup.hidden = false;
    renderFontOptions(); fontSearch.focus({ preventScroll: true });
}
for (const trigger of document.querySelectorAll('.font-trigger')) {
    trigger.onclick = () => openFontPopup(trigger);
    $(trigger.dataset.fontField).addEventListener('keydown', e => {
        if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); openFontPopup(trigger); }
    });
}
fontSearch.addEventListener('input', renderFontOptions);
fontSearch.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!fontChoices.length) return;
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setFontActive(fontActive < 0 ? (step > 0 ? 0 : fontChoices.length - 1) : (fontActive + step + fontChoices.length) % fontChoices.length, true);
    } else if (e.key === 'Enter') { e.preventDefault(); fontChoices[fontActive]?.click(); }
});
fontPopup.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFontPopup(true); } });
document.addEventListener('pointerdown', e => { if (fontTrigger && !fontPopup.contains(e.target) && !fontTrigger.contains(e.target)) closeFontPopup(); });
document.addEventListener('focusin', e => { if (fontTrigger && !fontPopup.contains(e.target) && !fontTrigger.contains(e.target)) closeFontPopup(); });
window.addEventListener('resize', positionFontPopup);
$('typography-fields').addEventListener('scroll', () => closeFontPopup());
$('local-fonts').onclick = async () => {
    const button = $('local-fonts'), message = $('local-fonts-status');
    message.hidden = false;
    if (typeof window.queryLocalFonts !== 'function') {
        message.textContent = '当前浏览器不支持读取字体列表，请手动输入。'; return;
    }
    button.disabled = true;
    message.textContent = '正在读取…';
    try {
        const fonts = await window.queryLocalFonts();
        localFontNames = [...new Set(fonts.map(font => font.family).filter(validFontName))].sort((a,b) => a.localeCompare(b));
        button.textContent = '刷新本机字体';
        message.hidden = true;
        renderFontOptions();
    } catch {
        message.textContent = '未获得字体读取权限，可手动输入。';
    } finally { button.disabled = false; }
};
$('typography-toggle').onclick = () => $('typography-panel').hidden ? openTypography() : closeTypography();
$('typography-close').onclick = $('typography-done').onclick = () => closeTypography();
$('typography-reset').onclick = () => {
    typography = {}; bodySize = defaultBodySize; syncTypographyInputs(); appearanceChanged();
};
$('typography-fields').addEventListener('input', e => {
    const field = e.target;
    if (field.dataset.colorFor) {
        const text = $('type-' + field.dataset.colorFor); text.value = field.value;
        acceptTypographyField(text);
    } else if (field.dataset.typography) acceptTypographyField(field);
});
$('typography-fields').addEventListener('focusout', e => {
    if (e.target.dataset.typography && !e.target.validity.valid) syncTypographyInputs();
});
$('save').onclick = () => act(save);
$('rename').onclick = () => { $('title').focus(); $('title').select(); };
$('new').onclick = () => act(() => createResume({ title: '新简历' }));
$('search').oninput = renderList;
$('import').onclick = () => $('file').click();
$('file').onchange = () => act(async () => { const f = $('file').files[0]; $('file').value = ''; if (f)
    await createResume({ title: f.name.replace(/\.[^.]+$/, ''), body: await f.text() }); });
$('format').addEventListener('mousedown', e => { if (e.target.closest('button'))
    e.preventDefault(); });
$('format').addEventListener('click', e => { const b = e.target.closest('[data-format]'); if (b)
    editFormat(b.dataset.format); });
$('tab-md').onclick = () => setEditorMode('md');
$('tab-html').onclick = () => setEditorMode('html');
$('wrap').onchange = () => setWrap($('wrap').checked);
$('tab-a4').onclick = () => switchPreview('a4');
if (webRuntime) {
    // Native printing has no PDF Blob preview or server fallback.
    for (const id of ['tab-pdf', 'pdf-pane', 'print-fallback']) $(id).remove();
    $('preview-footer').textContent = '实时 HTML · A4 宽度 · 实际分页请使用导出 PDF';
} else {
    $('tab-pdf').onclick = () => switchPreview('pdf');
    $('refresh-pdf').onclick = () => act(() => refreshPdf(true));
}
$('focus-editor').onclick = () => toggleLayout('edit');
$('focus-paper').onclick = () => toggleLayout('preview');
$('zoom-out').onclick = () => zoomBy(-.1);
$('zoom-in').onclick = () => zoomBy(.1);
$('zoom-fit').onclick = () => { zoom = null; fitPaper(); };
$('export-menu').onclick = () => { const opening = $('export-options').hidden; $('export-options').hidden = !opening; $('export-menu').setAttribute('aria-expanded', String(opening)); };
let exportKind = 'pdf';
const exportLabels = { pdf: 'PDF', html: 'HTML', md: 'Markdown' };
function selectExport(kind) {
    if (!(kind in exportLabels)) return;
    exportKind = kind;
    $('export-download').textContent = '导出 ' + exportLabels[kind];
    for (const option of $('export-options').querySelectorAll('[data-export]'))
        option.setAttribute('aria-pressed', String(option.dataset.export === kind));
    closeExportMenu();
}
$('export-options').addEventListener('click', e => {
    const option = e.target.closest('[data-export]');
    if (option) selectExport(option.dataset.export);
});
$('export-download').onclick = () => { closeExportMenu(); act(() => exportResume(exportKind)); };
const divider = $('splitter');
divider.addEventListener('pointerdown', e => { if (e.button !== 0)
    return; divider.setPointerCapture(e.pointerId); workspace.classList.add('dragging'); });
divider.addEventListener('pointermove', e => { if (!divider.hasPointerCapture(e.pointerId))
    return; const bounds = workspace.getBoundingClientRect(); const side = workspace.querySelector('.library').offsetWidth; applySplit((e.clientX - bounds.left - side) / (bounds.width - side - 7) * 100); });
divider.addEventListener('lostpointercapture', () => workspace.classList.remove('dragging'));
divider.addEventListener('keydown', e => { if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    applySplit(split + (e.key === 'ArrowLeft' ? -3 : 3));
} });
document.addEventListener('click', e => { if (!e.target.closest('.export-group'))
    closeExportMenu(); if (rowMenu && !rowMenu.contains(e.target) && !rowMenuTrigger?.contains(e.target))
    closeRowMenu(); });
$('list').addEventListener('scroll', () => closeRowMenu());
document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    act(save);
} if (e.key === 'Escape') {
    if ($('template-dialog').open) return;
    if (!$('typography-panel').hidden) { closeTypography(); return; }
    const menuOpen = Boolean(rowMenu) || !$('export-options').hidden;
    closeRowMenu(true);
    closeExportMenu();
    if (!menuOpen && workspace.dataset.mode !== 'split') setLayout('split');
} });
window.addEventListener('beforeunload', e => { if (dirty) {
    e.preventDefault();
    e.returnValue = '';
} });
window.addEventListener('pagehide', e => { if (!e.persisted) {
    if (pdfUrl)
        URL.revokeObjectURL(pdfUrl);
    if (fallbackUrl)
        URL.revokeObjectURL(fallbackUrl);
} });
window.addEventListener('resize', () => closeRowMenu());
new ResizeObserver(fitPaper).observe($('paper'));
new ResizeObserver(fitHighlight).observe($('editor-surface'));
setSidebarCollapsed(readSetting('sidebar-collapsed', false) === true);
applySplit(readSetting('split', 46));
setWrap(readSetting('wrap', true));
updateEditor();
act(async () => {
    const initial = await list();
    const requested = new URLSearchParams(window.location.search).get('resume');
    const target = initial.find(row => String(row.id) === requested);
    if (target) await openResume(target.id);
    else if (initial.length) await openResume(initial[0].id);
    else await createResume({});
    // Consume the deep link so normal reloads do not reopen an old import.
    if (requested !== null) {
        const url = new URL(window.location.href);
        url.searchParams.delete('resume');
        history.replaceState(history.state, '', url);
    }
});
