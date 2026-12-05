// Build a static variant without changing the existing Flask application.
import {readFile, writeFile, mkdir, copyFile} from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const write = (name, data) => writeFile(new URL('dist/' + name, root), data);
await mkdir(new URL('dist/static/', root), {recursive:true});
for (const name of ['workspace.css','resume.css','quickresume.svg']) {
  await copyFile(new URL('static/'+name,root), new URL('dist/static/'+name,root));
}
for (const [source,target] of [['node_modules/marked/lib/marked.umd.js','marked.js'],['node_modules/dompurify/dist/purify.min.js','purify.js']]) {
  await copyFile(new URL(source,root),new URL('dist/static/'+target,root));
}
const css = await read('static/resume.css');
await write('static/web-runtime.js', 'const QR_RESUME_CSS = '+JSON.stringify(css)+';\n'+await read('web/runtime.js'));
let html = (await read('templates/index.html')).replace(/\{\{ url_for\('static', filename='([^']+)'\) \}\}/g,'./static/$1');
html = html.replace('<script defer src="./static/workspace.js"></script>', '<script defer src="./static/marked.js"></script>\n  <script defer src="./static/purify.js"></script>\n  <script defer src="./static/web-runtime.js"></script>\n  <script defer src="./static/workspace.js"></script>');
html = html.replace(/<button id="tab-pdf"[^>]*>[^<]*<\/button>/, '').replace('实时 HTML · A4 宽度 · 实际分页请切换 PDF 预览','实时 HTML · A4 宽度 · 实际分页请使用导出 PDF');
await write('index.html',html);
let js = await read('static/workspace.js');
function replaceRange(start,end,replacement) {
  const a=js.indexOf(start), b=js.indexOf(end,a+start.length);
  if(a<0||b<0) throw Error('Workspace source changed: '+start);
  js=js.slice(0,a)+replacement+'\n'+js.slice(b);
}
replaceRange('async function api(', 'function status(', 'async function api(url, method = "GET", data) { return QuickResumeWeb.api(url, method, data); }');
replaceRange('function switchPreview(', 'function clearPrintFallback(', `function switchPreview() {
    $('paper').hidden = false; $('pdf-pane').hidden = true; $('zoom-controls').hidden = false;
    requestAnimationFrame(fitPaper);
}
async function fetchExport(kind, data) { return QuickResumeWeb.exportBlob(kind,data); }`);
js=js.replace("$('tab-pdf').onclick = () => switchPreview('pdf');", '').replace("$('refresh-pdf').onclick = () => act(() => refreshPdf(true));", '');
js=js.replace('async function exportResume(kind) {','async function exportResume(kind) {\n    if (kind === "pdf") { await QuickResumeWeb.print(payload()); return; }');
await write('static/workspace.js',js);
await write('_headers',`/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
`);
console.log('Built dist/ — serve with a static HTTP server.');
