import { MUSE_SKILLS, buildDefault15ShotProject, createEmptyShot } from './data/skills.js';

const NARRATIVE_OPTIONS = ['开篇', '铺垫', '发展', '推进', '高潮', '高潮转折', '转折/对话', '升华', '结尾', '尾声'];
const DURATION_OPTIONS = ['3s', '4s', '5s', '6s', '7s', '8s', '10s', '12s', '15s', '20s', '30s'];
const STATUS_OPTIONS = ['待出图', '待出视频', '已生成', '需修改', '已定稿'];

const MODULE_META = {
  character: { label: '角色', short: 'C', category: 'assets', accept: 'image/*', anchorKey: 'characters', prefix: 'C' },
  scene: { label: '场景', short: 'SC', category: 'assets', accept: 'image/*', anchorKey: 'scenes', prefix: 'SC' },
  prop: { label: '道具', short: 'P', category: 'assets', accept: 'image/*', anchorKey: 'props', prefix: 'P' },
  vo: { label: '对白', short: 'VO', category: 'vo', accept: 'audio/*', anchorKey: 'vos', prefix: 'VO' },
  bgm: { label: 'BGM', short: 'BM', category: 'bgm', accept: 'audio/*', anchorKey: 'bgms', prefix: 'BGM' },
  subtitle: { label: '字幕', short: 'SB', category: 'subtitles', accept: '.srt,.vtt,.txt', anchorKey: 'subtitles', prefix: 'SUB' },
  fx: { label: '效果', short: 'FX', category: 'assets', accept: 'image/*,video/*', anchorKey: 'fxs', prefix: 'FX' },
};

const ASSET_SPEC_TIP = {
  character: '标准四视图（正面头胸特写 1/3 + 正/侧/背全身 2/3，纯白背景无道具）',
  scene: '2×2 全景四宫格（正中/左前45°/右前45°/反向全景，空场景无人物）',
  prop: '2×3 标准六视图（前/后/左/右/俯/仰，纯白影棚背景正交投影）',
  vo: '真人原声/对白音频（MP3/WAV/M4A，自动归档至 05_Audio/VO）',
  bgm: '背景音乐音频（MP3/WAV/M4A，自动归档至 05_Audio/BGM）',
  subtitle: '字幕文本或 SRT 文件（连线到分镜后自动填入该分镜字幕）',
  fx: '转场/特效/动效参考说明或素材（如水墨转场、慢动作、粒子光效）',
};

const state = {
  projects: [],
  activeProjectId: null,
  activeView: 'canvas',
  sidebarOpen: true,
  config: { mode: 'cloud_agent', baseUrl: 'http://127.0.0.1:8000/v1', apiKey: '', imageModel: 'muse-image-2', videoModel: 'muse-video-2', textModel: 'muse-chat' },
  pan: { x: 100, y: 18 },
  zoom: 0.68,
  skillFilter: '全部',
  skillSearch: '',
  selectedNodeKey: null, // 'shot:<id>' | 'asset:<id>'
  selectedEdge: null,    // { shotId, key, assetId }
  activeWire: null,      // { mode: 'click'|'drag', assetId, x1, y1, tempEnd }
  detailShotId: null,
  detailModuleId: null,
  parsedBackfill: null,
  previewIdx: 0,
  previewPlaying: false,
  previewTimer: null,
  undoStack: [],
  redoStack: [],
};

let saveTimer = null;
let panDragCtx = null;

const $ = (s) => document.querySelector(s);
const uid = (p = 'id') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');

const activeProject = () => state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
const getAsset = (id) => activeProject()?.assets.find((a) => a.id === id);

function ensureProjectShape(proj) {
  if (!proj) return proj;
  if (!proj.bible) proj.bible = { storyText: '', genre: '', visualStyle: '', colorTone: '', povRule: '', aspectRatio: '16:9', globalNegative: '', staticBasePrompt: '', dynamicBasePrompt: '' };
  if (!Array.isArray(proj.assets)) proj.assets = [];
  if (!Array.isArray(proj.shots)) proj.shots = [];
  if (!proj.audio) proj.audio = { bgmUrl: '', bgmName: '', globalVoUrl: '', globalVoName: '', srtName: '' };
  for (const a of proj.assets) {
    if (!Array.isArray(a.versions)) a.versions = [];
    if (typeof a.activeVersion !== 'number') a.activeVersion = a.versions.length ? a.versions.length - 1 : -1;
    if (!a.canvasPos) a.canvasPos = { x: 400, y: 80 };
  }
  for (const s of proj.shots) ensureShotShape(s);
  return proj;
}

function ensureShotShape(s) {
  if (!s.anchors) s.anchors = {};
  ['characters', 'scenes', 'props', 'vos', 'bgms', 'subtitles', 'fxs'].forEach((k) => {
    if (!Array.isArray(s.anchors[k])) s.anchors[k] = [];
  });
  if (typeof s.anchors.firstFrameUrl !== 'string') s.anchors.firstFrameUrl = '';
  if (!Array.isArray(s.imageVersions)) s.imageVersions = [];
  if (!Array.isArray(s.videoVersions)) s.videoVersions = [];
  if (typeof s.activeImageVer !== 'number') s.activeImageVer = s.imageVersions.length ? s.imageVersions.length - 1 : -1;
  if (typeof s.activeVideoVer !== 'number') s.activeVideoVer = s.videoVersions.length ? s.videoVersions.length - 1 : -1;
  if (!s.canvasPos) s.canvasPos = { x: 760, y: 80 };
  if (typeof s.subtitleText !== 'string') s.subtitleText = '';
  if (typeof s.endFrameUrl !== 'string') s.endFrameUrl = '';
  if (typeof s.voUrl !== 'string') s.voUrl = '';
  if (typeof s.voName !== 'string') s.voName = '';
  if (typeof s.bgmUrl !== 'string') s.bgmUrl = '';
  if (typeof s.bgmName !== 'string') s.bgmName = '';
  return s;
}

function getAssetMedia(a) {
  if (!a?.versions?.length) return '';
  const i = a.activeVersion >= 0 && a.activeVersion < a.versions.length ? a.activeVersion : a.versions.length - 1;
  return a.versions[i]?.url || '';
}
function getShotImage(s) {
  if (s.anchors?.firstFrameUrl) return s.anchors.firstFrameUrl;
  if (!s.imageVersions?.length) return '';
  const i = s.activeImageVer >= 0 && s.activeImageVer < s.imageVersions.length ? s.activeImageVer : s.imageVersions.length - 1;
  return s.imageVersions[i]?.url || '';
}
function getShotVideo(s) {
  if (!s.videoVersions?.length) return '';
  const i = s.activeVideoVer >= 0 && s.activeVideoVer < s.videoVersions.length ? s.activeVideoVer : s.videoVersions.length - 1;
  return s.videoVersions[i]?.url || '';
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2800);
}

function pushUndo() {
  const p = activeProject();
  if (!p) return;
  const snap = JSON.stringify(p);
  if (state.undoStack[state.undoStack.length - 1] === snap) return;
  state.undoStack.push(snap);
  if (state.undoStack.length > 40) state.undoStack.shift();
  state.redoStack = [];
  updateUndoBtns();
}
function updateUndoBtns() {
  $('#undoBtn').disabled = state.undoStack.length === 0;
  $('#redoBtn').disabled = state.redoStack.length === 0;
}
function undo() {
  if (!state.undoStack.length) return toast('没有可撤销的操作');
  state.redoStack.push(JSON.stringify(activeProject()));
  const idx = state.projects.findIndex((p) => p.id === state.activeProjectId);
  state.projects[idx] = ensureProjectShape(JSON.parse(state.undoStack.pop()));
  state.selectedEdge = null;
  scheduleSave(); renderAll(); updateUndoBtns(); toast('↶ 已撤销上一步');
}
function redo() {
  if (!state.redoStack.length) return toast('没有可重做的操作');
  state.undoStack.push(JSON.stringify(activeProject()));
  const idx = state.projects.findIndex((p) => p.id === state.activeProjectId);
  state.projects[idx] = ensureProjectShape(JSON.parse(state.redoStack.pop()));
  state.selectedEdge = null;
  scheduleSave(); renderAll(); updateUndoBtns(); toast('↷ 已重做操作');
}

function scheduleSave() {
  $('#saveStatus').textContent = '保存中...';
  $('#saveStatus').style.color = '#fbbf24';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projects: state.projects, activeProjectId: state.activeProjectId }),
      });
      $('#saveStatus').textContent = '已保存';
      $('#saveStatus').style.color = '#34d399';
    } catch {
      $('#saveStatus').textContent = '仅内存';
      $('#saveStatus').style.color = '#f87171';
    }
  }, 320);
}

/* ===== 提示词组装 ===== */
function composeAssetPrompt(a) {
  const b = activeProject().bible;
  const label = MODULE_META[a.type]?.label || a.type;
  return `【${label}模块 · ${a.code} ${a.name}】\n视觉风格：${b.visualStyle}\n色调：${b.colorTone}\n规格建议：${ASSET_SPEC_TIP[a.type] || ''}\n详细描述：${a.description}\n一致性规则：${a.refRule || ''}`;
}

function composeShotStaticPrompt(s) {
  const b = activeProject().bible;
  const names = (k) => (s.anchors?.[k] || []).map((id) => getAsset(id)?.name).filter(Boolean).join('、');
  return [
    `【${s.code} 精准第一提示词（静态首帧）】`,
    `题材风格：${b.genre} | ${b.visualStyle}`,
    `叙事位置：${s.narrativePos} | 出场：${s.entranceOrder || '默认'}`,
    `资产锚定：角色[${names('characters') || '无'}]；场景[${names('scenes') || '无'}]；道具[${names('props') || '无'}]`,
    s.staticPrompt,
    `站位朝向：${s.blocking || ''}`,
    `输出约束：${b.povRule}；${s.constraints || ''}`,
    `禁止项：${s.negative || ''}；${b.globalNegative || ''}`,
  ].filter(Boolean).join('\n');
}

function composeShotDynamicPrompt(s) {
  const b = activeProject().bible;
  const names = (k) => (s.anchors?.[k] || []).map((id) => getAsset(id)?.name).filter(Boolean).join('、');
  const fxDesc = (s.anchors?.fxs || []).map((id) => { const a = getAsset(id); return a ? `${a.name}(${a.description})` : ''; }).filter(Boolean).join('；');
  return [
    `【${s.code} 最终动态提示词】`,
    `题材风格：${b.genre} | ${b.visualStyle}`,
    `叙事：${s.narrativePos} | 时长：${s.duration} | 画幅：${b.aspectRatio}`,
    `资产锚定：角色[${names('characters') || '无'}]；场景[${names('scenes') || '无'}]；道具[${names('props') || '无'}]；首帧[${getShotImage(s) ? '已绑定' : '待传'}]`,
    fxDesc ? `特效/动效要求：${fxDesc}` : '',
    s.refRule ? `参考图规则：${s.refRule}` : '',
    `分秒节拍：\n${s.timeBeats || ''}`,
    `动态描述：${s.dynamicPrompt || ''}`,
    `站位朝向：${s.blocking || ''}`,
    `运镜控制：${s.camera || ''}`,
    `音效节奏：${s.soundPace || ''}`,
    s.subtitleText ? `台词字幕：${s.subtitleText}` : '',
    `输出约束：${b.povRule}；${s.constraints || ''}`,
    `禁止项：${s.negative || ''}；${b.globalNegative || ''}`,
  ].filter(Boolean).join('\n');
}

/* ===== 健壮的 JSON 提取与解析器（保护中文引号 “之”，先原样解析） ===== */
function parseJsonFromAiText(raw) {
  if (!raw || !raw.trim()) throw new Error('请先粘贴 AI 生成的内容');
  let text = raw.trim().replace(/^\uFEFF/, '');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('未在粘贴内容中找到有效的 JSON 对象（请确保包含 { ... }）');
  }
  const sliced = text.slice(start, end + 1);

  // 1) 优先直接解析（保留字符串内部合法的中文弯引号 “之” 等）
  try { return JSON.parse(sliced); } catch {}

  // 2) 清理尾随逗号后重试
  const noTrailing = sliced.replace(/,\s*([}\]])/g, '$1');
  try { return JSON.parse(noTrailing); } catch {}

  // 3) 仅当确实是弯引号充当 JSON 结构分隔符时才替换（最后兜底）
  const fixedQuotes = noTrailing
    .replace(/([{,\s])[\u201C\u201D]([^"\u201C\u201D]+)[\u201C\u201D]\s*:/g, '$1"$2":')
    .replace(/:\s*[\u201C\u201D]([^\n]*)[\u201C\u201D](?=\s*[,}\]])/g, ':"$1"');
  return JSON.parse(fixedQuotes);
}

/* ===== 上传（流式直传 D 盘对应子文件夹 + 自动加分镜前缀） ===== */
function uploadMedia(onDone, accept = '*/*', category = '', prefix = '') {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = accept;
  inp.onchange = async () => {
    const f = inp.files?.[0];
    if (!f) return;
    const proj = activeProject();
    toast(`正在拷贝归档「${f.name}」到 D 盘...`);
    try {
      const qs = new URLSearchParams({
        filename: f.name,
        projectName: proj?.name || '',
        category: category || '',
        prefix: prefix || '',
      });
      const resp = await fetch(`/api/upload-raw?${qs.toString()}`, {
        method: 'POST',
        body: f,
      });
      const json = await resp.json();
      if (!json.ok || !json.url) return toast(`归档失败：${json.error || '未知错误'}`);
      onDone(json.url, json.filename || f.name, json.dir || '');
      toast(`✅ 已归档到 D 盘：${json.filename}`);
    } catch (err) {
      toast(`上传失败：${err.message}`);
    }
  };
  inp.click();
}

/* ===== 初始化 ===== */
async function init() {
  try {
    const [cfg, pr] = await Promise.all([
      fetch('/api/config').then((r) => r.json()),
      fetch('/api/projects').then((r) => r.json()),
    ]);
    state.config = { ...state.config, ...cfg };
    if (Array.isArray(pr.projects) && pr.projects.length > 0 && pr.projects[0]?.shots) {
      state.projects = pr.projects.map(ensureProjectShape);
      state.activeProjectId = pr.activeProjectId || state.projects[0].id;
    } else {
      const p = ensureProjectShape(buildDefault15ShotProject());
      state.projects = [p];
      state.activeProjectId = p.id;
      scheduleSave();
    }
  } catch {
    const p = ensureProjectShape(buildDefault15ShotProject());
    state.projects = [p];
    state.activeProjectId = p.id;
  }
  bindEvents();
  updateModeDot();
  renderAll();
}

function updateModeDot() { $('#modeDot').classList.toggle('online', state.config.mode === 'cloud_agent' || state.config.mode === 'muse2api'); }

function renderAll() {
  const proj = activeProject();
  if (!proj) return;
  ensureProjectShape(proj);
  $('#assetCountBadge').textContent = proj.assets.length;
  $('#shotCountBadge').textContent = proj.shots.length;
  renderSidebar();
  renderSopView();
  renderCanvas();
  renderAssetsView();
  renderBible();
  renderStoryboardView();
  renderPreviewView();
  renderSkillFilters();
  renderSkills();
  if (state.detailShotId && !$('#shotDetailModal').classList.contains('hidden')) renderShotDetail(state.detailShotId);
  if (state.detailModuleId && !$('#moduleDetailModal').classList.contains('hidden')) renderModuleDetail(state.detailModuleId);
}

function switchView(v) {
  state.activeView = v;
  document.querySelectorAll('.view-tab').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  document.querySelectorAll('.workspace-view').forEach((s) => s.classList.toggle('active', s.id === `view-${v}`));
  if (v === 'canvas') requestAnimationFrame(renderEdges);
  if (v === 'preview') renderPreviewView(); else stopPreview();
}

function toggleSidebar(forceOpen) {
  state.sidebarOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.sidebarOpen;
  $('#projectSidebar').classList.toggle('collapsed', !state.sidebarOpen);
  $('#mainShell').classList.toggle('expanded', !state.sidebarOpen);
  setTimeout(() => { if (state.activeView === 'canvas') renderEdges(); }, 220);
}

/* ===== 左侧可折叠项目侧边栏 ===== */
function renderSidebar() {
  const list = $('#sidebarProjectList');
  list.innerHTML = '';
  for (const p of state.projects) {
    const el = document.createElement('div');
    el.className = `sidebar-proj ${p.id === state.activeProjectId ? 'active' : ''}`;
    el.innerHTML = `<div class="sidebar-proj-name">${esc(p.name)}</div><div class="sidebar-proj-meta"><span>${p.assets.length} 模块</span><span>${p.shots.length} 镜</span></div>`;
    el.addEventListener('click', () => {
      state.activeProjectId = p.id;
      state.selectedNodeKey = null;
      state.selectedEdge = null;
      state.undoStack = [];
      state.redoStack = [];
      updateUndoBtns();
      scheduleSave();
      renderAll();
    });
    list.appendChild(el);
  }
}

/* ===== SOP 工作流（想法 → AI生成 → JSON一键回填 → 生图准备窗口） ===== */
function buildAiFrameworkPrompt() {
  const idea = $('#ideaText').value.trim() || '我在现代书房滴下一滴墨，穿越到古代遇见文豪苏轼，共论书法后回归现代。';
  const count = Number($('#ideaShotCount').value) || 15;
  return `你是一名顶级 AI 电影导演与分镜策划师。请根据我下面这几句初步想法，帮我设计一份完整的短视频项目框架，并**严格只输出一个 \`\`\`json 代码块**（不要有多余解释文字），方便我直接导入本地画布工具：

【我的初步想法】
${idea}

【目标镜头数】${count} 镜

【必须严格遵守的 JSON 格式】
\`\`\`json
{
  "name": "简短有吸引力的项目名称",
  "genre": "题材类型",
  "visualStyle": "统一视觉风格描述",
  "colorTone": "主色调与光影基调",
  "povRule": "视角一致性规则（如：全程第一人称POV不露脸）",
  "aspectRatio": "16:9",
  "globalNegative": "全局禁止项",
  "storyText": "扩写后的完整故事梗概（100-200字）",
  "characters": [
    { "code": "C01", "name": "角色名", "description": "详细外貌/身高/服装/标志特征", "refRule": "锁定脸部与服装规则" }
  ],
  "scenes": [
    { "code": "SC01", "name": "场景名", "description": "空间大小/陈设/光影/氛围", "refRule": "锁定空间结构规则" }
  ],
  "props": [
    { "code": "P01", "name": "道具名", "description": "尺寸/材质/外形/细节", "refRule": "锁定道具外形规则" }
  ],
  "shots": [
    {
      "code": "S01",
      "title": "分镜标题",
      "narrativePos": "开篇",
      "duration": "10s",
      "entranceOrder": "出场角色",
      "bgContext": "背景场景交代",
      "characters": ["C01"],
      "scenes": ["SC01"],
      "props": ["P01"],
      "staticPrompt": "精准第一提示词（静态首帧图描述）",
      "dynamicPrompt": "最终动态提示词（视频运动描述）",
      "timeBeats": "0-3秒：...\\n3-6秒：...\\n6-10秒：...",
      "blocking": "站位与朝向",
      "camera": "景别与运镜",
      "soundPace": "音效与节奏",
      "subtitleText": "本镜台词或画外音字幕",
      "negative": "本镜禁止项",
      "constraints": "本镜输出约束"
    }
  ]
}
\`\`\``;
}

function handleBackfillParse() {
  try {
    const parsed = parseJsonFromAiText($('#aiReplyPaste').value);
    state.parsedBackfill = parsed;
    if (parsed.name) $('#ideaName').value = parsed.name;
    if (parsed.genre || parsed.visualStyle) $('#ideaGenre').value = [parsed.genre, parsed.visualStyle].filter(Boolean).join(' · ').slice(0, 60);
    if (parsed.storyText) $('#ideaText').value = parsed.storyText;
    if (Array.isArray(parsed.shots) && [8, 12, 15, 20].includes(parsed.shots.length)) {
      $('#ideaShotCount').value = String(parsed.shots.length);
    }
    if (Array.isArray(parsed.characters)) $('#ideaChars').value = parsed.characters.map((c) => typeof c === 'string' ? c : c.name).filter(Boolean).join(', ');
    if (Array.isArray(parsed.scenes)) $('#ideaScenes').value = parsed.scenes.map((s) => typeof s === 'string' ? s : s.name).filter(Boolean).join(', ');
    if (Array.isArray(parsed.props)) $('#ideaProps').value = parsed.props.map((p) => typeof p === 'string' ? p : p.name).filter(Boolean).join(', ');

    const sum = $('#backfillSummary');
    sum.textContent = [
      `✅ 解析成功！已一键回填下方表单：`,
      `• 项目名：${parsed.name || '未命名'}`,
      `• 角色：${(parsed.characters || []).length} 个 | 场景：${(parsed.scenes || []).length} 个 | 道具：${(parsed.props || []).length} 个`,
      `• 完整分镜：${(parsed.shots || []).length} 镜（含静态词、动态词、节拍、站位、运镜、音效、字幕与约束）`,
      `→ 现在可以直接点「🚀 用回填结果直接创建新项目」，会自动在 D 盘建立全套归档文件夹！`,
    ].join('\n');
    sum.classList.remove('hidden');
    $('#backfillCreateProjBtn').disabled = false;
    toast('✅ AI 回复解析成功，已一键回填！');
  } catch (err) {
    toast(`解析失败：${err.message}`);
  }
}

async function createProjectFromBackfill() {
  const data = state.parsedBackfill;
  if (!data) return toast('请先点击「一键回填到表单并预览」');

  const assets = [];
  const codeToId = new Map();
  let y = 60;
  const pushGroup = (list, type, prefix) => {
    (list || []).forEach((raw, i) => {
      const obj = typeof raw === 'string' ? { code: `${prefix}${String(i + 1).padStart(2, '0')}`, name: raw, description: '', refRule: '' } : raw;
      const id = uid(prefix.toLowerCase());
      const code = obj.code || `${prefix}${String(i + 1).padStart(2, '0')}`;
      codeToId.set(code, id);
      codeToId.set(obj.name, id);
      assets.push({
        id, code, type, name: obj.name || code,
        description: obj.description || '', entranceOrder: '',
        refRule: obj.refRule || `锁定此${MODULE_META[type].label}特征，跨镜头保持一致。`,
        locked: false, versions: [], activeVersion: -1, canvasPos: { x: 400, y },
      });
      y += 210;
    });
  };
  pushGroup(data.characters, 'character', 'C');
  pushGroup(data.scenes, 'scene', 'SC');
  pushGroup(data.props, 'prop', 'P');

  const mapCodes = (arr) => (arr || []).map((c) => codeToId.get(c)).filter(Boolean);
  const rawShots = Array.isArray(data.shots) && data.shots.length ? data.shots : [];
  const shots = rawShots.length
    ? rawShots.map((rs, i) => {
        const s = ensureShotShape(createEmptyShot(i + 1));
        s.code = rs.code || `S${String(i + 1).padStart(2, '0')}`;
        s.title = rs.title || s.title;
        s.narrativePos = rs.narrativePos || s.narrativePos;
        s.duration = rs.duration || '10s';
        s.entranceOrder = rs.entranceOrder || '';
        s.bgContext = rs.bgContext || '';
        s.anchors.characters = mapCodes(rs.characters);
        s.anchors.scenes = mapCodes(rs.scenes);
        s.anchors.props = mapCodes(rs.props);
        s.staticPrompt = rs.staticPrompt || '';
        s.dynamicPrompt = rs.dynamicPrompt || '';
        s.timeBeats = rs.timeBeats || '';
        s.blocking = rs.blocking || '';
        s.camera = rs.camera || '';
        s.soundPace = rs.soundPace || '';
        s.subtitleText = rs.subtitleText || '';
        s.negative = rs.negative || s.negative;
        s.constraints = rs.constraints || s.constraints;
        return s;
      })
    : Array.from({ length: Number($('#ideaShotCount').value) || 15 }, (_, i) => ensureShotShape(createEmptyShot(i + 1)));

  const proj = ensureProjectShape({
    id: uid('proj'),
    name: data.name || $('#ideaName').value.trim() || 'AI新项目',
    bible: {
      storyText: data.storyText || $('#ideaText').value.trim(),
      genre: data.genre || $('#ideaGenre').value.trim(),
      visualStyle: data.visualStyle || data.genre || '',
      colorTone: data.colorTone || '',
      povRule: data.povRule || '全程视角一致',
      aspectRatio: data.aspectRatio || '16:9',
      globalNegative: data.globalNegative || '严禁脸部畸变、多指、字幕水印',
      staticBasePrompt: data.visualStyle || '',
      dynamicBasePrompt: '动作连贯自然，镜头平稳。',
    },
    assets,
    shots,
    createdAt: new Date().toISOString(),
  });

  state.projects.unshift(proj);
  state.activeProjectId = proj.id;
  scheduleSave();
  await fetch('/api/project/scaffold', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project: proj, openFolder: true }),
  }).catch(() => {});
  renderAll();
  switchView('canvas');
  toast(`🚀 已创建「${proj.name}」（${assets.length} 个资产，${shots.length} 个分镜）并打开 D 盘目录！`);
}

function buildIdeaPlanText() {
  const name = $('#ideaName').value.trim() || '未命名新项目';
  const count = Number($('#ideaShotCount').value) || 15;
  const chars = ($('#ideaChars').value || '主角').split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
  const scenes = ($('#ideaScenes').value || '主场景').split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
  const props = ($('#ideaProps').value || '核心道具').split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
  return [
    `【离线制作框架 · ${name}】（共 ${count} 镜）`,
    `• 角色 (${chars.length})：${chars.join(' / ')} → 标准四视图`,
    `• 场景 (${scenes.length})：${scenes.join(' / ')} → 2×2 全景四宫格`,
    `• 道具 (${props.length})：${props.join(' / ')} → 2×3 六视图`,
    `• D 盘自动归档：D:\\Muse Studio\\projects\\${name}\\`,
  ].join('\n');
}

async function createProjectFromManualIdea() {
  const name = $('#ideaName').value.trim();
  if (!name) return toast('请先填写「新项目名称」');
  const count = Number($('#ideaShotCount').value) || 15;
  const chars = ($('#ideaChars').value || '主角').split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
  const scenes = ($('#ideaScenes').value || '主场景').split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
  const props = ($('#ideaProps').value || '核心道具').split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
  const assets = [];
  let y = 60;
  chars.forEach((n, i) => { assets.push({ id: uid('c'), code: `C0${i + 1}`, type: 'character', name: n, description: '', entranceOrder: '', refRule: '', locked: false, versions: [], activeVersion: -1, canvasPos: { x: 400, y } }); y += 210; });
  scenes.forEach((n, i) => { assets.push({ id: uid('sc'), code: `SC0${i + 1}`, type: 'scene', name: n, description: '', entranceOrder: '', refRule: '', locked: false, versions: [], activeVersion: -1, canvasPos: { x: 400, y } }); y += 210; });
  props.forEach((n, i) => { assets.push({ id: uid('p'), code: `P0${i + 1}`, type: 'prop', name: n, description: '', entranceOrder: '', refRule: '', locked: false, versions: [], activeVersion: -1, canvasPos: { x: 400, y } }); y += 210; });
  const proj = ensureProjectShape({
    id: uid('proj'), name,
    bible: { storyText: $('#ideaText').value.trim(), genre: $('#ideaGenre').value.trim(), visualStyle: $('#ideaGenre').value.trim(), colorTone: '', povRule: '保持视角一致', aspectRatio: '16:9', globalNegative: '严禁畸变与水印', staticBasePrompt: '', dynamicBasePrompt: '' },
    assets,
    shots: Array.from({ length: count }, (_, i) => createEmptyShot(i + 1)),
    createdAt: new Date().toISOString(),
  });
  state.projects.unshift(proj);
  state.activeProjectId = proj.id;
  scheduleSave();
  await fetch('/api/project/scaffold', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: proj, openFolder: true }) }).catch(() => {});
  renderAll();
  toast(`已创建项目「${name}」并建立 D 盘子文件夹`);
}

function renderSopView() {
  const proj = activeProject();
  const wrap = $('#sopImageGenList');
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const a of proj.assets.filter((x) => ['character', 'scene', 'prop'].includes(x.type))) {
    const m = getAssetMedia(a);
    const meta = MODULE_META[a.type];
    const card = document.createElement('div');
    card.className = `asset-card ${a.locked ? 'locked' : ''}`;
    card.innerHTML = `
      <div class="asset-card-head">
        <span class="c-badge ${a.type}">${meta.short} ${esc(a.code)}</span>
        <strong style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(a.name)}</strong>
        <span class="c-badge ${a.locked ? 'lock' : 'warn'}">${a.locked ? '已锁' : '待出'}</span>
      </div>
      <div class="asset-preview" style="height:108px;">${m ? `<img src="${m}" alt="">` : '待生成/上传参考图'}</div>
      <div class="muted" style="font-size:11px;">${ASSET_SPEC_TIP[a.type]}</div>
      <div class="c-actions">
        <button class="node-btn accent" data-cp>📋 生图词</button>
        <button class="node-btn" data-up>↑ 上传图</button>
      </div>`;
    card.querySelector('[data-cp]').addEventListener('click', async () => { await navigator.clipboard.writeText(composeAssetPrompt(a)).catch(() => {}); toast('已复制标准生图提示词'); });
    card.querySelector('[data-up]').addEventListener('click', () => uploadMedia((url, fn) => {
      a.versions.push({ url, label: fn }); a.activeVersion = a.versions.length - 1; a.locked = true; scheduleSave(); renderAll();
    }, 'image/*', 'assets', a.code));
    wrap.appendChild(card);
  }
}

/* ===== 无限画布：全要素子模块 + 左右双 `＋` 号连线 + 动态光流 + 双击进全屏详情 ===== */
function applyCanvasTransform() {
  $('#canvasWorld').style.transform = `translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom})`;
  $('#zoomLabel').textContent = `${Math.round(state.zoom * 100)}%`;
}

function renderAnchorGrid(shot, wide = false) {
  const slots = [
    ['characters', '角色', 'character'],
    ['scenes', '场景', 'scene'],
    ['props', '道具', 'prop'],
    ['firstFrame', '首帧', 'frame'],
    ['video', '视频', 'video'],
    ['vos', '对白', 'vo'],
    ['bgms', 'BGM', 'bgm'],
    ['subtitles', '字幕', 'subtitle'],
    ['fxs', '效果', 'fx'],
  ];
  return `<div class="anchor-grid ${wide ? 'wide' : ''}">${slots.map(([k, label, cls]) => {
    let chips = '';
    if (k === 'firstFrame') {
      chips = getShotImage(shot) ? `<span class="anchor-chip frame">已传</span>` : `<span class="muted" style="font-size:8.5px">−</span>`;
    } else if (k === 'video') {
      chips = getShotVideo(shot) ? `<span class="anchor-chip video">已传</span>` : `<span class="muted" style="font-size:8.5px">−</span>`;
    } else if (k === 'subtitles') {
      const cnt = (shot.anchors.subtitles || []).length;
      chips = shot.subtitleText?.trim() ? `<span class="anchor-chip subtitle">${cnt ? `SB×${cnt}` : '有词'}</span>` : `<span class="muted" style="font-size:8.5px">−</span>`;
    } else if (k === 'vos') {
      const cnt = (shot.anchors.vos || []).length;
      chips = (cnt || shot.voUrl) ? `<span class="anchor-chip vo">${cnt ? `VO×${cnt}` : '已传'}</span>` : `<span class="muted" style="font-size:8.5px">−</span>`;
    } else if (k === 'bgms') {
      const cnt = (shot.anchors.bgms || []).length;
      chips = (cnt || shot.bgmUrl) ? `<span class="anchor-chip bgm">${cnt ? `BM×${cnt}` : '已传'}</span>` : `<span class="muted" style="font-size:8.5px">−</span>`;
    } else {
      const arr = shot.anchors?.[k] || [];
      chips = arr.length ? arr.map((id) => { const a = getAsset(id); return a ? `<span class="anchor-chip ${cls}">${esc(a.code)}</span>` : ''; }).join('') : `<span class="muted" style="font-size:8.5px">−</span>`;
    }
    return `<div class="anchor-slot"><div class="anchor-slot-head"><span>${label}</span><button class="anchor-plus" data-anchor-open="${shot.id}" data-anchor-kind="${k}" title="添加/绑定${label}">＋</button></div><div class="anchor-chips">${chips}</div></div>`;
  }).join('')}</div>`;
}

function startWireFromAsset(asset, outBtn, mode = 'click') {
  const wr = $('#canvasWorld').getBoundingClientRect();
  const r = outBtn.getBoundingClientRect();
  const x1 = (r.left + r.width / 2 - wr.left) / state.zoom;
  const y1 = (r.top + r.height / 2 - wr.top) / state.zoom;
  state.activeWire = { mode, assetId: asset.id, x1, y1, tempEnd: { x: x1, y: y1 } };
  $('#canvasViewport').classList.add('wiring');
  $('#wireBannerText').textContent = `正在连线【${asset.code} ${asset.name}】→ 请点击任意分镜左侧「＋」或分镜卡片完成接入`;
  $('#wireBanner').classList.remove('hidden');
  document.querySelectorAll('.port-in[data-shot-in]').forEach((p) => p.classList.add('pulsing'));
  document.querySelectorAll('.c-node.shot').forEach((c) => c.classList.add('wire-target'));
  renderEdges();
}

function cancelWire() {
  state.activeWire = null;
  $('#canvasViewport')?.classList.remove('wiring');
  $('#wireBanner')?.classList.add('hidden');
  document.querySelectorAll('.port-in.pulsing').forEach((p) => p.classList.remove('pulsing'));
  document.querySelectorAll('.c-node.wire-target').forEach((c) => c.classList.remove('wire-target'));
  renderEdges();
}

function renderCanvas() {
  applyCanvasTransform();
  const proj = activeProject();
  const layer = $('#nodesLayer');
  layer.innerHTML = '';

  // 全局地基节点
  const bibleEl = document.createElement('div');
  bibleEl.className = 'c-node bible';
  bibleEl.style.left = '40px'; bibleEl.style.top = '80px';
  bibleEl.innerHTML = `<div class="c-node-head"><span class="c-badge bible">全局地基</span><span class="c-node-title">${esc(proj.bible.genre)}</span></div><div class="c-node-body"><div class="c-mini-text">${esc(proj.bible.storyText)}</div><div class="muted">${esc(proj.bible.aspectRatio)} · ${proj.shots.length} 镜 · ${proj.assets.length} 模块</div><button class="node-btn accent" id="cEditBibleBtn">编辑全局地基</button></div>`;
  bibleEl.querySelector('#cEditBibleBtn').addEventListener('click', () => switchView('storyboard'));
  layer.appendChild(bibleEl);

  // 全部独立资产/音画子模块节点（左右各有「＋」按钮！）
  for (const a of proj.assets) {
    const meta = MODULE_META[a.type] || MODULE_META.prop;
    const isSel = state.selectedNodeKey === `asset:${a.id}`;
    const el = document.createElement('div');
    el.className = `c-node asset ${a.type} ${isSel ? 'active-selected' : ''}`;
    el.dataset.nodeKey = `asset:${a.id}`;
    el.style.left = `${a.canvasPos?.x ?? 400}px`;
    el.style.top = `${a.canvasPos?.y ?? 80}px`;
    const media = getAssetMedia(a);
    let previewHtml = '';
    if (['character', 'scene', 'prop'].includes(a.type)) {
      previewHtml = `<div class="c-thumb">${media ? `<img src="${media}" alt="">` : '双击上传参考图'}</div>`;
    } else if (a.type === 'vo' || a.type === 'bgm') {
      previewHtml = `<div class="c-thumb compact">${media ? `<audio src="${media}" controls style="width:94%;height:32px;"></audio>` : `点双击上传 ${meta.label} 音频`}</div>`;
    } else {
      previewHtml = `<div class="c-thumb compact"><div class="c-mini-text">${esc(a.description || `双击编辑${meta.label}内容`)}</div></div>`;
    }

    el.innerHTML = `
      <button class="port-plus port-in" data-asset-in="${a.id}" title="左侧入口">＋</button>
      <button class="port-plus port-out" data-asset-out="${a.id}" title="点击或拖线接入任意分镜">＋</button>
      <div class="c-node-head">
        <span class="code-pill ${a.type}">${esc(a.code)}</span>
        <span class="c-node-title">${esc(a.name)}</span>
        <span class="c-badge ${a.locked ? 'lock' : a.type}">${meta.label}</span>
      </div>
      <div class="c-node-body">
        ${previewHtml}
        <div class="c-actions">
          <button class="node-btn" data-amod-open="${a.id}">详情/上传</button>
          <button class="node-btn accent" data-amod-wire="${a.id}">连线→分镜</button>
        </div>
      </div>`;

    el.addEventListener('mousedown', () => {
      state.selectedNodeKey = `asset:${a.id}`;
      document.querySelectorAll('.c-node.active-selected').forEach((n) => n.classList.remove('active-selected'));
      el.classList.add('active-selected');
      renderEdges();
    });
    el.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('button')) return;
      openModuleDetail(a.id);
    });
    el.querySelector('.c-node-head').addEventListener('mousedown', (ev) => {
      ev.stopPropagation();
      if (!a.canvasPos) a.canvasPos = { x: 400, y: 80 };
      panDragCtx = { mode: 'move', target: a.canvasPos, el, sx: ev.clientX, sy: ev.clientY, ox: a.canvasPos.x, oy: a.canvasPos.y };
    });
    const outBtn = el.querySelector('[data-asset-out]');
    outBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      startWireFromAsset(a, outBtn, 'click');
    });
    el.querySelector('[data-amod-wire]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      startWireFromAsset(a, outBtn, 'click');
    });
    el.querySelector('[data-amod-open]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      openModuleDetail(a.id);
    });
    layer.appendChild(el);
  }

  // 全部分镜模块（左右各有「＋」号，双击打开全屏详情大界面！）
  for (const s of proj.shots) {
    const isSel = state.selectedNodeKey === `shot:${s.id}`;
    const el = document.createElement('div');
    el.className = `c-node shot ${isSel ? 'active-selected' : ''}`;
    el.dataset.nodeKey = `shot:${s.id}`;
    el.style.left = `${s.canvasPos?.x ?? 760}px`;
    el.style.top = `${s.canvasPos?.y ?? 80}px`;
    const img = getShotImage(s), vid = getShotVideo(s);
    const stCls = s.status === '已定稿' ? 'lock' : s.status === '需修改' ? 'issue' : 'shot';

    el.innerHTML = `
      <button class="port-plus port-in" data-shot-in="${s.id}" title="接收模块连线 / 点击快速绑定">＋</button>
      <button class="port-plus port-out" data-shot-out="${s.id}" title="点击新增并关联下游元素">＋</button>
      <div class="c-node-head">
        <span class="c-badge ${stCls}">${esc(s.code)} · ${esc(s.narrativePos)}</span>
        <span class="c-node-title">${esc(s.title)}</span>
        <span class="muted">${esc(s.duration)}</span>
      </div>
      <div class="c-node-body">
        <div class="c-thumb">${vid ? `<video src="${vid}" preload="metadata" muted></video>` : img ? `<img src="${img}" alt="">` : `${esc(s.bgContext || '双击打开详情 / 上传素材')}`}</div>
        ${renderAnchorGrid(s, false)}
        <div class="c-actions">
          <button class="node-btn" data-se="${s.id}">⤢ 详情</button>
          <button class="node-btn accent" data-sdm="${s.id}" title="写入云电脑任务单 data/muse_task.json 并复制一键指令发给 Muse">🤖 派发Muse</button>
          <button class="node-btn" data-sc="${s.id}">📋 动态词</button>
        </div>
      </div>`;

    el.addEventListener('mousedown', (ev) => {
      if (state.activeWire) return;
      state.selectedNodeKey = `shot:${s.id}`;
      document.querySelectorAll('.c-node.active-selected').forEach((n) => n.classList.remove('active-selected'));
      el.classList.add('active-selected');
      renderEdges();
    });
    el.addEventListener('click', (ev) => {
      if (state.activeWire && !ev.target.closest('.anchor-plus')) {
        ev.stopPropagation();
        bindAssetToShot(s, state.activeWire.assetId);
        cancelWire();
        state.selectedNodeKey = `shot:${s.id}`;
        renderAll();
      }
    });
    el.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('button')) return;
      openShotDetail(s.id);
    });
    el.querySelector('.c-node-head').addEventListener('mousedown', (ev) => {
      if (state.activeWire) return;
      ev.stopPropagation();
      if (!s.canvasPos) s.canvasPos = { x: 760, y: 80 };
      panDragCtx = { mode: 'move', target: s.canvasPos, el, sx: ev.clientX, sy: ev.clientY, ox: s.canvasPos.x, oy: s.canvasPos.y };
    });
    el.querySelector('[data-shot-in]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (state.activeWire) {
        bindAssetToShot(s, state.activeWire.assetId);
        cancelWire();
        state.selectedNodeKey = `shot:${s.id}`;
        renderAll();
      } else {
        openShotQuickBindModal(s.id);
      }
    });
    el.querySelector('[data-shot-out]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      openShotDetail(s.id);
    });
    el.querySelector('[data-se]').addEventListener('click', (ev) => { ev.stopPropagation(); openShotDetail(s.id); });
    el.querySelector('[data-sdm]').addEventListener('click', (ev) => { ev.stopPropagation(); dispatchShotToMuse(s, 'shot_video'); });
    el.querySelector('[data-sc]').addEventListener('click', (ev) => { ev.stopPropagation(); runShotPrompt(s, 'video'); });
    bindAnchorPlusButtons(el);
    layer.appendChild(el);
  }

  requestAnimationFrame(renderEdges);
}

function renderEdges() {
  const svg = $('#edgesLayer'), proj = activeProject();
  if (!svg || !proj) return;
  svg.innerHTML = '';
  const wr = $('#canvasWorld').getBoundingClientRect();

  const selShotId = state.selectedNodeKey?.startsWith('shot:') ? state.selectedNodeKey.slice(5) : null;
  const selAssetId = state.selectedNodeKey?.startsWith('asset:') ? state.selectedNodeKey.slice(6) : null;
  const hasSelection = Boolean(selShotId || selAssetId);

  const draw = (x1, y1, x2, y2, typeCls, meta) => {
    const dx = Math.max(60, Math.abs(x2 - x1) * 0.42);
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
    let cls = `edge-path ${typeCls}`;
    if (meta) {
      const isActive = (selShotId && meta.shotId === selShotId) || (selAssetId && meta.assetId === selAssetId);
      const isSel = state.selectedEdge && state.selectedEdge.shotId === meta.shotId && state.selectedEdge.key === meta.key && state.selectedEdge.assetId === meta.assetId;
      if (isSel) cls += ' selected';
      else if (isActive) cls += ' flowing';
      else if (hasSelection) cls += ' dimmed';
      p.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.selectedEdge = meta;
        const a = getAsset(meta.assetId);
        const s = activeProject().shots.find((x) => x.id === meta.shotId);
        renderEdges();
        toast(`已选中连线：${a?.code || ''} → ${s?.code || ''}（按 Delete 或双击断开，Ctrl+Z 撤销）`);
      });
      p.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        state.selectedEdge = meta;
        deleteSelectedEdge();
      });
    }
    p.setAttribute('class', cls);
    svg.appendChild(p);
  };

  for (const s of proj.shots) {
    const ip = document.querySelector(`[data-shot-in="${s.id}"]`);
    if (!ip) continue;
    const r2 = ip.getBoundingClientRect();
    const x2 = (r2.left + r2.width / 2 - wr.left) / state.zoom;
    const y2 = (r2.top + r2.height / 2 - wr.top) / state.zoom;
    for (const [key, cls] of [['characters', 'character'], ['scenes', 'scene'], ['props', 'prop'], ['vos', 'vo'], ['bgms', 'bgm'], ['subtitles', 'subtitle'], ['fxs', 'fx']]) {
      for (const aid of s.anchors?.[key] || []) {
        const op = document.querySelector(`[data-asset-out="${aid}"]`);
        if (!op) continue;
        const r1 = op.getBoundingClientRect();
        draw((r1.left + r1.width / 2 - wr.left) / state.zoom, (r1.top + r1.height / 2 - wr.top) / state.zoom, x2, y2, cls, { shotId: s.id, key, assetId: aid });
      }
    }
  }

  if (state.activeWire?.tempEnd) {
    draw(state.activeWire.x1, state.activeWire.y1, state.activeWire.tempEnd.x, state.activeWire.tempEnd.y, 'temp');
  }
}

/* 智能连线：连上即自动写入对应元素！ */
function bindAssetToShot(shot, assetId) {
  const a = getAsset(assetId);
  if (!a) return;
  const meta = MODULE_META[a.type];
  if (!meta) return;
  const key = meta.anchorKey;
  if (!Array.isArray(shot.anchors[key])) shot.anchors[key] = [];
  pushUndo();
  if (!shot.anchors[key].includes(assetId)) shot.anchors[key].push(assetId);

  let note = `已将 ${a.code} ${a.name} 接入 ${shot.code}`;
  if (a.type === 'subtitle') {
    const subContent = (a.description || '').trim() || (shot.subtitleText || shot.title);
    if (!a.description?.trim()) a.description = subContent;
    shot.subtitleText = subContent;
    note = `✅ 已接入字幕 ${a.code} 并自动写入 ${shot.code} 字幕：「${subContent.slice(0, 18)}」`;
  } else if (a.type === 'vo') {
    const m = getAssetMedia(a);
    if (m) { shot.voUrl = m; shot.voName = a.name; }
    note = `✅ 已接入对白 ${a.code} 到 ${shot.code}`;
  } else if (a.type === 'bgm') {
    const m = getAssetMedia(a);
    if (m) { shot.bgmUrl = m; shot.bgmName = a.name; }
    note = `✅ 已接入 BGM ${a.code} 到 ${shot.code}`;
  } else if (a.type === 'character') {
    note = `✅ 已将角色 ${a.code}（${a.name}）加入 ${shot.code} 锚定栏`;
  } else if (a.type === 'scene') {
    shot.sceneId = a.id;
    note = `✅ 已将场景 ${a.code}（${a.name}）加入 ${shot.code}`;
  }
  scheduleSave();
  toast(note);
}

function deleteSelectedEdge() {
  if (!state.selectedEdge) return false;
  const { shotId, key, assetId } = state.selectedEdge;
  const s = activeProject()?.shots.find((x) => x.id === shotId);
  if (!s) return false;
  pushUndo();
  s.anchors[key] = (s.anchors[key] || []).filter((id) => id !== assetId);
  state.selectedEdge = null;
  scheduleSave();
  renderAll();
  toast('已断开连线（按 Ctrl+Z 可撤销）');
  return true;
}

function openShotQuickBindModal(shotId) {
  const proj = activeProject(), shot = proj.shots.find((s) => s.id === shotId);
  if (!shot) return;
  $('#anchorModalTitle').textContent = `接入元素到 ${shot.code}（点击即连线绑定）`;
  const body = $('#anchorModalBody');
  body.innerHTML = '';
  for (const a of proj.assets) {
    const meta = MODULE_META[a.type];
    const bound = (shot.anchors[meta.anchorKey] || []).includes(a.id);
    const item = document.createElement('div');
    item.className = `anchor-pick-item ${bound ? 'bound' : ''}`;
    item.innerHTML = `<div style="display:flex;align-items:center;gap:8px;"><span class="code-pill ${a.type}">${esc(a.code)}</span><strong>${esc(a.name)}</strong><span class="muted">${meta.label}</span></div><button class="btn-secondary">${bound ? '解除' : '＋ 接入'}</button>`;
    item.querySelector('button').addEventListener('click', () => {
      if (bound) { pushUndo(); shot.anchors[meta.anchorKey] = shot.anchors[meta.anchorKey].filter((id) => id !== a.id); scheduleSave(); }
      else bindAssetToShot(shot, a.id);
      openShotQuickBindModal(shotId);
      renderAll();
    });
    body.appendChild(item);
  }
  $('#anchorModal').classList.remove('hidden');
}

function bindAnchorPlusButtons(root) {
  root.querySelectorAll('[data-anchor-open]').forEach((b) => {
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openAnchorModal(b.dataset.anchorOpen, b.dataset.anchorKind);
    });
  });
}

function openAnchorModal(shotId, kind) {
  const proj = activeProject(), shot = proj.shots.find((s) => s.id === shotId);
  if (!shot) return;
  const body = $('#anchorModalBody'); body.innerHTML = '';

  if (kind === 'firstFrame') {
    $('#anchorModalTitle').textContent = `${shot.code} · 首帧图（自动存至 03_Keyframes/Start）`;
    body.innerHTML = `<div class="field"><span>首帧图链接</span><input id="ffUrl" type="text" value="${escAttr(getShotImage(shot))}" /></div><div class="bible-actions"><button class="btn-primary" id="ffSave">保存链接</button><button class="btn-secondary" id="ffUp">↑ 从本机上传（自动拷贝到D盘）</button></div>`;
    body.querySelector('#ffSave').addEventListener('click', () => { shot.anchors.firstFrameUrl = body.querySelector('#ffUrl').value.trim(); scheduleSave(); $('#anchorModal').classList.add('hidden'); renderAll(); });
    body.querySelector('#ffUp').addEventListener('click', () => uploadMedia((url, fn) => {
      shot.anchors.firstFrameUrl = url; shot.imageVersions.push({ url, label: fn }); shot.activeImageVer = shot.imageVersions.length - 1;
      scheduleSave(); $('#anchorModal').classList.add('hidden'); renderAll();
    }, 'image/*', 'start', shot.code));
  } else if (kind === 'video') {
    $('#anchorModalTitle').textContent = `${shot.code} · 分镜视频（自动拷贝至 04_Videos）`;
    body.innerHTML = `<div class="field"><span>视频链接</span><input id="vidUrl" type="text" value="${escAttr(getShotVideo(shot))}" /></div><div class="bible-actions"><button class="btn-primary" id="vidSave">保存链接</button><button class="btn-secondary" id="vidUp">↑ 从本机选取视频（自动拷贝到D盘）</button></div>`;
    body.querySelector('#vidSave').addEventListener('click', () => {
      const u = body.querySelector('#vidUrl').value.trim();
      if (u) { shot.videoVersions.push({ url: u, label: '链接' }); shot.activeVideoVer = shot.videoVersions.length - 1; shot.status = '已生成'; }
      scheduleSave(); $('#anchorModal').classList.add('hidden'); renderAll();
    });
    body.querySelector('#vidUp').addEventListener('click', () => uploadMedia((url, fn) => {
      shot.videoVersions.push({ url, label: fn }); shot.activeVideoVer = shot.videoVersions.length - 1; shot.status = '已生成';
      scheduleSave(); $('#anchorModal').classList.add('hidden'); renderAll();
    }, 'video/*', 'videos', shot.code));
  } else {
    const typeMap = { characters: 'character', scenes: 'scene', props: 'prop', vos: 'vo', bgms: 'bgm', subtitles: 'subtitle', fxs: 'fx' };
    const t = typeMap[kind] || 'character';
    const meta = MODULE_META[t];
    $('#anchorModalTitle').textContent = `${shot.code} · 锚定${meta.label}`;
    const cands = proj.assets.filter((x) => x.type === t);
    if (!cands.length) {
      body.innerHTML = `<div class="muted">画布中暂无「${meta.label}」模块，点下方按钮直接创建并自动接入 ${shot.code}：</div><button class="btn-primary" id="quickNewModBtn">＋ 新建${meta.label}模块并接入</button>`;
      body.querySelector('#quickNewModBtn').addEventListener('click', () => {
        const name = prompt(`新建${meta.label}名称：`, `${meta.label}_${shot.code}`);
        if (!name?.trim()) return;
        const na = addModule(t, name.trim());
        bindAssetToShot(shot, na.id);
        $('#anchorModal').classList.add('hidden');
        renderAll();
      });
    } else {
      for (const a of cands) {
        const bound = (shot.anchors[kind] || []).includes(a.id);
        const item = document.createElement('div');
        item.className = `anchor-pick-item ${bound ? 'bound' : ''}`;
        item.innerHTML = `<div style="display:flex;align-items:center;gap:8px;"><span class="code-pill ${t}">${esc(a.code)}</span><strong>${esc(a.name)}</strong></div><button class="btn-secondary">${bound ? '取消' : '＋ 绑定'}</button>`;
        item.querySelector('button').addEventListener('click', () => {
          if (bound) { pushUndo(); shot.anchors[kind] = shot.anchors[kind].filter((id) => id !== a.id); scheduleSave(); }
          else bindAssetToShot(shot, a.id);
          openAnchorModal(shotId, kind);
          renderAll();
        });
        body.appendChild(item);
      }
      const addBtn = document.createElement('button');
      addBtn.className = 'btn-ghost';
      addBtn.textContent = `＋ 再新建一个${meta.label}模块并绑定`;
      addBtn.addEventListener('click', () => {
        const name = prompt(`新建${meta.label}名称：`, `${meta.label}_${shot.code}`);
        if (!name?.trim()) return;
        const na = addModule(t, name.trim());
        bindAssetToShot(shot, na.id);
        openAnchorModal(shotId, kind);
        renderAll();
      });
      body.appendChild(addBtn);
    }
  }
  $('#anchorModal').classList.remove('hidden');
}

/* ===== 全屏分镜详情工作台（双击分镜弹出！） ===== */
function openShotDetail(shotId) {
  state.detailShotId = shotId;
  $('#shotDetailModal').classList.remove('hidden');
  renderShotDetail(shotId);
}

function renderShotDetail(shotId) {
  const proj = activeProject();
  const idx = proj.shots.findIndex((x) => x.id === shotId);
  if (idx < 0) return;
  const s = proj.shots[idx];
  const img = getShotImage(s), vid = getShotVideo(s);

  $('#sdCodeBadge').textContent = s.code;
  $('#sdTitleInput').value = s.title || '';
  $('#sdNarrative').innerHTML = [...new Set([...NARRATIVE_OPTIONS, s.narrativePos].filter(Boolean))].map((o) => `<option ${s.narrativePos === o ? 'selected' : ''}>${esc(o)}</option>`).join('');
  $('#sdDuration').innerHTML = [...new Set([...DURATION_OPTIONS, s.duration].filter(Boolean))].map((o) => `<option ${s.duration === o ? 'selected' : ''}>${esc(o)}</option>`).join('');
  $('#sdStatus').innerHTML = STATUS_OPTIONS.map((o) => `<option ${s.status === o ? 'selected' : ''}>${o}</option>`).join('');

  $('#sdTitleInput').oninput = (ev) => { s.title = ev.target.value; scheduleSave(); renderCanvas(); };
  $('#sdNarrative').onchange = (ev) => { s.narrativePos = ev.target.value; scheduleSave(); renderCanvas(); };
  $('#sdDuration').onchange = (ev) => { s.duration = ev.target.value; scheduleSave(); renderCanvas(); };
  $('#sdStatus').onchange = (ev) => { s.status = ev.target.value; scheduleSave(); renderCanvas(); };
  $('#closeShotDetailBtn').onclick = (ev) => {
    ev?.preventDefault?.();
    ev?.stopPropagation?.();
    state.detailShotId = null;
    $('#shotDetailModal').classList.add('hidden');
  };
  $('#sdPrevBtn').onclick = (ev) => { ev?.stopPropagation?.(); const prev = proj.shots[(idx - 1 + proj.shots.length) % proj.shots.length]; openShotDetail(prev.id); };
  $('#sdNextBtn').onclick = (ev) => { ev?.stopPropagation?.(); const next = proj.shots[(idx + 1) % proj.shots.length]; openShotDetail(next.id); };
  $('#sdDispatchBtn').onclick = (ev) => { ev?.stopPropagation?.(); dispatchShotToMuse(s, 'shot_video'); };
  $('#sdBundleBtn').onclick = (ev) => { ev?.stopPropagation?.(); bundleShotForMuse(s); };

  const renderAnchorRows = (key, type) => {
    const meta = MODULE_META[type];
    const items = (s.anchors[key] || []).map((id) => getAsset(id)).filter(Boolean);
    return `<div style="display:flex;flex-direction:column;gap:5px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="code-pill ${type}">${meta.short} ${meta.label} (${items.length})</span>
        <button class="btn-ghost" data-anchor-open="${s.id}" data-anchor-kind="${key}" style="font-size:11px;">＋ 添加</button>
      </div>
      ${items.length ? items.map((a) => {
        const m = getAssetMedia(a);
        return `<div class="anchored-row">
          ${m && ['character', 'scene', 'prop'].includes(type) ? `<img src="${m}" alt="">` : ''}
          <div class="anchored-row-info"><strong>${esc(a.code)}</strong> ${esc(a.name)}</div>
          <button class="btn-icon" data-unb-key="${key}" data-unb-id="${a.id}" title="移除">✕</button>
        </div>`;
      }).join('') : `<div class="muted" style="font-size:11px;">暂未绑定</div>`}
    </div>`;
  };

  const body = $('#shotDetailBody');
  body.innerHTML = `
    <!-- 第1列：媒体预览与直传归档 -->
    <div class="detail-col">
      <div class="detail-section">
        <h4><span>🎬 分镜视频（04_Videos）</span><div style="display:flex;gap:5px;">${vid ? `<a class="dl-link" href="${vid}${vid.includes('?') ? '&' : '?'}download=1" download>↓ 下载</a>` : ''}<button class="btn-secondary" id="sdUpVid">↑ 上传视频</button></div></h4>
        <div class="detail-media-box">${vid ? `<video src="${vid}" controls playsinline></video>` : '暂无视频 · 可点击上方「🤖 派发Muse生成」或直接从本机上传'}</div>
      </div>
      <div class="detail-section">
        <h4><span>🖼 首帧 / 尾帧（03_Keyframes）</span><button class="btn-ghost" id="sdDispatchImg" style="font-size:11px;">🤖 让Muse出首帧</button></h4>
        <div class="grid-2">
          <div>
            <div class="detail-media-box sm">${img ? `<img src="${img}" alt="">` : '首帧'}</div>
            <button class="node-btn" id="sdUpStart" style="width:100%;margin-top:5px;">↑ 上传首帧</button>
          </div>
          <div>
            <div class="detail-media-box sm">${s.endFrameUrl ? `<img src="${s.endFrameUrl}" alt="">` : '尾帧'}</div>
            <button class="node-btn" id="sdUpEnd" style="width:100%;margin-top:5px;">↑ 上传尾帧</button>
          </div>
        </div>
      </div>
      <div class="detail-section">
        <h4><span>🎵 音画与字幕</span></h4>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="muted">🎙 原声：${esc(s.voName || '未绑定')}</span>
          <button class="btn-secondary" id="sdUpVo">↑ 上传 VO</button>
        </div>
        ${s.voUrl ? `<audio src="${s.voUrl}" controls style="width:100%;height:32px;"></audio>` : ''}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
          <span class="muted">🎵 BGM：${esc(s.bgmName || proj.audio?.bgmName || '未绑定')}</span>
          <button class="btn-secondary" id="sdUpBgm">↑ 上传 BGM</button>
        </div>
        ${(s.bgmUrl || proj.audio?.bgmUrl) ? `<audio src="${s.bgmUrl || proj.audio.bgmUrl}" controls style="width:100%;height:32px;"></audio>` : ''}
        <label class="field"><span>💬 字幕 / 台词</span><input data-sd="subtitleText" type="text" value="${escAttr(s.subtitleText || '')}" /></label>
      </div>
    </div>

    <!-- 第2列：全部锚定元素总览 -->
    <div class="detail-col">
      <div class="detail-section">
        <h4><span>🔗 已锚定全部元素</span></h4>
        ${renderAnchorRows('characters', 'character')}
        ${renderAnchorRows('scenes', 'scene')}
        ${renderAnchorRows('props', 'prop')}
        ${renderAnchorRows('vos', 'vo')}
        ${renderAnchorRows('bgms', 'bgm')}
        ${renderAnchorRows('subtitles', 'subtitle')}
        ${renderAnchorRows('fxs', 'fx')}
      </div>
      <div class="detail-section">
        <h4><span>📌 参考图使用规则</span></h4>
        <textarea data-sd="refRule" rows="5">${esc(s.refRule || '')}</textarea>
      </div>
    </div>

    <!-- 第3列：导演提示词、节拍、约束与单镜 AI 修订 -->
    <div class="detail-col">
      <div class="detail-section">
        <h4><span>🎬 提示词与导演参数</span><div style="display:flex;gap:6px;"><button class="btn-secondary" id="sdCopySt">① 复制首帧词</button><button class="btn-primary" id="sdCopyDy">② 复制动态词</button></div></h4>
        <div class="grid-2">
          <label class="field"><span>出场角色</span><input data-sd="entranceOrder" type="text" value="${escAttr(s.entranceOrder || '')}" /></label>
          <label class="field"><span>运镜控制</span><input data-sd="camera" type="text" value="${escAttr(s.camera || '')}" /></label>
        </div>
        <label class="field"><span>背景场景交代</span><textarea data-sd="bgContext" rows="2">${esc(s.bgContext || '')}</textarea></label>
        <label class="field"><span>① 精准第一提示词（静态首帧）</span><textarea data-sd="staticPrompt" rows="3">${esc(s.staticPrompt || '')}</textarea></label>
        <label class="field"><span>② 最终动态提示词（视频）</span><textarea data-sd="dynamicPrompt" rows="3">${esc(s.dynamicPrompt || '')}</textarea></label>
        <label class="field"><span>分秒画面节拍（0s–10s）</span><textarea data-sd="timeBeats" rows="4">${esc(s.timeBeats || '')}</textarea></label>
        <div class="grid-2">
          <label class="field"><span>站位与朝向</span><input data-sd="blocking" type="text" value="${escAttr(s.blocking || '')}" /></label>
          <label class="field"><span>音效 / 节奏 / 减速</span><input data-sd="soundPace" type="text" value="${escAttr(s.soundPace || '')}" /></label>
        </div>
        <label class="field"><span>禁止项（不应该做什么）</span><textarea data-sd="negative" rows="2">${esc(s.negative || '')}</textarea></label>
        <label class="field"><span>输出约束（视角一致性 / 衔接）</span><textarea data-sd="constraints" rows="2">${esc(s.constraints || '')}</textarea></label>
      </div>

      <div class="detail-section" style="border-color:rgba(99,102,241,0.4);">
        <h4><span>🔧 单镜 AI 定向修订（只改 ${s.code}，不动其他镜）</span><button class="btn-secondary" id="sdCopyRevise">📋 复制本镜修订指令</button></h4>
        <textarea id="sdRevisePaste" rows="2" placeholder="把 AI 改好的单镜 JSON 粘到这里，点「覆盖更新本镜」..."></textarea>
        <button class="btn-primary" id="sdApplyRevise" style="align-self:flex-start;">✨ 覆盖更新 ${s.code}</button>
      </div>
    </div>`;

  body.querySelectorAll('[data-sd]').forEach((el) => {
    el.addEventListener('input', (ev) => { s[ev.target.dataset.sd] = ev.target.value; scheduleSave(); });
  });
  body.querySelectorAll('[data-unb-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pushUndo();
      s.anchors[btn.dataset.unbKey] = s.anchors[btn.dataset.unbKey].filter((id) => id !== btn.dataset.unbId);
      scheduleSave(); renderAll();
    });
  });
  body.querySelector('#sdUpVid').addEventListener('click', () => uploadMedia((url, fn) => { s.videoVersions.push({ url, label: fn }); s.activeVideoVer = s.videoVersions.length - 1; s.status = '已生成'; scheduleSave(); renderAll(); }, 'video/*', 'videos', s.code));
  body.querySelector('#sdDispatchImg').addEventListener('click', () => dispatchShotToMuse(s, 'shot_image'));
  body.querySelector('#sdUpStart').addEventListener('click', () => uploadMedia((url, fn) => { s.anchors.firstFrameUrl = url; s.imageVersions.push({ url, label: fn }); s.activeImageVer = s.imageVersions.length - 1; scheduleSave(); renderAll(); }, 'image/*', 'start', s.code));
  body.querySelector('#sdUpEnd').addEventListener('click', () => uploadMedia((url) => { s.endFrameUrl = url; scheduleSave(); renderAll(); }, 'image/*', 'end', s.code));
  body.querySelector('#sdUpVo').addEventListener('click', () => uploadMedia((url, fn) => { s.voUrl = url; s.voName = fn; scheduleSave(); renderAll(); }, 'audio/*', 'vo', s.code));
  body.querySelector('#sdUpBgm').addEventListener('click', () => uploadMedia((url, fn) => { s.bgmUrl = url; s.bgmName = fn; scheduleSave(); renderAll(); }, 'audio/*', 'bgm', s.code));
  body.querySelector('#sdCopySt').addEventListener('click', () => runShotPrompt(s, 'image'));
  body.querySelector('#sdCopyDy').addEventListener('click', () => runShotPrompt(s, 'video'));
  body.querySelector('#sdCopyRevise').addEventListener('click', async () => {
    const p = `请帮我修订下面这单个分镜（${s.code}），【修改要求：请在此写你要改什么，例如把时长改为10秒、优化运镜】。\n只返回一个 \`\`\`json 代码块：\n\`\`\`json\n${JSON.stringify({ title: s.title, duration: s.duration, staticPrompt: s.staticPrompt, dynamicPrompt: s.dynamicPrompt, timeBeats: s.timeBeats, blocking: s.blocking, camera: s.camera, soundPace: s.soundPace, subtitleText: s.subtitleText, negative: s.negative, constraints: s.constraints }, null, 2)}\n\`\`\``;
    await navigator.clipboard.writeText(p).catch(() => {});
    toast(`已复制 ${s.code} 定向修订指令！`);
  });
  body.querySelector('#sdApplyRevise').addEventListener('click', () => {
    try {
      const patch = parseJsonFromAiText(body.querySelector('#sdRevisePaste').value);
      pushUndo();
      ['title', 'narrativePos', 'duration', 'entranceOrder', 'bgContext', 'staticPrompt', 'dynamicPrompt', 'timeBeats', 'blocking', 'camera', 'soundPace', 'subtitleText', 'negative', 'constraints', 'refRule'].forEach((k) => {
        if (patch[k] !== undefined) s[k] = patch[k];
      });
      scheduleSave(); renderAll(); toast(`✅ 已定向更新 ${s.code}！`);
    } catch (err) { toast(`修订回填失败：${err.message}`); }
  });
  bindAnchorPlusButtons(body);
}

/* ===== 双击非分镜模块 → 模块详情弹窗 ===== */
function openModuleDetail(assetId) {
  state.detailModuleId = assetId;
  $('#moduleDetailModal').classList.remove('hidden');
  renderModuleDetail(assetId);
}

function renderModuleDetail(assetId) {
  const proj = activeProject();
  const a = getAsset(assetId);
  if (!a) return;
  const meta = MODULE_META[a.type] || MODULE_META.prop;
  const m = getAssetMedia(a);
  $('#mdTitle').innerHTML = `<span class="code-pill ${a.type}">${esc(a.code)}</span> ${esc(a.name)}（${meta.label}）`;

  const linkedShots = proj.shots.filter((s) => (s.anchors?.[meta.anchorKey] || []).includes(a.id));
  const body = $('#moduleDetailBody');
  let mediaView = '';
  if (['character', 'scene', 'prop'].includes(a.type)) mediaView = `<div class="detail-media-box">${m ? `<img src="${m}" alt="">` : '暂无参考图'}</div>`;
  else if (a.type === 'vo' || a.type === 'bgm') mediaView = `<div class="detail-media-box sm">${m ? `<audio src="${m}" controls style="width:94%;"></audio>` : '暂无音频'}</div>`;

  body.innerHTML = `
    ${mediaView}
    <div class="grid-2">
      <label class="field"><span>名称</span><input data-md="name" type="text" value="${escAttr(a.name)}" /></label>
      <label class="field"><span>编号</span><input data-md="code" type="text" value="${escAttr(a.code)}" /></label>
    </div>
    <label class="field"><span>${a.type === 'subtitle' ? '字幕文本内容（连线到分镜时自动填入）' : '详细描述 / 提示词说明'}</span><textarea data-md="description" rows="4">${esc(a.description || '')}</textarea></label>
    <label class="field"><span>参考使用规则</span><textarea data-md="refRule" rows="2">${esc(a.refRule || '')}</textarea></label>
    <div class="bible-actions">
      <button class="btn-secondary" id="mdUpload">↑ 上传素材（归档至 D 盘 ${meta.category}）</button>
      <button class="btn-secondary" id="mdCopy">📋 复制生图/参考词</button>
      <button class="btn-primary" id="mdLock">${a.locked ? '✓ 已锁定' : '锁定此模块'}</button>
    </div>
    <div class="muted">当前已接入的分镜：${linkedShots.length ? linkedShots.map((s) => `<button class="anchor-chip shot" data-jump-shot="${s.id}" style="cursor:pointer;">${esc(s.code)}</button>`).join(' ') : '暂未接入任何分镜'}</div>`;

  body.querySelectorAll('[data-md]').forEach((el) => el.addEventListener('input', (ev) => { a[ev.target.dataset.md] = ev.target.value; scheduleSave(); renderCanvas(); }));
  body.querySelector('#mdUpload').addEventListener('click', () => uploadMedia((url, fn) => { a.versions.push({ url, label: fn }); a.activeVersion = a.versions.length - 1; scheduleSave(); renderAll(); }, meta.accept, meta.category, a.code));
  body.querySelector('#mdCopy').addEventListener('click', async () => { await navigator.clipboard.writeText(composeAssetPrompt(a)).catch(() => {}); toast('已复制提示词'); });
  body.querySelector('#mdLock').addEventListener('click', () => { a.locked = !a.locked; scheduleSave(); renderAll(); });
  body.querySelectorAll('[data-jump-shot]').forEach((b) => b.addEventListener('click', () => { $('#moduleDetailModal').classList.add('hidden'); openShotDetail(b.dataset.jumpShot); }));
}

/* ===== 资产库视图 ===== */
function renderAssetsView() {
  const proj = activeProject();
  const core = proj.assets.filter((a) => ['character', 'scene', 'prop'].includes(a.type));
  const locked = core.filter((a) => a.locked).length;
  $('#assetGateSummary').textContent = `核心资产已锁定 ${locked} / ${core.length} 项（另含 ${proj.assets.length - core.length} 个音画/字幕/效果模块）`;
  $('#assetGateFill').style.width = core.length ? `${Math.round((locked / core.length) * 100)}%` : '0%';
  const wrap = $('#assetsGridWrap'); wrap.innerHTML = '';

  for (const [type, heading] of [
    ['character', 'C · 角色资产'], ['scene', 'SC · 场景资产'], ['prop', 'P · 道具资产'],
    ['vo', 'VO · 对白 / 真人原声模块'], ['bgm', 'BGM · 背景音乐模块'], ['subtitle', 'SUB · 字幕模块'], ['fx', 'FX · 效果 / 动效模块'],
  ]) {
    const items = proj.assets.filter((a) => a.type === type);
    const meta = MODULE_META[type];
    const t = document.createElement('div');
    t.className = 'asset-group-title';
    t.innerHTML = `<span class="code-pill ${type}">${meta.short}</span> ${heading} <span class="muted">(${items.length})</span>`;
    wrap.appendChild(t);
    if (!items.length) { const e = document.createElement('div'); e.className = 'muted'; e.textContent = '暂无，可在上方或画布左侧栏添加'; wrap.appendChild(e); continue; }
    const grid = document.createElement('div'); grid.className = 'asset-grid';
    for (const a of items) {
      const m = getAssetMedia(a);
      const card = document.createElement('div'); card.className = `asset-card ${a.locked ? 'locked' : ''}`;
      const pv = ['character', 'scene', 'prop'].includes(type)
        ? `<div class="asset-preview">${m ? `<img src="${m}" alt="">` : '上传参考图'}</div>`
        : (type === 'vo' || type === 'bgm')
          ? `<div class="asset-preview" style="height:64px;">${m ? `<audio src="${m}" controls style="width:94%;"></audio>` : '上传音频文件'}</div>`
          : '';
      card.innerHTML = `<div class="asset-card-head"><span class="code-pill ${type}">${esc(a.code)}</span><input data-af="name" type="text" value="${escAttr(a.name)}" style="flex:1;font-weight:600;" /><button class="node-btn ${a.locked ? 'accent' : ''}" data-lk style="flex:0 0 auto;">${a.locked ? '✓ 锁' : '锁定'}</button></div>${pv}<textarea data-af="description" rows="2">${esc(a.description || '')}</textarea><div class="c-actions"><button class="node-btn accent" data-dm>🤖 派发Muse</button><button class="node-btn" data-cp>📋 词</button><button class="node-btn" data-up>↑ 上传</button>${m ? `<a class="dl-link" href="${m}${m.includes('?') ? '&' : '?'}download=1" download>↓</a>` : ''}<button class="node-btn danger" data-dl style="flex:0 0 34px;">删</button></div>`;
      card.querySelectorAll('[data-af]').forEach((el) => el.addEventListener('input', (ev) => { a[ev.target.dataset.af] = ev.target.value; scheduleSave(); }));
      card.querySelector('[data-lk]').addEventListener('click', () => { a.locked = !a.locked; scheduleSave(); renderAll(); });
      card.querySelector('[data-dm]').addEventListener('click', () => dispatchAssetToMuse(a));
      card.querySelector('[data-cp]').addEventListener('click', async () => { await navigator.clipboard.writeText(composeAssetPrompt(a)).catch(() => {}); toast('已复制'); });
      card.querySelector('[data-up]').addEventListener('click', () => uploadMedia((url, fn) => { a.versions.push({ url, label: fn }); a.activeVersion = a.versions.length - 1; scheduleSave(); renderAll(); }, meta.accept, meta.category, a.code));
      card.querySelector('[data-dl]').addEventListener('click', () => { if (!confirm(`删除 ${a.name}？`)) return; pushUndo(); proj.assets = proj.assets.filter((x) => x.id !== a.id); scheduleSave(); renderAll(); });
      grid.appendChild(card);
    }
    wrap.appendChild(grid);
  }
}

/* ===== 地基 + 分镜表 ===== */
function renderBible() {
  const b = activeProject().bible;
  $('#bibleStoryText').value = b.storyText || ''; $('#bibleGenre').value = b.genre || ''; $('#bibleStyle').value = b.visualStyle || '';
  $('#bibleTone').value = b.colorTone || ''; $('#biblePov').value = b.povRule || ''; $('#bibleAspect').value = b.aspectRatio || '16:9';
  $('#bibleNeg').value = b.globalNegative || ''; $('#bibleStaticBase').value = b.staticBasePrompt || ''; $('#bibleDynamicBase').value = b.dynamicBasePrompt || '';
}

function renderStoryboardView() {
  const proj = activeProject();
  $('#sbShotTotal').textContent = proj.shots.length;
  const list = $('#storyboardList'); list.innerHTML = '';
  proj.shots.forEach((s, idx) => {
    const img = getShotImage(s), vid = getShotVideo(s);
    const card = document.createElement('div');
    card.className = `sb-card ${s.status === '需修改' ? 'issue' : s.status === '已定稿' ? 'done' : ''}`;
    card.innerHTML = `
      <div class="sb-head">
        <div class="sb-head-left">
          <span class="sb-code">${esc(s.code)}</span>
          <input type="text" data-sf="title" value="${escAttr(s.title)}" style="font-weight:600;width:180px;" />
          <select data-sf="narrativePos">${[...new Set([...NARRATIVE_OPTIONS, s.narrativePos].filter(Boolean))].map((o) => `<option ${s.narrativePos === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
          <select data-sf="duration">${[...new Set([...DURATION_OPTIONS, s.duration].filter(Boolean))].map((o) => `<option ${s.duration === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
          <select data-sf="status">${STATUS_OPTIONS.map((o) => `<option ${s.status === o ? 'selected' : ''}>${o}</option>`).join('')}</select>
        </div>
        <div class="sb-head-right">
          <button class="btn-secondary" data-cs>① 首帧词</button>
          <button class="btn-secondary" data-cd>② 动态词</button>
          <button class="btn-primary" data-bd>📦 打包发Muse</button>
          <button class="btn-ghost" data-dr>⤢ 全屏详情</button>
          <button class="btn-ghost" data-del style="color:#fca5a5;">删</button>
        </div>
      </div>
      ${renderAnchorGrid(s, true)}
      <div class="sb-body-grid">
        <div class="sb-media-col">
          <div class="sb-media-box">${vid ? `<video src="${vid}" controls muted></video>` : img ? `<img src="${img}" alt="">` : '待导入首帧/视频'}</div>
          <div class="c-actions">
            <button class="node-btn" data-us>↑ 首帧</button>
            <button class="node-btn" data-ue>↑ 尾帧</button>
            <button class="node-btn" data-uv>↑ 视频</button>
          </div>
          <label class="field"><span>💬 字幕/台词</span><input type="text" data-sf="subtitleText" value="${escAttr(s.subtitleText || '')}" /></label>
        </div>
        <div style="display:flex;flex-direction:column;gap:7px;">
          <label class="field"><span>① 精准第一提示词（静态）</span><textarea data-sf="staticPrompt" rows="2">${esc(s.staticPrompt)}</textarea></label>
          <label class="field"><span>② 最终动态提示词（视频）</span><textarea data-sf="dynamicPrompt" rows="2">${esc(s.dynamicPrompt)}</textarea></label>
          <label class="field"><span>分秒画面节拍</span><textarea data-sf="timeBeats" rows="2">${esc(s.timeBeats)}</textarea></label>
        </div>
        <div style="display:flex;flex-direction:column;gap:7px;">
          <div class="grid-2"><label class="field"><span>站位与朝向</span><input type="text" data-sf="blocking" value="${escAttr(s.blocking)}" /></label><label class="field"><span>运镜</span><input type="text" data-sf="camera" value="${escAttr(s.camera)}" /></label></div>
          <label class="field"><span>音效 / 节奏</span><input type="text" data-sf="soundPace" value="${escAttr(s.soundPace)}" /></label>
          <label class="field"><span>禁止项</span><textarea data-sf="negative" rows="2">${esc(s.negative)}</textarea></label>
        </div>
      </div>`;
    card.querySelectorAll('[data-sf]').forEach((el) => el.addEventListener('input', (ev) => { s[ev.target.dataset.sf] = ev.target.value; scheduleSave(); }));
    card.querySelector('[data-cs]').addEventListener('click', () => runShotPrompt(s, 'image'));
    card.querySelector('[data-cd]').addEventListener('click', () => runShotPrompt(s, 'video'));
    card.querySelector('[data-bd]').addEventListener('click', () => bundleShotForMuse(s));
    card.querySelector('[data-dr]').addEventListener('click', () => openShotDetail(s.id));
    card.querySelector('[data-del]').addEventListener('click', () => { if (!confirm(`删除 ${s.code}？`)) return; pushUndo(); proj.shots.splice(idx, 1); proj.shots.forEach((x, i) => (x.code = `S${String(i + 1).padStart(2, '0')}`)); scheduleSave(); renderAll(); });
    card.querySelector('[data-us]').addEventListener('click', () => uploadMedia((url, fn) => { s.anchors.firstFrameUrl = url; s.imageVersions.push({ url, label: fn }); s.activeImageVer = s.imageVersions.length - 1; scheduleSave(); renderAll(); }, 'image/*', 'start', s.code));
    card.querySelector('[data-ue]').addEventListener('click', () => uploadMedia((url) => { s.endFrameUrl = url; scheduleSave(); renderAll(); }, 'image/*', 'end', s.code));
    card.querySelector('[data-uv]').addEventListener('click', () => uploadMedia((url, fn) => { s.videoVersions.push({ url, label: fn }); s.activeVideoVer = s.videoVersions.length - 1; s.status = '已生成'; scheduleSave(); renderAll(); }, 'video/*', 'videos', s.code));
    bindAnchorPlusButtons(card);
    list.appendChild(card);
  });
}

/* ===== 剪辑预览 + 多轨音画 ===== */
function stopPreview() {
  state.previewPlaying = false;
  clearTimeout(state.previewTimer);
  $('#bgmPlayer')?.pause();
  $('#voPlayer')?.pause();
  const b = $('#thPlayBtn'); if (b) b.textContent = '▶ 连播全部';
}

function renderPreviewView() {
  const proj = activeProject(); if (!proj?.shots?.length) return;
  if (state.previewIdx >= proj.shots.length) state.previewIdx = 0;
  const s = proj.shots[state.previewIdx];
  const img = getShotImage(s), vid = getShotVideo(s);
  const totalSec = proj.shots.reduce((a, x) => a + (parseInt(x.duration, 10) || 4), 0);
  $('#thCounter').textContent = `${s.code} / ${proj.shots.length}`;
  $('#thSummary').textContent = `共 ${proj.shots.length} 镜 · 总时长 ${totalSec}s · 需修改 ${proj.shots.filter((x) => x.status === '需修改').length} 镜`;
  $('#bgmName').textContent = s.bgmName || proj.audio?.bgmName || '未添加背景音乐（存入 05_Audio/BGM）';
  $('#voName').textContent = s.voName || proj.audio?.globalVoName || '当前镜未绑定原声（存入 05_Audio/VO）';
  $('#shotSubtitleInput').value = s.subtitleText || '';
  const subEl = $('#theaterSubtitleOverlay');
  if (s.subtitleText?.trim()) { subEl.textContent = s.subtitleText; subEl.classList.remove('hidden'); } else subEl.classList.add('hidden');
  const stage = $('#theaterStage'); stage.innerHTML = '';
  if (vid) {
    const v = document.createElement('video'); v.src = vid; v.controls = true; v.autoplay = state.previewPlaying;
    v.onended = () => { if (state.previewPlaying) advancePreview(1); };
    stage.appendChild(v);
  } else if (img) stage.innerHTML = `<img src="${img}" alt="">`;
  else stage.innerHTML = `<div class="theater-slate"><div class="c-badge shot" style="align-self:center;">${esc(s.code)} · ${esc(s.narrativePos)} · ${esc(s.duration)}</div><h2>${esc(s.title)}</h2><p style="color:#d4d4d8;line-height:1.6;">${esc(s.timeBeats)}</p></div>`;

  const voEl = $('#voPlayer');
  if (state.previewPlaying && s.voUrl) { voEl.src = s.voUrl; voEl.play().catch(() => {}); } else voEl.pause();

  const strip = $('#theaterStrip'); strip.innerHTML = '';
  proj.shots.forEach((x, i) => {
    const si = getShotImage(x), sv = getShotVideo(x);
    const it = document.createElement('div');
    it.className = `strip-item ${i === state.previewIdx ? 'active' : ''} ${x.status === '需修改' ? 'issue' : x.status === '已定稿' ? 'done' : ''}`;
    it.innerHTML = `<div class="strip-thumb">${sv ? `<video src="${sv}" muted></video>` : si ? `<img src="${si}" alt="">` : esc(x.code)}</div><div style="display:flex;justify-content:space-between;font-size:10px;"><strong>${esc(x.code)}</strong><span class="muted">${esc(x.duration)}</span></div>`;
    it.addEventListener('click', () => { state.previewIdx = i; renderPreviewView(); });
    strip.appendChild(it);
  });

  $('#theaterInspector').innerHTML = `
    <div class="insp-block"><div class="insp-label">状态 / 位置</div><strong>${esc(s.status)}</strong> · ${esc(s.narrativePos)} · ${esc(s.duration)}</div>
    <div class="insp-block"><div class="insp-label">分秒节拍</div>${esc(s.timeBeats).replace(/\n/g, '<br/>')}</div>
    <div class="insp-block"><div class="insp-label">台词字幕</div>${esc(s.subtitleText || '（未填）')}</div>
    <div class="insp-block"><div class="insp-label">禁止项</div>${esc(s.negative)}</div>`;

  clearTimeout(state.previewTimer);
  if (state.previewPlaying && !vid) state.previewTimer = setTimeout(() => advancePreview(1), Math.max(1800, (parseInt(s.duration, 10) || 4) * 550));
}
function advancePreview(d) { state.previewIdx = (state.previewIdx + d + activeProject().shots.length) % activeProject().shots.length; renderPreviewView(); }

/* ===== 打包 / 模块创建 / 导出 / 技能 ===== */
function addModule(type, name) {
  const proj = activeProject();
  const meta = MODULE_META[type] || MODULE_META.prop;
  const count = proj.assets.filter((a) => a.type === type).length + 1;
  const colX = ['character', 'scene', 'prop'].includes(type) ? 400 : 120;
  const na = {
    id: uid(type), code: `${meta.prefix}${String(count).padStart(2, '0')}`, type, name,
    description: type === 'subtitle' ? name : '', entranceOrder: '', refRule: '',
    locked: false, versions: [], activeVersion: -1,
    canvasPos: { x: colX, y: 120 + proj.assets.filter((a) => a.type === type).length * 190 },
  };
  pushUndo(); proj.assets.push(na); scheduleSave(); return na;
}

async function dispatchAssetToMuse(asset) {
  const proj = activeProject();
  const prompt = composeAssetPrompt(asset);
  try {
    const res = await fetch('/api/muse/dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: proj.id,
        projectName: proj.name,
        targetType: 'asset',
        targetId: asset.id,
        targetCode: asset.code,
        targetTitle: asset.name,
        aspectRatio: proj.bible.aspectRatio || '16:9',
        prompt,
        references: [],
      }),
    }).then((r) => r.json());
    if (!res.ok) return toast(`派发失败：${res.error || ''}`);
    await navigator.clipboard.writeText(res.shortCommand).catch(() => {});
    toast(`🤖 已写入任务单并复制 1 句指令！直接粘贴发给 Muse 即可自动生成 ${asset.code}`);
  } catch (err) {
    toast(`派发失败：${err.message}`);
  }
}

async function dispatchShotToMuse(shot, targetType = 'shot_video') {
  const proj = activeProject();
  const references = [];
  for (const id of shot.anchors?.characters || []) { const a = getAsset(id); if (a) references.push({ type: '角色', label: `${a.code}_${a.name}`, url: getAssetMedia(a) }); }
  for (const id of shot.anchors?.scenes || []) { const a = getAsset(id); if (a) references.push({ type: '场景', label: `${a.code}_${a.name}`, url: getAssetMedia(a) }); }
  for (const id of shot.anchors?.props || []) { const a = getAsset(id); if (a) references.push({ type: '道具', label: `${a.code}_${a.name}`, url: getAssetMedia(a) }); }
  if (targetType === 'shot_video' && getShotImage(shot)) references.push({ type: '首帧', label: shot.code, url: getShotImage(shot) });

  const prompt = targetType === 'shot_image' ? composeShotStaticPrompt(shot) : composeShotDynamicPrompt(shot);
  try {
    const res = await fetch('/api/muse/dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: proj.id,
        projectName: proj.name,
        targetType,
        targetId: shot.id,
        targetCode: shot.code,
        targetTitle: shot.title,
        aspectRatio: proj.bible.aspectRatio || '16:9',
        duration: shot.duration || '10s',
        prompt,
        references,
      }),
    }).then((r) => r.json());
    if (!res.ok) return toast(`派发失败：${res.error || ''}`);
    await navigator.clipboard.writeText(res.shortCommand).catch(() => {});
    const existCnt = (res.task?.referenceFiles || []).filter((r) => r.exists).length;
    toast(`🤖 已写入任务单（含 ${existCnt} 张云端参考图路径）并复制指令！发给 Muse 立即生成`);
  } catch (err) {
    toast(`派发失败：${err.message}`);
  }
}

async function syncFromCloud() {
  try {
    const pr = await fetch('/api/projects').then((r) => r.json());
    if (Array.isArray(pr.projects) && pr.projects.length > 0) {
      state.projects = pr.projects.map(ensureProjectShape);
      if (!state.projects.some((p) => p.id === state.activeProjectId)) {
        state.activeProjectId = pr.activeProjectId || state.projects[0].id;
      }
      renderAll();
      toast('🔄 已同步云电脑最新素材与工程状态');
    }
  } catch (err) {
    toast(`同步失败：${err.message}`);
  }
}

async function renderMp4OnCloud() {
  const proj = activeProject();
  toast('🎬 正在云电脑调用 FFmpeg 合成最终 MP4 成片，请稍候...');
  try {
    const res = await fetch('/api/render-mp4', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: proj }),
    }).then((r) => r.json());
    if (!res.ok) return toast(`合成提示：${res.error || '失败'}`);
    toast(`✅ 已合成 ${res.clipCount} 镜成片（${(res.size / 1024 / 1024).toFixed(1)} MB），开始下载！`);
    const a = document.createElement('a');
    a.href = res.downloadUrl;
    a.download = res.filename;
    a.click();
  } catch (err) {
    toast(`合成请求失败：${err.message}`);
  }
}

function downloadProjectZip(scope = 'all') {
  const proj = activeProject();
  if (!proj?.name) return;
  const qs = new URLSearchParams({ projectName: proj.name, scope });
  toast(`📦 正在打包 ${scope === 'export' ? '成片导出' : '整套工程'} ZIP...`);
  const a = document.createElement('a');
  a.href = `/api/project/download-zip?${qs.toString()}`;
  a.click();
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function openCloudHub() {
  $('#cloudHubModal').classList.remove('hidden');
  refreshCloudHubFiles();
}

async function refreshCloudHubFiles() {
  const proj = activeProject();
  if (!proj) return;
  $('#cloudHubProjName').textContent = proj.name;
  const list = $('#hubFilesList');
  list.innerHTML = '<div class="muted" style="padding:12px;">加载中...</div>';
  try {
    const res = await fetch(`/api/project/files?projectName=${encodeURIComponent(proj.name)}`).then((r) => r.json());
    const files = res.files || [];
    $('#cloudHubCount').textContent = `共 ${files.length} 个云端文件`;
    list.innerHTML = '';
    if (!files.length) {
      list.innerHTML = '<div class="muted" style="padding:18px;text-align:center;">当前项目目录为空，直接把本地图片/视频/音频拖进上方虚线框即可上传到云电脑！</div>';
      return;
    }
    for (const f of files) {
      const row = document.createElement('div');
      row.className = 'hub-file-row';
      row.innerHTML = `
        <div class="hub-file-meta">
          <div class="hub-file-name">${esc(f.name)}</div>
          <div class="hub-file-sub">${esc(f.folder || '根目录')} · ${fmtSize(f.size)}</div>
        </div>
        <div class="hub-file-actions">
          <a class="dl-link" href="${f.downloadUrl}" download>↓ 下载到本地</a>
          <button class="btn-ghost" data-del-file="${escAttr(f.relPath)}" style="color:#fca5a5;">删</button>
        </div>`;
      row.querySelector('[data-del-file]').addEventListener('click', async () => {
        if (!confirm(`删除云端文件 ${f.name}？`)) return;
        await fetch(`/api/project/file?projectName=${encodeURIComponent(proj.name)}&relPath=${encodeURIComponent(f.relPath)}`, { method: 'DELETE' });
        refreshCloudHubFiles();
        toast(`已删除 ${f.name}`);
      });
      list.appendChild(row);
    }
  } catch (err) {
    list.innerHTML = `<div class="muted">加载失败：${esc(err.message)}</div>`;
  }
}

async function handleBatchFiles(fileList) {
  const proj = activeProject();
  if (!proj || !fileList?.length) return;
  const selectedCat = $('#hubCategorySelect').value || 'auto';
  const logEl = $('#hubUploadLog');
  let okCnt = 0;
  let matchedNotes = [];

  for (const f of Array.from(fileList)) {
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    const isVideo = ['mp4', 'webm', 'mov', 'mkv'].includes(ext);
    const isImg = ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext);
    const isAudio = ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'].includes(ext);
    const isSrt = ['srt', 'vtt'].includes(ext);

    let category = selectedCat;
    let prefix = '';
    const shotMatch = f.name.match(/\bS(\d{1,2})\b/i) || f.name.match(/S(\d{2})/i);
    const matchedShot = shotMatch ? proj.shots.find((s) => s.code.toUpperCase() === `S${shotMatch[1].padStart(2, '0')}`) : null;
    const baseNoExt = f.name.replace(/\.[^.]+$/, '').toLowerCase();
    const matchedAsset = proj.assets.find((a) => baseNoExt.includes(a.name.split('（')[0].toLowerCase()) || baseNoExt.includes(a.code.toLowerCase()));

    if (category === 'auto') {
      if (isVideo) { category = 'videos'; prefix = matchedShot?.code || ''; }
      else if (isImg) {
        if (matchedAsset) { category = 'assets'; prefix = matchedAsset.code; }
        else if (matchedShot) { category = 'start'; prefix = matchedShot.code; }
        else category = 'assets';
      } else if (isAudio) {
        if (matchedShot || /vo|原声|对白/i.test(f.name)) { category = 'vo'; prefix = matchedShot?.code || 'VO'; }
        else { category = 'bgm'; prefix = 'BGM'; }
      } else if (isSrt) { category = 'subtitles'; }
      else category = 'export';
    }

    logEl.textContent = `正在上传 (${okCnt + 1}/${fileList.length})：${f.name}...`;
    const qs = new URLSearchParams({ filename: f.name, projectName: proj.name, category, prefix });
    const res = await fetch(`/api/upload-raw?${qs.toString()}`, { method: 'POST', body: f }).then((r) => r.json());
    if (res.ok && res.url) {
      okCnt++;
      if (selectedCat === 'auto') {
        if (isVideo && matchedShot) {
          matchedShot.videoVersions.push({ url: res.url, label: res.filename });
          matchedShot.activeVideoVer = matchedShot.videoVersions.length - 1;
          matchedShot.status = '已生成';
          matchedNotes.push(`${f.name} → ${matchedShot.code}视频`);
        } else if (isImg && matchedAsset) {
          matchedAsset.versions.push({ url: res.url, label: res.filename });
          matchedAsset.activeVersion = matchedAsset.versions.length - 1;
          matchedAsset.locked = true;
          matchedNotes.push(`${f.name} → ${matchedAsset.code}资产`);
        } else if (isImg && matchedShot) {
          matchedShot.anchors.firstFrameUrl = res.url;
          matchedShot.imageVersions.push({ url: res.url, label: res.filename });
          matchedShot.activeImageVer = matchedShot.imageVersions.length - 1;
          matchedNotes.push(`${f.name} → ${matchedShot.code}首帧`);
        } else if (isAudio && category === 'bgm') {
          proj.audio.bgmUrl = res.url; proj.audio.bgmName = res.filename;
          matchedNotes.push(`${f.name} → BGM轨`);
        } else if (isAudio && matchedShot) {
          matchedShot.voUrl = res.url; matchedShot.voName = res.filename;
          matchedNotes.push(`${f.name} → ${matchedShot.code}原声`);
        }
      }
    }
  }

  scheduleSave();
  renderAll();
  refreshCloudHubFiles();
  logEl.textContent = `✅ 完成上传 ${okCnt} 个文件${matchedNotes.length ? `（已自动绑定：${matchedNotes.slice(0, 4).join('，')}${matchedNotes.length > 4 ? '…' : ''}）` : ''}`;
  toast(`✅ 已批量上传 ${okCnt} 个本地素材到云电脑！`);
}

async function bundleShotForMuse(shot) {
  const proj = activeProject(), images = [];
  for (const id of shot.anchors?.characters || []) { const a = getAsset(id); if (a) images.push({ type: '角色', label: `${a.code}_${a.name}`, url: getAssetMedia(a) }); }
  for (const id of shot.anchors?.scenes || []) { const a = getAsset(id); if (a) images.push({ type: '场景', label: `${a.code}_${a.name}`, url: getAssetMedia(a) }); }
  for (const id of shot.anchors?.props || []) { const a = getAsset(id); if (a) images.push({ type: '道具', label: `${a.code}_${a.name}`, url: getAssetMedia(a) }); }
  if (getShotImage(shot)) images.push({ type: '首帧', label: shot.code, url: getShotImage(shot) });
  const prompt = composeShotDynamicPrompt(shot);
  const res = await fetch('/api/bundle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectName: proj.name, shotCode: shot.code, shotTitle: shot.title, prompt, images, openFolder: true }) }).then((r) => r.json());
  if (res.ok) { await navigator.clipboard.writeText(res.alignedPrompt || prompt).catch(() => {}); toast(`✅ 已打包 ${res.files.length} 张图至 07_Export 并打开文件夹！提示词已复制`); }
}

async function runShotPrompt(shot, kind) {
  const text = kind === 'image' ? composeShotStaticPrompt(shot) : composeShotDynamicPrompt(shot);
  await navigator.clipboard.writeText(text).catch(() => {});
  toast(`已复制 ${shot.code} ${kind === 'image' ? '精准首帧词' : '完整动态提示词'}`);
}

function fmtSrtTime(sec) {
  return `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')},000`;
}
async function exportSrt() {
  const proj = activeProject(); let t = 0; const out = [];
  proj.shots.forEach((s, i) => {
    const d = parseInt(s.duration, 10) || 4;
    out.push(`${i + 1}\n${fmtSrtTime(t)} --> ${fmtSrtTime(t + d)}\n${(s.subtitleText || s.title).trim()}\n`);
    t += d;
  });
  const content = out.join('\n');
  downloadFile(`${proj.name}.srt`, content);
  await fetch('/api/subtitle/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectName: proj.name, filename: `${proj.name}.srt`, content }) }).catch(() => {});
  toast('已导出并保存 SRT 至 D 盘 06_Subtitles');
}

function exportScriptMd() {
  const proj = activeProject();
  const lines = [`# ${proj.name} — 指令包`, '', ...proj.shots.map((s) => `## ${s.code} · ${s.title}\n\`\`\`text\n${composeShotStaticPrompt(s)}\n\`\`\`\n\`\`\`text\n${composeShotDynamicPrompt(s)}\n\`\`\`\n`)];
  downloadFile(`${proj.name}_指令包.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
  toast('已导出 Markdown 指令包');
}

function exportFfmpegPs1() {
  const proj = activeProject();
  const lines = proj.shots.map((s) => `file '${(getShotVideo(s) || `${s.code}.mp4`).replace(/'/g, "''")}'`);
  const ps1 = `# ${proj.name} - FFmpeg 音画字幕合成脚本\n$listFile = "concat_list.txt"\n@"\n${lines.join('\n')}\n"@ | Set-Content $listFile -Encoding UTF8\nffmpeg -y -f concat -safe 0 -i $listFile -c:v libx264 -pix_fmt yuv420p -c:a aac "${proj.name}_成片.mp4"\n`;
  downloadFile(`${proj.name}_合成.ps1`, ps1);
  toast('已导出 FFmpeg 合成脚本');
}

async function exportWebm() {
  const proj = activeProject();
  toast('正在录制 WebM 样片，请稍候...');
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720;
  const ctx = canvas.getContext('2d');
  const rec = new MediaRecorder(canvas.captureStream(25), { mimeType: 'video/webm;codecs=vp9' });
  const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((r) => (rec.onstop = r));
  rec.start();
  for (const s of proj.shots) {
    ctx.fillStyle = '#0c0c13'; ctx.fillRect(0, 0, 1280, 720);
    const imgUrl = getShotImage(s);
    if (imgUrl) {
      await new Promise((res) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { const r = Math.min(1280 / im.width, 720 / im.height); ctx.drawImage(im, (1280 - im.width * r) / 2, (720 - im.height * r) / 2, im.width * r, im.height * r); res(); }; im.onerror = res; im.src = imgUrl; });
    } else {
      ctx.fillStyle = '#181822'; ctx.fillRect(90, 90, 1100, 520);
      ctx.fillStyle = '#67e8f9'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`${s.code} · ${s.narrativePos}`, 640, 260);
      ctx.fillStyle = '#f4f4f5'; ctx.font = 'bold 42px sans-serif'; ctx.fillText(s.title, 640, 330);
    }
    if (s.subtitleText) { ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(0, 640, 1280, 80); ctx.fillStyle = '#fff'; ctx.font = '24px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(s.subtitleText, 640, 690); }
    await new Promise((r) => setTimeout(r, 850));
  }
  rec.stop(); await done;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' })); a.download = `${proj.name}_样片.webm`; a.click();
  toast('✅ WebM 样片导出完成！');
}

function downloadFile(name, content, mime = 'text/plain;charset=utf-8') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type: mime })); a.download = name; a.click();
}

function renderSkillFilters() {
  const cats = ['全部', ...new Set(MUSE_SKILLS.map((s) => s.cat))];
  const w = $('#skillFilters'); w.innerHTML = '';
  for (const c of cats) {
    const b = document.createElement('button'); b.className = `pill ${state.skillFilter === c ? 'active' : ''}`; b.textContent = c;
    b.addEventListener('click', () => { state.skillFilter = c; renderSkillFilters(); renderSkills(); }); w.appendChild(b);
  }
}
function renderSkills() {
  const q = state.skillSearch.trim().toLowerCase(), l = $('#skillsList'); l.innerHTML = '';
  for (const s of MUSE_SKILLS) {
    if (state.skillFilter !== '全部' && s.cat !== state.skillFilter) continue;
    if (q && !(s.id + s.name + s.desc + s.url).toLowerCase().includes(q)) continue;
    const it = document.createElement('div'); it.className = 'skill-item';
    it.innerHTML = `<div class="skill-top"><span class="skill-num">#${s.id}</span><span class="skill-name">${esc(s.name)}</span><span class="skill-cat">${esc(s.cat)}</span></div><div class="skill-desc">${esc(s.desc)}</div><a class="skill-url" href="${s.url}" target="_blank">${s.url}</a>`;
    l.appendChild(it);
  }
}

/* ===== 事件绑定 ===== */
function bindEvents() {
  document.querySelectorAll('.view-tab').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
  document.querySelectorAll('.sop-step').forEach((el) => el.addEventListener('click', () => switchView(el.dataset.goto)));
  $('#toggleSidebarBtn').addEventListener('click', () => toggleSidebar());
  $('#collapseSidebarBtn').addEventListener('click', () => toggleSidebar(false));
  $('#syncCloudBtn').addEventListener('click', syncFromCloud);
  $('#cloudHubBtn').addEventListener('click', openCloudHub);
  $('#closeCloudHubBtn').addEventListener('click', () => $('#cloudHubModal').classList.add('hidden'));
  $('#cloudHubModal').addEventListener('click', (ev) => { if (ev.target === $('#cloudHubModal')) $('#cloudHubModal').classList.add('hidden'); });
  $('#hubRefreshBtn').addEventListener('click', refreshCloudHubFiles);
  $('#hubDownloadAllZipBtn').addEventListener('click', () => downloadProjectZip('all'));
  $('#hubDownloadExportZipBtn').addEventListener('click', () => downloadProjectZip('export'));
  $('#hubPickFilesBtn').addEventListener('click', () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true;
    inp.onchange = () => handleBatchFiles(inp.files);
    inp.click();
  });
  const dz = $('#hubDropzone');
  dz.addEventListener('dragover', (ev) => { ev.preventDefault(); dz.classList.add('dragover'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', (ev) => { ev.preventDefault(); dz.classList.remove('dragover'); handleBatchFiles(ev.dataTransfer?.files); });

  $('#openProjectsRootBtn').addEventListener('click', openCloudHub);
  $('#openActiveDirBtn').addEventListener('click', () => downloadProjectZip('all'));
  $('#sopOpenFolderBtn').addEventListener('click', openCloudHub);
  $('#sopSyncPromptsBtn').addEventListener('click', async () => { await fetch('/api/project/scaffold', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: activeProject(), openFolder: true }) }); toast('已同步提示词总档到 D 盘 01_Prompts'); });
  $('#newProjectBtn').addEventListener('click', () => { switchView('sop'); $('#ideaText').focus(); toast('写下2-3句想法即可复制给 AI 生成完整框架！'); });

  // SOP AI Idea -> Backfill
  $('#copyAiPromptBtn').addEventListener('click', async () => { await navigator.clipboard.writeText(buildAiFrameworkPrompt()).catch(() => {}); toast('✅ 已复制 AI 策划指令！发给任意 AI 后把回复粘回下方即可一键回填'); });
  $('#planIdeaBtn').addEventListener('click', () => { const b = $('#ideaPlanOutput'); b.textContent = buildIdeaPlanText(); b.classList.remove('hidden'); });
  $('#backfillParseBtn').addEventListener('click', handleBackfillParse);
  $('#backfillCreateProjBtn').addEventListener('click', createProjectFromBackfill);
  $('#backfillClearBtn').addEventListener('click', () => { $('#aiReplyPaste').value = ''; $('#backfillSummary').classList.add('hidden'); state.parsedBackfill = null; $('#backfillCreateProjBtn').disabled = true; });
  $('#createIdeaProjectBtn').addEventListener('click', () => state.parsedBackfill ? createProjectFromBackfill() : createProjectFromManualIdea());

  // Canvas interactions
  $('#cancelWireBtn').addEventListener('click', cancelWire);
  const vp = $('#canvasViewport');
  vp.addEventListener('mousedown', (ev) => {
    if (ev.button === 1 || ev.target === vp || ev.target === $('#canvasWorld') || ev.target === $('#edgesLayer')) {
      if (state.activeWire) { cancelWire(); return; }
      panDragCtx = { mode: 'pan', sx: ev.clientX, sy: ev.clientY, ox: state.pan.x, oy: state.pan.y };
      vp.classList.add('panning');
      state.selectedEdge = null;
      state.selectedNodeKey = null;
      document.querySelectorAll('.c-node.active-selected').forEach((n) => n.classList.remove('active-selected'));
      renderEdges();
    }
  });
  window.addEventListener('mousemove', (ev) => {
    if (state.activeWire) {
      const wr = $('#canvasWorld').getBoundingClientRect();
      state.activeWire.tempEnd = { x: (ev.clientX - wr.left) / state.zoom, y: (ev.clientY - wr.top) / state.zoom };
      renderEdges();
      return;
    }
    if (!panDragCtx) return;
    if (panDragCtx.mode === 'pan') {
      state.pan.x = panDragCtx.ox + (ev.clientX - panDragCtx.sx);
      state.pan.y = panDragCtx.oy + (ev.clientY - panDragCtx.sy);
      applyCanvasTransform();
    } else if (panDragCtx.mode === 'move') {
      panDragCtx.target.x = Math.round(panDragCtx.ox + (ev.clientX - panDragCtx.sx) / state.zoom);
      panDragCtx.target.y = Math.round(panDragCtx.oy + (ev.clientY - panDragCtx.sy) / state.zoom);
      panDragCtx.el.style.left = `${panDragCtx.target.x}px`;
      panDragCtx.el.style.top = `${panDragCtx.target.y}px`;
      renderEdges();
    }
  });
  window.addEventListener('mouseup', () => {
    if (!panDragCtx) return;
    if (panDragCtx.mode === 'move') scheduleSave();
    if (panDragCtx.mode === 'pan') vp.classList.remove('panning');
    panDragCtx = null;
  });
  vp.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = vp.getBoundingClientRect();
    const mx = ev.clientX - r.left, my = ev.clientY - r.top, p = state.zoom;
    state.zoom = Math.max(0.3, Math.min(1.6, state.zoom * (ev.deltaY < 0 ? 1.09 : 0.91)));
    state.pan.x = mx - ((mx - state.pan.x) / p) * state.zoom;
    state.pan.y = my - ((my - state.pan.y) / p) * state.zoom;
    applyCanvasTransform(); renderEdges();
  }, { passive: false });

  // Keyboard shortcuts
  $('#undoBtn').addEventListener('click', undo);
  $('#redoBtn').addEventListener('click', redo);
  window.addEventListener('keydown', (ev) => {
    const inF = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === 'z' && !ev.shiftKey && !inF) { ev.preventDefault(); undo(); }
    else if (((mod && ev.key.toLowerCase() === 'y') || (mod && ev.shiftKey && ev.key.toLowerCase() === 'z')) && !inF) { ev.preventDefault(); redo(); }
    else if ((ev.key === 'Delete' || ev.key === 'Backspace') && !inF && state.activeView === 'canvas') { if (deleteSelectedEdge()) ev.preventDefault(); }
    else if (mod && ev.key === '0' && state.activeView === 'canvas') { ev.preventDefault(); state.pan = { x: 96, y: 18 }; state.zoom = 0.68; applyCanvasTransform(); renderEdges(); }
    else if (ev.key === 'Escape') {
      cancelWire();
      state.selectedEdge = null;
      ['#shotDetailModal', '#moduleDetailModal', '#cloudHubModal', '#anchorModal', '#settingsModal', '#exportModal'].forEach((sel) => $(sel)?.classList.add('hidden'));
      renderEdges();
    }
  });

  // Add modules & shots
  document.querySelectorAll('[data-add-asset]').forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.addAsset, meta = MODULE_META[t];
    const n = prompt(`新增${meta.label}模块名称：`, `${meta.label}${activeProject().assets.filter((x) => x.type === t).length + 1}`);
    if (!n?.trim()) return;
    addModule(t, n.trim()); renderAll(); toast(`已添加 ${meta.label} 模块：${n.trim()}`);
  }));
  $('#dockAddShotBtn').addEventListener('click', () => { const p = activeProject(); pushUndo(); p.shots.push(ensureShotShape(createEmptyShot(p.shots.length + 1))); scheduleSave(); renderAll(); });
  $('#addShotTableBtn').addEventListener('click', () => { const p = activeProject(); pushUndo(); p.shots.push(ensureShotShape(createEmptyShot(p.shots.length + 1))); scheduleSave(); renderAll(); });
  $('#zoomInBtn').addEventListener('click', () => { state.zoom = Math.min(1.6, state.zoom + 0.1); applyCanvasTransform(); renderEdges(); });
  $('#zoomOutBtn').addEventListener('click', () => { state.zoom = Math.max(0.3, state.zoom - 0.1); applyCanvasTransform(); renderEdges(); });
  $('#fitViewBtn').addEventListener('click', () => { state.pan = { x: 96, y: 18 }; state.zoom = 0.68; applyCanvasTransform(); renderEdges(); });
  $('#autoLayoutBtn').addEventListener('click', () => {
    const p = activeProject();
    let yLeft = 80, yMid = 60;
    p.assets.forEach((a) => {
      if (['character', 'scene', 'prop'].includes(a.type)) { a.canvasPos = { x: 400, y: yMid }; yMid += 210; }
      else { a.canvasPos = { x: 110, y: yLeft + 260 }; yLeft += 180; }
    });
    p.shots.forEach((s, i) => { s.canvasPos = { x: 760 + (i % 3) * 370, y: 60 + Math.floor(i / 3) * 410 }; });
    scheduleSave(); renderCanvas(); toast('已智能对齐画布');
  });

  // Bible
  [['#bibleStoryText', 'storyText'], ['#bibleGenre', 'genre'], ['#bibleStyle', 'visualStyle'], ['#bibleTone', 'colorTone'], ['#biblePov', 'povRule'], ['#bibleAspect', 'aspectRatio'], ['#bibleNeg', 'globalNegative'], ['#bibleStaticBase', 'staticBasePrompt'], ['#bibleDynamicBase', 'dynamicBasePrompt']].forEach(([sel, k]) => $(sel).addEventListener('input', (ev) => { activeProject().bible[k] = ev.target.value; scheduleSave(); }));
  $('#composeAllPromptsBtn').addEventListener('click', () => { scheduleSave(); renderAll(); toast('已刷新全部分镜提示词'); });
  $('#exportScriptInlineBtn').addEventListener('click', exportScriptMd);

  // Preview multitrack
  $('#thPrevBtn').addEventListener('click', () => { stopPreview(); advancePreview(-1); });
  $('#thNextBtn').addEventListener('click', () => { stopPreview(); advancePreview(1); });
  $('#thPlayBtn').addEventListener('click', () => {
    if (state.previewPlaying) stopPreview();
    else {
      state.previewPlaying = true; $('#thPlayBtn').textContent = '⏸ 暂停连播';
      const s = activeProject().shots[state.previewIdx];
      const bgmUrl = s?.bgmUrl || activeProject().audio?.bgmUrl;
      if (bgmUrl) { const bgm = $('#bgmPlayer'); bgm.src = bgmUrl; bgm.volume = Number($('#bgmVolume').value); bgm.play().catch(() => {}); }
      renderPreviewView();
    }
  });
  $('#bgmVolume').addEventListener('input', (ev) => { $('#bgmPlayer').volume = Number(ev.target.value); });
  $('#uploadBgmBtn').addEventListener('click', () => uploadMedia((url, fn) => { activeProject().audio.bgmUrl = url; activeProject().audio.bgmName = fn; scheduleSave(); renderPreviewView(); }, 'audio/*', 'bgm', 'BGM'));
  $('#clearBgmBtn').addEventListener('click', () => { activeProject().audio.bgmUrl = ''; activeProject().audio.bgmName = ''; $('#bgmPlayer').pause(); scheduleSave(); renderPreviewView(); });
  $('#uploadShotVoBtn').addEventListener('click', () => { const s = activeProject().shots[state.previewIdx]; uploadMedia((url, fn) => { s.voUrl = url; s.voName = fn; scheduleSave(); renderPreviewView(); }, 'audio/*', 'vo', s.code); });
  $('#uploadGlobalVoBtn').addEventListener('click', () => uploadMedia((url, fn) => { activeProject().audio.globalVoUrl = url; activeProject().audio.globalVoName = fn; scheduleSave(); renderPreviewView(); }, 'audio/*', 'vo', 'ALL'));
  $('#shotSubtitleInput').addEventListener('input', (ev) => { const s = activeProject().shots[state.previewIdx]; s.subtitleText = ev.target.value; scheduleSave(); const ov = $('#theaterSubtitleOverlay'); if (s.subtitleText.trim()) { ov.textContent = s.subtitleText; ov.classList.remove('hidden'); } else ov.classList.add('hidden'); });
  $('#uploadSrtBtn').addEventListener('click', () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.srt,.txt';
    inp.onchange = () => {
      const f = inp.files?.[0]; if (!f) return;
      const r = new FileReader(); r.onload = () => {
        const blocks = String(r.result).split(/\r?\n\r?\n/);
        const proj = activeProject();
        blocks.forEach((blk, i) => { const ls = blk.trim().split(/\r?\n/); if (ls.length >= 3 && proj.shots[i]) proj.shots[i].subtitleText = ls.slice(2).join(' '); });
        scheduleSave(); renderPreviewView(); toast(`已导入 ${blocks.length} 条字幕`);
      }; r.readAsText(f, 'utf-8');
    }; inp.click();
  });
  $('#exportSrtBtn').addEventListener('click', exportSrt);
  $('#thFlagIssueBtn').addEventListener('click', () => { activeProject().shots[state.previewIdx].status = '需修改'; scheduleSave(); renderAll(); toast('已标记需修改'); });
  $('#thEditShotBtn').addEventListener('click', () => openShotDetail(activeProject().shots[state.previewIdx].id));
  $('#cloudRenderMp4Btn').addEventListener('click', renderMp4OnCloud);
  $('#prevWebmBtn').addEventListener('click', exportWebm);
  $('#prevFfmpegBtn').addEventListener('click', exportFfmpegPs1);

  // Modals & Drawers
  $('#closeShotDetailBtn').addEventListener('click', (ev) => { ev.stopPropagation(); state.detailShotId = null; $('#shotDetailModal').classList.add('hidden'); });
  $('#shotDetailModal').addEventListener('click', (ev) => { if (ev.target === $('#shotDetailModal')) { state.detailShotId = null; $('#shotDetailModal').classList.add('hidden'); } });
  $('#closeModuleDetailBtn').addEventListener('click', (ev) => { ev.stopPropagation(); state.detailModuleId = null; $('#moduleDetailModal').classList.add('hidden'); });
  $('#moduleDetailModal').addEventListener('click', (ev) => { if (ev.target === $('#moduleDetailModal')) { state.detailModuleId = null; $('#moduleDetailModal').classList.add('hidden'); } });
  $('#closeAnchorModalBtn').addEventListener('click', () => $('#anchorModal').classList.add('hidden'));
  $('#skillsBtn').addEventListener('click', () => $('#skillsDrawer').classList.toggle('hidden'));
  $('#closeSkillsBtn').addEventListener('click', () => $('#skillsDrawer').classList.add('hidden'));
  $('#skillSearch').addEventListener('input', (ev) => { state.skillSearch = ev.target.value; renderSkills(); });
  $('#settingsBtn').addEventListener('click', () => { $('#cfgMode').value = state.config.mode; $('#cfgBaseUrl').value = state.config.baseUrl; $('#cfgApiKey').value = state.config.apiKey; $('#cfgImageModel').value = state.config.imageModel; $('#cfgVideoModel').value = state.config.videoModel; $('#cfgTextModel').value = state.config.textModel; $('#settingsModal').classList.remove('hidden'); });
  $('#closeSettingsBtn').addEventListener('click', () => $('#settingsModal').classList.add('hidden'));
  $('#saveSettingsBtn').addEventListener('click', async () => {
    const next = { mode: $('#cfgMode').value, baseUrl: $('#cfgBaseUrl').value.trim(), apiKey: $('#cfgApiKey').value.trim(), imageModel: $('#cfgImageModel').value.trim(), videoModel: $('#cfgVideoModel').value.trim(), textModel: $('#cfgTextModel').value.trim() };
    await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
    state.config = next; updateModeDot(); $('#settingsModal').classList.add('hidden'); toast('配置已保存');
  });
  $('#exportBtn').addEventListener('click', () => $('#exportModal').classList.remove('hidden'));
  $('#closeExportBtn').addEventListener('click', () => $('#exportModal').classList.add('hidden'));
  $('#expJsonBtn').addEventListener('click', () => downloadFile(`${activeProject().name}.json`, JSON.stringify(activeProject(), null, 2), 'application/json'));
  $('#expMdBtn').addEventListener('click', exportScriptMd);
  $('#expSrtBtn').addEventListener('click', exportSrt);
  $('#expFfmpegBtn').addEventListener('click', exportFfmpegPs1);
  $('#expWebmBtn').addEventListener('click', exportWebm);
  $('#expSyncDirBtn').addEventListener('click', () => downloadProjectZip('all'));
  $('#expRenderMp4Btn').addEventListener('click', renderMp4OnCloud);
}

init();
