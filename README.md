# QuickResume
本地 Markdown 简历管理器，无需账号、云服务或 AI API。

## 安装与启动
需要 Python 3.10+。PDF 导出优先复用已安装的 Chrome、Edge 或 Chromium，无需下载新的浏览器或字体。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```
打开 http://127.0.0.1:5050 。若本地没有兼容的浏览器，PDF 导出提供原生打印入口。也可通过 `PDF_BROWSER_PATH` 指定本地 Chromium 可执行文件路径。不要额外运行 `playwright install chromium`。

## 使用
- 新建、复制、删除简历；按岗位创建不同版本。
- 编辑 Markdown，实时预览，停止输入约 0.5 秒自动保存。
- 导入 Markdown，导出 Markdown、独立 HTML 或 A4 PDF。PDF 预览仅在主动切换或刷新时生成。
- 点击预览工具栏的模板按钮，通过缩略图选择极简专业（默认）或商务蓝。模板和字号按简历保存在当前浏览器的 localStorage；旧版经典、现代样式分别兼容为极简专业、商务蓝；已移除的现代双栏自动回退为极简专业。
- 模板面板支持可选证件照（JPG/PNG/WebP），在本机浏览器内缩放为最长边 480px 的 JPEG，随当前简历的模板设置保存在 localStorage。照片会嵌入 HTML/PDF，不上传外部服务器，也不写入 Markdown 文件或 SQLite。
- 简历正文保存在项目目录 resumes.db；备份时停止服务并复制该文件。不要将数据库或含个人信息的导出文件提交到公开仓库。照片和样式设置不会随数据库备份迁移；清理浏览器站点数据时也会丢失。使用同一浏览器及同一地址可继续读取原有设置。
- A4 实时预览是连续 HTML；实际分页以 PDF 预览为准。PDF 使用可选择的文字而非截图，ATS 兼容性仍需实际验证。系统需安装相应中文/日文字体。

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


## 结构
- app.py：API、Markdown 解析与清理、SQLite、本地浏览器 PDF 导出。
- resume_layout.py：简历文档结构和模板布局。
- templates/index.html、static/workspace.*：编辑器、预览、管理界面和模板面板。
- static/resume.css：两种模板的简历与打印样式。

## 测试
安装依赖后运行 `python -m unittest discover -s tests -v`。浏览器测试使用本机已安装的浏览器，不下载 Chromium。无本地浏览器时相关测试跳过。

仅供本机使用；不含身份认证、多用户同步、自动版本历史。
