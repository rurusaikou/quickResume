// Build a static variant without changing the existing Flask application.
import {readFile, writeFile, mkdir, copyFile} from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const write = (name, data) => writeFile(new URL('dist/' + name, root), data);
await mkdir(new URL('dist/static/', root), {recursive:true});
for (const name of ['workspace.css','resume.css','quickresume.svg','resume-settings.js','workspace.js']) {
  await copyFile(new URL('static/'+name,root), new URL('dist/static/'+name,root));
}
for (const [source,target] of [['node_modules/marked/lib/marked.umd.js','marked.js'],['node_modules/dompurify/dist/purify.min.js','purify.js']]) {
  await copyFile(new URL(source,root),new URL('dist/static/'+target,root));
}
const css = await read('static/resume.css');
const modules = await Promise.all(['storage.js','renderer.js','runtime.js'].map(name => read('web/'+name)));
await write('static/web-runtime.js', 'const QR_RESUME_CSS = '+JSON.stringify(css)+';\n'+modules.join('\n'));
let html = (await read('templates/index.html')).replace(/\{\{ url_for\('static', filename='([^']+)'\) \}\}/g,'./static/$1');
const marker = '<!-- WEB_RUNTIME_SCRIPTS -->';
if (!html.includes(marker)) throw Error('Missing web script slot in template');
html = html.replace(marker, ['marked.js','purify.js','web-runtime.js'].map(name => `<script defer src="./static/${name}"></script>`).join('\n  '));
await write('index.html',html);
await write('_headers',`/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
`);
console.log('Built dist/ — serve with a static HTTP server.');
