# QuickResume

> **专注于简历内容，而不是简历格式。**
>
> Focus on what you write, not how you format it.

QuickResume 是一款轻量化、本地优先的简历编辑与管理工具，帮助用户快速创建、修改、管理和导出面向不同岗位的简历，无需账号、云服务或 AI API。

## 产品理念

简历不是一份制作完成后便不再改变的文档，而是随着个人经历、职业发展和求职目标不断更新的内容资产。

每一次简历修改，都可能伴随着重复的格式调整、排版检查和文件管理。QuickResume 通过 Markdown 将内容与排版分离，让简历内容可以独立编辑，排版规则可以持续复用。

借助简历模板、实时预览、自动保存和多简历管理，用户可以将更多精力投入梳理经历、提炼贡献、表达能力，以及针对不同岗位优化简历内容。

**让排版服务于内容，而不是让内容受制于排版。**

## 设计原则

- **内容优先**：以 Markdown 为简历原文，专注于内容表达。
- **内容与排版分离**：通过模板自动应用排版规则，精细排版按需调整，并支持复制简历时继承设置。
- **面向持续迭代**：降低不同岗位简历的创建、修改和管理成本，支持 RoleMI 单向导入，不覆盖已有简历。
- **轻量化**：避免不必要的功能、依赖和操作流程，优先复用本机字体和浏览器。
- **本地优先**：简历数据保存在本机，无需账号或云端服务。

QuickResume 的目标不是提供尽可能多的模板，而是降低从内容修改到可投递简历的成本。

## 核心功能与数据隐私

- Markdown 编辑、自动保存、多简历管理、复制与导入。
- 极简专业与商务蓝模板、证件照、字体和精细排版设置。
- A4 连续实时预览，导出 Markdown、HTML 或通过浏览器原生打印保存 PDF。实际分页以打印窗口为准，页眉页脚、缩放和背景图形由用户选择。
- Web 版无需后端或数据库；简历及外观设置保存在当前站点的 localStorage。清除站点数据可能丢失简历，请定期导出备份。不同域名、浏览器和设备之间不自动同步。
- 本机字体读取需要浏览器支持和授权，也可手动输入字体名称。未安装字体自动回退。

## 本地开发（Node.js 22+）

```sh
npm ci
npm run build
npm run test:web
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

打开 http://127.0.0.1:8080 。Python 仅提供静态文件服务，也可使用其他静态服务器。构建后的应用无需外部 CDN。

## Cloudflare Pages 部署

构建命令 `npm run build`，输出目录 `dist`，框架预设 None，Node.js 22。验收通过后可绑定 `resume.rolemi.top`。无需 Workers 或 D1。不要提交或部署本地简历数据。

## 模板与 Markdown 结构

同一份 Markdown 可切换两种模板，原文不变。使用一级标题作为姓名，第一个二级标题之前的所有内容进入页首，证件照右浮动，文字优先利用左侧空间，超过照片高度后恢复全宽，二级标题划分经历模块，三级或四级标题标识具体经历。如下写法会自动将日期右对齐，角色名称独立展示：

```markdown
# 示例姓名

电话：000-0000-0000 | 邮箱：name@example.com

## 教育背景

### 示例大学 | 硕士学位 | 2021.09 — 2024.07

研究方向：计算机科学

## 工作经历

### 示例公司 | 2024.10 — 至今

#### 示例项目

**系统工程师 | 2024.10 — 2025.08**

- 项目贡献与结果

## 技能

Python、SQL、Java

## 论文发表

- 论文题目
```

日期也可单独写在三级/四级标题后的段落中；没有可识别日期的普通标题和段落按原文呈现。模板不会凭空补充职位、日期或经历。


## 技术结构

- `static/resume-settings.js`：共享模板默认值、页面尺寸、排版参数及校验。
- `static/workspace.js`、`workspace.css`、`templates/index.html`：公共工作台。
- `static/resume.css`：简历模板与打印样式。
- `web/storage.js`：浏览器存储、CRUD、RoleMI 导入。
- `web/renderer.js`：Markdown 解析、安全过滤、文档布局及打印样式。
- `web/runtime.js`：统一运行入口、导出与打印。
- `web/build.mjs`：静态资源构建，不重写业务脚本。

## RoleMI 联动

Web 版已提供四字段导入方法，扩展与网页的消息桥尚未实现。控制台可测试：

```js
const p = {jobTitle:'AI产品经理',resumeTitle:'基础简历',timestamp:'2026-12-05T16:50:32+09:00',markdown:'# 示例\n\n## 工作经历\n- 项目'};
const a = await QuickResumeWeb.importResume(p);
const b = await QuickResumeWeb.importResume(p);
console.log(a.title,b.title); // ..._1205, ..._1205_2（空库时）
location.href = b.url;
```

## 测试与限制

运行 `npm run test:web`，并在浏览器验证刷新恢复、两种模板、字体、照片、打印分页及导出。原生打印不能直接生成 PDF Blob；A4 预览不是实际分页。整库备份恢复尚未实现。Web Locks 不可用时避免多标签页同时编辑。当前 Web 版仍需本地验收。

## 旧版 Flask（兼容保留）

旧版使用 SQLite 与本机 Chromium，原有数据不会自动迁移到 Web 版。旧版仅限本机使用，备份时停止服务并复制 `resumes.db`；外观设置另存于浏览器。

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
python -m unittest discover -s tests -v
```

打开 http://127.0.0.1:5050 。旧版支持实际 PDF 预览，优先复用已安装的浏览器，可用 `PDF_BROWSER_PATH` 指定路径，无需下载 Chromium。

### 旧版 RoleMI HTTP 接口

启动 QuickResume 后，RoleMI 可通过 `POST http://127.0.0.1:5050/api/import/rolemi` 发送 JSON（`Content-Type: application/json`）：

```json
{
  "jobTitle": "AI产品经理",
  "resumeTitle": "基础简历",
  "timestamp": "2026-12-05T16:50:32+09:00",
  "markdown": "# 姓名\n\n## 工作经历\n\n- 项目经历"
}
```

成功返回 HTTP 201：

```json
{
  "success": true,
  "resumeId": 12,
  "title": "AI产品经理_基础简历_1205",
  "url": "http://127.0.0.1:5050/?resume=12"
}
```

四个字段均必填；时间须为带时区的 ISO 8601 格式，日期按传入时间的当地月日取值。重名时追加 `_2`、`_3` 等，始终创建新简历；正文原样保存，不修改数据库结构。RoleMI 打开返回的 URL 即可定位新简历。浏览器扩展需要声明本地地址访问权限 `http://127.0.0.1:5050/*`。请求仅接受本地 Host、JSON 及同源/Chromium 扩展来源（或无 Origin 的本地客户端）；不提供网站跨域访问许可。这是本地导入接口，不是身份认证，不应将 QuickResume 暴露到公网。错误返回 HTTP 400/403/415 等，带 `message` 的 JSON（服务器通用错误如请求超限除外）。
