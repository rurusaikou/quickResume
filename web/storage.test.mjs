import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
const source=readFileSync(new URL('./runtime.js',import.meta.url),'utf8');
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
