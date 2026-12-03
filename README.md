# Resume Studio
本地 Markdown 简历管理器，无需账号、云服务或 AI API。

## macOS 安装
需要 Python 3.10+ 和 Homebrew。

```bash
brew install pango libffi
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```
打开 http://127.0.0.1:5050 。如 WeasyPrint 找不到动态库，尝试 `export DYLD_FALLBACK_LIBRARY_PATH="$(brew --prefix)/lib:$DYLD_FALLBACK_LIBRARY_PATH"` 后重新启动。

## 使用
- 新建、复制、删除简历；按岗位创建不同版本。
- 编辑 Markdown，实时预览，停止输入约 0.5 秒自动保存。
- 导入 Markdown，导出 Markdown、独立 HTML 或 A4 PDF。
- 选择经典/现代模板和字号（仅当前会话生效，不随简历保存）。
- 简历正文保存在项目目录 resumes.db；备份时停止服务并复制该文件。不要将数据库提交到公开仓库。
- 预览为连续 HTML，PDF 自动分页；最终分页以 PDF 为准。PDF 使用可选择的文字而非截图，具体 ATS 兼容性需实际验证。需要系统安装相应中文/日文字体。

## 结构
app.py：API、Markdown 解析与清理、SQLite、PDF 导出。
templates/index.html：编辑器、预览、管理界面。
static/resume.css：简历与打印样式。

## 测试
安装依赖后运行 `python -m unittest discover -s tests`。
当前交付环境无法联网安装 Flask/Markdown，故仅完成 Python/JS 语法检查，未完成运行时或 PDF 视觉验收。
仅供本机使用；不含身份认证、多用户同步、自动版本历史。
