import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { scopeFor } from './relations.mjs';
import { classify, normalizeTarget } from './intake.mjs';
import { answer } from './assistant.mjs';
import { runCodex } from './codex-runner.mjs';
import { inspectTool, packageExtension } from './import-tool.mjs';
import { readAttachments } from './attachment-reader.mjs';
import { planToolDeletion, planTaskDeletion } from './tool-deletion.mjs';
import { extractPlan, planningIntent, validPlanDay } from './planning.mjs';
import { chooseStorageFolder, browseStorageFolders } from './folder-picker.mjs';
import {getAISettings,localAI,listLocalModels,testLocalModel,saveAISettings} from './ai-settings.mjs';
import {knowledgeSourceKey,needsKnowledgeAI} from './knowledge-state.mjs';
import {apiModelStatus,saveApiModel,apiJSON} from './api-model.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const storageConfig = path.resolve(process.env.RESOURCE_DESK_STORAGE_CONFIG || path.join(root,'.storage-location.json'));
const savedLocation = fs.existsSync(storageConfig) ? JSON.parse(fs.readFileSync(storageConfig,'utf8')).location : '';
let data = path.resolve(savedLocation || process.env.RESOURCE_DESK_DATA || path.join(root, 'data'));
let blobs = path.join(data, 'files');
let staging = path.join(data, 'capture-staging');
let db = path.join(data, 'records.json');
let storageMoving = false;
let aiConfigUpdating = false;
let activeWrites = 0;
fs.mkdirSync(blobs, { recursive: true });
fs.mkdirSync(staging, { recursive: true });
function canonicalLocation(location) {
  if (fs.existsSync(location)) return fs.realpathSync(location);
  const parent = path.dirname(location);
  if (parent === location) throw Error('目标磁盘不可用');
  return path.join(canonicalLocation(parent),path.basename(location));
}
function within(parent,location) {
  const relative = path.relative(parent,location);
  return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..'+path.sep));
}
async function relocateStorage(destination) {
  if (typeof destination !== 'string' || !path.isAbsolute(destination.trim())) throw Error('请输入主电脑上的绝对路径');
  const target = canonicalLocation(path.resolve(destination.trim()));
  const current = fs.realpathSync(data);
  if (!path.relative(current,target)) return {location:data,moved:false};
  if (within(current,target) || within(target,current)) throw Error('请使用与当前目录互不包含的位置');
  if (target === path.parse(target).root) throw Error('请选择磁盘下的独立文件夹');
  const ensureEmpty = () => {
    if (fs.existsSync(target) && (!fs.statSync(target).isDirectory() || fs.readdirSync(target).length)) throw Error('目标文件夹必须为空，以免覆盖已有数据');
  };
  ensureEmpty();
  const parent = path.dirname(target);
  fs.mkdirSync(parent,{recursive:true});
  const temporary = fs.mkdtempSync(path.join(parent,'.mw-storage-'));
  try {
    await fs.promises.cp(blobs,path.join(temporary,'files'),{recursive:true});
    await fs.promises.cp(staging,path.join(temporary,'capture-staging'),{recursive:true});
    if (fs.existsSync(db)) await fs.promises.copyFile(db,path.join(temporary,'records.json'));
    ensureEmpty();
    if (fs.existsSync(target)) fs.rmdirSync(target);
    fs.renameSync(temporary,target);
    const nextConfig = storageConfig + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(nextConfig,JSON.stringify({location:target},null,2),{flag:'wx'});
      fs.renameSync(nextConfig,storageConfig);
    } catch (error) {
      fs.rmSync(nextConfig,{force:true});
      throw Error('文件已复制，但设置未保存，工作台仍使用原位置：' + error.message);
    }
    data = target;
    blobs = path.join(data,'files');
    staging = path.join(data,'capture-staging');
    db = path.join(data,'records.json');
    return {location:data,previous:current,moved:true};
  } finally {
    if (path.dirname(temporary) === parent && path.basename(temporary).startsWith('.mw-storage-') && fs.existsSync(temporary)) {
      fs.rmSync(temporary,{recursive:true,force:true});
    }
  }
}
const stagedFiles = new Map();
const stagingLifetime = 24 * 60 * 60 * 1000;
function cleanStaging() {
  if (storageMoving) return;
  for (const entry of fs.readdirSync(staging,{withFileTypes:true})) {
    if (!entry.isFile() || !idPattern.test(entry.name)) continue;
    const location = path.join(staging,entry.name);
    try {
      if (Date.now()-fs.statSync(location).mtimeMs > stagingLifetime) {
        fs.rmSync(location,{force:true});
        stagedFiles.delete(entry.name);
      }
    } catch (error) { console.error('附件暂存清理：' + error.message); }
  }
}
const kinds = ['area','goal','inbox','project','knowledge','tool','release','output','schedule','checkin'];
const stages = ['待处理','进行中','已完成','已归档'];
const recordDates = {scheduled:'安排日期',startDate:'起始日期',endDate:'截止日期'};
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value && value.slice(0,4) !== '0000';
}
const alarmKey = item => (item.scheduled || item.startDate || item.endDate || '') + 'T' + (item.alarmTime || '');
const beijingDay = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
function planKnowledgeDeletion(records,input) {
  const {from,to} = input;
  for (const value of [from,to]) if (value && !validDate(value)) throw Error('删除日期无效');
  if (from && to && from > to) throw Error('结束日期不能早于开始日期');
  const ids = new Set(Array.isArray(input.ids) ? input.ids : []);
  const notes = records.filter(item => {
    if (item.kind !== 'knowledge') return false;
    if (!from && !to) return ids.has(item.id);
    const date = new Date(item.created);
    if (Number.isNaN(date.getTime())) return false;
    const day = beijingDay.format(date);
    return (!from || day >= from) && (!to || day <= to);
  });
  const selected = new Set();
  const byId = new Map(records.map(item=>[item.id,item]));
  const descendants = new Map();
  for (const item of records) {
    for (const source of new Set([item.parent,item.archiveSource])) {
      if (!source) continue;
      if (!descendants.has(source)) descendants.set(source,[]);
      descendants.get(source).push(item.id);
    }
  }
  for (const note of notes) {
    selected.add(note.id);
    if (byId.get(note.archiveSource)?.kind === 'inbox') selected.add(note.archiveSource);
  }
  for (const id of selected) {
    for (const child of descendants.get(id) ?? []) selected.add(child);
  }
  const removed = records.filter(item => selected.has(item.id));
  const survivors = records.filter(item => !selected.has(item.id));
  const retainedFiles = new Set(survivors.flatMap(item => item.files.map(file => file.id)));
  const orphaned = new Map(removed.flatMap(item => item.files).filter(file => !retainedFiles.has(file.id)).map(file => [file.id,file.name]));
  return {selected,removed,survivors,orphaned};
}
const idPattern = /^[a-f0-9-]{36}$/;
const port = Number(process.env.RESOURCE_DESK_PORT || 17656);
const origin = 'http://127.0.0.1:' + port;
const read = () => fs.existsSync(db) ? JSON.parse(fs.readFileSync(db, 'utf8')) : [];
const categoriesFor = records => records.filter(item => ['area','goal'].includes(item.kind))
  .map(({id,title,kind,parent}) => ({id,title,kind,parent}));
function assignCategory(records,classification) {
  const candidates = categoriesFor(records);
  const chosen = candidates.find(item => item.id === classification.targetId)
    || candidates.find(item => normalizeTarget(item.title) === normalizeTarget(classification.targetName));
  if (chosen) return {target:chosen,created:false};
  const now = new Date().toISOString();
  const target = { id:randomUUID(), kind:'area', title:classification.targetName, status:'待处理', notes:'', tags:'',
    parent:'', goals:[], files:[], created:now, updated:now };
  records.push(target);
  return {target,created:true};
}
function save(records) {
  const temp = db + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(records, null, 2));
  fs.renameSync(temp, db);
}
function saveToolImport(metadata, key, local, attachment, scheduled = '') {
  const records = read();
  const now = new Date().toISOString();
  const base = { tags:'', notes:metadata.notes, link:'', goals:[], files:[], created:now, updated:now };
  const title = normalizeTarget(metadata.title);
  let tool = records.find(item => item.kind === 'tool' && (item.importKeys ?? []).includes(key));
  tool ??= records.find(item => item.kind === 'tool' && normalizeTarget(item.title) === title);
  let project = records.find(item => item.kind === 'project' && item.id === tool?.parent)
    || records.find(item => item.kind === 'project' && normalizeTarget(item.title) === title);
  const projectCreated = !project;
  if (!project) {
    project = { ...base, id:randomUUID(), kind:'project', title:metadata.title, status:'进行中', parent:'' };
    records.push(project);
  }
  if (!tool) {
    tool = { ...base, id:randomUUID(), kind:'tool', title:metadata.title, status:'已完成', parent:project.id, files:[] };
    records.push(tool);
  }
  const duplicate = (tool.importKeys ?? []).includes(key);
  tool.importKeys = [...new Set([...(tool.importKeys ?? []),key])];
  tool.parent = project.id;
  tool.local ||= local;
  tool.notes ||= metadata.notes;
  tool.updated = now;
  if (scheduled) {
    tool.scheduled = scheduled;
    project.scheduled ||= scheduled;
  }
  let release;
  if (metadata.version) {
    tool.version ||= metadata.version;
    release = records.find(item => item.kind === 'release' && item.parent === tool.id &&
      item.version?.replace(/^v/i,'') === metadata.version.replace(/^v/i,''));
    if (!release) {
      release = { ...base, id:randomUUID(), kind:'release', title:tool.title, status:'已完成', parent:tool.id, version:metadata.version, files:[] };
      records.push(release);
    }
  }
  if (attachment && !duplicate) (release ?? tool).files.push(attachment);
  save(records);
  return {tool,project,release,projectCreated,duplicate};
}
function knowledgeArchive(records,input,classification = input) {
  const existing = records.find(item => item.kind === 'knowledge' && (item.archiveSource === input.id || item.parent === input.id));
  if (existing) {
    const ids = new Set(existing.files.map(file => file.id));
    existing.files.push(...input.files.filter(file => !ids.has(file.id)));
    if (existing.archiveSource) return existing;
  }
  const now = new Date().toISOString();
  const category = records.find(item => item.id === (input.goals?.[0] || input.parent));
  const folder = ['area','goal'].includes(category?.kind) ? '收件归档/' + category.title.replaceAll('/','／') : '收件归档';
  const note = existing || { id:randomUUID(), kind:'knowledge', status:'已归档', title:input.title, notes:input.notes ?? '', link:input.link ?? '', folder,
    tags:input.tags ?? '', parent:input.id, goals:input.goals ?? [], files:[...input.files], created:now, updated:now };
  note.archiveSource = input.id;
  note.archiveSummary = input.files.length && !input.notes?.trim() ? '' :
    classification.summary || (input.notes || input.link || input.title).replace(/\s+/g,' ').trim().slice(0,180);
  note.expansion = input.files.length ? '' : classification.expansion ?? '';
  note.expansionStatus = note.expansion ? 'ready' : 'pending';
  if (!existing) records.push(note);
  return note;
}
const expanding = new Set();
const recognitionKey = files => files.map(file=>file.id).sort().join('/');
const pendingArchives = records => records.filter(item => needsKnowledgeAI(item,records));
const expansionEngine = () => localAI().model ? 'ollama' : 'codex';
let expansionBatch = null;
const pendingPlans = records => records.filter(item=>item.kind === 'inbox' && item.planError && !item.planCount);
const expansionOverview = () => {
  const records = read();
  return {engine:expansionBatch?.running ? expansionBatch.engine : expansionEngine(),
    pending:pendingArchives(records).length + pendingPlans(records).length,batch:expansionBatch};
};
async function retryPlan(id) {
  const source = record(read(),id);
  const referenceDay = source.planReferenceDay || new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',
    year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(source.created));
  const plan = await extractPlan(source.notes,referenceDay);
  if (!plan.tasks.length) throw Error('计划仍缺少可识别的日期，请补充原文');
  const latest = read();
  const current = record(latest,id);
  if (current.notes !== source.notes) throw Error('计划原文已修改，请重新整理');
  if (current.planCount) return;
  const now = new Date().toISOString();
  for (const task of plan.tasks) latest.push({...task,id:randomUUID(),kind:'schedule',status:'待处理',
    parent:id,goals:current.goals || [],files:[],tags:'工作计划',created:now,updated:now});
  current.planCount = plan.tasks.length;
  current.planError = '';
  current.planUnresolved = plan.unresolved;
  current.updated = now;
  save(latest);
}
async function expandArchive(id,engine = expansionEngine()) {
  if (expanding.has(id)) throw Error('AI 拓展正在处理，请稍后查看');
  const records = read();
  const note = record(records,id);
  if (note.kind !== 'knowledge') throw Error('请选择知识笔记');
  const fingerprint = recognitionKey(note.files);
  const sourceKey = knowledgeSourceKey(note,records);
  if (!needsKnowledgeAI(note,records)) return note;
  const source = note.archiveSource ? record(records,note.archiveSource) : note;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'mw-recognition-'));
  expanding.add(id);
  try {
    const attachments = await readAttachments(note.files,blobs,temp);
    if (note.files.length && !attachments.source.length) throw Error('附件没有可用识别内容：' + attachments.warnings[0]);
    const perFile = Math.max(500,Math.floor(27000/Math.max(1,attachments.source.length)));
    const material = [[...new Set([source.notes,source.link,note.notes,note.link].filter(Boolean))].join('\n\n') || source.title,
      ...attachments.source.map(file=>file.name + (file.text ? ' 的提取内容：\n' + file.text.slice(0,perFile) : '：请识别随附画面。')),
      ...(attachments.warnings.length ? ['未完整识别：' + attachments.warnings.join('；')] : [])].join('\n\n').slice(0,44000);
    let result;
    if (engine === 'codex') {
      const draft = await runCodex('根据原文、提取文本、语音转写和随附画面整理这条知识。先识别画面中与主题有关的文字和事实，再在 summary 归纳要点，在 content 写拓展建议。视频图像只是若干抽样帧。仅有分享链接时说明未读取链接正文。不要依据文件名编造内容。',[],
        [{title:source.title,excerpt:material}],{images:attachments.views,summarize:true});
      result = {summary:draft.summary,expansion:draft.content};
    } else {
      const images = attachments.views.map(image=>fs.readFileSync(image.path).toString('base64'));
      const labels = attachments.views.map(image=>image.label).join('；');
      result = await classify(material + (labels ? '\n画面顺序：' + labels : ''),categoriesFor(records),true,images);
      if (result.mode !== 'ai') throw Error('本地 AI 模型未连接，请检查 Ollama 后重试');
    }
    if (!result.expansion) throw Error('AI 未返回拓展内容，请稍后重试');
    const latest = read();
    const current = record(latest,id);
    if (knowledgeSourceKey(current,latest) !== sourceKey) throw Error('原文或附件已变更，请重新整理');
    current.archiveSummary = result.summary || current.archiveSummary;
    current.expansion = result.expansion;
    current.expansionStatus = 'ready';
    current.recognitionKey = fingerprint;
    current.aiSourceKey = sourceKey;
    current.attachmentWarnings = attachments.warnings;
    current.updated = new Date().toISOString();
    const meeting = latest.find(item=>item.id === current.memoSource);
    if (meeting) {
      meeting.meetingSummary = current.archiveSummary;
      meeting.meetingExpansion = current.expansion;
      meeting.updated = current.updated;
    }
    save(latest);
    return current;
  } finally {
    expanding.delete(id);
    if (path.dirname(temp) === os.tmpdir() && path.basename(temp).startsWith('mw-recognition-')) fs.rmSync(temp,{recursive:true,force:true});
  }
}
function startExpansionBatch() {
  if (expansionBatch?.running) return expansionOverview();
  const records = read();
  const jobs = [...pendingPlans(records).map(item=>({id:item.id,plan:true})),
    ...pendingArchives(records).map(item=>({id:item.id,plan:false}))];
  if (!jobs.length) return expansionOverview();
  const job = {engine:expansionEngine(),running:true,total:jobs.length,done:0,failed:0,error:''};
  expansionBatch = job;
  void (async () => {
    try {
      for (const task of jobs) {
        try {
          if (task.plan) await retryPlan(task.id);
          else await expandArchive(task.id,job.engine);
          job.done++;
        }
        catch (error) {
          job.failed++;
          job.error = error.message;
          if (/未连接|找不到 Codex|CLI 执行失败|响应超时|正在处理/.test(job.error)) break;
        }
      }
    } finally { job.running = false; }
  })();
  return expansionOverview();
}
function json(res, value, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) throw Error('记录文本超过 2 MB');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks));
}
function record(records, id) {
  const item = records.find(entry => entry.id === id);
  if (!item) throw Error('记录不存在');
  return item;
}
const mime = { '.mp4':'video/mp4', '.webm':'video/webm', '.mov':'video/quicktime', '.m4v':'video/mp4', '.mp3':'audio/mpeg', '.wav':'audio/wav',
  '.m4a':'audio/mp4', '.aac':'audio/aac', '.flac':'audio/flac', '.ogg':'audio/ogg', '.opus':'audio/ogg',
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.gif':'image/gif', '.bmp':'image/bmp', '.avif':'image/avif' };
function attachmentName(req) {
  const name = decodeURIComponent(req.headers['x-filename'] || '').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,180).replace(/[. ]+$/,'');
  if (!name || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw Error('文件名无效');
  return name;
}
function captureMaterial(text,files = []) {
  return [text,files.length ? '附件名称（仅文件名，未解析文件内容）：' + files.map(file => file.name).join('、') : ''].filter(Boolean).join('\n\n');
}
function captureResponse(records,item,target,created = false) {
  const category = target ?? records.find(record => record.id === (item.goals?.[0] || item.parent));
  return {...item,target:category?.id,targetTitle:category?.title,targetCreated:created,
    archiveId:records.find(record => record.archiveSource === item.id)?.id};
}
const disposition = name => "attachment; filename*=UTF-8''" + encodeURIComponent(name).replace(/'/g,'%27');
function file(req, res, location, name) {
  const size = fs.statSync(location).size;
  const type = mime[path.extname(name).toLowerCase()];
  const headers = { 'Content-Type':type || 'application/octet-stream', 'Accept-Ranges':'bytes' };
  if (!type || new URL(req.url, origin).searchParams.has('download')) headers['Content-Disposition'] = disposition(name);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    if (start > end) { res.writeHead(416, { 'Content-Range':'bytes */' + size }); return res.end(); }
    res.writeHead(206, { ...headers, 'Content-Range':`bytes ${start}-${end}/${size}`, 'Content-Length':end-start+1 });
    return pipeline(fs.createReadStream(location, { start, end }), res);
  }
  res.writeHead(200, { ...headers, 'Content-Length':size });
  return pipeline(fs.createReadStream(location), res);
}
function safeName(value) {
  const name = value.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().slice(0,100).replace(/[. ]+$/,'');
  return !name || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? '_' + name : name;
}
async function exportZip(req, res, records, id, source, vault = false) {
  const rootRecord = id ? record(records, id) : null;
  const scoped = rootRecord && ['goal','area'].includes(rootRecord.kind);
  let selected = records;
  if (vault) selected = records.filter(item => item.kind === 'knowledge');
  else if (scoped) selected = scopeFor(records, id);
  else if (rootRecord) selected = records.filter(item => item.id === id || rootRecord.kind === 'tool' && item.kind === 'release' && item.parent === id);
  const entries = selected.map(item => ({ ...item, files:item.files.filter(f => source || f.role !== '源码') }));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'resource-desk-'));
  try {
    const folderName = vault ? '知识库' : '资源包';
    const project = path.join(temp, folderName);
    fs.mkdirSync(path.join(project, 'files'), { recursive:true });
    fs.writeFileSync(path.join(project, 'records.json'), JSON.stringify(entries, null, 2));
    const counts = { area:'领域', goal:'目标', inbox:'输入', project:'项目', knowledge:'知识', tool:'工具', release:'版本', output:'成果', schedule:'日程', checkin:'打卡' };
    const notes = scoped ? ['# 复盘 · ' + rootRecord.title, '', ...Object.entries(counts).map(([kind,label]) => '- ' + label + '：' + entries.filter(item => item.kind === kind).length), ''] : [];
    const used = new Set();
    for (const item of entries) {
      if (vault) {
        const folder = (item.folder ?? '').split('/').filter(Boolean).map(safeName);
        const title = safeName(item.title);
        let name = [...folder,title + '.md'].join('/');
        if (used.has(name.toLowerCase())) name = [...folder,title + ' ' + item.id + '.md'].join('/');
        used.add(name.toLowerCase());
        const destination = path.join(project,name);
        fs.mkdirSync(path.dirname(destination),{ recursive:true });
        const links = item.files.map(f => {
          const target = path.relative(path.dirname(destination),path.join(project,'files',f.id,f.name)).split(path.sep).map(encodeURIComponent).join('/');
          return '- [附件 ' + f.name.replace(/[\[\]]/g,'_') + '](' + target + ')';
        });
        const summary = item.archiveSummary ? '## 内容归纳\n\n' + item.archiveSummary + '\n\n' : '';
        const expansion = item.expansion ? '\n\n## AI 拓展\n\n' + item.expansion : '';
        fs.writeFileSync(destination,summary + item.notes + expansion + (links.length ? '\n\n' + links.join('\n') + '\n' : ''));
      }
      const parent = records.find(entry => entry.id === item.parent);
      const goals = (item.goals ?? []).map(goal => records.find(entry => entry.id === goal)?.title).filter(Boolean);
      notes.push('## ' + item.title + (item.version ? ' · ' + item.version : ''),
        counts[item.kind] + ' · ' + item.status,
        ...Object.entries(recordDates).filter(([key]) => item[key]).map(([key,label]) => label + '：' + item[key]),
        item.scheduleTime ? '日程时间：' + item.scheduleTime : '',
        item.endTime ? '截止时间：' + item.endTime : '',
        item.alarmTime ? '闹钟时间：' + item.alarmTime + '（北京时间）' : '',
        item.checkinCategory ? '打卡类别：' + item.checkinCategory : '',
        parent ? '关联：' + parent.title : '',
        goals.length ? '目标：' + goals.join('、') : '',
        item.archiveSummary ? '### 内容归纳\n\n' + item.archiveSummary : '', item.notes, item.expansion ? '### AI 拓展\n\n' + item.expansion : '', item.link, ...item.files.map(f => '- ' + f.role + '：' + f.name + '（files/' + f.id + '/' + f.name + '）'), '');
      for (const f of item.files) {
        const folder = path.join(project, 'files', f.id);
        fs.mkdirSync(folder,{recursive:true});
        fs.copyFileSync(path.join(blobs, f.id), path.join(folder, f.name));
      }
    }
    if (!vault) fs.writeFileSync(path.join(project,scoped ? '目标复盘.md' : '说明.md'), notes.join('\n'));
    const zip = path.join(temp,'export.zip');
    await promisify(execFile)('tar.exe', ['-a','-cf',zip,'-C',temp,folderName]);
    await file(req,res,zip,vault ? 'Markdown 知识库.zip' : id ? '资源分享包.zip' : '资源备份.zip');
  } finally { fs.rmSync(temp, { recursive:true, force:true }); }
}

const server = http.createServer(async (req, res) => {
  let tracked = false;
  res.setHeader('X-Content-Type-Options','nosniff');
  try {
    if (req.headers.host !== '127.0.0.1:' + port) return json(res,{error:'请使用本机地址'},403);
    const url = new URL(req.url, origin);
    const [, section, action, id] = url.pathname.split('/');
    if (req.method === 'GET' && url.pathname === '/app.webmanifest') {
      res.setHeader('Content-Type','application/manifest+json; charset=utf-8');
      return res.end(fs.readFileSync(path.join(root,'app.webmanifest')));
    }
    if (req.method === 'GET' && /^\/assets\/workspace-(icon|192|512)\.png$/.test(url.pathname)) {
      const name = path.basename(url.pathname);
      return await file(req,res,path.join(root,'assets',name),name);
    }
    if (req.method === 'GET' && ['/assets/roboto.woff2','/assets/material-symbols.woff2'].includes(url.pathname)) {
      res.setHeader('Content-Type','font/woff2');
      return res.end(fs.readFileSync(path.join(root,'assets',path.basename(url.pathname))));
    }
    if (req.method === 'POST' && req.headers.origin !== origin) return json(res,{error:'请求来源无效'},403);
    if (section === 'api' && action === 'api-model-settings') {
      if (req.method === 'GET') return json(res,apiModelStatus());
      if (req.method === 'POST') return json(res,saveApiModel(await body(req)));
    }
    if (section === 'api' && action === 'api-model-test' && req.method === 'POST') {
      const draft = await apiJSON('返回 JSON {"reply":"模型连接成功"}',{configuration:await body(req)});
      if (typeof draft.reply !== 'string') throw Error('模型未返回有效测试回复');
      return json(res,{reply:draft.reply.slice(0,500)});
    }
    if (section === 'api' && action === 'ai-settings') {
      if (req.method === 'GET') return json(res,getAISettings());
      if (req.method === 'POST') {
        const input = await body(req);
        if (aiConfigUpdating || activeWrites || expanding.size || expansionBatch?.running) throw Error('AI 或记录正在处理中，请稍后保存模型配置');
        aiConfigUpdating = true;
        try { return json(res,await saveAISettings(input)); }
        finally { aiConfigUpdating = false; }
      }
    }
    if (section === 'api' && action === 'ai-models' && req.method === 'POST') return json(res,await listLocalModels(await body(req)));
    if (section === 'api' && action === 'ai-test' && req.method === 'POST') return json(res,await testLocalModel(await body(req)));
    if (section === 'api' && action === 'storage-folders' && req.method === 'POST') {
      const input = await body(req);
      return json(res,await browseStorageFolders(input.directory ?? ''));
    }
    if (section === 'api' && action === 'storage-picker' && req.method === 'POST') {
      return json(res,await chooseStorageFolder(data));
    }
    if (section === 'api' && action === 'storage-settings') {
      if (req.method === 'GET') return json(res,{location:data,moving:storageMoving});
      if (req.method === 'POST') {
        const {destination} = await body(req);
        if (storageMoving || activeWrites || expanding.size || expansionBatch?.running) throw Error('工作台正在处理数据，请稍后再切换存储位置');
        storageMoving = true;
        try { return json(res,await relocateStorage(destination)); }
        finally { storageMoving = false; }
      }
    }
    if (section === 'api' && req.method === 'POST') {
      if (aiConfigUpdating) return json(res,{error:'正在保存模型配置，请稍后重试'},409);
      if (storageMoving) return json(res,{error:'正在切换存储位置，请稍后重试'},409);
      activeWrites++;
      tracked = true;
    }
    if (req.method === 'GET' && ['/', '/app.js', '/style.css', '/relations.mjs', '/notes.mjs', '/continuous-voice.mjs', '/vendor/markdown-it.esm.min.mjs'].includes(url.pathname)) {
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      res.setHeader('Content-Type', (name === 'index.html' ? 'text/html' : name === 'style.css' ? 'text/css' : 'text/javascript') + '; charset=utf-8');
      return res.end(fs.readFileSync(path.join(root,name)));
    }
    if (section !== 'api') return json(res,{error:'找不到页面'},404);
    if (req.method === 'GET') {
      const records = read();
      if (action === 'records') return json(res,records);
      if (action === 'expand-batch') return json(res,expansionOverview());
      if (action === 'export') return await exportZip(req,res,records,id,url.searchParams.has('source'));
      if (action === 'vault') return await exportZip(req,res,records,null,url.searchParams.has('source'),true);
      if (action === 'files' && idPattern.test(id)) {
        const info = records.flatMap(item => item.files).find(f => f.id === id);
        if (info) return await file(req,res,path.join(blobs,id),info.name);
      }
    }
    if (req.method === 'POST' && action === 'capture-upload') {
      const name = attachmentName(req);
      const kind = mime[path.extname(name).toLowerCase()]?.split('/')[0];
      const asset = { id:randomUUID(), name, role:({image:'图片',audio:'音频',video:'视频'})[kind] || '附件' };
      const destination = path.join(staging,asset.id);
      try {
        await pipeline(req,fs.createWriteStream(destination,{flags:'wx'}));
        stagedFiles.set(asset.id,asset);
        return json(res,{id:asset.id});
      } catch (error) { fs.rmSync(destination,{force:true}); throw error; }
    }
    if (req.method === 'POST' && action === 'capture') {
      const input = await body(req);
      const text = typeof input.text === 'string' ? input.text : '';
      const ids = [...new Set(Array.isArray(input.uploads) ? input.uploads : [])];
      if (ids.length > 20) throw Error('一次最多添加 20 个附件');
      if ((!text.trim() && !ids.length) || text.length > 12000) throw Error('请输入内容或添加附件，文字最多 12000 字');
      const recordsBefore = read();
      const existing = recordsBefore.find(item => item.kind === 'inbox' && item.captureId && item.captureId === input.captureId);
      if (existing) return json(res,captureResponse(recordsBefore,existing));
      const files = ids.map(id => stagedFiles.get(id));
      if (files.some(file => !file)) throw Error('暂存附件已过期，请重新发送');
      const material = captureMaterial(text,files);
      const categories = categoriesFor(recordsBefore);
      if (input.categoryId && !categories.some(item => item.id === input.categoryId)) throw Error('所选分类无效');
      const classification = await classify(material,categories,!files.length);
      let planning;
      let planError = '';
      let planReferenceDay = '';
      if (input.plan === true || planningIntent(text)) {
        const referenceDay = validPlanDay(input.referenceDay) ? input.referenceDay :
          new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
        planReferenceDay = referenceDay;
        try { planning = await extractPlan(text,referenceDay,input.plan === true && validPlanDay(input.referenceDay)); }
        catch (error) { planError = '计划未排入日历：' + error.message; }
      }
      const { title, category, summary, tags, mode } = classification;
      const records = read();
      const committed = records.find(item => item.kind === 'inbox' && item.captureId && item.captureId === input.captureId);
      if (committed) return json(res,captureResponse(records,committed));
      if (ids.some(id => !stagedFiles.has(id))) throw Error('暂存附件已过期，请重新发送');
      const manual = input.categoryId ? categoriesFor(records).find(item => item.id === input.categoryId) : null;
      if (input.categoryId && !manual) throw Error('所选分类无效');
      const {target,created} = manual ? {target:manual,created:false} : assignCategory(records,classification);
      const now = new Date().toISOString();
      const item = { id:randomUUID(), kind:'inbox', status:'待处理', title:!text.trim() && mode !== 'ai' ? files[0].name : title, category, summary, mode, manualCategory:Boolean(manual),
        captureId:typeof input.captureId === 'string' && idPattern.test(input.captureId) ? input.captureId : '',
        notes:text, tags:tags.join(' '), parent:target?.kind === 'area' ? target.id : '', goals:target?.kind === 'goal' ? [target.id] : [], files, created:now, updated:now };
      records.push(item);
      item.planError = planError;
      item.planReferenceDay = planReferenceDay;
      item.planUnresolved = planning?.unresolved || [];
      item.planCount = planning?.tasks.length || 0;
      for (const task of planning?.tasks || []) {
        records.push({...task,id:randomUUID(),kind:'schedule',status:'待处理',parent:item.id,
          goals:item.goals,files:[],tags:'工作计划',created:now,updated:now});
      }
      knowledgeArchive(records,item,classification);
      const promoted = [];
      try {
        for (const id of ids) {
          fs.renameSync(path.join(staging,id),path.join(blobs,id));
          promoted.push(id);
        }
        save(records);
      } catch (error) {
        for (const id of promoted) fs.renameSync(path.join(blobs,id),path.join(staging,id));
        throw error;
      }
      for (const id of ids) stagedFiles.delete(id);
      return json(res,captureResponse(records,item,target,created));
    }
    if (req.method === 'POST' && action === 'task-memo') {
      const input = await body(req);
      if (typeof input.text !== 'string' || input.text.length > 12000) throw Error('记录最多 12000 字');
      const records = read();
      const task = record(records,id);
      if (!['schedule','project'].includes(task.kind)) throw Error('请选择日程或任务');
      if (input.expected !== (task.meetingNotes || '')) throw Error('记录已被其他设备修改，请重新打开任务后合并内容');
      const now = new Date().toISOString();
      task.meetingNotes = input.text;
      task.meetingSummary = '';
      task.meetingExpansion = '';
      task.updated = now;
      let note = records.find(item=>item.kind === 'knowledge' && item.memoSource === id);
      if (note || input.text.trim()) {
        if (!note) {
          note = {id:randomUUID(),kind:'knowledge',status:'待处理',title:task.title + ' · 会议记录与备忘录',
            parent:id,memoSource:id,files:[],goals:task.goals || [],tags:'会议记录 备忘录',created:now};
          records.push(note);
        }
        note.notes = input.text;
        note.expansionStatus = 'pending';
        note.archiveSummary = '';
        note.expansion = '';
        note.updated = now;
      }
      save(records);
      return json(res,task);
    }
    if (req.method === 'POST' && action === 'expand-batch') return json(res,startExpansionBatch());
    if (req.method === 'POST' && ['delete-knowledge','delete-tool','delete-task'].includes(action)) {
      const input = await body(req);
      const planner = {'delete-tool':planToolDeletion,'delete-task':planTaskDeletion,'delete-knowledge':planKnowledgeDeletion}[action];
      const plan = planner(read(),input);
      const summary = {records:plan.removed.map(({id,kind,title})=>({id,kind,title})),
        files:[...plan.orphaned.values()],fileIds:[...plan.orphaned.keys()]};
      if (input.confirm !== true) return json(res,summary);
      const expected = Array.isArray(input.expected) ? input.expected : [];
      const expectedFiles = new Set(Array.isArray(input.expectedFiles) ? input.expectedFiles : []);
      if (new Set(expected).size !== plan.selected.size || expected.some(id=>!plan.selected.has(id)) ||
        expectedFiles.size !== plan.orphaned.size || [...expectedFiles].some(id=>!plan.orphaned.has(id))) throw Error('关联资料已变更，请重新预览');
      if (!plan.removed.length) return json(res,summary);
      const survivors = plan.survivors.map(item => ({
        ...item,
        ...(item.goals ? {goals:item.goals.filter(id=>!plan.selected.has(id))} : {}),
        ...(item.sources ? {sources:item.sources.filter(id=>!plan.selected.has(id))} : {})
      }));
      save(survivors);
      let cleanupErrors = 0;
      for (const id of plan.orphaned.keys()) {
        if (!idPattern.test(id)) continue;
        try { fs.rmSync(path.join(blobs,id),{force:true}); }
        catch { cleanupErrors++; }
      }
      return json(res,{...summary,cleanupErrors});
    }
    if (req.method === 'POST' && action === 'expand') return json(res,await expandArchive(id));
    if (req.method === 'POST' && action === 'import-tool') {
      if (req.headers['x-filename']) {
        const scheduled = req.headers['x-scheduled'] || '';
        if (scheduled && !validDate(scheduled)) throw Error('安排日期无效');
        const name = decodeURIComponent(req.headers['x-filename']).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'');
        if (!name || name.length > 180 || !packageExtension(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw Error('请选择有效的 EXE、ZIP、MSI 或 7Z 文件');
        const attachment = { id:randomUUID(), name, role:'运行包' };
        const destination = path.join(blobs,attachment.id);
        const hash = createHash('sha256');
        const stream = new Transform({transform(chunk,encoding,callback) { hash.update(chunk); callback(null,chunk); }});
        let retained = false;
        try {
          await pipeline(req,stream,fs.createWriteStream(destination,{flags:'wx'}));
          if (!fs.statSync(destination).size) throw Error('请选择非空文件');
          const metadata = await inspectTool(destination,name);
          const result = saveToolImport(metadata,'upload:' + hash.digest('hex'),'',attachment,scheduled);
          retained = !result.duplicate;
          return json(res,result);
        } finally {
          if (!retained) fs.rmSync(destination,{force:true});
        }
      }
      const { local, scheduled = '' } = await body(req);
      if (scheduled !== '' && !validDate(scheduled)) throw Error('安排日期无效');
      if (typeof local !== 'string' || !path.isAbsolute(local.trim()) || !fs.existsSync(local.trim())) throw Error('请输入存在的本地项目目录或软件文件路径');
      const location = fs.realpathSync(local.trim());
      if (!fs.statSync(location).isDirectory() && !packageExtension(location)) throw Error('请选择项目目录、EXE、ZIP、MSI 或 7Z 文件');
      const metadata = await inspectTool(location,path.basename(location) || '本地项目');
      return json(res,saveToolImport(metadata,'path:' + location.toLowerCase(),location,undefined,scheduled));
    }
    if (req.method === 'POST' && action === 'assist') {
      const input = await body(req);
      const request = typeof input.text === 'string' ? input.text.trim() : '';
      if (!request || request.length > 12000) throw Error('请输入 1 到 12000 字');
      const history = (Array.isArray(input.history) ? input.history : []).slice(-6)
        .filter(item => item && ['user','assistant'].includes(item.role) && typeof item.content === 'string')
        .map(item => ({ role:item.role, content:item.content.slice(0,2400) }));
      const context = history.filter(item => item.role === 'user').map(item => item.content).join('\n').slice(-2400);
      const classification = await classify(request + (context ? '\n近期主题：' + context : ''),categoriesFor(read()));
      const records = read();
      const {target,created} = assignCategory(records,classification);
      if (created) save(records);
      const scope = new Set(scopeFor(records,target.id).map(item => item.id));
      const result = await answer(records,request,history,scope,input.engine);
      return json(res,{...result,target:target.id,targetTitle:target.title,targetCreated:created});
    }
    if (req.method === 'POST' && action === 'daily') {
      const { day } = await body(req);
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0,10) !== day) throw Error('请选择有效日期');
      const records = read();
      const existing = records.find(item => item.kind === 'knowledge' && item.day === day);
      if (existing) return json(res,existing);
      const now = new Date().toISOString();
      const item = { id:randomUUID(), kind:'knowledge', status:'待处理', title:day, folder:'每日笔记', day,
        tags:'日记', notes:'## 今日记录\n\n## 收集与产出\n\n## 复盘\n\n', parent:'', goals:[], files:[], created:now, updated:now };
      save([...records,item]);
      return json(res,item);
    }
    if (req.method === 'POST' && action === 'alarm-dismiss') {
      const { key } = await body(req);
      const records = read();
      const item = record(records,id);
      if (item.kind !== 'schedule' || !item.alarmTime || alarmKey(item) !== key) throw Error('闹钟已变更');
      item.alarmDismissed = key;
      save(records);
      return json(res,item);
    }
    if (req.method === 'POST' && action === 'records') {
      const input = await body(req);
      const records = read();
      const old = id ? record(records,id) : null;
      const item = { id:old?.id || randomUUID(), files:old?.files || [], created:old?.created || new Date().toISOString(), updated:new Date().toISOString() };
      for (const key of ['title','kind','status','tags','notes','link','local','parent','version']) item[key] = String(input[key] || '').trim();
      for (const key of ['category','summary','mode']) if (old?.[key]) item[key] = old[key];
      for (const key of ['archiveSource','archiveSummary','expansion','expansionStatus','recognitionKey','attachmentWarnings','importKeys','captureId','manualCategory','planError','planReferenceDay','planCount','planUnresolved','meetingNotes','memoSource','meetingSummary','meetingExpansion','aiSourceKey']) if (old?.[key] !== undefined) item[key] = old[key];
      item.sources = Array.isArray(input.sources)
        ? [...new Set(input.sources)].slice(0,5).filter(source => records.some(entry => entry.id === source && entry.kind === 'knowledge'))
        : old?.sources ?? [];
      if (old?.mode && String(input.notes ?? '').trim() === old.notes.trim()) item.notes = old.notes;
      for (const [key,label] of Object.entries(recordDates)) {
        item[key] = input[key] ?? old?.[key] ?? '';
        if (item[key] !== '' && !validDate(item[key])) throw Error(label + '无效');
      }
      if (item.startDate && item.endDate && item.endDate < item.startDate) throw Error('截止日期不能早于起始日期');
      if (item.kind === 'checkin') {
        item.checkinCategory = typeof input.checkinCategory === 'string' ? input.checkinCategory.trim().normalize('NFKC') : old?.checkinCategory ?? '';
        if (!item.checkinCategory || item.checkinCategory.length > 30 || !item.scheduled) throw Error('请填写打卡日期和类别（最多 30 字）');
        item.title ||= item.checkinCategory;
      }
      if (item.kind === 'schedule') {
        for (const [key,label] of [['scheduleTime','日程时间'],['endTime','截止时间'],['alarmTime','闹钟时间']]) {
          item[key] = input[key] ?? old?.[key] ?? '';
          if (item[key] !== '' && (typeof item[key] !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item[key]))) throw Error(label + '无效');
        }
        if ((item.scheduleTime || item.alarmTime) && !(item.scheduled || item.startDate || item.endDate)) throw Error('请为日程填写日期');
        if (item.endTime && !(item.endDate || item.startDate || item.scheduled)) throw Error('请为截止时间填写日期');
        if (item.scheduleTime && item.endTime && (item.startDate || item.scheduled) &&
          (item.endDate || item.startDate || item.scheduled) + 'T' + item.endTime <
          (item.startDate || item.scheduled) + 'T' + item.scheduleTime) throw Error('截止时间不能早于起始时间');
        if (old?.alarmDismissed && alarmKey(item) === alarmKey(old)) item.alarmDismissed = old.alarmDismissed;
      }
      if (item.kind === 'knowledge') {
        item.notes = String(input.notes || '');
        item.folder = String(input.folder ?? old?.folder ?? '').split('/').map(part => part.trim()).filter(Boolean).join('/');
        if (item.folder.length > 200) throw Error('目录路径过长');
        const priorPath = old?.folder ? old.folder + '/' + old.title : old?.title;
        const currentPath = item.folder ? item.folder + '/' + item.title : item.title;
        const aliases = [...(old?.aliases ?? [])];
        if (old && old.title !== item.title) aliases.push(old.title);
        if (priorPath && priorPath !== currentPath) aliases.push(priorPath);
        item.aliases = [...new Set(aliases)];
        if (old?.day) item.day = old.day;
      }
      if (!item.title || !kinds.includes(item.kind) || !stages.includes(item.status)) throw Error('填写标题，并选择有效的类型与状态');
      if (old && old.kind !== item.kind) throw Error('已有记录的类型不可更改');
      if (item.link && !/^https?:\/\//i.test(item.link)) throw Error('链接须以 http:// 或 https:// 开头');
      if (item.parent && (item.parent === item.id || !records.some(entry => entry.id === item.parent))) throw Error('关联记录无效');
      const parent = records.find(entry => entry.id === item.parent);
      if (item.kind === 'area' && parent) throw Error('领域必须位于目标树顶层');
      if (item.kind === 'goal' && !['area','goal'].includes(parent?.kind)) throw Error('目标需要归属领域或上级目标');
      item.goals = Array.isArray(input.goals) ? [...new Set(input.goals)] : old?.goals ?? [];
      if (item.goals.some(goal => !records.some(entry => entry.id === goal && entry.kind === 'goal'))) throw Error('关联目标无效');
      if (['area','goal'].includes(item.kind) && item.goals.length) throw Error('使用上级目标维护目标层级');
      const updated = old ? records.map(entry => entry.id === id ? item : entry) : [...records,item];
      const descendants = new Set(scopeFor(updated,item.id).map(entry => entry.id));
      if ([item.parent,...item.goals].some(link => descendants.has(link))) throw Error('关联会形成循环');
      if (item.kind === 'release' && (!item.version || !records.some(entry => entry.id === item.parent && entry.kind === 'tool'))) throw Error('版本需要关联工具并填写版本号');
      if (item.kind === 'release' && records.some(entry => entry.id !== item.id && entry.kind === 'release' && entry.parent === item.parent && entry.version === item.version)) throw Error('该工具已经登记此版本');
      if (item.kind === 'inbox') knowledgeArchive(updated,item);
      save(updated);
      return json(res,item);
    }
    if (req.method === 'POST' && action === 'files') {
      record(read(),id);
      const name = attachmentName(req);
      const role = decodeURIComponent(req.headers['x-role'] || '');
      if (!['附件','说明','演示视频','运行包','源码'].includes(role)) throw Error('附件类型无效');
      const f = { id:randomUUID(), name, role };
      const destination = path.join(blobs,f.id);
      try {
        await pipeline(req,fs.createWriteStream(destination,{ flags:'wx' }));
        const records = read();
        const item = record(records,id);
        item.files.push(f);
        item.updated = new Date().toISOString();
        const archived = records.find(entry => entry.archiveSource === item.id);
        if (archived) { archived.files.push(f); archived.updated = item.updated; }
        save(records);
      } catch (error) { fs.rmSync(destination,{ force:true }); throw error; }
      return json(res,f);
    }
    if (req.method === 'POST' && action === 'open') {
      const item = record(read(),id);
      if (!path.isAbsolute(item.local) || !fs.existsSync(item.local)) throw Error('本地路径不存在');
      if (!fs.statSync(item.local).isDirectory() && path.extname(item.local).toLowerCase() === '.exe') {
        const child = spawn(item.local,[],{ cwd:path.dirname(item.local), detached:true, stdio:'ignore' });
        await new Promise((resolve,reject) => { child.once('spawn',resolve); child.once('error',reject); });
        child.unref();
      } else {
        const location = fs.statSync(item.local).isDirectory() ? item.local : path.dirname(item.local);
        spawn('explorer.exe',[location],{ detached:true, stdio:'ignore' }).unref();
      }
      return json(res,{ok:true});
    }
    json(res,{error:'接口不存在'},404);
  } catch (error) {
    if (!res.headersSent) json(res,{error:error.message},400);
    else res.destroy();
  } finally { if (tracked) activeWrites--; }
});
server.listen(port,'127.0.0.1',() => {
  cleanStaging();
  setInterval(cleanStaging,stagingLifetime).unref();
  const records = read();
  const inputs = records.filter(item => item.kind === 'inbox');
  const alreadyArchived = records.filter(item => item.kind === 'knowledge' && item.archiveSource).length;
  const attachmentCount = () => records.reduce((total,item) => total+item.files.length,0);
  const previousAttachments = attachmentCount();
  for (const input of inputs) knowledgeArchive(records,input);
  if (records.filter(item => item.kind === 'knowledge' && item.archiveSource).length > alreadyArchived || attachmentCount() !== previousAttachments) save(records);
  console.log('个人资源工作台 ' + origin);
});

