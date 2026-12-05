# QuickResume 静态 Web 迁移预览版

现有 Flask 版本保持不变。本目录提供独立的浏览器端实现，构建时复用现有模板、工作台脚本和 CSS。简历存储于当前站点的 localStorage，不使用服务端数据库，也不发送简历到服务器。

## 本地测试（Node.js 22+）

在项目根目录运行：

```sh
npm install
npm run build
npm run test:web
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

打开 http://127.0.0.1:8080 。Python 在此仅用于静态文件服务，不运行 Flask；也可使用其他静态服务器。不要直接双击 HTML 文件。首次安装需要 npm 网络访问，构建后的应用不需要第三方 CDN。

## Cloudflare Pages（测试通过后）

Git 仓库构建命令 `npm run build`，输出目录 `dist`，框架预设 None，Node.js 22。也可直接上传 dist 目录。绑定自定义域名 resume.rolemi.top。不要部署源码、数据库或 node_modules。建议将根目录 dist/ 和 node_modules/ 加入 .gitignore。

## 验收

- 创建、编辑、重命名、复制、删除、导入 Markdown；刷新和关闭浏览器后重新打开同一地址，确认简历仍在。
- 检查两种模板、证件照、字体、页边距、行距、颜色、日期对齐和中日英混排；与原版本比较。
- 导出 Markdown 与 HTML；使用 A4 实时预览查看排版；点击「导出 PDF」，在打印窗口选择保存为 PDF，按需选择页眉页脚、边距、缩放和背景图形。验证文字可选、A4 分页和字体，并检查最后一页没有多余空白页。
- DevTools Network：编辑、保存、预览、导出期间不应出现简历 API 请求。
- 控制台测试导入逻辑（尚未连接 RoleMI 扩展）：

```js
const p = {jobTitle:'AI产品经理',resumeTitle:'基础简历',timestamp:'2026-12-05T16:50:32+09:00',markdown:'# 示例\n\n## 工作经历\n- 项目'};
const a = await QuickResumeWeb.importResume(p);
const b = await QuickResumeWeb.importResume(p);
console.log(a.title,b.title); // ..._1205, ..._1205_2（空库时）
location.href = b.url;
```

## 当前限制

- Web 版本使用浏览器原生打印，不能直接生成 PDF Blob 或嵌入实际 PDF 预览。仅保留 A4 实时预览，实际分页以原生打印预览为准；预览与打印共用 A4 尺寸及模板边距，打印时去除文档末尾的冗余底部间距，且保留浏览器原生打印设置；仅「导出 PDF」打开原生打印窗口，请选择保存为 PDF。允许打印弹窗。
- Markdown 解析从 Python Markdown 改为 Marked，HTML 清理使用 DOMPurify；尚需检查边缘语法及视觉一致性。
- localStorage 是站点级持久化存储，不是普通缓存。容量有限，清除网站数据可能丢失简历。请定期导出 Markdown；整库备份恢复尚未实现。原 SQLite 数据不会自动迁移，localhost 与线上域名数据也不互通。
- RoleMI 四字段导入及防重名逻辑已经提供浏览器内部方法，尚未实现扩展到网页的消息桥；旧 HTTP 接口仍仅属于 Flask 版本。
- Web Locks 可用时串行化跨标签页写入，不支持时应避免同时编辑多个标签页。没有跨设备同步，也没有版本历史。
- 本次为迁移预览版，不建议未经本地验收直接上线。
