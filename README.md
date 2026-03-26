# AI Audio Note Desktop

AI 驱动的音频/视频会议纪要工具：支持本地录音或导入音视频文件，自动提取音频、转写、流式生成会议纪要，并提供全文查看、思维导图、导出与诊断日志导出。

> 说明：该项目使用 Electron + Vite + React，主进程在本地完成语音转写与总结流式推送；渲染进程负责交互 UI 与导出（Word/PDF/复制文本）。

## 功能亮点

- 录音与导入：可录音，也可选择本地音视频文件（MP4/MP3/WAV 等），支持拖拽导入
- 自动切片转写：当音频较大或时长较长时，会按约 10 分钟分段转写，再合并结果
- 流式总结输出：总结过程会以流式文本形式逐步展示到界面中
- 会议纪要阅读器（ReaderView）
  - Markdown 渲染 / 编辑
  - 思维导图（Mermaid）生成与切换视图
  - 导出菜单：复制纯文本、导出 Word（.docx）、导出 PDF
  - 会议对话 AI 问答（基于当前转录全文）
- 系统级错误日志排查
  - 设置页提供“一键导出错误日志”，将 `electron-log` 日志拷贝到指定目录或默认桌面

## 使用前准备

### 1) 配置 API Key

打开软件后进入：`系统设置` → `API Key 配置`

API Key 会存储在 Electron 用户数据目录下的 `user_config.json`（`app.getPath('userData')/user_config.json`）。

### 2) 选择保存目录（输出目录）

在首页（Home）或设置区选择“保存目录”，生成的音频、转录与纪要会写入该目录，并在左侧历史记录中可检索与打开。

## 快速开始（开发）

```bash
npm install
npm run dev
```

## 构建与打包（Windows）

- 仅构建前端：

```bash
npm run build
```

- 生成可安装的 Windows 安装包（NSIS）：

```bash
npm run dist
```

- 生成可解压目录（便于测试）：

```bash
npm run pack
```

打包产物默认在 `release/` 目录下，例如：
- `release/AI Audio Note Setup 0.1.0.exe`

## 使用说明（界面流程）

1. 在首页选择“分类/输出语言/关键词提示”（可选）
2. 点击录音按钮或导入本地文件
3. 生成过程中将显示流式总结文本
4. 完成后：
   - 左侧历史记录可打开“会议概要（_纪要.md）/对话全文（_对话全文.md）”
   - 在 ReaderView 里可导出（复制/Word/PDF）、生成思维导图、进行 AI 问答

## 日志与诊断

进入 `系统设置` → `诊断与维护`：

- 点击 `选择导出目录`：记住你下次希望导出日志的路径
- 点击 `一键导出错误日志`：将运行日志拷贝到选定目录；如未选择则默认从主进程弹出保存对话框/桌面默认路径

## 技术栈

- Electron（主进程：语音转写/总结/IPC；渲染进程：UI）
- Vite + React
- TailwindCSS + Framer Motion
- FFmpeg（自动提取音频与切片）
- OpenAI SDK（对接转写与总结模型；总结流式推送到前端）

## 贡献与注意事项

- 不要把 `node_modules/`、`dist/`、`dist-electron/`、`release/`、`.env*` 等敏感/产物文件提交到仓库（已在根目录配置 `.gitignore`）
- 若需要排查用户环境问题，请优先让用户导出错误日志并附上当次操作步骤

