# ✦ Muse Studio Cloud

**面向 Muse 云电脑（及本地跨平台）的零依赖无限画布 AI 视频创作工作台。**

只需把本仓库链接发给 **Muse**，Muse 即可按 [`SKILL.md`](./SKILL.md) 自动在云电脑上部署启动画布，实现：
- 🧭 **SOP 工作流**：两三句想法 → AI 扩写 JSON 一键回填（兼容中文引号 `“之”`）→ 自动生成全套工程目录
- 🧩 **阶段一资产库**：管理角色（`C`）、场景（`SC`）、道具（`P`）参考图与锁定状态
- 🗺 **全要素无限画布**：支持角色、场景、道具、对白（`VO`）、音乐（`BGM`）、字幕（`SUB`）、效果（`FX`）与分镜（`S01`–`S15`）双 `＋` 端口连线、动态光流动画、撤销/重做（`Ctrl+Z`/`Ctrl+Y`）与双击全屏详情页
- ☁ **本地素材双向通道（☁ 素材箱）**：网页端直接拖拽批量上传本地图片/视频/BGM/原声/SRT（支持按 `S01`~`S15` 与资产名自动对号入座），并支持单文件直下或一键打包下载 `.zip`
- 🤖 **Muse 云电脑原生任务派发**：画布一键生成 `data/muse_task.json`（含云端参考图绝对路径），直接驱动 Muse Image 2 / Video 2 生成并回写画布
- 🎞 **剪辑预览与云端 FFmpeg 合成**：15 镜连播流畅度检查、BGM/真人原声/SRT 字幕多轨预览、一键调用云电脑 `ffmpeg` 合成 MP4 成片

---

## 🚀 在 Muse 网页端一键安装（发给 Muse 即可）

直接复制下面这句话发给 Muse：

> 请克隆仓库 `https://github.com/davidway969-jpg/muse-studio-cloud`，严格按照仓库里的 `SKILL.md` 在云电脑中启动 Muse Studio Cloud 画布服务（默认端口 3890），并把可访问的网页链接发给我。

---

## 💻 本地运行（Linux / macOS / Windows 通用，零依赖）

需要 **Node.js 18+**，无需 `npm install`：

```bash
# Linux / macOS / Muse 云电脑
chmod +x start.sh && ./start.sh

# 或直接运行
node server.mjs
```

Windows 用户直接双击 `start.bat` 即可访问 `http://127.0.0.1:3890`。

---

## 📁 标准化工程目录结构

每个项目自动存放在 `projects/<项目名>/` 下：
- `01_Prompts/` — 全局地基与分镜提示词总档
- `02_Assets/` — 角色 / 场景 / 道具参考图
- `03_Keyframes/Start/` & `End/` — 首帧 / 尾帧
- `04_Videos/` — 分镜视频
- `05_Audio/BGM/` & `VO/` — 背景音乐与真人原声
- `06_Subtitles/` — SRT 字幕
- `07_Export/` — 成片 MP4 与导出包
