/* Browser runtime: coordinate local storage, rendering and file output. */
const QuickResumeWeb = (() => {
  'use strict';
  const {render} = QRRenderer;
  const {importResume} = QRStorage;
  async function api(url, method = 'GET', data = {}) {
    if (url === '/api/render' && method === 'POST') return {html: render(data)};
    return QRStorage.api(url, method, data);
  }
  async function exportBlob(kind,data){if(kind==='md')return new Blob([data.body],{type:'text/markdown;charset=utf-8'});if(kind==='html')return new Blob([render(data)],{type:'text/html;charset=utf-8'});throw Error('PDF 请使用浏览器打印');}
  async function print(data){
    const html=render(data);const win=window.open('','_blank');if(!win)throw Error('请允许弹出窗口以打印 PDF');win.opener=null;
    win.document.open();win.document.write(html);win.document.close();win.document.title=QRStorage.titleOf(data.title);
    await Promise.all([...win.document.images].map(img=>img.decode().catch(()=>{})));await win.document.fonts.ready;win.focus();win.print();
  }
  return Object.freeze({api,render,exportBlob,print,importResume});
})();
