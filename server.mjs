import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const PROJECTS_ROOT = path.join(__dirname, 'projects');
const PROJECTS_FILE = path.join(DATA_DIR, 'projects.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const TASK_FILE = path.join(DATA_DIR, 'muse_task.json');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3890);

const PROJECT_SUBDIRS = [
  '01_Prompts',
  '02_Assets',
  '03_Keyframes/Start',
  '03_Keyframes/End',
  '04_Videos',
  '05_Audio/BGM',
  '05_Audio/VO',
  '06_Subtitles',
  '07_Export',
];

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PROJECTS_ROOT, { recursive: true });

if (!fs.existsSync(CONFIG_FILE)) {
  fs.writeFileSync(
    CONFIG_FILE,
    JSON.stringify(
      {
        mode: 'cloud_agent', // 'cloud_agent' | 'manual' | 'muse2api'
        baseUrl: 'http://127.0.0.1:8000/v1',
        apiKey: '',
        imageModel: 'muse-image-2',
        videoModel: 'muse-video-2',
        textModel: 'muse-chat',
      },
      null,
      2
    ),
    'utf-8'
  );
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.zip': 'application/zip',
};

const CATEGORY_TO_SUBDIR = {
  prompts: '01_Prompts',
  assets: '02_Assets',
  start: '03_Keyframes/Start',
  end: '03_Keyframes/End',
  videos: '04_Videos',
  bgm: '05_Audio/BGM',
  vo: '05_Audio/VO',
  subtitles: '06_Subtitles',
  export: '07_Export',
};

function sanitize(s, max = 48) {
  return String(s || '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max) || 'item';
}

function makeUniqueFilename(dir, rawName, prefix = '') {
  const cleanName = sanitize(rawName, 64).replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]/g, '_');
  const ext = path.extname(cleanName);
  const base = ext ? cleanName.slice(0, -ext.length) : cleanName;
  const pref = prefix ? `${sanitize(prefix, 16)}_` : '';
  let candidate = `${pref}${base}${ext}`;
  let counter = 1;
  while (fs.existsSync(path.join(dir, candidate))) {
    candidate = `${pref}${base}_${counter}${ext}`;
    counter++;
  }
  return candidate;
}

function scaffoldProjectDir(projectName) {
  const folderName = sanitize(projectName);
  const projectDir = path.join(PROJECTS_ROOT, folderName);
  fs.mkdirSync(projectDir, { recursive: true });
  for (const rel of PROJECT_SUBDIRS) {
    fs.mkdirSync(path.join(projectDir, rel), { recursive: true });
  }
  return { folderName, projectDir };
}

function writeProjectPromptsFiles(project) {
  if (!project?.name) return null;
  const { folderName, projectDir } = scaffoldProjectDir(project.name);
  const promptsDir = path.join(projectDir, '01_Prompts');
  const b = project.bible || {};
  const lines = [
    `# ${project.name} — 全局地基与分镜提示词总档`,
    ``,
    `## 全局地基（Bible）`,
    `- 题材：${b.genre || ''}`,
    `- 视觉风格：${b.visualStyle || ''}`,
    `- 色调：${b.colorTone || ''}`,
    `- 视角与约束：${b.povRule || ''}`,
    `- 画幅：${b.aspectRatio || '16:9'}`,
    `- 全局禁用：${b.globalNegative || ''}`,
    ``,
    `### 故事总文本`,
    b.storyText || '',
    ``,
    `## 资产与模块清单`,
    ...(project.assets || []).map((a) => `- **${a.code} [${a.type}] ${a.name}**：${a.description || ''}`),
    ``,
    `## 分镜提示词（共 ${(project.shots || []).length} 镜）`,
  ];
  for (const s of project.shots || []) {
    lines.push(`\n### ${s.code} · ${s.title}（${s.narrativePos || ''} / ${s.duration || ''}）`);
    lines.push(`- 静态首帧提示词：${s.staticPrompt || ''}`);
    lines.push(`- 最终动态提示词：${s.dynamicPrompt || ''}`);
    lines.push(`- 分秒节拍：\n${s.timeBeats || ''}`);
    lines.push(`- 站位与朝向：${s.blocking || ''}`);
    lines.push(`- 运镜：${s.camera || ''}`);
    lines.push(`- 音效/节奏：${s.soundPace || ''}`);
    lines.push(`- 字幕/台词：${s.subtitleText || ''}`);
    lines.push(`- 禁止项：${s.negative || ''}`);
    lines.push(`- 输出约束：${s.constraints || ''}`);
  }
  fs.writeFileSync(path.join(promptsDir, '00_项目提示词总档.md'), lines.join('\n'), 'utf-8');
  fs.writeFileSync(path.join(promptsDir, '00_项目工程备份.json'), JSON.stringify(project, null, 2), 'utf-8');
  return { folderName, projectDir };
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Filename',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

function readBody(req, maxBytes = 200 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readJsonFile(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function isPathInside(parent, child) {
  const rel = path.relative(parent, child);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function resolveLocalAssetPath(urlStr) {
  const clean = String(urlStr || '').split('?')[0];
  if (clean.startsWith('/uploads/')) {
    const rel = decodeURIComponent(clean.slice('/uploads/'.length));
    const full = path.resolve(UPLOADS_DIR, rel);
    return isPathInside(UPLOADS_DIR, full) ? full : '';
  }
  if (clean.startsWith('/projects/')) {
    const rel = decodeURIComponent(clean.slice('/projects/'.length));
    const full = path.resolve(PROJECTS_ROOT, rel);
    return isPathInside(PROJECTS_ROOT, full) ? full : '';
  }
  return '';
}

function hasBinary(cmd, args = ['-version']) {
  try {
    execFileSync(cmd, args, { stdio: 'ignore', timeout: 4000 });
    return true;
  } catch {
    return false;
  }
}

function listFilesRecursive(baseDir, currentDir = baseDir) {
  const out = [];
  if (!fs.existsSync(currentDir)) return out;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(baseDir, full));
    } else if (entry.isFile()) {
      const stat = fs.statSync(full);
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      out.push({
        name: entry.name,
        relPath: rel,
        folder: path.dirname(rel).replace(/^\.$/, ''),
        size: stat.size,
        mtime: stat.mtime.toISOString(),
      });
    }
  }
  return out;
}

function createZipArchive(sourceDir, zipFilePath) {
  if (fs.existsSync(zipFilePath)) fs.rmSync(zipFilePath, { force: true });
  // 1) Linux/macOS native zip
  if (process.platform !== 'win32' && hasBinary('zip', ['-v'])) {
    execFileSync('zip', ['-r', '-q', zipFilePath, '.'], { cwd: sourceDir, timeout: 60000 });
    return;
  }
  // 2) Cross-platform python3 / python zipfile (zero extra deps!)
  const pyCmd = hasBinary('python3', ['--version']) ? 'python3' : hasBinary('python', ['--version']) ? 'python' : '';
  if (pyCmd) {
    const script = [
      'import os, sys, zipfile',
      'src, out = sys.argv[1], sys.argv[2]',
      'with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:',
      '  for root, _, files in os.walk(src):',
      '    for f in files:',
      '      fp = os.path.join(root, f)',
      '      zf.write(fp, os.path.relpath(fp, src))',
    ].join('\n');
    execFileSync(pyCmd, ['-c', script, sourceDir, zipFilePath], { timeout: 60000 });
    return;
  }
  // 3) Windows PowerShell fallback
  if (process.platform === 'win32') {
    execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Compress-Archive -Path "${sourceDir}\\*" -DestinationPath "${zipFilePath}" -Force`],
      { timeout: 60000 }
    );
    return;
  }
  throw new Error('当前环境未检测到 zip 或 python，无法打包 ZIP（可直接单文件下载）');
}

function openInExplorerIfWindows(dirPath) {
  if (process.platform === 'win32' && !process.env.MUSE_CLOUD) {
    try {
      const child = spawn('explorer.exe', [dirPath], { detached: true, stdio: 'ignore' });
      child.unref();
    } catch {
      // ignore
    }
  }
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      name: 'Muse Studio Cloud',
      version: '3.1-cloud',
      platform: process.platform,
      root: __dirname,
      projectsRoot: PROJECTS_ROOT,
      hasFfmpeg: hasBinary('ffmpeg', ['-version']),
      port: PORT,
    });
  }

  if (pathname === '/api/config' && req.method === 'GET') {
    return sendJson(res, 200, readJsonFile(CONFIG_FILE, {}));
  }

  if (pathname === '/api/config' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
    const prev = readJsonFile(CONFIG_FILE, {});
    const next = {
      mode: body.mode || prev.mode || 'cloud_agent',
      baseUrl: (body.baseUrl ?? prev.baseUrl ?? '').trim(),
      apiKey: body.apiKey ?? prev.apiKey ?? '',
      imageModel: (body.imageModel ?? prev.imageModel ?? 'muse-image-2').trim(),
      videoModel: (body.videoModel ?? prev.videoModel ?? 'muse-video-2').trim(),
      textModel: (body.textModel ?? prev.textModel ?? 'muse-chat').trim(),
    };
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf-8');
    return sendJson(res, 200, { ok: true, config: next });
  }

  if (pathname === '/api/projects' && req.method === 'GET') {
    const data = readJsonFile(PROJECTS_FILE, { projects: [], activeProjectId: null });
    return sendJson(res, 200, { ...data, projectsRoot: PROJECTS_ROOT, platform: process.platform });
  }

  if (pathname === '/api/projects' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
    fs.writeFileSync(PROJECTS_FILE, JSON.stringify(body, null, 2), 'utf-8');
    return sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
  }

  if (pathname === '/api/project/scaffold' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
    const proj = body.project;
    if (!proj?.name) return sendJson(res, 400, { ok: false, error: 'Missing project name' });
    const info = writeProjectPromptsFiles(proj);
    if (body.openFolder) openInExplorerIfWindows(info.projectDir);
    return sendJson(res, 200, { ok: true, ...info, subdirs: PROJECT_SUBDIRS });
  }

  if (pathname === '/api/project/open-folder' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
    const name = body.projectName || '';
    let target = name ? scaffoldProjectDir(name).projectDir : PROJECTS_ROOT;
    if (name && body.category && CATEGORY_TO_SUBDIR[body.category]) {
      target = path.join(target, CATEGORY_TO_SUBDIR[body.category]);
    }
    openInExplorerIfWindows(target);
    return sendJson(res, 200, { ok: true, dir: target, platform: process.platform });
  }

  // Cloud File Explorer: list all files in a project for direct browser download / management
  if (pathname === '/api/project/files' && req.method === 'GET') {
    const projectName = url.searchParams.get('projectName') || '';
    if (!projectName) return sendJson(res, 400, { ok: false, error: 'Missing projectName' });
    const { folderName, projectDir } = scaffoldProjectDir(projectName);
    const files = listFilesRecursive(projectDir).map((f) => ({
      ...f,
      url: `/projects/${encodeURIComponent(folderName)}/${f.relPath.split('/').map(encodeURIComponent).join('/')}`,
      downloadUrl: `/projects/${encodeURIComponent(folderName)}/${f.relPath.split('/').map(encodeURIComponent).join('/')}?download=1`,
    }));
    return sendJson(res, 200, { ok: true, folderName, projectDir, files });
  }

  // Delete a single project file from Cloud File Explorer
  if (pathname === '/api/project/file' && req.method === 'DELETE') {
    const projectName = url.searchParams.get('projectName') || '';
    const relPath = url.searchParams.get('relPath') || '';
    if (!projectName || !relPath) return sendJson(res, 400, { ok: false, error: 'Missing params' });
    const { projectDir } = scaffoldProjectDir(projectName);
    const full = path.resolve(projectDir, relPath);
    if (!isPathInside(projectDir, full)) return sendJson(res, 403, { ok: false, error: 'Forbidden' });
    if (fs.existsSync(full) && fs.statSync(full).isFile()) fs.unlinkSync(full);
    return sendJson(res, 200, { ok: true });
  }

  // Download entire project or 07_Export as ZIP back to local PC
  if (pathname === '/api/project/download-zip' && req.method === 'GET') {
    const projectName = url.searchParams.get('projectName') || '';
    const scope = url.searchParams.get('scope') || 'all';
    if (!projectName) return sendJson(res, 400, { ok: false, error: 'Missing projectName' });
    const { folderName, projectDir } = scaffoldProjectDir(projectName);
    const srcDir = scope === 'export' ? path.join(projectDir, '07_Export') : projectDir;
    const tmpZip = path.join(os.tmpdir(), `muse_${folderName}_${scope}_${Date.now()}.zip`);
    try {
      createZipArchive(srcDir, tmpZip);
      const stat = fs.statSync(tmpZip);
      const dlName = `${folderName}_${scope === 'export' ? '成片导出' : '完整工程'}.zip`;
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': stat.size,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(dlName)}`,
      });
      const rs = fs.createReadStream(tmpZip);
      rs.on('close', () => fs.rmSync(tmpZip, { force: true }));
      rs.pipe(res);
      return;
    } catch (err) {
      fs.rmSync(tmpZip, { force: true });
      return sendJson(res, 500, { ok: false, error: err.message });
    }
  }

  // Muse Cloud Agent Task Dispatch (Canvas -> data/muse_task.json -> Muse native Image 2 / Video 2)
  if (pathname === '/api/muse/dispatch' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
    const {
      projectId = '',
      projectName = 'MuseProject',
      targetType = 'shot_video', // 'asset' | 'shot_image' | 'shot_video'
      targetId = '',
      targetCode = 'S01',
      targetTitle = '',
      aspectRatio = '16:9',
      duration = '10s',
      prompt = '',
      references = [],
    } = body;

    const { folderName, projectDir } = scaffoldProjectDir(projectName);
    const outSubdir = targetType === 'asset' ? '02_Assets' : targetType === 'shot_image' ? '03_Keyframes/Start' : '04_Videos';
    const outExt = targetType === 'shot_video' ? '.mp4' : '.png';
    const outDir = path.join(projectDir, outSubdir);
    const outFileName = `${sanitize(targetCode, 16)}_${sanitize(targetTitle || targetType, 24)}_${Date.now()}${outExt}`;
    const absOutPath = path.join(outDir, outFileName);
    const relOutUrl = `/projects/${encodeURIComponent(folderName)}/${outSubdir}/${encodeURIComponent(outFileName)}`;

    const resolvedRefs = references.map((ref, i) => {
      const absPath = resolveLocalAssetPath(ref.url || '');
      return {
        index: i + 1,
        role: ref.type || '参考',
        label: ref.label || `图${i + 1}`,
        relUrl: ref.url || '',
        absPath,
        exists: Boolean(absPath && fs.existsSync(absPath)),
      };
    });

    const task = {
      taskId: `task_${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
      status: 'pending',
      projectId,
      projectName,
      projectDir,
      projectsJsonPath: PROJECTS_FILE,
      targetType,
      targetId,
      targetCode,
      targetTitle,
      aspectRatio,
      duration,
      outputDir: outDir,
      suggestedOutputFile: absOutPath,
      suggestedRelUrl: relOutUrl,
      referenceFiles: resolvedRefs,
      prompt,
    };

    fs.writeFileSync(TASK_FILE, JSON.stringify(task, null, 2), 'utf-8');
    const shortCommand = `请按 SKILL.md 执行云电脑中 ${TASK_FILE} 的生成任务（${targetCode} ${targetTitle}，类型：${targetType}），参考其中的 referenceFiles 本地路径调用 Muse 生成后，将文件保存到 suggestedOutputFile 并同步更新 projects.json。`;
    return sendJson(res, 200, { ok: true, task, taskFile: TASK_FILE, shortCommand });
  }

  if (pathname === '/api/muse/task' && req.method === 'GET') {
    const task = readJsonFile(TASK_FILE, null);
    if (!task) return sendJson(res, 200, { ok: true, task: null });
    const exists = Boolean(task.suggestedOutputFile && fs.existsSync(task.suggestedOutputFile));
    return sendJson(res, 200, { ok: true, task, outputExists: exists });
  }

  // Cloud FFmpeg One-Click MP4 Render
  if (pathname === '/api/render-mp4' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
    const proj = body.project;
    if (!proj?.name) return sendJson(res, 400, { ok: false, error: 'Missing project' });
    if (!hasBinary('ffmpeg', ['-version'])) {
      return sendJson(res, 400, { ok: false, error: '当前环境未安装 ffmpeg（在 Muse 云电脑中通常已内置，若在本地 Windows 可导出 .ps1 脚本后安装 ffmpeg 合成）。' });
    }
    const { folderName, projectDir } = scaffoldProjectDir(proj.name);
    const exportDir = path.join(projectDir, '07_Export');

    const videoPaths = [];
    for (const s of proj.shots || []) {
      const ver = s.videoVersions?.[s.activeVideoVer >= 0 ? s.activeVideoVer : (s.videoVersions?.length || 0) - 1];
      const abs = resolveLocalAssetPath(ver?.url || '');
      if (abs && fs.existsSync(abs)) videoPaths.push(abs);
    }
    if (!videoPaths.length) {
      return sendJson(res, 400, { ok: false, error: '当前项目还没有可用的分镜视频文件（请先上传或由 Muse 生成至少 1 个分镜视频）。' });
    }

    const listFile = path.join(exportDir, 'concat_list.txt');
    fs.writeFileSync(listFile, videoPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'), 'utf-8');

    const outName = `${sanitize(proj.name, 36)}_成片_${Date.now()}.mp4`;
    const outPath = path.join(exportDir, outName);
    const bgmAbs = resolveLocalAssetPath(proj.audio?.bgmUrl || '');

    try {
      const args = ['-y', '-f', 'concat', '-safe', '0', '-i', listFile];
      if (bgmAbs && fs.existsSync(bgmAbs)) {
        args.push('-stream_loop', '-1', '-i', bgmAbs, '-map', '0:v:0', '-map', '1:a:0', '-shortest');
      }
      args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', outPath);
      execFileSync('ffmpeg', args, { timeout: 180000, stdio: 'pipe' });
      const stat = fs.statSync(outPath);
      const urlOut = `/projects/${encodeURIComponent(folderName)}/07_Export/${encodeURIComponent(outName)}`;
      return sendJson(res, 200, {
        ok: true,
        filename: outName,
        size: stat.size,
        clipCount: videoPaths.length,
        url: urlOut,
        downloadUrl: `${urlOut}?download=1`,
      });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: `FFmpeg 合成失败：${err.stderr?.toString?.().slice(-300) || err.message}` });
    }
  }

  if (pathname === '/api/subtitle/save' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
    const { projectName = 'MuseProject', filename = 'subtitles.srt', content = '' } = body;
    const { folderName, projectDir } = scaffoldProjectDir(projectName);
    const dir = path.join(projectDir, '06_Subtitles');
    const safeFn = makeUniqueFilename(dir, filename.endsWith('.srt') ? filename : `${filename}.srt`);
    fs.writeFileSync(path.join(dir, safeFn), content, 'utf-8');
    const u = `/projects/${encodeURIComponent(folderName)}/06_Subtitles/${encodeURIComponent(safeFn)}`;
    return sendJson(res, 200, { ok: true, filename: safeFn, dir, url: u, downloadUrl: `${u}?download=1` });
  }

  // Raw binary streaming upload (supports large local videos/images/audio!)
  if (pathname === '/api/upload-raw' && req.method === 'POST') {
    const filename = url.searchParams.get('filename') || 'media.bin';
    const projectName = url.searchParams.get('projectName') || '';
    const category = url.searchParams.get('category') || '';
    const prefix = url.searchParams.get('prefix') || '';

    let targetDir = UPLOADS_DIR;
    let urlPrefix = '/uploads/';

    if (projectName && CATEGORY_TO_SUBDIR[category]) {
      const { folderName, projectDir } = scaffoldProjectDir(projectName);
      const subRel = CATEGORY_TO_SUBDIR[category];
      targetDir = path.join(projectDir, subRel);
      urlPrefix = `/projects/${encodeURIComponent(folderName)}/${subRel}/`;
    }

    const storedName = makeUniqueFilename(targetDir, filename, prefix);
    const fullPath = path.join(targetDir, storedName);

    await new Promise((resolve, reject) => {
      const ws = fs.createWriteStream(fullPath);
      req.pipe(ws);
      ws.on('finish', resolve);
      ws.on('error', reject);
      req.on('error', reject);
    });

    const stat = fs.statSync(fullPath);
    const fileUrl = `${urlPrefix}${encodeURIComponent(storedName)}`;
    return sendJson(res, 200, {
      ok: true,
      url: fileUrl,
      downloadUrl: `${fileUrl}?download=1`,
      filename: storedName,
      size: stat.size,
      dir: targetDir,
      path: fullPath,
    });
  }

  if (pathname === '/api/upload' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req, 200 * 1024 * 1024)).toString('utf-8') || '{}');
    const { filename = 'asset.bin', dataUrl = '', projectName = '', category = '', prefix = '' } = body;
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
    if (!match) return sendJson(res, 400, { error: 'Invalid dataUrl' });
    const buffer = Buffer.from(match[2], 'base64');

    let targetDir = UPLOADS_DIR;
    let urlPrefix = '/uploads/';
    if (projectName && CATEGORY_TO_SUBDIR[category]) {
      const { folderName, projectDir } = scaffoldProjectDir(projectName);
      const subRel = CATEGORY_TO_SUBDIR[category];
      targetDir = path.join(projectDir, subRel);
      urlPrefix = `/projects/${encodeURIComponent(folderName)}/${subRel}/`;
    }

    const storedName = makeUniqueFilename(targetDir, filename, prefix);
    const fullPath = path.join(targetDir, storedName);
    fs.writeFileSync(fullPath, buffer);
    const fileUrl = `${urlPrefix}${encodeURIComponent(storedName)}`;
    return sendJson(res, 200, {
      ok: true,
      url: fileUrl,
      downloadUrl: `${fileUrl}?download=1`,
      filename: storedName,
      mime: match[1],
      size: buffer.length,
      dir: targetDir,
      path: fullPath,
    });
  }

  if (pathname === '/api/bundle' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req, 50 * 1024 * 1024)).toString('utf-8') || '{}');
    const { projectName = 'MuseProject', shotCode = 'S01', shotTitle = '', prompt = '', images = [], openFolder = false } = body;
    const { projectDir } = scaffoldProjectDir(projectName);
    const bundleDir = path.join(projectDir, '07_Export', `${sanitize(shotCode, 16)}_投喂包`);
    fs.rmSync(bundleDir, { recursive: true, force: true });
    fs.mkdirSync(bundleDir, { recursive: true });

    const savedFiles = [];
    const mappingLines = [];
    const skipped = [];

    for (let i = 0; i < images.length; i++) {
      const item = images[i];
      const idx = i + 1;
      const pref = `${String(idx).padStart(2, '0')}_图${idx}_${sanitize(item.type || '参考', 12)}_${sanitize(item.label || `素材${idx}`, 28)}`;
      const imgUrl = String(item.url || '').trim();
      if (!imgUrl) {
        skipped.push(`图${idx}（${item.label || ''}）：暂无图片`);
        mappingLines.push(`图${idx} = ${item.type || '参考'}：${item.label || ''}（⚠ 尚未上传）`);
        continue;
      }
      try {
        let writtenName = '';
        if (imgUrl.startsWith('/uploads/') || imgUrl.startsWith('/projects/')) {
          const src = resolveLocalAssetPath(imgUrl);
          if (!src || !fs.existsSync(src)) throw new Error('文件不存在');
          writtenName = `${pref}${path.extname(src) || '.png'}`;
          fs.copyFileSync(src, path.join(bundleDir, writtenName));
        } else if (/^https?:\/\//i.test(imgUrl)) {
          const resp = await fetch(imgUrl);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const ct = resp.headers.get('content-type') || '';
          writtenName = `${pref}${ct.includes('jpeg') ? '.jpg' : ct.includes('webp') ? '.webp' : '.png'}`;
          fs.writeFileSync(path.join(bundleDir, writtenName), Buffer.from(await resp.arrayBuffer()));
        } else {
          throw new Error('未知图片格式');
        }
        savedFiles.push(writtenName);
        mappingLines.push(`图${idx} = ${item.type || '参考'}：${item.label || ''}（文件：${writtenName}）`);
      } catch (err) {
        skipped.push(`图${idx}（${item.label || ''}）：${err.message}`);
        mappingLines.push(`图${idx} = ${item.type || '参考'}：${item.label || ''}（⚠ ${err.message}）`);
      }
    }

    const alignedPrompt = [`【${shotCode}${shotTitle ? ` · ${shotTitle}` : ''} · 参考图编号对应关系】`, mappingLines.length ? mappingLines.join('\n') : '（纯文生）', '', prompt].join('\n');
    fs.writeFileSync(path.join(bundleDir, '00_提示词.txt'), alignedPrompt, 'utf-8');
    if (openFolder) openInExplorerIfWindows(bundleDir);
    return sendJson(res, 200, { ok: true, dir: bundleDir, files: savedFiles, skipped, alignedPrompt });
  }

  if (pathname === '/api/generate' && req.method === 'POST') {
    const reqBody = JSON.parse((await readBody(req)).toString('utf-8') || '{}');
    const cfg = readJsonFile(CONFIG_FILE, {});
    const { kind, prompt, aspectRatio = '16:9', duration = '5s', references = [] } = reqBody;
    if (!cfg.baseUrl || cfg.mode !== 'muse2api') {
      return sendJson(res, 200, { ok: true, mode: cfg.mode || 'cloud_agent', message: '当前为云电脑任务单 / 手工桥接模式。' });
    }
    const base = cfg.baseUrl.replace(/\/+$/, '');
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers['Authorization'] = `Bearer ${cfg.apiKey}`;
    try {
      const endpoint = kind === 'image' ? '/images/generations' : '/videos/generations';
      const payload = kind === 'image'
        ? { model: cfg.imageModel || 'muse-image-2', prompt, size: aspectRatio === '9:16' ? '720x1280' : '1280x720', n: 1 }
        : { model: cfg.videoModel || 'muse-video-2', prompt, aspect_ratio: aspectRatio, duration: parseInt(duration, 10) || 5, references };
      const upstream = await fetch(`${base}${endpoint}`, { method: 'POST', headers, body: JSON.stringify(payload) });
      const json = await upstream.json();
      if (!upstream.ok) return sendJson(res, upstream.status, { ok: false, error: json.error?.message || JSON.stringify(json) });
      const item = json.data?.[0] || json;
      return sendJson(res, 200, { ok: true, mode: 'muse2api', mediaUrl: item.url || item.video_url || (item.b64_json ? `data:image/png;base64,${item.b64_json}` : '') });
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: `无法连接接口 (${base})：${err.message}` });
    }
  }

  return sendJson(res, 404, { error: 'Not Found' });
}

function serveStatic(req, res, filePath, forceDownload = false) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const total = stat.size;
    const range = req.headers.range;
    const extraHeaders = {};
    if (forceDownload) {
      extraHeaders['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(filePath))}`;
    }

    if (range && !forceDownload && (mime.startsWith('video/') || mime.startsWith('audio/'))) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      if (m) {
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
        if (start >= 0 && start <= end && end < total) {
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Content-Type': mime,
          });
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }
      }
    }

    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': total, 'Accept-Ranges': 'bytes', ...extraHeaders });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Filename',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const forceDownload = url.searchParams.get('download') === '1';

  if (url.pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, url);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }
  if (url.pathname.startsWith('/uploads/')) {
    const safeRel = decodeURIComponent(url.pathname.slice('/uploads/'.length));
    const full = path.resolve(UPLOADS_DIR, safeRel);
    if (!isPathInside(UPLOADS_DIR, full)) return sendJson(res, 403, { error: 'Forbidden' });
    return serveStatic(req, res, full, forceDownload);
  }
  if (url.pathname.startsWith('/projects/')) {
    const safeRel = decodeURIComponent(url.pathname.slice('/projects/'.length));
    const full = path.resolve(PROJECTS_ROOT, safeRel);
    if (!isPathInside(PROJECTS_ROOT, full)) return sendJson(res, 403, { error: 'Forbidden' });
    return serveStatic(req, res, full, forceDownload);
  }
  let relPath = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  const full = path.resolve(PUBLIC_DIR, relPath);
  if (!isPathInside(PUBLIC_DIR, full)) return sendJson(res, 403, { error: 'Forbidden' });
  serveStatic(req, res, full, false);
});

server.listen(PORT, HOST, () => {
  console.log(`\n  ✦ Muse Studio Cloud v3.1 已启动`);
  console.log(`  ➜ 监听地址: http://${HOST}:${PORT}`);
  console.log(`  ➜ 本地预览: http://127.0.0.1:${PORT}`);
  console.log(`  ➜ 工程目录: ${PROJECTS_ROOT}\n`);
});
