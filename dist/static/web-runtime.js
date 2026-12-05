const QR_RESUME_CSS = "/* Only document styling. Workspace colours remain independent of the template. */\n@page { size: A4; margin: 14mm 16mm; }\n@page business { size: A4; margin: 11mm 14mm; }\n:root { --font-size: 10.5pt; }\n* { box-sizing: border-box; }\nbody {\n    margin: 0; color: #222; background: #fff;\n    font-family: 'Noto Sans CJK SC','Source Han Sans SC','PingFang SC','Hiragino Sans GB','Heiti SC','Microsoft YaHei',sans-serif;\n    font-size: var(--font-size); line-height: 1.45; overflow-wrap: anywhere;\n    -webkit-print-color-adjust: exact; print-color-adjust: exact;\n}\n.resume { max-width: 178mm; margin: auto; }\n.resume-header { display: flow-root; margin: 0 0 2mm; }\n.identity { min-width: 0; }\n.resume-photo { display: block; float: right; margin: 0 0 2mm 6mm; width: 23mm; height: 31mm; break-inside: avoid; object-fit: contain; object-position: center top; }\nh1 { font-size: 1.95em; line-height: 1.25; margin: 0 0 .2em; color: #171717; }\n.identity .identity-contact { font-size: .88em; margin: .3em 0; }\n.identity table { width: auto; max-width: 100%; }\n.identity pre { overflow-wrap: anywhere; }\nh2 { font-size: 1.22em; line-height: 1.35; border-bottom: .7pt solid #333; padding-bottom: .13em; margin: .85em 0 .4em; color: #161616; }\nh3 { font-size: 1.03em; margin: .55em 0 .12em; }\nh4 { font-size: 1em; margin: .45em 0 .12em; }\nh1,h2,h3,h4,h5,h6 { break-after: avoid; break-inside: avoid; }\n.resume-section { min-width: 0; }\np { margin: .2em 0; orphans: 2; widows: 2; }\nul,ol { margin: .25em 0 .45em; padding-left: 1.35em; }\nli { margin: .1em 0; break-inside: avoid; }\na { color: inherit; text-decoration: none; }\ntable { width: 100%; border-collapse: collapse; table-layout: fixed; } td,th { padding: .2em; text-align: left; border-bottom: 1px solid #ddd; }\ntr { break-inside: avoid; } pre { white-space: pre-wrap; }\n.entry-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 1em; }\n.entry-title { flex: 1 1 42%; min-width: 0; }\n.entry-role { flex: 0 1 auto; }\n.entry-date { margin-left: auto; white-space: nowrap; text-align: right; font-size: .94em; }\n/* 03 / Minimal: neutral, dense, single column. */\n.minimal .identity p { color: #333; }\n/* 02 / Business: a restrained deep-blue masthead, right-hand photo. */\nbody.business { page: business; line-height: 1.43; }\n.business .resume { max-width: 182mm; }\n.business .resume::before { content: ''; display: block; height: 3.8mm; margin: 0 0 5mm; background: linear-gradient(52deg,#12377f 0 53%,#fff 53.1% 53.7%,#14294e 53.8%); }\n.business .identity h1 { text-align: center; font-size: 1.6em; }\n.business h2 { color: #17457f; border-color: #798a9e; }\n.business .entry-date { color: #172f55; }\n@media screen {\n    body { padding: 14mm 16mm; }\n    body.business { padding: 11mm 14mm; }\n}\n";
/* Browser-only persistence and document rendering. No resume network requests. */
const QuickResumeWeb = (() => {
  'use strict';
  const key = 'quickresume.web.resumes.v1';
  const sample = '# 姓名 / Your Name\n邮箱：name@example.com · 城市：东京\n\n## 个人简介\n描述个人优势。\n\n## 工作经历\n### 公司名称 | 软件工程师 | 2024.10 — 至今\n- 描述个人贡献与成果。\n\n## 技能\nPython · SQL · Git';
  const read = () => {
    const raw = localStorage.getItem(key);
    if (raw === null) return [];
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows)) throw Error('本地简历库格式异常，请先备份网站数据');
    return rows;
  };
  const write = rows => { try { localStorage.setItem(key, JSON.stringify(rows)); } catch (e) { throw Error('无法保存简历：浏览器存储空间不足或访问受限'); } };
  // Web Locks serializes writes across tabs where available (HTTPS/localhost).
  const mutate = fn => { const work = () => { const rows=read(); const value=fn(rows); write(rows); return value; }; return navigator.locks ? navigator.locks.request(key,work) : Promise.resolve().then(work); };
  const titleOf = value => String(value ?? '').trim() || '新简历';
  const now = () => new Date().toISOString();
  const create = (rows,title,body) => { const row={id:crypto.randomUUID(),title:titleOf(title),body:String(body ?? sample),updated:now()}; rows.push(row); return row; };
  const themeOf = v => ['business','modern'].includes(v) ? 'business' : 'minimal';
  const datePart = '(?:\\d{4}\\s*年(?:\\s*\\d{1,2}\\s*月)?|\\d{4}(?:[./-]\\d{1,2})?)';
  const date = new RegExp('^'+datePart+'(?:\\s*(?:[-–—~～－―]+|至|到|to)\\s*(?:'+datePart+'|至今|现在|目前|Present|Current|現在))?$','i');
  const fields = el => el.textContent.trim().split(/[|｜]/).map(s=>s.trim());
  const simple = el => !el.querySelector('a,code,br');
  const element = (tag,cls,text) => {const el=document.createElement(tag); if(cls)el.className=cls; if(text!==undefined)el.textContent=text; return el;};
  function layout(body,photo) {
    const clean=DOMPurify.sanitize(marked.parse(String(body),{async:false,gfm:true}),{ALLOWED_TAGS:['h1','h2','h3','h4','h5','h6','p','ul','ol','li','strong','em','a','blockquote','pre','code','hr','br','table','thead','tbody','tr','th','td'],ALLOWED_ATTR:['href','title'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,ALLOWED_URI_REGEXP:/^(?:https?:|mailto:)/i,RETURN_DOM_FRAGMENT:true});
    const nodes=[...clean.childNodes].filter(n=>n.nodeType!==3||n.textContent.trim());
    const main=element('main','resume');
    const header=element('header','resume-header'), identity=element('div','identity');
    if(nodes[0]?.nodeName==='H1') {
      while(nodes.length&&nodes[0].nodeName!=='H2') {
        const n=nodes.shift(); if(n.nodeName==='P'&&/@|邮箱|邮件|电话|手机|联系方式|意向|求职|应聘|地址|城市|毕业时间|在职|email|phone|tel[:：]|location|連絡先|メール|電話/i.test(n.textContent))n.className='identity-contact'; identity.append(n);
      }
    }
    if(typeof photo==='string'&&photo.length<=250000&&/^data:image\/jpeg;base64,\/[A-Za-z0-9+/=]+$/.test(photo)) {const img=element('img','resume-photo');img.src=photo;img.alt='证件照';header.classList.add('has-photo');header.append(img);}
    if(identity.childNodes.length||header.childNodes.length){header.append(identity);main.append(header);}
    let section=element('section','resume-section');
    for(let i=0;i<nodes.length;i++){
      const n=nodes[i];
      if(n.nodeName==='H2'&&section.childNodes.length){main.append(section);section=element('section','resume-section');}
      if(['H3','H4'].includes(n.nodeName)){
        const parts=fields(n);let title=null,role='',when='';
        if(simple(n)&&parts.length>=2&&parts.length<=3&&parts.every(Boolean)&&date.test(parts.at(-1))){title=parts[0];when=parts.at(-1);role=parts.length===3?parts[1]:'';}
        else if(nodes[i+1]?.nodeName==='P'&&simple(nodes[i+1])){
          const next=fields(nodes[i+1]);if(next.length<=2&&next.every(Boolean)&&date.test(next.at(-1))){when=next.at(-1);role=next.length===2?next[0]:'';if(simple(n)&&parts.length===2&&parts.every(Boolean)&&!role){title=parts[0];role=parts[1];}i++;}
        }
        if(when){const span=element('span','entry-title',title===null?undefined:title);if(title===null)span.append(...n.childNodes);n.replaceChildren(span);if(role)n.append(element('span','entry-role',role));n.append(element('span','entry-date',when));n.className='entry-heading'+(role?' with-role':'');}
      }
      section.append(n);
    }
    if(section.childNodes.length)main.append(section);
    return main.outerHTML;
  }
  const number=(v,min,max)=>typeof v!=='boolean'&&v!==null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max?Number(v):null;
  function resolvePageSettings(theme,t){
    const defaults=theme==='business'?[11,14,11,14]:[14,16,14,16];
    const margins=['top','right','bottom','left'].map((side,i)=>number(t['margin_'+side],5,35)??defaults[i]);
    return {margin:margins.map(v=>v+'mm').join(' '),contentWidth:210-margins[1]-margins[3]};
  }
  function documentPageCSS(theme,t,typographyRules){
    const {margin,contentWidth}=resolvePageSettings(theme,t);
    // Each generated document uses one theme. Keep only one unnamed page rule;
    // leave the shared stylesheet unchanged for the legacy Flask renderer.
    const base=QR_RESUME_CSS.replace(/@page(?:\s+business)?\s*\{[^{}]*\}/g,'')
      .replace(/\bpage:\s*business\s*;/g,'');
    return base+`\n@page{size:A4;margin:${margin}}\nbody .resume,body.business .resume{max-width:${contentWidth}mm}\n@media screen{body,body.business{padding:${margin}}}
${typographyRules}
@media print{
  html,body{height:auto;min-height:0;max-height:none;margin:0;padding:0;overflow:visible}
  .resume{height:auto;min-height:0;max-height:none;margin-block:0;overflow:visible}
  /* Remove only the trailing margin of the final content chain, not spacing
     between sections or list entries. Never hide or clip printable content. */
  .resume > :last-child,
  .resume > :last-child > :last-child,
  .resume > :last-child > :is(ul,ol):last-child > li:last-child,
  .resume > :last-child > :is(ul,ol):last-child > li:last-child > :last-child,
  .resume > .resume-header:last-child > .identity:last-child > :last-child{margin-bottom:0}
}`;
  }
  function render(data){
    const theme=themeOf(data.theme), t=data.typography||{}, rules=[];
    const size=number(data.size,8,16)??10.5;
    const font=['font_latin','font_cjk'].map(k=>t[k]).filter(v=>typeof v==='string'&&v.length<=100&&/^[\p{L}\p{N}_ .&()+-]+$/u.test(v));
    if(font.length)rules.push(`body{font-family:${font.map(v=>'"'+v+'"').join(',')},'Noto Sans CJK SC','Source Han Sans SC','PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans CJK JP','Yu Gothic',sans-serif}`);
    for(const [k,s,p,min,max,unit,scale] of [
      ['name_size','body h1,body.business .identity h1','font-size',10,40,'pt',1],['h2_size','body h2','font-size',8,30,'pt',1],['h3_size','body h3','font-size',8,26,'pt',1],['h4_size','body h4','font-size',8,24,'pt',1],['line_height','body,body.business','line-height',1,2.5,'',1],['paragraph_gap','body p,body .identity .identity-contact','margin-block',0,24,'pt',.5],['section_gap','body h2','margin-top',0,36,'pt',1],['list_gap','body li','margin-block',0,16,'pt',.5]]){
      const v=number(t[k],min,max);if(v!==null)rules.push(`${s}{${p}:${v*scale}${unit}}`);
    }
    for(const [k,s,p] of [['theme_color','body h1,body.business .identity h1,body h2,body.business h2,body.business .entry-date','color'],['text_color','body,body.minimal .identity p','color'],['rule_color','body h2,body.business h2','border-color']])if(typeof t[k]==='string'&&/^#[0-9a-f]{6}$/i.test(t[k])){rules.push(`${s}{${p}:${t[k]}}`);if(k==='theme_color'&&theme==='business')rules.push(`body.business .resume::before{background:${t[k]}}`);}
    // Typography overrides follow the base stylesheet, while the final print
    // cleanup follows the overrides so a custom gap cannot restore end spacing.
    const css=documentPageCSS(theme,t,':root{--font-size:'+size+'pt;}\n'+rules.join('\n'));
    return '<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>Resume</title><style>'+css+'</style></head><body class="'+theme+'">'+layout(data.body,data.photo)+'</body></html>';
  }
  async function api(url,method,data={}){
    if(url==='/api/render'&&method==='POST')return {html:render(data)};
    if(url==='/api/resumes'){
      if(method==='GET')return read().sort((a,b)=>b.updated.localeCompare(a.updated)).map(({id,title,updated})=>({id,title,updated}));
      if(method==='POST')return mutate(rows=>create(rows,data.title,data.body));
    }
    const match=/^\/api\/resumes\/([^/]+)$/.exec(url);
    if(match){const id=match[1];const locate=rows=>{const i=rows.findIndex(r=>r.id===id);if(i<0)throw Error('简历不存在');return i;};
      if(method==='GET'){const rows=read();return rows[locate(rows)];}
      if(method==='PUT')return mutate(rows=>{const i=locate(rows);rows[i]={...rows[i],title:titleOf(data.title),body:String(data.body),updated:now()};return {ok:true};});
      if(method==='DELETE')return mutate(rows=>{rows.splice(locate(rows),1);return {ok:true};});
    }
    throw Error('不支持的本地操作：'+method+' '+url);
  }
  async function importResume(data){
    if(!data||['jobTitle','resumeTitle','timestamp','markdown'].some(k=>typeof data[k]!=='string'||!data[k].trim()))throw Error('导入字段无效');
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(data.timestamp)||!Number.isFinite(Date.parse(data.timestamp)))throw Error('导入时间无效');
    if([data.jobTitle,data.resumeTitle].some(v=>v.trim().length>200||/[\x00-\x1f\x7f]/.test(v.trim())))throw Error('导入名称无效');
    return mutate(rows=>{const base=`${data.jobTitle.trim()}_${data.resumeTitle.trim()}_${data.timestamp.slice(5,7)}${data.timestamp.slice(8,10)}`;let name=base,i=2;while(rows.some(r=>r.title===name))name=base+'_'+i++;const row=create(rows,name,data.markdown);return {success:true,resumeId:row.id,title:row.title,url:location.origin+location.pathname+'?resume='+row.id};});
  }
  async function exportBlob(kind,data){if(kind==='md')return new Blob([data.body],{type:'text/markdown;charset=utf-8'});if(kind==='html')return new Blob([render(data)],{type:'text/html;charset=utf-8'});throw Error('PDF 请使用浏览器打印');}
  async function print(data){
    const html=render(data);const win=window.open('','_blank');if(!win)throw Error('请允许弹出窗口以打印 PDF');win.opener=null;
    win.document.open();win.document.write(html);win.document.close();win.document.title=titleOf(data.title);
    await Promise.all([...win.document.images].map(img=>img.decode().catch(()=>{})));await win.document.fonts.ready;win.focus();win.print();
  }
  return Object.freeze({api,render,exportBlob,print,importResume});
})();
