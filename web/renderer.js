/* Browser-side sanitised Markdown layout and printable document rendering. */
const QRRenderer = (() => {
  'use strict';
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
  function documentPageCSS(theme,t,typographyRules){
    const {margin,contentWidth}=QRSettings.resolvePageSettings(theme,t);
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
    const theme=QRSettings.normalizeTheme(data.theme), t=data.typography||{}, rules=[];
    const size=QRSettings.normalizeBodySize(data.size);
    const font=['font_latin','font_cjk'].map(k=>t[k]).filter(QRSettings.validFontName);
    if(font.length)rules.push(`body{font-family:${font.map(v=>'"'+v+'"').join(',')},'Noto Sans CJK SC','Source Han Sans SC','PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans CJK JP','Yu Gothic',sans-serif}`);
    for(const [k,s,p,unit,scale] of [
      ['name_size','body h1,body.business .identity h1','font-size','pt',1],['h2_size','body h2','font-size','pt',1],['h3_size','body h3','font-size','pt',1],['h4_size','body h4','font-size','pt',1],['line_height','body,body.business','line-height','',1],['paragraph_gap','body p,body .identity .identity-contact','margin-block','pt',.5],['section_gap','body h2','margin-top','pt',1],['list_gap','body li','margin-block','pt',.5]]){
      const v=QRSettings.numericValue(k,t[k]);if(v!==null)rules.push(`${s}{${p}:${v*scale}${unit}}`);
    }
    for(const [k,s,p] of [['theme_color','body h1,body.business .identity h1,body h2,body.business h2,body.business .entry-date','color'],['text_color','body,body.minimal .identity p','color'],['rule_color','body h2,body.business h2','border-color']])if(QRSettings.validColor(t[k])){rules.push(`${s}{${p}:${t[k]}}`);if(k==='theme_color'&&theme==='business')rules.push(`body.business .resume::before{background:${t[k]}}`);}
    // Typography overrides follow the base stylesheet, while the final print
    // cleanup follows the overrides so a custom gap cannot restore end spacing.
    const css=documentPageCSS(theme,t,':root{--font-size:'+size+'pt;}\n'+rules.join('\n'));
    return '<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>Resume</title><style>'+css+'</style></head><body class="'+theme+'">'+layout(data.body,data.photo)+'</body></html>';
  }
  return Object.freeze({render});
})();
