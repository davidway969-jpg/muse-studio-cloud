---
name: muse-studio-cloud
description: 在 Muse 云电脑中一键部署并运行「Muse Studio 无限画布视频工作台」（零外部依赖），支持 SOP 故事扩写、角色/场景/道具资产锁定、15镜全要素连线画布、本地素材批量上传与一键打包下载、原生调用 Muse Image 2 / Video 2 执行画布任务单以及 FFmpeg 成片合成。当用户要求打开画布、制作分镜视频、执行画布生成任务或合成成片时激活本技能。
---

# Muse Studio Cloud — Muse 云电脑无限画布视频工作台技能

## 0. 核心定位
本仓库是一个**零外部 npm 依赖（纯 Node.js 18+ 标准库 + 原生 Web 前端）**的无限画布 AI 视频制片工作台，专为运行在 **Muse 云电脑（Linux 沙盒）** 设计：
- **一站式可视化画布**：独立角色（`C`）、场景（`SC`）、道具（`P`）、对白（`VO`）、音乐（`BGM`）、字幕（`SUB`）、效果（`FX`）与分镜（`S01`–`S15`）模块，双 `＋` 端口连线与动态光流展示。
- **本地素材双向通道**：网页内置「☁ 素材箱」，支持用户从本机拖拽批量上传素材（自动匹配 `S01`–`S15` 与资产名），也支持单文件直下或整套工程 `.zip` 下载回本机。
- **Muse 原生联动协议**：画布点击「🤖 派发Muse」会将结构化任务写入 `data/muse_task.json`，包含所有参考图在云电脑上的**绝对路径**，Muse 可直接读取并调用原生生图/生视频能力写回画布。

---

## 1. 一键安装与启动（在 Muse 云电脑中执行）

当用户把本仓库发给你并要求启动画布时，按以下步骤执行：

1. **检查运行环境**：
   ```bash
   node -v   # 需要 Node.js >= 18
   ```
   无需执行 `npm install`（零第三方依赖）。
2. **后台启动画布服务**：
   ```bash
   cd ~/muse-studio-cloud   # 或当前克隆目录
   export PORT=${PORT:-3890}
   export HOST=0.0.0.0
   export MUSE_CLOUD=1
   nohup node server.mjs > muse-studio.log 2>&1 &
   sleep 1
   curl -s http://127.0.0.1:${PORT}/api/health
   ```
3. **验证与交付链接**：
   - 确认返回 `{"ok":true,"name":"Muse Studio Cloud",...}`。
   - 通过云电脑的端口转发/网页预览能力，将 `${PORT}`（默认 `3890`）对应的**可点击网页链接**发送给用户。
   - 提醒用户：在页面右上角点击 **「☁ 素材箱」** 可直接拖拽上传本机图片/视频/音频，随时点击 **「↓ 下载到本地」** 或 **「📦 下载整套工程 ZIP」** 取回成片。

---

## 2. 执行画布派发的生成任务（`data/muse_task.json` 协议）

当用户在画布点击 **「🤖 派发Muse」** 并发送类似“请按 SKILL.md 执行 `data/muse_task.json` 中的生成任务”时，严格按以下 4 步执行：

1. **读取任务单**：读取仓库下的 `data/muse_task.json`，解析关键字段：
   - `targetType`：`"asset"`（角色/场景/道具参考图）| `"shot_image"`（分镜首帧图）| `"shot_video"`（分镜视频）
   - `projectId`、`targetId`、`targetCode`、`aspectRatio`、`duration`、`prompt`
   - `referenceFiles`：数组，每个元素中的 `absPath` 即为参考图在云电脑中的真实本地路径（仅使用 `exists: true` 的文件）。
   - `suggestedOutputFile`（目标写入绝对路径）与 `suggestedRelUrl`（注册进画布的相对 URL）。
2. **调用 Muse 原生媒体能力**：
   - 若 `targetType` 为 `"asset"` 或 `"shot_image"`：使用 **Muse Image 2**，传入 `prompt`、`aspectRatio` 以及 `referenceFiles` 中存在的图片。
   - 若 `targetType` 为 `"shot_video"`：使用 **Muse Video 2**，传入 `prompt`、`aspectRatio`、`duration` 以及 `referenceFiles` 中的角色/场景/道具/首帧图（严格按 `index` 顺序对应提示词中的图1/图2/图3）。
3. **落盘并注册回画布（关键步骤）**：
   - 将生成的图片/视频保存到 `suggestedOutputFile`（确保父目录存在）。
   - 打开 `data/projects.json`，找到 `projectId` 对应项目：
     - 若为 `asset`：找到 `assets` 中 `id === targetId` 的条目，向 `versions` 追加 `{ "url": suggestedRelUrl, "label": "Muse生成", "at": "<ISO时间>" }`，更新 `activeVersion = versions.length - 1`，设 `locked = true`。
     - 若为 `shot_image`：找到 `shots` 中 `id === targetId` 的分镜，设 `anchors.firstFrameUrl = suggestedRelUrl`，向 `imageVersions` 追加版本并更新 `activeImageVer`，若状态为 `待出图` 则改为 `待出视频`。
     - 若为 `shot_video`：找到 `shots` 中 `id === targetId` 的分镜，向 `videoVersions` 追加版本并更新 `activeVideoVer`，将 `status` 改为 `"已生成"`。
   - 将 `data/muse_task.json` 的 `status` 更新为 `"done"`。
4. **通知用户刷新**：告知用户生成完成，点击画布右上角 **「🔄」同步按钮** 即可立即看到成品并可随时下载。

---

## 3. 直接在云电脑为用户生成新项目（2–3 句想法 → 完整 15 镜）

当用户在对话中直接说出两三句视频想法，希望直接生成到画布里时：
1. 生成包含完整 `bible`、`assets`（角色 `C01`+、场景 `SC01`+、道具 `P01`+）和 `shots`（默认 15 镜，含 `staticPrompt`、`dynamicPrompt`、`timeBeats`、`blocking`、`camera`、`soundPace`、`subtitleText`、`negative`、`constraints`）的 JSON。
2. 直接将其写入 `data/projects.json`（插入 `projects` 列表头部并设为 `activeProjectId`），同时调用：
   ```bash
   curl -s -X POST http://127.0.0.1:${PORT:-3890}/api/project/scaffold \
     -H "Content-Type: application/json" \
     -d '{"project": ...}'
   ```
   自动创建 `projects/<项目名>/01_Prompts` ~ `07_Export` 全套目录。
3. 提示用户点击画布右上角 **「🔄」** 即可直接看到新项目与全套连线画布。

---

## 4. 标准化目录结构与成片合成

每个项目均自动存放在 `projects/<项目名>/` 下：
```text
projects/<项目名>/
├─ 01_Prompts/          # 全局地基、分镜提示词总档 (.md) 与工程备份 (.json)
├─ 02_Assets/           # 角色/场景/道具参考图
├─ 03_Keyframes/Start/  # 首帧图
├─ 03_Keyframes/End/    # 尾帧图
├─ 04_Videos/           # 分镜视频
├─ 05_Audio/BGM/        # 背景音乐
├─ 05_Audio/VO/         # 真人原声 / 配音
├─ 06_Subtitles/        # SRT 字幕文件
└─ 07_Export/           # FFmpeg 合成成片与单镜投喂包
```

当用户需要合成最终 MP4 成片时，可直接调用后端接口 `POST http://127.0.0.1:${PORT:-3890}/api/render-mp4`（或直接使用云电脑里的 `ffmpeg` 拼接 `04_Videos/` + `05_Audio/BGM/` + `06_Subtitles/` 输出到 `07_Export/`），并把下载链接提供给用户。

## 5. 可选：本机素材双向直连（MuseLink）
如果用户已在本机安装了开源工具 [MuseLink](https://github.com/Aenvo/MuseLink) 并授权了本机素材目录，可在获得用户批准后直接从本机读取素材至 `projects/<项目名>/02_Assets/`，并在成片完成后同步写回用户本机目录。
