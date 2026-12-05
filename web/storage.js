/* Browser-local resume persistence and import. */
const QRStorage = (() => {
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
  async function api(url,method,data={}){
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
  return Object.freeze({api, importResume, titleOf});
})();
