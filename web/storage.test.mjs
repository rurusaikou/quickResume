import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
const source=['../static/resume-settings.js','./storage.js','./renderer.js','./runtime.js'].map(name=>readFileSync(new URL(name,import.meta.url),'utf8')).join('\n');
function runtime(map=new Map()) {
  const ctx=vm.createContext({localStorage:{getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)},navigator:{},crypto:{randomUUID},location:{origin:'http://127.0.0.1:8080',pathname:'/'},Blob});
  vm.runInContext(source+'\nglobalThis.q=QuickResumeWeb;',ctx);
  return ctx.q;
}
test('CRUD, persistence and original Markdown export',async()=>{
  const map=new Map(), q=runtime(map);
  const a=await q.api('/api/resumes','POST',{title:'基础简历',body:'# 姓名\n'});
  const restored=runtime(map);
  assert.equal((await restored.api('/api/resumes/'+a.id,'GET')).body,'# 姓名\n');
  await q.api('/api/resumes/'+a.id,'PUT',{title:'修改',body:'# 更新'});
  assert.equal((await restored.api('/api/resumes','GET'))[0].title,'修改');
  assert.equal(await (await q.exportBlob('md',{body:'# 更新'})).text(),'# 更新');
  await q.api('/api/resumes/'+a.id,'DELETE');
  assert.equal((await restored.api('/api/resumes','GET')).length,0);
});
test('RoleMI naming and duplicate imports',async()=>{
  const q=runtime();const p={jobTitle:'AI产品经理',resumeTitle:'基础简历',timestamp:'2026-12-05T16:50:32+09:00',markdown:'# 姓名\n'};
  const a=await q.importResume(p),b=await q.importResume(p);
  assert.equal(a.title,'AI产品经理_基础简历_1205');assert.equal(b.title,a.title+'_2');
  assert.notEqual(a.resumeId,b.resumeId);
  assert.equal((await q.api('/api/resumes/'+a.resumeId,'GET')).body,p.markdown);
  await assert.rejects(()=>q.importResume({...p,timestamp:'invalid'}));
});

// CSS is generated from the same document for screen and print. A minimal DOM
// fixture is sufficient for these tests; actual pagination uses Chromium.
function renderFixture(data={}) {
  const css=readFileSync(new URL('../static/resume.css',import.meta.url),'utf8');
  const element=tag=>({childNodes:[], className:'', append(...nodes){this.childNodes.push(...nodes);}, get outerHTML(){return `<${tag} class="${this.className}"></${tag}>`;}});
  const ctx=vm.createContext({QR_RESUME_CSS:css,document:{createElement:element},marked:{parse:()=>''},DOMPurify:{sanitize:()=>({childNodes:[]})}});
  vm.runInContext(source+'\nglobalThis.q=QuickResumeWeb;',ctx);
  return ctx.q.render({body:'',...data});
}
test('web documents contain one unnamed A4 page rule and matching screen margins',()=>{
  for(const [theme,margin,width] of [['minimal','14mm 16mm 14mm 16mm',178],['business','11mm 14mm 11mm 14mm',182]]) {
    const html=renderFixture({theme});
    assert.equal((html.match(/@page\b/g)||[]).length,1);
    assert.match(html,new RegExp(`@page\\{size:A4;margin:${margin}\\}`));
    assert.doesNotMatch(html,/\bpage:\s*business/);
    assert.ok(html.includes(`max-width:${width}mm`));
    assert.ok(html.includes(`@media screen{body,body.business{padding:${margin}}}`));
  }
});
test('custom margins and print cleanup follow the typography overrides',()=>{
  const html=renderFixture({theme:'business',typography:{margin_top:7,margin_right:13,margin_bottom:19,margin_left:23,list_gap:16,paragraph_gap:24}});
  assert.ok(html.includes('@page{size:A4;margin:7mm 13mm 19mm 23mm}'));
  assert.ok(html.includes('max-width:174mm'));
  assert.ok(html.includes('@media screen{body,body.business{padding:7mm 13mm 19mm 23mm}}'));
  assert.ok(html.indexOf('body li{margin-block:8pt}')<html.indexOf('@media print{'));
  assert.match(html,/@media print\{[\s\S]*min-height:0[\s\S]*overflow:visible[\s\S]*margin-bottom:0/);
  assert.doesNotMatch(html,/@page business/);
});

test('editor and renderer share page defaults and value validation',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(readFileSync(new URL('../static/resume-settings.js',import.meta.url),'utf8')+'\nglobalThis.settings=QRSettings;',ctx);
  const q=ctx.settings;
  assert.equal(q.normalizeTheme('modern'),'business');
  assert.equal(q.normalizeTheme('constructor'),'minimal');
  assert.equal(q.normalizeBodySize(11.5),11.5);
  assert.equal(q.normalizeBodySize(true),10.5);
  assert.equal(q.numericValue('paragraph_gap',' '),null);
  assert.equal(q.numericValue('margin_top',36),null);
  assert.equal(q.validFontName('PingFang SC'),true);
  assert.equal(q.validFontName('bad;name'),false);
  assert.equal(q.validColor('#aabbcc'),true);
  assert.equal(q.resolvePageSettings('business').margin,'11mm 14mm 11mm 14mm');
  assert.equal(q.typographyDefaults('business',10.5).margin_left,14);
});
