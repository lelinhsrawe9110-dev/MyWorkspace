import {ContinuousVoice} from './continuous-voice.mjs';

import { scopeFor } from './relations.mjs';
import { renderNote, noteRefs, noteTags } from './notes.mjs';

const labels = { inbox:'收录', project:'项目列表', knowledge:'知识库', graph:'关系图', tool:'工具与版本', output:'成果输出', goals:'目标体系', home:'工作台', export:'备份与导出',models:'大模型设置' };
const names = { area:'领域', goal:'目标', inbox:'输入', project:'项目', knowledge:'知识', tool:'工具', release:'版本', output:'成果', schedule:'日程', checkin:'打卡' };
const icons = {home:'dashboard',inbox:'arrow_downward',project:'folder_open',knowledge:'description',graph:'account_tree',tool:'settings',output:'arrow_upward',goals:'calendar_month',export:'archive',models:'settings'};
const iconPaths = {
  dashboard:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  arrow_downward:'<path d="M12 3v12m-4-4 4 4 4-4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  folder_open:'<path d="M3 8V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v1M3 8h15a2 2 0 0 1 2 2l-2 9H4L2 10a2 2 0 0 1 1-2Z"/>',
  description:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Zm0 0v6h6M8 13h8M8 17h6"/>',
  account_tree:'<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5v5m-7 4v-4h14v4"/>',
  settings:'<path d="m9 3-.7 2.3-2 .9-2.2-.6-1.6 2.8 1.6 1.7v2.3l-1.6 1.7 1.6 2.8 2.2-.6 2 .9.7 2.3h3l.7-2.3 2-.9 2.2.6 1.6-2.8-1.6-1.7v-2.3l1.6-1.7-1.6-2.8-2.2.6-2-.9L12 3Z"/><circle cx="10.5" cy="11.5" r="3"/>',
  arrow_upward:'<path d="M12 16V3m-4 4 4-4 4 4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  calendar_month:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h3m4 0h3m-10 3h3"/>',
  archive:'<rect x="3" y="3" width="18" height="5" rx="1.5"/><path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8m-10 4h6"/>'
};
const icon = name => `<svg class="workspace-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.description}</svg>`;
const stages = ['待处理','进行中','已完成','已归档'];
const roles = ['附件','说明','演示视频','运行包','源码'];
const $ = selector => document.querySelector(selector);
const dialog = $('#dialog');
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const get = id => records.find(item => item.id === id);
const button = (text, action, id = '', css = '') => `<button type="button" class="${css}" data-action="${action}" data-id="${escape(id)}">${text}</button>`;
const option = (value, name, chosen) => `<option value="${escape(value)}" ${value === chosen ? 'selected' : ''}>${escape(name)}</option>`;
let records = [];
const mobileAccess = location.protocol === 'https:';
let page = 'inbox';
let filter = '';
let projectMenuOpen = false;
let toolQuery = '';
let graphId = 'all';
let graphMode = 'nebula';
let graphDepth = 2;
let graphScale = 1;
const orbitView = {yaw:0,pitch:0,x:0,y:0,mode:'rotate'};
let orbitDrag;
let ignoreOrbitClick = false;
let noteFolder = '';
const selectedNotes = new Set();
let pendingDeletion;
let tag = '';
let noteLinks = new Map();
let archiveSummaries = new Map();
let recordsById = new Map();
let captureText = '';
let captureCategory = '';
let captureResult;
let expansionStatus;
let expansionTimer;
let captureId = '';
let captureProgress = '';
const captureFiles = [];
let capturing = false;
let recognition;
let voiceForm = '';
const voiceLanguages = [
  ['zh-CN','普通话'],['yue-Hant-HK','粤语（香港）'],['zh-TW','国语（台湾）'],
  ['en-US','英语（美国）'],['en-GB','英语（英国）'],['ja-JP','日语'],['ko-KR','韩语'],
  ['fr-FR','法语'],['de-DE','德语'],['es-ES','西班牙语'],['ru-RU','俄语'],
  ['ar-SA','阿拉伯语'],['pt-BR','葡萄牙语'],['vi-VN','越南语'],['th-TH','泰语'],
  ['wu-CN','吴语／上海话（需引擎支持）'],['nan-TW','闽南语（需引擎支持）'],['hak-TW','客家话（需引擎支持）']
];
let voiceLanguage = 'zh-CN';
try {
  const saved = localStorage.getItem('mw-voice-language');
  if (voiceLanguages.some(([code])=>code === saved)) voiceLanguage = saved;
} catch {}
function voiceLanguageSelect() {
  return '<label class="voice-language" title="识别能力取决于浏览器或手机语音服务；不支持的方言请切换语言。">语言／方言<select data-voice-language aria-label="语音识别语言或方言"' + (recognition ? ' disabled' : '') + '>' + voiceLanguages.map(([code,label])=>option(code,label,voiceLanguage)).join('') + '</select></label>';
}
let selectedDay = '';
let calendarClick;
let calendarPlanDraft = '';
const taskMemoDrafts = new Map();
let checkinRange = '7';
const checkinPresets = ['运动','健康餐','学习','阅读','早睡','喝水','冥想','工作复盘'];
let outputDay = '';
let alarmAudio;
let displayedAlarms = '';
const announcedAlarms = new Set();
let outputText = '';
let answering = false;
const conversation = [];
const pad = value => String(value).padStart(2,'0');
function occursOn(item, day) {
  const {startDate,endDate,scheduled} = item;
  return scheduled === day || item.day === day || startDate === day || endDate === day ||
    Boolean(startDate && endDate && startDate < day && day < endDate);
}
function dateEntries(items) {
  return items.length ? `<ul class="calendar-entries">${items.map(item =>
    `<li><span class="pill">${names[item.kind]}</span> ${item.scheduleTime ? escape(item.scheduleTime + (item.endTime ? '–' + item.endTime : '')) + ' ' : ''}${button(escape(item.title),'view',item.id,'link')}${item.alarmTime ? ' <small class="muted">闹钟 ' + escape(item.alarmTime) + '</small>' : ''}</li>`).join('')}</ul>`
    : '<p class="muted">当天暂无记录</p>';
}
function taskActionChoices(id) {
  return button('已处理','task-processed',id) + button('未完成','task-unfinished',id) +
    button('删除','task-delete',id,'danger-button');
}
function taskActionsMenu(item) {
  return `<details class="task-actions-dropdown"><summary aria-label="${escape('更改状态或删除 ' + item.title)}" title="更改状态或删除">⋯</summary><div class="task-actions-menu">${taskActionChoices(item.id)}</div></details>`;
}
function calendarDayDialog(day) {
  openDialog(`<div class="row bar"><h2>${escape(day)}</h2>${button('关闭','close')}</div>
    <p class="muted calendar-clock">当前时间（北京时间） <time data-calendar-clock>${beijingTime()}</time></p>
    <div class="row day-actions">${button('记录笔记','calendar-note',day)}${button('登记项目','calendar-project',day)}
    ${button('存软件','calendar-tool',day)}${button('成果输出','calendar-output',day)}
    ${button('日程安排','calendar-add',day,'primary')}${button('打卡','checkin',day)}</div>
    ${dateEntries(records.filter(item => occursOn(item,day)))}
    <div class="row">${button(alarmAudio?.state === 'running' ? '提示音已启用' : '启用闹钟提示音','alarm-audio')}</div><p class="muted">闹钟按北京时间提醒，请保持工作台页面打开。</p>`);
}
const beijingClock = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const beijingTime = () => beijingClock.format(new Date());
function updateCalendarClock() {
  const time = beijingTime();
  for (const element of document.querySelectorAll('[data-calendar-clock]')) {
    if (element.textContent !== time) element.textContent = time;
  }
}
function checkinDialog(item) {
  const categories = [...new Set([...checkinPresets,...records.map(entry => entry.checkinCategory).filter(Boolean)])];
  openDialog(`<div class="row bar"><h2>${item.id ? '编辑打卡' : '打卡'}</h2>${button('关闭','close')}</div>
    <form id="record-form" data-id="${escape(item.id)}" data-checkin="true">
    <input type="hidden" name="kind" value="checkin"><input type="hidden" name="status" value="已完成">
    <div class="grid"><label>打卡日期<input type="date" name="scheduled" required value="${escape(item.scheduled)}"></label>
    <label>打卡类别<input name="checkinCategory" list="checkin-categories" required maxlength="30" value="${escape(item.checkinCategory)}" placeholder="选择或输入类别"></label>
    <datalist id="checkin-categories">${categories.map(name => option(name,name)).join('')}</datalist>
    <div class="row wide checkin-presets" aria-label="快捷类别">${categories.map((name,index) => button(escape(name),'checkin-category',String(index))).join('')}</div>
    <label class="wide">备注<textarea name="notes" placeholder="例如 跑步 30 分钟">${escape(item.notes)}</textarea></label></div>
    <button class="primary">保存打卡</button></form>`);
  $('#record-form').checkinCategories = categories;
}
function checkinChart() {
  const currentDay = today();
  const end = new Date(currentDay + 'T00:00:00Z');
  const days = 86400000;
  const key = date => date.toISOString().slice(0,10);
  const monthly = checkinRange === 'month';
  const weekly = checkinRange === 'week';
  const size = monthly || weekly ? 12 : Number(checkinRange);
  const buckets = Array.from({length:size},(_,index) => {
    const offset = index-size+1;
    if (monthly) {
      const y = end.getUTCFullYear(), m = end.getUTCMonth()+offset;
      const start = key(new Date(Date.UTC(y,m,1)));
      return {start,end:key(new Date(Date.UTC(y,m+1,0))),label:start.slice(2,7)};
    }
    const mondayOffset = weekly ? (end.getUTCDay()+6)%7 : 0;
    const start = new Date(end.getTime() + ((weekly ? 7 : 1)*offset-mondayOffset)*days);
    return {start:key(start),end:key(new Date(start.getTime()+(weekly ? 6 : 0)*days)),label:key(start).slice(5)};
  }).map(bucket => ({...bucket,counts:new Map(),total:0}));
  const categories = new Map();
  const allCategories = new Set();
  for (const item of records) {
    if (item.kind !== 'checkin' || !item.checkinCategory) continue;
    const category = item.checkinCategory;
    allCategories.add(category);
    if (item.scheduled > currentDay) continue;
    const bucket = buckets.find(period => period.start <= item.scheduled && item.scheduled <= period.end);
    if (!bucket) continue;
    bucket.counts.set(category,(bucket.counts.get(category) ?? 0)+1);
    bucket.total++;
    categories.set(category,(categories.get(category) ?? 0)+1);
  }
  const palette = ['#1a73e8','#188038','#a142f4','#b85c00','#007b83','#c5221f','#627a13','#4b5fc0'];
  const colors = new Map([...allCategories].sort((a,b)=>a.localeCompare(b,'zh-CN')).map((name,index)=>[name,palette[index%palette.length]]));
  const breakdown = [...categories].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],'zh-CN'));
  const categoryOrder = [...colors.keys()].filter(name=>categories.has(name));
  const total = [...categories.values()].reduce((sum,count) => sum+count,0);
  const peak = Math.max(1,...buckets.flatMap(bucket => [...bucket.counts.values()]));
  const width = Math.max(680,size*32);
  const left = 38, right = width-22, top = 22, bottom = 186;
  const step = (right-left)/(size-1);
  const x = index => left+index*step;
  const axisStep = Math.max(1,Math.ceil(peak/4));
  const axisMax = Math.ceil(peak/axisStep)*axisStep;
  const y = count => bottom-(bottom-top)*count/axisMax;
  const guides = Array.from({length:axisMax/axisStep+1},(_,index) => {
    const value = index*axisStep;
    return `<path class="trend-grid" d="M${left} ${y(value)}H${right}"/><text x="${left-8}" y="${y(value)+4}" text-anchor="end">${value}</text>`;
  }).join('');
  const lines = categoryOrder.map(name => {
    const values = buckets.map(bucket=>bucket.counts.get(name) ?? 0);
    const points = values.map((count,index)=>`${x(index)},${y(count)}`).join(' ');
    return `<g style="--series:${colors.get(name)}"><title>${escape(name)}</title><polyline points="${points}"/>${values.map((count,index)=>
      count > 0 ? `<circle cx="${x(index)}" cy="${y(count)}" r="4.5"/>` : '').join('')}</g>`;
  }).join('');
  const targets = buckets.map((bucket,index) => {
    const {start,end,label,counts,total} = bucket;
    const showTick = size < 30 || index % 5 === 0 || start === currentDay;
    const description = [start === end ? start : start + ' 至 ' + end,total + ' 次打卡',
      ...categoryOrder.filter(name=>counts.has(name)).map(name=>name + ' ' + counts.get(name) + ' 次')].join(' · ');
    const edge = index === 0 ? left-14 : x(index)-step/2;
    const next = index === size-1 ? right+14 : x(index)+step/2;
    return `${showTick ? `<text x="${x(index)}" y="210" text-anchor="middle">${label}</text>` : ''}
    <g class="checkin-point" role="button" tabindex="0" data-action="${start === end ? 'calendar-open' : 'checkin-period'}" data-id="${start === end ? start : start + '/' + end}" aria-label="${escape(description)}">
    <title>${escape(description)}</title><rect x="${edge}" y="${top-8}" width="${next-edge}" height="${bottom-top+16}"/></g>`;
  }).join('');
  const ranges = [['7','按天 · 最近 7 天'],['30','按天 · 最近 30 天'],['week','按周 · 最近 12 周'],['month','按月 · 最近 12 个月']];
  return `<section class="panel checkin-chart"><div class="row bar"><h2>打卡统计</h2><div class="row"><label>统计范围<select id="checkin-range">${ranges.map(([id,label])=>option(id,label,checkinRange)).join('')}</select></label>${button('今日打卡','checkin',currentDay,'primary')}</div></div>
    <p class="muted">共 ${total} 次 · 覆盖 ${categories.size} 个类别</p>
    ${total ? `<div class="checkin-trend"><svg class="checkin-lines" viewBox="0 0 ${width} 222" style="min-width:${width}px" aria-label="分类打卡趋势曲线">${guides}${lines}${targets}</svg></div>
      <ul class="checkin-breakdown" aria-label="各类别打卡次数">${breakdown.map(([name,count]) =>
        `<li style="--category:${colors.get(name)}"><span><i></i>${escape(name)}</span><progress max="${total}" value="${count}" aria-label="${escape(name)}"></progress><strong>${count} 次</strong></li>`).join('')}</ul>`
      : '<p class="muted">这段时间还没有打卡。</p>'}</section>`;
}
const alarmKey = item => (item.scheduled || item.startDate || item.endDate || '') + 'T' + (item.alarmTime || '');
async function enableAlarmAudio(showStatus = true) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) { if (showStatus) toast('当前浏览器仅显示闹钟提醒'); return; }
  alarmAudio ??= new Audio();
  await alarmAudio.resume();
  if (showStatus) toast('闹钟提示音已启用');
}
function checkAlarms() {
  const due = records.filter(item => item.kind === 'schedule' && item.alarmTime && !['已完成','已归档'].includes(item.status)
    && alarmKey(item) !== item.alarmDismissed && Date.parse(alarmKey(item) + ':00+08:00') <= Date.now());
  const alert = $('#alarms');
  const state = JSON.stringify(due.map(item => [item.id,alarmKey(item),item.title]));
  if (state !== displayedAlarms) {
    displayedAlarms = state;
    alert.hidden = !due.length;
    alert.innerHTML = due.length ? `<strong>日程闹钟</strong>${due.map(item =>
      `<div class="row bar">${button(escape(item.alarmTime + ' ' + item.title),'view',item.id,'link')}${button('知道了','alarm-dismiss',item.id)}</div>`).join('')}` : '';
  }
  const newAlarm = due.some(item => !announcedAlarms.has(item.id + alarmKey(item)));
  if (!newAlarm || alarmAudio?.state !== 'running') return;
  for (const item of due) announcedAlarms.add(item.id + alarmKey(item));
  for (let i = 0; i < 3; i++) {
    const tone = alarmAudio.createOscillator(), volume = alarmAudio.createGain();
    const start = alarmAudio.currentTime + i * .35;
    tone.frequency.value = i === 1 ? 660 : 880;
    volume.gain.setValueAtTime(.1,start);
    volume.gain.exponentialRampToValueAtTime(.001,start + .22);
    tone.connect(volume).connect(alarmAudio.destination);
    tone.start(start);
    tone.stop(start + .23);
  }
}
function calendar() {
  const currentDay = today();
  const active = selectedDay || currentDay;
  const [year,month] = active.split('-').map(Number);
  const first = new Date(Date.UTC(year,month - 1,1));
  const offset = (first.getUTCDay() + 6) % 7;
  const dateKey = date => date.toISOString().slice(0,10);
  const dated = records.filter(item => item.scheduled || item.day || item.startDate || item.endDate);
  const activeItems = dated.filter(item => occursOn(item,active));
  const tasks = activeItems.filter(item=>['schedule','project'].includes(item.kind));
  const pending = tasks.filter(item=>!['已完成','已归档'].includes(item.status));
  const todayTasks = dated.filter(item=>['schedule','project'].includes(item.kind) && occursOn(item,currentDay) && !['已完成','已归档'].includes(item.status));
  const cells = Array.from({length:42},(_,index) => {
    const date = new Date(Date.UTC(year,month-1,index-offset+1));
    const key = dateKey(date);
    const marked = dated.some(item => occursOn(item,key));
    const taskCount = dated.filter(item=>['schedule','project'].includes(item.kind) && occursOn(item,key) && !['已完成','已归档'].includes(item.status)).length;
    return `<button type="button" data-action="calendar-select" data-id="${key}" title="单击查看任务，双击打开当天" aria-label="${key}${taskCount ? ' 待办 ' + taskCount + ' 项' : marked ? ' 有记录' : ''}" aria-pressed="${active === key}" class="${date.getUTCMonth() !== month-1 ? 'outside' : ''} ${key === currentDay ? 'today' : ''} ${taskCount ? 'has-tasks' : ''}">${date.getUTCDate()}${taskCount ? '<small class="calendar-task-dot">' + taskCount + '</small>' : marked ? '<i></i>' : ''}</button>`;
  }).join('');
  return `<section class="panel calendar"><div class="row bar calendar-heading"><h2>日历</h2><span class="muted calendar-clock">北京时间 <time data-calendar-clock>${beijingTime()}</time></span></div><div class="row bar"><button type="button" aria-label="上个月" data-action="calendar-day" data-id="${dateKey(new Date(Date.UTC(year,month-2,1)))}">‹</button><strong>${year} 年 ${month} 月</strong><button type="button" aria-label="下个月" data-action="calendar-day" data-id="${dateKey(new Date(Date.UTC(year,month,1)))}">›</button></div>
    <div class="calendar-grid">${[...'一二三四五六日'].map(day => '<span>' + day + '</span>').join('')}${cells}</div>
    <div class="row bar"><strong>${active}</strong>${button('回到今天','calendar-day',currentDay)}</div>
    ${todayTasks.length ? '<p class="today-reminder" role="status">今天有 ' + todayTasks.length + ' 项待办 ' + button('查看今天','calendar-day',currentDay,'link') + '</p>' : ''}
    <div class="calendar-task-list"><h3>当天计划 <small class="muted">${pending.length} 项待完成</small></h3>
    ${tasks.length ? '<ul>' + tasks.map(item=>'<li><div class="row">' + button(item.status === '已完成' ? '✓' : '○','task-toggle',item.id) +
      button(escape(item.title),'view',item.id,'link') + taskActionsMenu(item) + '</div><small class="muted">' + escape([item.scheduleTime ? item.scheduleTime + (item.endTime ? '–' + item.endTime : '') : item.endTime ? '截止 ' + item.endTime : '',item.startDate ? item.startDate + (item.endDate ? ' 至 ' + item.endDate : '') : '',item.status === '已完成' || item.status === '已归档' ? '已处理' : '未完成'].filter(Boolean).join(' · ')) + '</small></li>').join('') + '</ul>' : '<p class="muted">当天暂无工作计划</p>'}</div>
    ${dateEntries(activeItems.filter(item=>!tasks.includes(item)))}
    <div class="row">${button('添加当天计划','calendar-add',active)}</div>
    <form id="calendar-plan-form" data-day="${active}"><label>录入当天、下周或下月计划<textarea name="plan" required maxlength="12000" placeholder="例如：下周一上午9点开会；下周二到周五完成方案。">${escape(calendarPlanDraft)}</textarea></label><div class="calendar-plan-controls">${voiceLanguageSelect()}<button type="button" data-action="capture-voice" data-id="calendar-plan-form" aria-pressed="${Boolean(recognition && voiceForm === 'calendar-plan-form')}">${recognition && voiceForm === 'calendar-plan-form' ? '停止识别' : '开始识别'}</button><button type="submit" class="primary"${recognition && voiceForm === 'calendar-plan-form' ? ' disabled' : ''}>AI 识别并排入日历</button></div></form>
    </section>`;
}
const captureMode = { ai:'AI 归类', rules:'本地规则归类', fallback:'AI 暂不可用，已用本地规则归类' };
const categoryBadge = item => item.targetTitle ? `<span class="pill">${item.manualCategory ? '手动归类' : item.targetCreated ? '新建类别' : '已归类'} · ${escape(item.targetTitle)}</span>` : '';
function categoryRow(active, selectable = false) {
  const categories = records.filter(item => ['area','goal'].includes(item.kind));
  return `<div class="capture-categories"><ul aria-label="项目分类">${categories.map((item,index) => {
    const titles = [];
    const visited = new Set();
    for (let entry = item; entry && !visited.has(entry.id); entry = get(entry.parent)) {
      visited.add(entry.id);
      titles.unshift(entry.title);
    }
    const selected = item.id === active;
    const title = escape(titles.join(' / '));
    if (selectable) return `<li data-color="${index % 6}" class="category-choice"${selected ? ' data-selected' : ''}><button type="button" data-action="capture-category" data-id="${escape(item.id)}" aria-pressed="${selected}"${capturing ? ' disabled' : ''}>${selected ? '✓ ' : ''}${title}</button></li>`;
    return `<li data-color="${index % 6}"${selected ? ' aria-current="true"' : ''}>${selected ? '✓ ' : ''}${title}</li>`;
  }).join('')}<li class="category-add"><button type="button" data-action="category-add" aria-label="新增分类领域" title="新增分类领域">＋</button></li></ul></div>`;
}
function composerControls(form, busy, busyLabel) {
  const listening = Boolean(recognition && voiceForm === form);
  return `<div class="capture-controls">${form === 'capture-form' ? `<button type="button" data-action="capture-choose"${busy ? ' disabled' : ''}>＋ 添加附件</button>` : ''}${voiceLanguageSelect()}<button type="button" class="voice-button" data-action="capture-voice" data-id="${form}" aria-pressed="${listening}" title="使用浏览器语音识别"${busy ? ' disabled' : ''}>${listening ? '停止识别' : '开始识别'}</button>
    ${form === 'assistant-form' ? `<button type="submit" name="engine" value="codex" title="把本轮指令、对话上下文和相关笔记摘录交给 Codex"${busy || listening ? ' disabled' : ''}>${busy ? '处理中…' : '交给 Codex'}</button>` : ''}
    <button type="submit" class="primary"${busy || listening ? ' disabled' : ''}>${busy ? busyLabel : '发送并归类'}</button></div>`;
}
function capturePanel() {
  return `<section class="panel capture"><form id="capture-form"><div class="capture-composer"><textarea name="text" aria-label="输入收件内容" maxlength="12000" placeholder="直接输入待办、想法、资料或链接，也可添加附件…"${capturing ? ' disabled' : ''}>${escape(captureText)}</textarea>
    <input type="file" id="capture-files" multiple hidden>
    ${captureFiles.length ? `<ul class="capture-files" aria-label="待发送附件">${captureFiles.map(({file},index)=>`<li><span>${escape(file.name)}</span><button type="button" data-action="capture-remove" data-id="${index}" aria-label="${escape('移除 ' + file.name)}"${capturing ? ' disabled' : ''}>×</button></li>`).join('')}</ul>` : ''}
    ${composerControls('capture-form',capturing,'正在处理…')}</div><div id="capture-progress" class="muted" role="status">${escape(captureProgress)}</div></form>
    ${categoryRow(captureCategory,true)}
    ${captureResult ? `<div class="capture-result" role="status">${captureResult.planError ? "<p>" + escape(captureResult.planError) + "</p>" : captureResult.planCount ? "<p>已排入日历 " + captureResult.planCount + " 项计划</p>" : ""}${captureResult.planUnresolved?.length ? "<p>日期待补充：" + captureResult.planUnresolved.map(escape).join("；") + "</p>" : ""}${categoryBadge(captureResult)} ${button(escape(captureResult.title),'view',captureResult.id,'link')}<p>${escape(captureResult.summary)}</p><small class="muted">${captureResult.manualCategory ? '' : captureMode[captureResult.mode] + ' · '}已归档到知识库</small> ${button('查看归档笔记','view',captureResult.archiveId,'link')}</div>` : ''}</section>`;
}
function addCaptureFiles(files) {
  if (capturing) return;
  for (const file of files) {
    if (captureFiles.some(entry => entry.file.name === file.name && entry.file.size === file.size && entry.file.lastModified === file.lastModified)) continue;
    if (captureFiles.length >= 20) { toast('一次最多添加 20 个附件'); break; }
    captureFiles.push({file});
  }
  render();
}
function captureVoice(form) {
  if (recognition) {
    if (voiceForm === form) recognition.stop();
    else toast('请先停止正在使用的语音录入');
    return;
  }
  const field = '#' + form + ' textarea';
  const textarea = $(field);
  if (!textarea || textarea.disabled) return;
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    textarea.focus();
    if (navigator.userAgent.includes('MyWorkspaceAndroid/')) {
      location.href = 'myworkspace-android://dictate';
    } else toast('此浏览器不支持语音识别，可在输入框按 Windows 键 + H 听写。');
    return;
  }
  const memoId = form === 'task-memo-form' ? $('#task-memo-form').dataset.id : '';
  const submitStates = new Map();
  const valid = () => Boolean($(field)) && (form !== 'task-memo-form' ||
    dialog.open && $('#task-memo-form')?.dataset.id === memoId);
  const control = new ContinuousVoice({
    createSession:()=>new SpeechRecognition(),
    language:voiceLanguage,
    read:()=>$(field)?.value || '',
    write:value=>{
      const input = $(field);
      if (!input) return;
      input.value = value;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.scrollTop = input.scrollHeight;
    },
    isValid:valid,
    onState:listening=>{
      if (listening) { recognition = control; voiceForm = form; }
      else if (recognition !== control) return;
      for (const select of document.querySelectorAll('[data-voice-language]')) select.disabled = listening;
      for (const button of document.querySelectorAll('[data-action="capture-voice"]')) {
        const active = listening && button.dataset.id === form;
        button.textContent = active ? '停止识别' : '开始识别';
        button.setAttribute('aria-pressed',String(active));
      }
      if (listening) {
        for (const button of document.querySelectorAll('#' + form + ' button[type="submit"]')) {
          submitStates.set(button,button.disabled);
          button.disabled = true;
        }
      } else {
        for (const [button,disabled] of submitStates) if (button.isConnected) button.disabled = disabled;
        recognition = undefined;
        voiceForm = '';
      }
    },
    onError:error=>toast(['not-allowed','service-not-allowed'].includes(error)
      ? '请在浏览器中允许麦克风访问。' : error === 'language-not-supported'
        ? '当前语音服务不支持所选语言或方言，请切换语言或更换语音服务。'
        : '语音识别已停止，请检查麦克风或网络后重试。')
  });
  textarea.focus();
  control.start();
}
function outputPanel() {
  const modes = { api:'备用 API 模型', codex:'Codex', ai:'本地 AI', rules:'知识库检索 · 本地模型未配置', fallback:'本地模型暂不可用 · 知识库检索' };
  return `<section class="panel capture"><div class="conversation" aria-live="polite">${conversation.map((entry,index) => {
    if (entry.role === 'user') return `<div class="message user-message"><strong>你</strong><p class="notes">${escape(entry.content)}</p></div>`;
    const actions = [['output','保存为成果'],['knowledge','写入知识库'],['project','创建项目待办']];
    return `<div class="message assistant-message"><small class="muted">${modes[entry.mode]}</small> ${categoryBadge(entry)}<article class="markdown">${renderNote(entry.content,records)}</article>
      ${entry.sources.length ? `<div class="row sources">参考笔记 ${entry.sources.map((source,i) => button(escape('[' + (i+1) + '] ' + source.title),'view',source.id,'link')).join('')}</div>` : ''}
      <div class="row">${actions.map(([kind,label]) => entry.saved[kind] ? button('查看' + names[kind],'view',entry.saved[kind]) : button(label,'assistant-save',index + '/' + kind)).join('')}</div></div>`;
  }).join('')}</div>
  ${outputDay ? `<p class="muted">安排日期 ${escape(outputDay)} ${button('清除日期','clear-output-day','','link')}</p>` : ''}
  <form id="assistant-form"><div class="capture-composer"><textarea name="text" aria-label="成果输出指令" required maxlength="12000" placeholder="例如：根据知识库整理一份工具发布清单，或者拟一份项目待办。"${answering ? ' disabled' : ''}>${escape(outputText)}</textarea>
    ${composerControls('assistant-form',answering,'正在归类和处理…')}</div></form>
    ${categoryRow(conversation.findLast(entry => entry.role === 'assistant')?.target)}</section>`;
}
let timer;
function toast(message) {
  $('#toast').textContent = message;
  clearTimeout(timer);
  timer = setTimeout(() => $('#toast').textContent = '', 4500);
}
async function api(path, options) {
  const res = await fetch('/api/' + path, options);
  if (res.status === 401 && mobileAccess) {
    throw Error('手机会话已过期。请在新标签页打开工作台重新登录，再返回提交。');
  }
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
function post(path, data) {
  return api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
}
async function refresh() {
  records = await api('records');
  recordsById = new Map(records.map(item=>[item.id,item]));
  archiveSummaries = new Map(records.filter(item => item.archiveSource).map(item=>[item.archiveSource,item.archiveSummary]));
  checkAlarms();
  noteLinks = new Map(records.filter(item => item.kind === 'knowledge')
    .map(item => [item.id,noteRefs(item.notes,records).filter(id => id !== item.id)]));
  render();
}
function knowledgePreview(item) {
  const source = recordsById.get(item.archiveSource) || item;
  const original = (source.notes || source.link || item.notes || '').trim();
  const linkBased = /^https?:\/\/\S+\s*$/i.test(original) ||
    (/https?:\/\//i.test(original) && /复制.{0,10}打开|复制此链接|直接观看|douyin\.com/i.test(original));
  const mediaBased = item.files.length > 0;
  const richSource = mediaBased || linkBased;
  const excerpt = text => String(text ?? '').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
    .replace(/^\s{0,3}(?:#{1,6}\s+|[-*]\s+)/gm,'').replace(/\*{1,2}|\x60{1,3}/g,'').replace(/\s+/g,' ').trim();
  const rawSummary = excerpt(item.archiveSummary);
  const legacyCopy = richSource && (/仅文件名|未解析文件内容/.test(rawSummary) ||
    (!item.recognitionKey && rawSummary && excerpt(original).startsWith(rawSummary)));
  const summary = legacyCopy ? '' : rawSummary;
  const expansion = excerpt(item.expansion);
  let first = original || item.title;
  let second = '';
  if (richSource) {
    first = needsRecognition(item) ? '附件待识别' : summary || expansion || '链接待归纳';
    second = needsRecognition(item) ? '识别完成后将在这里显示内容归纳。' :
      summary && expansion ? 'AI 拓展 · ' + expansion : (summary || expansion ? '' : '统一处理后可查看归纳。');
  } else {
    const parts = [];
    if (summary && (summary !== excerpt(original) || !expansion)) parts.push('AI 归纳 · ' + summary);
    if (expansion) parts.push('AI 拓展 · ' + expansion);
    second = parts.join('　｜　') || (item.archiveSource ? '待生成 AI 归纳与拓展' : '');
  }
  return `<div class="knowledge-preview">${button(escape(first),'view',item.id,'link knowledge-original')}
    ${second ? `<div class="record-summary knowledge-ai">${escape(second)}</div>` : ''}</div>`;
}
const needsRecognition = item => item.files.length > 0 &&
  item.recognitionKey !== item.files.map(file=>file.id).sort().join('/');
function expansionControls() {
  const batch = expansionStatus?.batch;
  const pending = expansionStatus?.pending ?? records.filter(item =>
    item.kind === 'knowledge' && (needsRecognition(item) || !item.aiSourceKey || item.expansionStatus !== 'ready') ||
    item.kind === 'inbox' && item.planError && !item.planCount).length;
  const engine = expansionStatus?.engine === 'ollama' ? '本地 Ollama' : 'Codex';
  const progress = batch ? batch.running ? `已处理 ${batch.done + batch.failed} / ${batch.total}` :
    `已写入知识库 ${batch.done} 条${batch.failed ? '，失败 ' + batch.failed + ' 条' : ''}` : '';
  return `<div class="row expansion-actions"><button type="button" data-action="expand-batch" class="primary"${pending && !batch?.running ? '' : ' disabled'}>${batch?.running ? '正在整理知识库…' : 'AI知识库整理'}</button>
    <span>待整理 ${pending} 条 · ${engine}</span></div>
    <small class="muted">整理知识笔记、会议记录与备忘录，并重试待识别计划；原文修改后可再次整理。</small>
    ${pending && engine === 'Codex' ? '<small class="muted">使用 Codex 处理时会发送原文、提取文字及必要的图片或视频画面。</small>' : ''}
    ${progress ? `<p class="muted">${progress}${batch.error ? ' · ' + escape(batch.error) : ''}</p>` : ''}`;
}
function showExpansionStatus() {
  const container = $('#expansion-queue');
  if (container) container.innerHTML = expansionControls();
}
async function pollExpansion() {
  clearTimeout(expansionTimer);
  const wasRunning = expansionStatus?.batch?.running;
  try {
    expansionStatus = await api('expand-batch');
    if (wasRunning && !expansionStatus.batch?.running) await refresh();
    else showExpansionStatus();
  } catch (error) {
    if (wasRunning) toast(error.message);
  }
  if (expansionStatus?.batch?.running) expansionTimer = setTimeout(pollExpansion,2000);
}
function table(items, empty, selectNotes = false, toolActions = false, editableStatus = false) {
  if (!items.length) return `<div class="empty">${empty}</div>`;
  return `<table${selectNotes ? ' class="knowledge-table"' : ''}><thead><tr>${selectNotes ? '<th>选择</th>' : ''}<th>${selectNotes ? '内容' : '名称'}</th><th>类型</th><th>状态</th><th>最近更新</th>${toolActions ? '<th>操作</th>' : ''}</tr></thead><tbody>${items.map(item =>
    `<tr>${selectNotes ? `<td><input type="checkbox" data-note-select="${escape(item.id)}" aria-label="${escape('选中 ' + item.title)}"${selectedNotes.has(item.id) ? ' checked' : ''}></td>` : ''}<td>${selectNotes ? knowledgePreview(item) : button(escape(item.title) + (item.version ? ' · ' + escape(item.version) : ''),'view',item.id,'link') + '<div class="muted record-summary">' + escape(item.archiveSummary || archiveSummaries.get(item.id) || item.tags) + '</div>'}</td><td>${names[item.kind]}</td><td>${editableStatus ? `<select data-record-status="${escape(item.id)}" aria-label="${escape(item.title + '的状态')}" style="min-width:6em">${stages.map(stage => option(stage,stage,item.status)).join('')}</select>` : `<span class="pill">${escape(item.status)}</span>`}</td><td>${new Date(item.updated).toLocaleDateString('zh-CN')}</td>${toolActions ? '<td><div class="row tool-actions">' + button('修改','edit',item.id) + button('删除','tool-delete',item.id,'danger-button') + '</div></td>' : ''}</tr>`
  ).join('')}</tbody></table>`;
}
async function previewKnowledgeDeletion(criteria) {
  const preview = await post('delete-knowledge',criteria);
  if (!preview.records.length) { toast('没有符合条件的知识笔记'); return; }
  pendingDeletion = {...criteria,expected:preview.records.map(item=>item.id),expectedFiles:preview.fileIds};
  openDialog(`<div class="row bar"><h2>确认删除知识资料</h2>${button('取消','close')}</div>
    <p>将永久删除 ${preview.records.length} 条记录和 ${preview.files.length} 个无共享引用的附件。${criteria.from || criteria.to ? ' 日期范围应用于整个知识库。' : ''}</p>
    <ul>${preview.records.map(item=>`<li>${escape(names[item.kind] + ' · ' + item.title)}</li>`).join('')}</ul>
    ${preview.files.length ? `<details><summary>查看将删除的附件</summary><ul>${preview.files.map(name=>'<li>' + escape(name) + '</li>').join('')}</ul></details>` : ''}
    <div class="row delete-toolbar">${button('确认永久删除','knowledge-delete-confirm','','danger-button')}</div>`);
}
async function previewToolDeletion(id) {
  const preview = await post('delete-tool',{id});
  pendingDeletion = {id,endpoint:'delete-tool',expected:preview.records.map(item=>item.id),expectedFiles:preview.fileIds};
  openDialog(`<div class="row bar"><h2>删除工具或版本</h2>${button('取消','close')}</div>
    <p>将永久删除以下 ${preview.records.length} 条工具、版本记录和 ${preview.files.length} 个无共享引用的附件。</p>
    <p class="muted">关联项目与知识笔记会保留。软件原始目录及外部文件会保留。</p>
    <ul>${preview.records.map(item=>'<li>' + escape(names[item.kind] + ' · ' + item.title) + '</li>').join('')}</ul>
    ${preview.files.length ? '<p>附件</p><ul>' + preview.files.map(name=>'<li>' + escape(name) + '</li>').join('') + '</ul>' : ''}
    ${button('确认删除','knowledge-delete-confirm','','danger-button')}`);
}
function toolTable() {
  const words = toolQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = records.filter(item => {
    if (!['tool','release'].includes(item.kind) || filter && item.status !== filter) return false;
    const text = [item.title,item.version,item.tags,item.notes,item.link,get(item.parent)?.title,...item.files.map(file => file.name)]
      .filter(Boolean).join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  }).sort((a,b) => b.updated.localeCompare(a.updated));
  return table(matches, words.length ? '没有匹配的工具或版本。' : '当前没有符合条件的记录。',false,true);
}
const exportUrl = (id, source) => '/api/export' + (id ? '/' + id : '') + (source ? '?source=1' : '');
function goalsTree(parent) {
  return records.filter(item => item.kind === 'goal' && item.parent === parent).map(item =>
    `<li><div class="row">${button(escape(item.title),'view',item.id,'link')}<span class="pill">${escape(item.status)}</span><span class="muted">${scopeFor(records,item.id).length - 1} 条关联</span></div>
    <ul>${goalsTree(item.id)}</ul></li>`).join('');
}
const linksFrom = item => noteLinks.get(item.id) ?? [];
const backlinks = item => records.filter(entry => linksFrom(entry).includes(item.id));
const graphNode = item => button(escape(item.title),'graph-summary',item.id,'node');

function graph(item) {
  const {nodes} = graphNetwork(item);
  return '<div class="relation">' + nodes.map(({item}) => graphNode(item)).join('') + '</div>';
}

function graphSummary(item) {
  if (!item) return;
  const summarize = text => String(text ?? '').replace(/\s+/g,' ').trim();
  const overview = summarize(item.archiveSummary || item.notes);
  const summaries = [...new Set(scopeFor(records,item.id)
    .filter(entry => entry.id !== item.id)
    .map(entry => summarize(entry.archiveSummary || entry.expansion || (!entry.files?.length ? entry.notes : '')))
    .filter(text => text && !/仅文件名|未解析文件内容/.test(text)))].slice(0,5);
  openDialog(`<div class="row bar"><span>内容概要</span>${button('关闭','close')}</div>
    <h1>${escape(item.title)}</h1>
    ${overview ? '<p>' + escape(overview.slice(0,800)) + '</p>' : ''}
    ${summaries.length ? '<ul>' + summaries.map(text => '<li>' + escape(text.length > 240 ? text.slice(0,240) + '…' : text) + '</li>').join('') + '</ul>' : ''}
    ${!overview && !summaries.length ? '<p class="muted">暂无内容概要</p>' : ''}`);
}
const graphModes = { nebula:'星云', dots:'点状', tree:'树状', mind:'思维导图', list:'列表' };
const graphColors = { area:'#aa91ff',goal:'#68d6fb',inbox:'#fbbd73',project:'#70e1b5',knowledge:'#f69ed9',tool:'#9fbcff',release:'#f7d875',output:'#f39491',schedule:'#ffb8a1',checkin:'#97e3c1' };
const validCanvasColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
function canvasTone(color) {
  const [r,g,b] = color.slice(1).match(/../g).map(channel => {
    const value = parseInt(channel,16)/255;
    return value <= .04045 ? value/12.92 : ((value+.055)/1.055)**2.4;
  });
  return .2126*r+.7152*g+.0722*b > .179 ? 'light' : 'dark';
}
function updateCanvasColor(color, persist = false) {
  if (!validCanvasColor(color)) return;
  appearance.canvas = color;
  const stage = $('.graph-stage');
  if (stage) {
    stage.style.setProperty('--canvas-bg',color);
    stage.dataset.canvasTone = canvasTone(color);
  }
  const input = $('#graph-color');
  if (input && input.value !== color) input.value = color;
  if (persist) storeAppearance();
}
function galaxyBackdrop(width,height) {
  let seed = 12891;
  const random = () => {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed/4294967296;
  };
  const star = (x,y,size,opacity) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${size.toFixed(2)}" opacity="${opacity.toFixed(2)}"/>`;
  const scattered = Array.from({length:190},()=>star(random()*width,random()*height,.45+random()*.95,.16+random()*.55));
  const arms = Array.from({length:330},(_,index)=>{
    const distance = .1+random()*.83;
    const angle = distance*5.9+(index%2)*Math.PI+(random()-.5)*.76;
    const x = width*.5+Math.cos(angle)*width*.47*distance;
    const y = height*.49+Math.sin(angle)*height*.33*distance;
    return star(x,y,.42+random()*1.15,.19+random()*.67);
  });
  return `<g class="galaxy-backdrop" aria-hidden="true"><defs><radialGradient id="galaxy-core"><stop class="galaxy-core-light" stop-opacity=".36"/><stop class="galaxy-core-light" offset="1" stop-opacity="0"/></radialGradient></defs>
  <ellipse cx="${width/2}" cy="${height*.49}" rx="${width*.32}" ry="${height*.21}" transform="rotate(-18 ${width/2} ${height*.49})" fill="url(#galaxy-core)"/>
  <g class="galaxy-distant">${scattered.join('')}</g><g class="galaxy-arms">${arms.join('')}</g></g>`;
}
function graphNetwork(center) {
  const byId = new Map(records.map(item => [item.id,item]));
  const neighbors = new Map(records.map(item => [item.id,new Set()]));
  const links = [];
  const pairs = new Set();
  for (const item of records) {
    for (const id of new Set([item.parent,item.archiveSource,...(item.goals ?? []),...(item.sources ?? []),...linksFrom(item)])) {
      if (id === item.id || !neighbors.has(id)) continue;
      const pair = [item.id,id].sort().join('/');
      if (pairs.has(pair)) continue;
      pairs.add(pair);
      links.push([item.id,id]);
      neighbors.get(item.id).add(id);
      neighbors.get(id).add(item.id);
    }
  }
  const nodes = [];
  const seen = new Set();
  const roots = center ? [center] : [...records].sort((a,b) => neighbors.get(b.id).size-neighbors.get(a.id).size);
  for (const root of roots) {
    if (seen.has(root.id)) continue;
    const start = nodes.length;
    nodes.push({item:root,depth:0,cluster:root.id});
    seen.add(root.id);
    for (let index = start; index < nodes.length; index++) {
      const node = nodes[index];
      if (center && node.depth >= graphDepth) continue;
      for (const id of neighbors.get(node.item.id)) {
        if (seen.has(id)) continue;
        seen.add(id);
        nodes.push({item:byId.get(id),depth:node.depth + 1,parent:node.item.id,cluster:root.id});
      }
    }
  }
  const shown = new Set(nodes.map(node => node.item.id));
  return {nodes,links:links.filter(pair => pair.every(id => shown.has(id))),total:nodes.length};
}
function graphScene(center) {
  const {nodes,links,total} = graphNetwork(center);
  const tree = graphMode === 'tree';
  const mind = graphMode === 'mind';
  const dots = graphMode === 'dots';
  const layers = Array.from({length:graphDepth + 1},() => []);
  for (const node of nodes) (layers[node.depth] ??= []).push(node);
  const depthLimit = layers.length-1;
  const sky = graphMode === 'nebula';
  const orbit = sky || dots;
  const clusters = new Map();
  if (sky && !center) for (const node of nodes) {
    if (!clusters.has(node.cluster)) clusters.set(node.cluster,[]);
    clusters.get(node.cluster).push(node);
  }
  const clusterCols = Math.max(1,Math.ceil(Math.sqrt(clusters.size*1.6)));
  const clusterRows = Math.ceil(clusters.size/clusterCols);
  const largest = [...clusters.values()].reduce((max,cluster)=>Math.max(max,cluster.length),0);
  const cell = Math.max(150,105+64*Math.sqrt(largest));
  const width = mind ? 320 + 400 * depthLimit : tree ? Math.max(1000,190+190*depthLimit) : sky && !center ? Math.max(1000,clusterCols*cell) : 1000;
  const height = tree || mind ? Math.max(490,layers.reduce((max,layer) => Math.max(max,layer.length),0) * 46 + 50)
    : !center ? dots ? Math.max(620,Math.ceil(nodes.length/8)*80+60) : Math.max(620,clusterRows*cell) : 620;
  const points = new Map();
  const branches = new Map();
  if (mind) {
    for (const [index,node] of layers[0].entries()) points.set(node.item.id,{x:width/2,y:height/2+(index-(layers[0].length-1)/2)*46});
    for (const [depth,layer] of layers.entries()) {
      if (!depth) continue;
      for (const [index,node] of layer.entries()) {
        const branch = depth === 1 ? index : branches.get(node.parent);
        branches.set(node.item.id,branch);
      }
      for (const side of [0,1]) {
        const sideNodes = layer.filter(node => branches.get(node.item.id)%2 === side);
        for (const [index,node] of sideNodes.entries()) points.set(node.item.id,{
          x:width/2+(side === 0 ? 1 : -1)*depth*200,y:height/2+(index-(sideNodes.length-1)/2)*46
        });
      }
    }
  } else if (tree) {
    const layerWidth = (width-186) / depthLimit;
    for (const [depth,layer] of layers.entries()) {
      for (const [index,node] of layer.entries()) points.set(node.item.id,{
        x:93+depth*layerWidth,y:height/2+(index-(layer.length-1)/2)*46
      });
    }
  } else if (dots) {
    const columns = Math.min(8,Math.ceil(Math.sqrt(nodes.length * 1.55)));
    const rows = Math.ceil(nodes.length / columns);
    for (const [index,node] of nodes.entries()) points.set(node.item.id,{
      x:width/2 + (index%columns-(columns-1)/2)*108 + Math.sin(index*11)*16,
      y:height/2+(Math.floor(index/columns)-(rows-1)/2)*Math.min(89,(height-120)/rows)+Math.cos(index*9)*12
    });
  } else if (!center) {
    for (const [index,cluster] of [...clusters.values()].entries()) {
      const row = Math.floor(index/clusterCols), col = index%clusterCols;
      const x = width/2 + (col-(clusterCols-1)/2)*cell;
      const y = height/2 + (row-(clusterRows-1)/2)*cell;
      for (const [offset,node] of cluster.entries()) {
        const angle = offset*2.399963 + index*1.19;
        const radius = 32*Math.sqrt(offset);
        points.set(node.item.id,{x:x+Math.cos(angle)*radius,y:y+Math.sin(angle)*radius});
      }
    }
  } else {
    points.set(center.id,{x:width/2,y:height/2});
    for (const [depth,layer] of layers.entries()) {
      if (!depth) continue;
      for (const [index,node] of layer.entries()) {
        const angle = 2*Math.PI*index/layer.length - Math.PI/2 + depth*.24;
        const distance = 0.21 + .72*depth/graphDepth;
        points.set(node.item.id,{x:width/2+430*distance*Math.cos(angle),y:height/2+263*distance*Math.sin(angle)});
      }
    }
  }
  const layoutLinks = tree || mind ? nodes.filter(node => node.parent).map(node => [node.parent,node.item.id]) : links;
  const edges = layoutLinks.map(([from,to]) => {
    const a = points.get(from), b = points.get(to);
    const d = tree || mind ? `M${a.x},${a.y} C${(a.x+b.x)/2},${a.y} ${(a.x+b.x)/2},${b.y} ${b.x},${b.y}`
      : `M${a.x},${a.y} L${b.x},${b.y}`;
    const branchColor = Object.values(graphColors)[branches.get(to) % Object.keys(graphColors).length];
    return `<path class="graph-edge" d="${d}"${orbit ? ' data-from="' + escape(from) + '" data-to="' + escape(to) + '"' : ''}${mind ? ' style="stroke:' + branchColor + '"' : ''}/>`;
  }).join('');
  const connections = new Map();
  for (const pair of links) {
    for (const id of pair) connections.set(id,(connections.get(id) ?? 0) + 1);
  }
  const markers = nodes.map(({item},index) => {
    const focused = item.id === center?.id;
    const count = connections.get(item.id) ?? 0;
    const hub = count >= 3;
    const radius = focused ? 16 : hub ? Math.min(13,7 + Math.sqrt(count)) : 5;
    const {x,y} = points.get(item.id);
    const label = item.title + ' · ' + count + ' 条连接';
    const color = focused ? '#ff83cf' : hub ? '#ffd063' : graphColors[item.kind] ?? '#aab9ff';
    const height = focused ? 46 : hub ? 40 : 34;
    const mark = tree || mind
      ? `<rect class="graph-tree-card" x="-86" y="${-height/2}" width="172" height="${height}" rx="8" style="stroke:${color}"/>`
      : `<circle class="graph-halo" r="${radius + 11}"/><circle class="graph-core" r="${radius}"/>`;
    return `<g class="graph-node${focused ? ' is-center' : ''}" transform="translate(${x} ${y})" style="--node:${color}" role="button" tabindex="0"
      aria-label="${escape(label)}" data-action="graph-summary" data-id="${escape(item.id)}"${orbit ? ` data-x="${x}" data-y="${y}" data-z="${focused ? 0 : Math.sin(index*2.399963)*.32}"` : ''}><title>${escape(label)}</title>${mark}<text y="${tree || mind ? 5 : radius + 22}" text-anchor="middle">${escape(item.title)}</text></g>`;
  }).join('');
  const legend = [...new Set(nodes.map(node => node.item.kind))].map(kind =>
    `<span><i style="background:${graphColors[kind] ?? '#aab9ff'}"></i>${names[kind]}</span>`).join('');
  return `<div class="row graph-zoom" role="group" aria-label="图谱设置">
      <label class="canvas-color">背景<input type="color" id="graph-color" value="${appearance.canvas}" title="选择图谱背景颜色"></label>
      ${button('恢复黑色','graph-color-reset')}
      <button type="button" data-action="graph-zoom" data-id="out" aria-label="缩小图谱">−</button>
      <button type="button" data-action="graph-zoom" data-id="reset" id="graph-zoom-level" title="重置缩放">${Math.round(graphScale*100)}%</button>
      <button type="button" data-action="graph-zoom" data-id="in" aria-label="放大图谱">＋</button>
      ${button('适应画布','graph-zoom','fit')}
      ${orbit ? `<span class="nebula-controls" role="group" aria-label="图谱拖动方式">
        ${[['rotate','旋转'],['pan','平移']].map(([mode,label])=>`<button type="button" data-action="nebula-mode" data-id="${mode}" aria-pressed="${orbitView.mode===mode}">${label}</button>`).join('')}
        ${button('回正','nebula-reset')}</span>` : ''}</div>
    <div class="graph-stage graph-${graphMode}" style="--canvas-bg:${appearance.canvas}" data-canvas-tone="${canvasTone(appearance.canvas)}"${orbit ? ' data-orbit tabindex="0" aria-label="' + graphModes[graphMode] + '画布，拖动或用方向键操作"' : ''}><svg viewBox="0 0 ${width} ${height}" data-min-width="${!center && width>1000 ? width : 610}" style="--graph-scale:${graphScale};--graph-min:${!center && width>1000 ? width : 610}px" aria-label="${graphModes[graphMode]}关系图谱">${sky ? galaxyBackdrop(width,height) : ''}${edges}${markers}</svg></div>
    <div class="row bar graph-caption"><div class="row graph-legend">${legend}<span><i style="background:#ffd063"></i>较多连接</span>${center ? '<span><i style="background:#ff83cf"></i>中心记录</span>' : ''}</div><small>${total > nodes.length ? '显示 ' + nodes.length + ' / ' + total : nodes.length} 个节点${tree ? ' · 按层级显示主要连线' : ''}</small></div>`;
}
function updateOrbit() {
  const svg = $('.graph-stage[data-orbit] svg');
  if (!svg) return;
  const {width,height} = svg.viewBox.baseVal;
  const cx = width/2, cy = height/2;
  const {yaw,pitch,x:panX,y:panY,mode} = orbitView;
  const points = new Map();
  const cosYaw = Math.cos(yaw), sinYaw = Math.sin(yaw), cosPitch = Math.cos(pitch), sinPitch = Math.sin(pitch);
  for (const node of svg.querySelectorAll('.graph-node')) {
    const x = (Number(node.dataset.x)-cx)/cx;
    const y = (Number(node.dataset.y)-cy)/cy;
    const z = Number(node.dataset.z);
    const across = x*cosYaw + z*sinYaw;
    const depth = z*cosYaw - x*sinYaw;
    const vertical = y*cosPitch - depth*sinPitch;
    const point = {x:cx + across*cx+panX,y:cy + vertical*cy+panY};
    points.set(node.dataset.id,point);
    node.setAttribute('transform',`translate(${point.x} ${point.y})`);
  }
  for (const line of svg.querySelectorAll('[data-from]')) {
    const a = points.get(line.dataset.from), b = points.get(line.dataset.to);
    line.setAttribute('d',`M${a.x},${a.y} L${b.x},${b.y}`);
  }
  svg.parentElement.dataset.dragMode = mode;
}
function zoomGraph(action, pointer) {
  const stage = $('.graph-stage');
  const svg = stage?.querySelector('svg');
  if (!svg) return;
  const stageBounds = stage.getBoundingClientRect();
  const before = svg.getBoundingClientRect();
  const anchorX = pointer?.clientX ?? stageBounds.left + stage.clientWidth/2;
  const anchorY = pointer?.clientY ?? stageBounds.top + stage.clientHeight/2;
  const column = (anchorX-before.left)/before.width;
  const row = (anchorY-before.top)/before.height;
  let next = typeof action === 'number' ? graphScale*action : action === 'in' ? graphScale*1.25 : action === 'out' ? graphScale/1.25 : 1;
  if (action === 'fit') {
    const box = svg.viewBox.baseVal;
    const limit = parseFloat(getComputedStyle(stage).maxHeight) || stage.clientHeight;
    const available = Math.max(1,stage.clientWidth-4);
    next = Math.min(available,(limit-4)*box.width/box.height)/Math.max(Number(svg.dataset.minWidth),stage.clientWidth);
  }
  graphScale = Math.max(.02,Math.min(3,next));
  svg.style.setProperty('--graph-scale',graphScale);
  $('#graph-zoom-level').textContent = Math.round(graphScale*100) + '%';
  if (action === 'fit') {
    stage.scrollTop = 0;
    stage.scrollLeft = 0;
    if (stage.hasAttribute('data-orbit')) { orbitView.x = 0; orbitView.y = 0; updateOrbit(); }
    return;
  }
  const after = svg.getBoundingClientRect();
  stage.scrollLeft += after.left + column*after.width-anchorX;
  stage.scrollTop += after.top + row*after.height-anchorY;
}
function render() {
  const navButton = (key,icon) => {
    const group = key === 'project';
    const active = key === page || (group && page === 'tool');
    return `<button type="button" class="${active ? 'active' : ''}" data-action="nav" data-id="${key}" title="${labels[key]}" aria-label="${labels[key]}"${key === page ? ' aria-current="page"' : ''}${group ? ' aria-controls="project-submenu" aria-expanded="' + projectMenuOpen + '"' : ''}>${icon}<span class="nav-label">${labels[key]}</span>${group ? '<span class="submenu-caret material-icon" aria-hidden="true">keyboard_arrow_down</span>' : ''}</button>`;
  };
  $('#nav').innerHTML = Object.keys(labels).map(key => {
    if (key === 'models' && mobileAccess) return '';
    if (key === 'tool') return '';
    const current = navButton(key,icon(icons[key]));
    if (key !== 'project') return current;
    return `<div class="nav-group">${current}<div id="project-submenu" class="subnav"${projectMenuOpen ? '' : ' hidden'}>${navButton('tool',icon(icons.tool))}</div></div>`;
  }).join('');
  const sorted = [...records].sort((a,b) => b.updated.localeCompare(a.updated));
  const count = (kind, status) => records.filter(item => item.kind === kind && (!status || item.status === status)).length;
  const content = $('#content');
  if (page === 'home') {
    content.innerHTML = `<div class="home-layout"><div>
      <div class="tiles">${[['goal','进行中目标','进行中','goals'],['inbox','待处理输入','待处理','inbox'],['project','进行中项目','进行中','project'],['knowledge','知识条目','','knowledge'],['tool','已登记工具','','tool'],['output','成果记录','','output']].map(([kind,label,status,nav]) => button(label + '<strong>' + count(kind,status) + '</strong>','nav',nav,'tile')).join('')}</div>
      <section class="panel"><h2>待处理输入</h2>${table(sorted.filter(item => item.kind === 'inbox' && item.status === '待处理').slice(0,6),'收件箱为空。')}</section></div>
      ${checkinChart()}<section class="panel recent-updates"><h2>最近更新</h2>${table(sorted.slice(0,8),'建立第一条记录后，更新会显示在这里。')}</section></div>`;
    return;
  }
  if (page === 'inbox') {
    content.innerHTML = `<div class="inbox-layout"><div class="inbox-main">${capturePanel()}<section class="panel"><h2>收录列表</h2>${table(sorted.filter(item => ['inbox','schedule','checkin'].includes(item.kind)),'还没有收录记录。',false,false,true)}</section></div>${calendar()}</div>`;
    return;
  }
  if (page === 'output') {
    content.innerHTML = `${outputPanel()}<section class="panel"><h2>输出列表</h2>${table(sorted.filter(item => item.kind === 'output'),'还没有保存的成果。')}</section>`;
    return;
  }
  if (page === 'export') {
    content.innerHTML = `<section class="panel"><h2>全部资源备份</h2><p>ZIP 包含记录、附件和说明。迁移工作台时可直接复制程序目录和 data 数据目录。</p>
    <label class="row"><input style="width:auto" type="checkbox" id="backup-source" checked>包含登记为源码的附件</label>
    ${button('导出 ZIP','export','','primary')}</section>`;
    return;
  }
  if (page === 'goals') {
    const areas = records.filter(item => item.kind === 'area');
    content.innerHTML = `<div class="row page-actions">${button('＋ 新建领域','add','area','primary')}</div>
      ${areas.map(area => `<section class="panel"><div class="row bar"><h2>${button(escape(area.title),'view',area.id,'link')}</h2>${button('＋ 添加目标','derive-goal',area.id)}</div><ul class="goal-tree">${goalsTree(area.id)}</ul></section>`).join('') || '<div class="panel empty">先建一个领域，例如「工具开发」，再添加可以追踪的目标。</div>'}`;
    return;
  }
  if (page === 'graph') {
    const item = sorted.find(entry => entry.id === graphId) || null;
    const all = !item;
    const modes = Object.entries(graphModes).map(([key,label]) =>
      `<button type="button" data-action="graph-mode" data-id="${key}" aria-pressed="${key === graphMode}">${label}</button>`).join('');
    content.innerHTML = `<section class="panel">${sorted.length ? `<div class="row graph-toolbar"><label>中心记录<select id="graph-select">${option('all','全部展示',all ? 'all' : item.id)}${sorted.map(entry => option(entry.id,entry.title,item?.id)).join('')}</select></label>
      <div class="row graph-modes" role="group" aria-label="图谱模式">${modes}</div>
      ${graphMode === 'list' || all ? '' : `<label>关联层数<select id="graph-depth">${[1,2,3].map(depth => option(String(depth),depth + ' 层',String(graphDepth))).join('')}</select></label>`}</div>
      ${graphMode === 'list' ? (all ? '<div class="relation">' + sorted.map(graphNode).join('') + '</div>' : graph(item)) : graphScene(item)}` : '<p class="empty">新建记录并建立关联后，即可查看关系。</p>'}</section>`;
    if (['nebula','dots'].includes(graphMode)) updateOrbit();
    return;
  }
  if (page === 'knowledge') {
    const notes = sorted.filter(item => item.kind === 'knowledge');
    const folders = [...new Set(notes.map(item => item.folder || ''))].sort();
    const tags = [...new Set(notes.flatMap(noteTags))].sort();
    const visible = notes.filter(item => (!noteFolder || (noteFolder === ':' ? !item.folder : item.folder === noteFolder || item.folder?.startsWith(noteFolder + '/'))) && (!tag || noteTags(item).includes(tag)));
    content.innerHTML = `<section class="panel"><div class="row page-toolbar"><label>目录<select id="note-folder">${option('','所有目录',noteFolder)}${folders.map(folder => option(folder || ':',folder || '未归类',noteFolder)).join('')}</select></label>
      <label>标签<select id="note-tag">${option('','全部标签',tag)}${tags.map(name => option(name,'#' + name,tag)).join('')}</select></label>
      <label>每日笔记<input type="date" id="daily-date"></label>${button('打开日期','daily')}
      ${button('今天的笔记','today')}
      <label><input type="checkbox" id="backup-source">包含源码</label>${button('导出 Markdown 库','vault')}
      ${button('导入 Markdown','import-md')}${button('＋ 新建笔记','add','knowledge','primary')}</div>
      <div id="expansion-queue" role="status">${expansionControls()}</div>
      <div class="row page-toolbar delete-toolbar">${button('删除选中（<span id="selected-note-count">' + selectedNotes.size + '</span>）','knowledge-delete-selected','','danger-button')}
      <label>创建日期从<input type="date" id="delete-note-from"></label><label>至<input type="date" id="delete-note-to"></label>${button('按日期删除','knowledge-delete-date','','danger-button')}</div>
      ${table(visible,'没有符合条件的笔记。',true)}</section>`;
    return;
  }
  const items = sorted.filter(item => item.kind === page && (!filter || item.status === filter));
  const tools = page === 'tool';
  content.innerHTML = `<section class="panel"><div class="row bar page-toolbar"><label>状态<select id="filter">${option('','全部',filter)}${stages.map(stage => option(stage,stage,filter)).join('')}</select></label>
    <div class="row tools-toolbar-actions">${tools ? `<input id="tool-search" type="search" aria-label="搜索工具和版本" placeholder="搜索工具和版本…" value="${escape(toolQuery)}">${button('导入软件','import-tool')}` : ''}${button('＋ 新建' + names[page],'add',page,'primary')}</div>
    </div>${tools ? '<div id="tool-results">' + toolTable() + '</div>' : table(items,'当前没有符合条件的记录。')}</section>`;
}
function openDialog(html) {
  if (voiceForm === 'task-memo-form') recognition?.abort();
  dialog.innerHTML = html;
  if (!dialog.open) dialog.showModal();
}
async function showAISettings() {
  const [settings,remote] = await Promise.all([api('ai-settings'),api('api-model-settings')]);
  openDialog(`<div class="row bar"><h2>大模型设置</h2>${button('关闭','close')}</div>
    <p class="muted">连接主电脑上的 Ollama，让本机模型处理分类、工作计划、知识归纳与成果输出。</p>
    <form id="ai-settings-form">
    <label class="row"><input type="checkbox" name="enabled" style="width:auto"${settings.enabled ? ' checked' : ''}>启用本机 AI</label>
    <label>本机服务地址<input name="baseUrl" type="url" required value="${escape(settings.baseUrl)}" placeholder="http://127.0.0.1:11434"></label>
    <div class="row">${button('读取已安装模型','ai-models')}</div>
    <label>模型名称<input name="model" list="local-model-list" value="${escape(settings.model)}" placeholder="选择或输入已安装模型的完整名称"></label>
    <datalist id="local-model-list"></datalist>
    <p class="muted">先在主电脑安装并运行 Ollama，再下载所需模型。启用后自动使用本机推理；“交给 Codex”仍可单独调用 Codex。</p>
    <div class="row">${button('测试模型','ai-test')}<button type="submit" class="primary">保存配置</button></div>
    <p id="ai-settings-result" class="muted" role="status">配置保存在主电脑，保存后立即生效。</p>
    </form>
    <section class="api-model-settings"><h3>Codex 备用 API 模型</h3>
    <p class="muted">支持 OpenAI 兼容的 Chat Completions 接口。Codex 连接失败时自动使用此模型；未启用本机模型时，分类和成果输出也使用此模型。</p>
    <form id="api-model-form">
    <label class="row"><input type="checkbox" name="enabled" style="width:auto"${remote.enabled ? ' checked' : ''}>启用 API 模型及 Codex 失败切换</label>
    <label>API 基础地址<input name="baseUrl" type="url" required value="${escape(remote.baseUrl)}" placeholder="https://服务商地址/v1"></label>
    <label>模型名称<input name="model" required value="${escape(remote.model)}" placeholder="填写服务商提供的模型名称"></label>
    <label>API Key<input type="password" name="apiKey" autocomplete="new-password" placeholder="${remote.hasKey ? 'Key 已保存，留空保留；修改 API 地址后需重填' : '输入 API Key'}"></label>
    <label class="row"><input type="checkbox" name="clearKey" style="width:auto">清除已保存 Key</label>
    <p class="muted">启用后，相关原文、会议记录、笔记摘录及必要画面会发送至所填服务商。Key 在主电脑加密保存。</p>
    <div class="row">${button('测试 API 模型','api-model-test')}<button type="submit" class="primary">保存备用模型</button></div>
    <p id="api-model-result" class="muted" role="status">${remote.hasKey ? '已保存 Key' : '尚未配置 Key'}</p>
    </form></section>`);
}
async function showStorageSettings() {
  const status = await api('storage-settings');
  $('.appearance').open = false;
  openDialog(`<div class="row bar"><h2>存储位置</h2>${button('关闭','close')}</div>
    <p class="notes">当前目录 <strong>${escape(status.location)}</strong></p>
    <form id="storage-form"><label for="storage-destination">新存储目录</label><div class="storage-directory-row"><input id="storage-destination" name="destination" required placeholder="例如 D:\\My Workspace\\data"><button type="button" data-action="storage-pick">选择文件夹</button></div>
    <div id="storage-browser" hidden></div>
    <p class="muted">请输入主电脑上的绝对路径。可用新目录或空文件夹。记录和附件会先复制，旧目录保留。</p>
    <button class="primary"${status.moving ? ' disabled' : ''}>复制并切换</button></form>`);
}
let storageBrowseRequest = 0;
async function showStorageFolders(directory = '') {
  const browser = $('#storage-browser');
  if (!browser) return;
  browser.hidden = false;
  const request = ++storageBrowseRequest;
  browser.innerHTML = '<p role="status">正在读取文件夹…</p>';
  try {
    const result = await post('storage-folders',{directory});
    if (!browser.isConnected || request !== storageBrowseRequest) return;
    browser.innerHTML = `<div class="row bar"><strong>选择存储文件夹</strong>${button('收起','storage-browser-close')}</div>
      <p class="notes">${escape(result.directory || '主电脑磁盘')}</p>
      <div class="row">${result.parent !== null ? button('上一级','storage-browse',result.parent) : ''}${result.directory ? button('使用此文件夹','storage-folder-use',result.directory,'primary') : ''}</div>
      <div class="storage-folder-list" aria-label="文件夹列表">${result.folders.length ? result.folders.map(folder=>button('📁 ' + escape(folder.name),'storage-browse',folder.path)).join('') : '<p class="muted">此文件夹下没有子文件夹，可使用当前文件夹。</p>'}</div>`;
  } catch (error) {
    if (!browser.isConnected || request !== storageBrowseRequest) return;
    browser.innerHTML = `<p role="alert">${escape(error.message)}</p>${button('返回磁盘列表','storage-browse')}`;
  }
}
function toolImportDialog(day = '') {
  openDialog(`<div class="row bar"><h2>导入软件或工具</h2>${button('关闭','close')}</div>
    <form id="tool-import"><input type="hidden" name="scheduled" value="${escape(day)}">${day ? '<p class="muted">安排日期 ' + escape(day) + '</p>' : ''}<label>选择软件包<input type="file" name="package" accept=".exe,.zip,.msi,.7z"></label>
    <label>或输入本地目录／文件路径<input name="local" placeholder="例如 D:\\Projects\\MyTool"></label>
    <p class="muted">导入时会提取可识别的项目信息，创建或复用项目与版本。</p><button class="primary">导入并关联项目</button></form>`);
}
function edit(item = {}) {
  const kind = item.kind || 'inbox';
  if (kind === 'checkin') return checkinDialog(item);
  openDialog(`<div class="row bar"><h2>${item.id ? '编辑记录' : '新建' + names[kind]}</h2>${button('关闭','close')}</div>
  <form id="record-form" data-id="${item.id || ''}"><div class="grid">
  <input type="hidden" name="kind" value="${kind}">
  <label class="wide">标题<input name="title" required maxlength="180" value="${escape(item.title)}"></label>
  <label>状态<select name="status">${stages.map(stage => option(stage,stage,item.status || ({project:'进行中',knowledge:'已归档',release:'已完成',output:'已完成'}[kind] || '待处理'))).join('')}</select></label>
  <label>标签<input name="tags" placeholder="例如 视频、开发" value="${escape(item.tags)}"></label>
  ${kind === 'schedule' ? '<input type="hidden" name="scheduled" value="' + escape(item.scheduled) + '">' : '<label>安排日期<input type="date" name="scheduled" value="' + escape(item.scheduled) + '"></label>'}
  <label>起始日期<input type="date" name="startDate" value="${escape(item.startDate || (kind === 'schedule' ? item.scheduled : ''))}"></label>
  ${kind === 'schedule' ? `<fieldset class="schedule-start-time"><legend>起始时间（北京时间，可留空）</legend><div class="time-parts">
    <label>小时<select name="startHour" aria-label="起始小时">${option('','未指定',item.scheduleTime?.slice(0,2) || '')}${Array.from({length:24},(_,hour)=>option(pad(hour),pad(hour),item.scheduleTime?.slice(0,2))).join('')}</select></label>
    <label>分钟<select name="startMinute" aria-label="起始分钟">${option('','未指定',item.scheduleTime?.slice(3,5) || '')}${Array.from({length:60},(_,minute)=>option(pad(minute),pad(minute),item.scheduleTime?.slice(3,5))).join('')}</select></label></div></fieldset>` : ''}
  <label>截止日期<input type="date" name="endDate" value="${escape(item.endDate)}"></label>
  ${kind === 'schedule' ? `<fieldset class="schedule-start-time"><legend>截止时间（北京时间，可留空）</legend><div class="time-parts">
    <label>小时<select name="endHour" aria-label="截止小时">${option('','未指定',item.endTime?.slice(0,2) || '')}${Array.from({length:24},(_,hour)=>option(pad(hour),pad(hour),item.endTime?.slice(0,2))).join('')}</select></label>
    <label>分钟<select name="endMinute" aria-label="截止分钟">${option('','未指定',item.endTime?.slice(3,5) || '')}${Array.from({length:60},(_,minute)=>option(pad(minute),pad(minute),item.endTime?.slice(3,5))).join('')}</select></label></div></fieldset>` : ''}
  ${kind === 'schedule' ? `<label>闹钟时间（北京时间，可留空）<input type="time" name="alarmTime" value="${escape(item.alarmTime)}"></label>` : ''}
  ${kind === 'knowledge' ? `<label>笔记目录<input name="folder" placeholder="例如 开发/字幕工具" value="${escape(item.folder ?? (noteFolder === ':' ? '' : noteFolder))}"></label>` : ''}
  ${kind !== 'area' ? `<label>${kind === 'goal' ? '所属领域或上级目标' : kind === 'release' ? '关联工具' : '关联来源或项目'}<select name="parent" ${['release','goal'].includes(kind) ? 'required' : ''}>${option('','请选择',item.parent)}${records.filter(entry => entry.id !== item.id && (kind === 'goal' ? ['area','goal'].includes(entry.kind) : kind !== 'release' || entry.kind === 'tool')).map(entry => option(entry.id,names[entry.kind] + ' · ' + entry.title,item.parent)).join('')}</select></label>` : ''}
  ${!['area','goal'].includes(kind) ? `<fieldset class="wide"><legend>关联目标（可多选）</legend><div class="goal-options">${records.filter(entry => entry.kind === 'goal').map(entry => `<label><input type="checkbox" name="goals" value="${entry.id}" ${(item.goals ?? []).includes(entry.id) ? 'checked' : ''}>${escape(get(entry.parent)?.title + ' / ' + entry.title)}</label>`).join('') || '<span class="muted">在「目标体系」添加目标后可关联。</span>'}</div></fieldset>` : ''}
  ${['tool','release'].includes(kind) ? `<label>${kind === 'tool' ? '当前使用版本' : '版本号'}<input name="version" ${kind === 'release' ? 'required' : ''} value="${escape(item.version)}" placeholder="v1.0.0"></label>` : ''}
  <label>来源或访问链接<input name="link" type="url" value="${escape(item.link)}" placeholder="https://"></label>
  ${kind === 'tool' ? `<label>本地 EXE 或目录路径<input name="local" value="${escape(item.local)}"></label>` : ''}
  <label class="wide">${kind === 'knowledge' ? 'Markdown 正文' : kind === 'release' ? '更新日志' : '正文或说明'}<textarea name="notes">${escape(item.notes)}</textarea></label>
  ${kind === 'knowledge' ? `<div class="row wide"><select id="insert-link" aria-label="选择笔记">${option('','选择笔记链接')}${records.filter(entry => entry.kind === 'knowledge' && entry.id !== item.id).map(entry => option(entry.id,[entry.folder,entry.title].filter(Boolean).join('/'))).join('')}</select>
  ${button('插入链接','insert-link')}${button('预览 Markdown','preview-note')}</div><div class="markdown wide" id="note-preview" inert hidden></div>` : ''}
  </div><button class="primary">保存记录</button></form>`);
}
function detail(item) {
  const archived = records.find(entry => entry.archiveSource === item.id);
  const sourceInput = get(item.archiveSource);
  const parent = get(item.parent);
  const children = records.filter(entry => entry.parent === item.id);
  const grouped = ['area','goal'].includes(item.kind);
  const related = grouped ? scopeFor(records,item.id).filter(entry => entry.id !== item.id) : children;
  const goals = (item.goals ?? []).map(get).filter(Boolean);
  const inbound = item.kind === 'knowledge' ? backlinks(item) : [];
  const attachments = item.files.map(f => {
    const url = '/api/files/' + f.id;
    const media = /\.(mp4|webm|mov|m4v)$/i.test(f.name) ? `<video controls preload="metadata" src="${url}"></video>`
      : /\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(f.name) ? `<audio controls preload="metadata" src="${url}"></audio>`
      : /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name) ? `<img class="attachment-image" src="${url}" alt="${escape(f.name)}" loading="lazy">` : '';
    return `<div class="attachment"><span class="pill">${escape(f.role)}</span> ${escape(f.name)} · <a href="${url}?download">下载</a>${media}</div>`;
  }).join('');
  openDialog(`<div class="row bar"><span class="pill">${names[item.kind]} · ${escape(item.status)}</span>${button('关闭','close')}</div>
  <h1>${escape(item.title)}</h1>
  <p class="muted">${[item.version,item.folder,item.tags].filter(Boolean).map(escape).join(' · ')}</p>
  ${item.startDate || item.scheduled || item.endDate ? `<p>任务时间 ${escape([
    item.startDate || item.scheduled || item.endDate,
    item.scheduleTime,
    item.endDate && item.endDate !== (item.startDate || item.scheduled) ? '至 ' + item.endDate : item.endTime ? '至' : '',
    item.endTime
  ].filter(Boolean).join(' '))}</p>` : ''}
  ${item.alarmTime ? `<p>闹钟时间 ${escape(item.alarmTime)}（北京时间）${item.alarmDismissed ? ' · 已确认' : ''}</p>` : ''}
  ${item.category ? `<p><span class="pill">${escape(item.category)}</span> ${escape(item.summary)} <small class="muted">${captureMode[item.mode] ?? ''}</small></p>` : ''}
  <div class="row">${button('编辑','edit',item.id)}${item.link ? `<a class="button" href="${escape(item.link)}" target="_blank" rel="noopener noreferrer">打开链接</a>` : ''}
  ${item.kind === 'knowledge' ? button('删除笔记','knowledge-delete-one',item.id,'danger-button') : ''}
  ${['tool','release'].includes(item.kind) ? button('删除','tool-delete',item.id,'danger-button') : ''}
  ${button('查看关系图','graph',item.id)}
  ${grouped ? button('添加子目标','derive-goal',item.id) : ''}
  ${item.local ? button('打开本地工具','local',item.id) : ''}
  ${item.kind === 'inbox' ? button('转为项目','derive-project',item.id) : ''}
  ${archived ? button('查看归档笔记','view',archived.id) : ['inbox','project','tool','output'].includes(item.kind) ? button('沉淀知识','derive-knowledge',item.id) : ''}
  ${['inbox','project','knowledge','release'].includes(item.kind) ? button('登记成果','derive-output',item.id) : ''}
  ${item.kind === 'tool' ? button('登记版本','derive-release',item.id) : ''}</div>
  ${parent ? `<p>关联记录　${button(escape(parent.title),'view',parent.id,'link')}</p>` : ''}
  ${goals.length ? `<div class="row">关联目标 ${goals.map(goal => button(escape(goal.title),'view',goal.id,'link')).join('')}</div>` : ''}
  ${(item.sources ?? []).length ? `<div class="row">参考笔记 ${item.sources.map(get).filter(Boolean).map(source => button(escape(source.title),'view',source.id,'link')).join('')}</div>` : ''}
  ${item.kind === 'output' && item.sources ? `<article class="markdown">${renderNote(item.notes ?? '',records)}</article>` : item.kind === 'knowledge' ? `
  ${sourceInput || item.archiveSummary ? `<section><h2>输入归纳</h2>${item.archiveSummary ? '<p>' + escape(item.archiveSummary) + '</p>' : ''}${sourceInput ? `<details><summary>查看输入原文</summary><p class="notes">${escape(sourceInput.notes || sourceInput.link || sourceInput.title)}</p></details>` : ''}</section>` : ''}
  ${!sourceInput || item.notes !== sourceInput.notes ? `<article class="markdown">${renderNote(item.notes ?? '',records)}</article>` : ''}
  ${item.archiveSource || item.files.length || item.notes || item.link ? `<section class="ai-expansion"><h2>AI 拓展</h2>
  ${needsRecognition(item) ? '<p>附件待识别，可在此处理或在知识库统一处理。</p>' + button('识别并总结','expand-note',item.id) :
    item.expansion ? '<article class="markdown">' + renderNote(item.expansion,records) + '</article>' : '<p>待生成，可单独处理或在知识库统一处理。</p>' + button('生成拓展','expand-note',item.id)}
  ${item.attachmentWarnings?.length ? `<details><summary>查看未完整识别的附件</summary><ul>${item.attachmentWarnings.map(message=>'<li>' + escape(message) + '</li>').join('')}</ul></details>` : ''}</section>` : ''}
  <div class="row">${noteTags(item).map(name => button('#' + escape(name),'tag',name,'pill')).join('')}</div>
  <section class="panel"><h2>反向链接</h2>${table(inbound,'暂无其他笔记链接到这里。')}</section>` : `<p class="notes">${escape(item.notes)}</p>`}
  ${related.length ? `<section class="panel"><h2>${grouped ? '目标下的资源与成果' : '关联记录'}</h2>${table(related,'')}</section>` : ''}
  ${['schedule','project'].includes(item.kind) ? `<section class="panel task-memo"><h2>会议记录／备忘录</h2>
    <form id="task-memo-form" data-id="${escape(item.id)}">
    <label>记录内容<textarea name="memo" maxlength="12000" placeholder="在这里记录会议要点、决定和后续事项，也可以语音录入。">${escape(taskMemoDrafts.get(item.id)?.text ?? item.meetingNotes ?? '')}</textarea></label>
    <div class="row">${voiceLanguageSelect()}<button type="button" data-action="capture-voice" data-id="task-memo-form" aria-pressed="false">开始识别</button><button type="submit" class="primary">保存记录</button><span class="muted">保存后同步到知识库</span></div></form>
    ${item.meetingSummary || item.meetingExpansion ? '<section class="ai-expansion"><h3>AI 会议整理</h3>' +
      (item.meetingSummary ? '<p>' + escape(item.meetingSummary) + '</p>' : '') +
      (item.meetingExpansion ? '<article class="markdown">' + renderNote(item.meetingExpansion,records) + '</article>' : '') + '</section>' : ''}
    </section>` : ''}
  <section class="panel"><h2>附件与演示</h2>${attachments}
  <form id="upload" data-id="${item.id}"><div class="grid"><label>用途<select name="role">${roles.map(role => option(role,role)).join('')}</select></label><label>本地文件<input type="file" name="files" multiple required></label></div><button>上传所选文件</button></form></section>
  <div class="row"><label class="row"><input style="width:auto" id="backup-source" type="checkbox">包含源码</label>${button(grouped ? '导出复盘 ZIP' : '导出此记录 ZIP','export',item.id)}</div>`);
}
async function download(id) {
  const url = exportUrl(id,$('#backup-source')?.checked);
  // The browser streams the ZIP directly to disk, including large media files.
  const link = document.createElement('a');
  link.href = url;
  link.download = id ? '资源分享包.zip' : '资源备份.zip';
  link.click();
}
const today = () => new Intl.DateTimeFormat('sv-SE',{ timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
async function daily(day, editing = false) {
  if (!day) throw Error('请先选择日期');
  const item = await post('daily',{day});
  await refresh();
  if (editing) edit(item);
  else detail(item);
}
function importMarkdown() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.md,.markdown';
  input.addEventListener('change',async () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 1_500_000) return toast('Markdown 文件超过 1.5 MB');
    try { edit({kind:'knowledge',title:file.name.replace(/\.(markdown|md)$/i,''),notes:await file.text()}); }
    catch (error) { toast(error.message); }
  });
  input.click();
}
document.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const {action,id} = target.dataset;
  try {
    if (action === 'nav') {
      if (id === 'models') { await showAISettings(); return; }
      if (id !== page) recognition?.abort();
      if (id === 'project') projectMenuOpen = !projectMenuOpen;
      else projectMenuOpen = id === 'tool';
      if (id === 'output' && page !== 'output') outputDay = '';
      page = id;
      filter = '';
      render();
      if (id === 'project') $('#nav [data-id="project"]').focus({preventScroll:true});
    }
    if (action === 'capture-voice') captureVoice(id);
    if (action === 'capture-choose') $('#capture-files').click();
    if (action === 'capture-category' && !capturing) {
      if (!captureText.trim() && !captureFiles.length && !recognition) {
        const category = get(id);
        if (category) detail(category);
        return;
      }
      captureCategory = id === captureCategory ? '' : id;
      render();
      document.querySelector(`[data-action="capture-category"][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
    }
    if (action === 'capture-remove' && !capturing) { captureFiles.splice(Number(id),1); render(); }
    if (action === 'category-add') {
      edit({kind:'area'});
      $('#record-form').dataset.categoryAdded = 'true';
    }
    if (action === 'view') detail(get(id));
    if (action === 'storage-settings') await showStorageSettings();
    if (action === 'ai-models' || action === 'ai-test') {
      target.disabled = true;
      const result = $('#ai-settings-result');
      result.textContent = action === 'ai-models' ? '正在读取本机模型…' : '正在测试模型，首次加载可能需要一些时间…';
      try {
        const form = $('#ai-settings-form');
        const data = Object.fromEntries(new FormData(form));
        const response = await post(action,{...data,enabled:form.elements.enabled.checked});
        if (action === 'ai-models') {
          $('#local-model-list').innerHTML = response.map(model=>option(model.name,model.name)).join('');
          if (!form.elements.model.value && response.length) form.elements.model.value = response[0].name;
          result.textContent = response.length ? '已读取 ' + response.length + ' 个模型，可在模型名称中选择。' : '服务已连接，尚未安装模型。请先在 Ollama 下载模型。';
        } else result.textContent = '模型测试成功 · ' + response.reply;
      } catch (error) {
        result.textContent = error.message === 'fetch failed' ? '无法连接本机服务，请确认 Ollama 已启动，地址和端口正确。' : error.message;
      } finally { target.disabled = false; }
    }
    if (action === 'api-model-test') {
      target.disabled = true;
      const status = $('#api-model-result');
      status.textContent = '正在测试 API 模型…';
      try {
        const form = $('#api-model-form');
        const value = {...Object.fromEntries(new FormData(form)),enabled:form.elements.enabled.checked,clearKey:form.elements.clearKey.checked};
        const result = await post('api-model-test',value);
        status.textContent = '测试成功 · ' + result.reply;
      } catch (error) { status.textContent = error.message; }
      finally { target.disabled = false; }
    }
    if (action === 'storage-pick') {
      target.disabled = true;
      target.textContent = '正在选择…';
      try {
        await showStorageFolders();
      } finally {
        target.disabled = false;
        target.textContent = '选择文件夹';
      }
    }
    if (action === 'storage-browse') await showStorageFolders(id);
    if (action === 'storage-browser-close') { ++storageBrowseRequest; $('#storage-browser').hidden = true; }
    if (action === 'storage-folder-use') {
      $('#storage-destination').value = id;
      $('#storage-destination').dispatchEvent(new Event('input',{bubbles:true}));
      ++storageBrowseRequest;
      $('#storage-browser').hidden = true;
    }
    if (action === 'tool-delete') await previewToolDeletion(id);
    if (action === 'task-processed' || action === 'task-unfinished') {
      target.disabled = true;
      await post('records/' + id,{...get(id),status:action === 'task-processed' ? '已完成' : '待处理'});
      dialog.close();
      await refresh();
      toast(action === 'task-processed' ? '已标记为已处理' : '已标记为未完成');
    }
    if (action === 'task-delete') {
      const preview = await post('delete-task',{id});
      pendingDeletion = {id,endpoint:'delete-task',expected:preview.records.map(item=>item.id),expectedFiles:preview.fileIds};
      const menu = target.closest('.task-actions-menu');
      if (menu) menu.innerHTML = `<p>删除此任务及 ${preview.files.length} 个独占附件？</p>${button('确认删除','knowledge-delete-confirm','','danger-button')}${button('取消','task-delete-cancel',id)}`;
    }
    if (action === 'task-delete-cancel') {
      const dropdown = target.closest('details');
      dropdown.querySelector('.task-actions-menu').innerHTML = taskActionChoices(id);
      dropdown.open = false;
      pendingDeletion = undefined;
    }
    if (action === 'task-toggle') {
      const item = get(id);
      target.disabled = true;
      await post('records/' + id,{...item,status:item.status === '已完成' ? '待处理' : '已完成'});
      await refresh();
    }
    if (action === 'knowledge-delete-one') await previewKnowledgeDeletion({ids:[id]});
    if (action === 'knowledge-delete-selected') {
      if (!selectedNotes.size) throw Error('请先勾选要删除的笔记');
      await previewKnowledgeDeletion({ids:[...selectedNotes]});
    }
    if (action === 'knowledge-delete-date') {
      const from = $('#delete-note-from').value, to = $('#delete-note-to').value;
      if (!from && !to) throw Error('请至少填写一个日期');
      await previewKnowledgeDeletion({from,to});
    }
    if (action === 'knowledge-delete-confirm') {
      target.disabled = true;
      try {
        const result = await post(pendingDeletion.endpoint || 'delete-knowledge',{...pendingDeletion,confirm:true});
        selectedNotes.clear();
        pendingDeletion = undefined;
        dialog.close();
        await refresh();
        toast('已删除 ' + result.records.length + ' 条记录' + (result.cleanupErrors ? '，' + result.cleanupErrors + ' 个附件未能从磁盘移除' : ''));
      } finally { target.disabled = false; }
    }
    if (action === 'expand-batch') {
      target.disabled = true;
      try {
        expansionStatus = await post('expand-batch',{});
        showExpansionStatus();
        if (expansionStatus.batch?.running) void pollExpansion();
        else await refresh();
      } finally { target.disabled = false; }
    }
    if (action === 'expand-note') {
      target.disabled = true;
      try {
        const item = await post('expand/' + id,{});
        await refresh();
        if (dialog.open && dialog.contains(target)) detail(item);
      } finally { target.disabled = false; }
    }
    if (action === 'graph') { page = 'graph'; graphId = id; dialog.close(); render(); }
    if (action === 'graph-summary') graphSummary(get(id));
    if (action === 'graph-mode') { graphMode = id; render(); }
    if (action === 'graph-zoom') zoomGraph(id);
    if (action === 'graph-color-reset') updateCanvasColor('#000000',true);
    if (action === 'nebula-mode') {
      orbitView.mode = id;
      for (const control of document.querySelectorAll('[data-action="nebula-mode"]')) control.setAttribute('aria-pressed',String(control.dataset.id === id));
      updateOrbit();
    }
    if (action === 'nebula-reset') {
      Object.assign(orbitView,{yaw:0,pitch:0,x:0,y:0});
      updateOrbit();
    }
    if (action === 'edit') edit(get(id));
    if (action === 'add') edit({kind:id});
    if (action === 'import-tool') toolImportDialog();
    if (action === 'close') {
      if (voiceForm === 'task-memo-form') recognition?.abort();
      dialog.close();
    }
    if (action === 'export') await download(id);
    if (action === 'calendar-select') {
      const now = performance.now();
      // Rendering replaces the date button, so retain the first click across renders.
      const doubleClick = event.detail > 1 || event.detail > 0 &&
        calendarClick?.day === id && now - calendarClick.time < 500;
      calendarClick = doubleClick || event.detail === 0 ? undefined : {day:id,time:now};
      selectedDay = id;
      render();
      if (doubleClick) calendarDayDialog(id);
    }
    if (action === 'calendar-day') { calendarClick = undefined; selectedDay = id; render(); }
    if (action === 'calendar-open') { selectedDay = id; render(); calendarDayDialog(id); }
    if (action === 'calendar-note') await daily(id,true);
    if (action === 'calendar-project') edit({kind:'project',scheduled:id});
    if (action === 'calendar-tool') toolImportDialog(id);
    if (action === 'calendar-add') edit({kind:'schedule',scheduled:id});
    if (action === 'checkin') checkinDialog({scheduled:id});
    if (action === 'checkin-period') {
      const [start,end] = id.split('/');
      const todayKey = today();
      const items = records.filter(item => item.kind === 'checkin' && item.scheduled >= start && item.scheduled <= end && item.scheduled <= todayKey)
        .sort((a,b)=>a.scheduled.localeCompare(b.scheduled));
      openDialog(`<div class="row bar"><h2>${escape(start)} 至 ${escape(end)}</h2>${button('关闭','close')}</div>${items.length ?
        `<ul class="calendar-entries">${items.map(item=>`<li>${escape(item.scheduled)} ${button(escape(item.title),'view',item.id,'link')}</li>`).join('')}</ul>` :
        '<p class="muted">这段时间还没有打卡。</p>'}`);
    }
    if (action === 'checkin-category') {
      const form = $('#record-form');
      form.elements.checkinCategory.value = form.checkinCategories[Number(id)];
      for (const choice of form.querySelectorAll('[data-action="checkin-category"]')) choice.classList.toggle('primary',choice === target);
    }
    if (action === 'calendar-output') { outputDay = id; page = 'output'; dialog.close(); render(); }
    if (action === 'clear-output-day') { outputDay = ''; render(); }
    if (action === 'alarm-audio') { await enableAlarmAudio(); checkAlarms(); }
    if (action === 'alarm-dismiss') {
      await post('alarm-dismiss/' + id,{key:alarmKey(get(id))});
      await refresh();
    }
    if (action === 'assistant-save') {
      const [index,kind] = id.split('/');
      const entry = conversation[Number(index)];
      const goal = get(entry.target);
      target.disabled = true;
      try {
        const saved = await post('records',{kind,title:entry.title,notes:entry.content,status:kind === 'project' ? '待处理' : '已完成',
          goals:goal?.kind === 'goal' ? [goal.id] : [],parent:goal?.kind === 'area' ? goal.id : '',
          sources:entry.sources.map(source => source.id),scheduled:entry.day || ''});
        entry.saved[kind] = saved.id;
        await refresh();
        toast('已写入' + names[kind]);
      } finally { target.disabled = false; }
    }
    if (action === 'today' || action === 'daily') await daily(action === 'today' ? today() : $('#daily-date').value);
    if (action === 'import-md') importMarkdown();
    if (action === 'vault') location.href = '/api/vault' + ($('#backup-source')?.checked ? '?source=1' : '');
    if (action === 'tag') { page = 'knowledge'; selectedNotes.clear(); tag = id; noteFolder = ''; dialog.close(); render(); }
    if (action === 'create-note') {
      const parts = id.replace(/#.*$/,'').replace(/\.md$/i,'').split('/');
      const title = parts.pop()?.trim();
      if (title) edit({kind:'knowledge',title,folder:parts.join('/')});
    }
    if (action === 'insert-link') {
      const linked = get($('#insert-link').value);
      if (!linked) return toast('请先选择要链接的笔记');
      const area = $('textarea[name="notes"]');
      area.setRangeText('[[' + [linked.folder,linked.title].filter(Boolean).join('/') + ']]',area.selectionStart,area.selectionEnd,'end');
      area.focus();
    }
    if (action === 'preview-note') {
      const preview = $('#note-preview');
      preview.hidden = !preview.hidden;
      if (!preview.hidden) preview.innerHTML = renderNote($('textarea[name="notes"]').value,records);
    }
    if (action === 'local') { await post('open/' + id,{}); toast('已发出打开指令'); }
    if (action.startsWith('derive-')) {
      const kind = action.slice(7);
      const parent = get(id);
      edit({kind,parent:id,title:kind === 'goal' ? '' : kind === 'release' ? parent.title : parent.title + ' · ' + names[kind]});
    }
  } catch (error) { toast(error.message); }
});
document.addEventListener('submit',async event => {
  const form = event.target;
  if (form.id === 'mobile-logout-form') return;
  event.preventDefault();
  const data = new FormData(form);
  const submit = form.querySelector('button[type="submit"], button:not([type])');
  submit.disabled = true;
  try {
    if (form.id === 'api-model-form') {
      const settings = {...Object.fromEntries(data),enabled:form.elements.enabled.checked,clearKey:form.elements.clearKey.checked};
      const result = await post('api-model-settings',settings);
      form.elements.apiKey.value = '';
      form.elements.apiKey.placeholder = result.hasKey ? 'Key 已保存，留空保留' : '输入 API Key';
      form.elements.clearKey.checked = false;
      $('#api-model-result').textContent = result.enabled ? '已保存，Codex 失败时自动切换到 ' + result.model : '已保存，备用模型未启用';
      toast('备用模型配置已保存');
      return;
    }
    if (form.id === 'ai-settings-form') {
      const settings = {...Object.fromEntries(data),enabled:form.elements.enabled.checked};
      await post('ai-settings',settings);
      $('#ai-settings-result').textContent = settings.enabled ? '已保存，本机 AI 已启用。' : '已保存，本机 AI 已停用。';
      toast('大模型配置已保存');
      return;
    }
    if (form.id === 'task-memo-form') {
      if (recognition && voiceForm === form.id) throw Error('请先停止语音录入再保存');
      const item = get(form.dataset.id);
      const draft = taskMemoDrafts.get(item.id);
      const result = await post('task-memo/' + item.id,{text:String(data.get('memo')),expected:draft?.base ?? item.meetingNotes ?? ''});
      taskMemoDrafts.delete(item.id);
      await refresh();
      detail(result);
      toast('会议记录已保存并同步到知识库');
      return;
    }
    if (form.id === 'calendar-plan-form') {
      submit.textContent = '正在识别计划…';
      const result = await post('capture',{text:String(data.get('plan')),plan:true,referenceDay:form.dataset.day,captureId:form.dataset.captureId ||= crypto.randomUUID()});
      if (result.planError || result.planUnresolved?.length || !result.planCount) {
        await refresh();
        toast(result.planError || '已安排 ' + result.planCount + ' 项，部分日期需补充，请查看收录原文');
      } else {
        calendarPlanDraft = '';
        await refresh();
        toast('已排入日历 ' + result.planCount + ' 项计划');
      }
      return;
    }
    if (form.id === 'storage-form') {
      submit.textContent = '正在复制…';
      try {
        const result = await post('storage-settings',{destination:data.get('destination')});
        if (dialog.open && dialog.contains(form)) await showStorageSettings();
        toast(result.moved ? '已切换到新存储目录，原目录已保留' : '当前已在使用此目录');
      } finally { submit.textContent = '复制并切换'; }
    }
    if (form.id === 'tool-import') {
      const file = data.get('package');
      const local = data.get('local').trim();
      const scheduled = data.get('scheduled');
      if (file?.name && local) throw Error('请选择软件包或填写本地路径，两者选一');
      if (!file?.name && !local) throw Error('请先选择软件包或填写本地路径');
      const result = file?.name
        ? await api('import-tool',{method:'POST',headers:{'x-filename':encodeURIComponent(file.name),'x-scheduled':scheduled},body:file})
        : await post('import-tool',{local,scheduled});
      await refresh();
      detail(result.tool);
      toast(result.projectCreated ? '已建立项目：' + result.project.title : '已关联项目：' + result.project.title);
    }
    if (form.id === 'assistant-form') {
      if (answering || (recognition && voiceForm === form.id)) return;
      const input = Object.fromEntries(data);
      const engine = event.submitter?.value === 'codex' ? 'codex' : '';
      const day = outputDay;
      const history = conversation.map(entry => ({role:entry.role,content:entry.content})).slice(-6);
      answering = true;
      conversation.push({role:'user',content:input.text});
      render();
      try {
        const result = await post('assist',{...input,history,engine});
        await refresh();
        conversation.push({...result,role:'assistant',day,saved:{}});
        outputText = '';
      } catch (error) {
        conversation.pop();
        throw error;
      } finally {
        answering = false;
        render();
      }
    }
    if (form.id === 'capture-form') {
      if (capturing || recognition) return;
      const text = String(data.get('text') ?? '');
      if (!text.trim() && !captureFiles.length) throw Error('请输入内容或添加附件');
      captureId ||= crypto.randomUUID();
      capturing = true;
      render();
      const status = message => {
        captureProgress = message;
        const field = $('#capture-progress');
        if (field) field.textContent = message;
      };
      try {
        for (const [index,entry] of captureFiles.entries()) {
          if (entry.upload) continue;
          status('正在暂存附件 ' + (index+1) + ' / ' + captureFiles.length);
          const result = await api('capture-upload',{method:'POST',headers:{'x-filename':encodeURIComponent(entry.file.name)},body:entry.file});
          entry.upload = result.id;
        }
        status('正在归类和归档');
        captureResult = await post('capture',{text,captureId,categoryId:captureCategory,uploads:captureFiles.map(entry => entry.upload)});
        captureText = '';
        captureCategory = '';
        captureId = '';
        captureFiles.length = 0;
        await refresh();
      } catch (error) {
        if (error.message.includes('暂存附件已过期')) for (const entry of captureFiles) delete entry.upload;
        throw error;
      } finally {
        captureProgress = '';
        capturing = false;
        render();
      }
    }
    if (form.id === 'record-form') {
      const id = form.dataset.id;
      if (data.get('kind') === 'schedule') {
        const hour = data.get('startHour');
        const minute = data.get('startMinute');
        if (Boolean(hour) !== Boolean(minute)) throw Error('请同时选择起始小时和分钟，或都留空');
        data.set('scheduleTime',hour ? hour + ':' + minute : '');
        const endHour = data.get('endHour');
        const endMinute = data.get('endMinute');
        if (Boolean(endHour) !== Boolean(endMinute)) throw Error('请同时选择截止小时和分钟，或都留空');
        data.set('endTime',endHour ? endHour + ':' + endMinute : '');
        data.delete('endHour');
        data.delete('endMinute');
        data.set('scheduled',data.get('startDate') || '');
        data.delete('startHour');
        data.delete('startMinute');
      }
      if (data.get('alarmTime')) void enableAlarmAudio(false).catch(() => {});
      const item = await post('records' + (id ? '/' + id : ''),{...Object.fromEntries(data),goals:data.getAll('goals')});
      await refresh();
      if (form.dataset.checkin) {
        selectedDay = item.scheduled;
        render();
        calendarDayDialog(item.scheduled);
        toast('已保存打卡');
        return;
      }
      if (form.dataset.categoryAdded) {
        dialog.close();
        toast('分类已新增');
        return;
      }
      detail(item);
      toast('记录已保存');
    }
    if (form.id === 'upload') {
      const id = form.dataset.id;
      for (const file of data.getAll('files')) {
        await api('files/' + id,{method:'POST',headers:{'x-filename':encodeURIComponent(file.name),'x-role':encodeURIComponent(data.get('role'))},body:file});
      }
      await refresh();
      detail(get(id));
      toast('文件已存入本地工作区');
    }
  } catch (error) { toast(error.message); }
  finally {
    submit.disabled = false;
    if (form.id === 'calendar-plan-form') submit.textContent = 'AI 识别并排入日历';
  }
});
document.addEventListener('change',async event => {
  const statusSelect = event.target.closest('[data-record-status]');
  if (statusSelect) {
    const item = get(statusSelect.dataset.recordStatus);
    if (!item || item.status === statusSelect.value) return;
    statusSelect.disabled = true;
    try {
      const saved = await post('records/' + item.id,{...item,status:statusSelect.value});
      item.status = saved.status;
      await refresh();
      toast('状态已更新');
    } catch (error) {
      statusSelect.value = item.status;
      toast(error.message);
    } finally {
      statusSelect.disabled = false;
    }
    return;
  }
  if (event.target.matches('[data-voice-language]')) {
    if (recognition || !voiceLanguages.some(([code])=>code === event.target.value)) return;
    voiceLanguage = event.target.value;
    try { localStorage.setItem('mw-voice-language',voiceLanguage); } catch {}
    for (const select of document.querySelectorAll('[data-voice-language]')) select.value = voiceLanguage;
  }
  if (event.target.id === 'graph-color') updateCanvasColor(event.target.value,true);
  if (event.target.id === 'capture-files') addCaptureFiles(event.target.files);
  if (event.target.id === 'checkin-range') { checkinRange = event.target.value; render(); }
  if (event.target.id === 'filter') { filter = event.target.value; render(); }
  if (event.target.id === 'graph-select') { graphId = event.target.value; render(); }
  if (event.target.id === 'graph-depth') { graphDepth = Number(event.target.value); render(); }
  if (event.target.dataset.noteSelect) {
    if (event.target.checked) selectedNotes.add(event.target.dataset.noteSelect);
    else selectedNotes.delete(event.target.dataset.noteSelect);
    $('#selected-note-count').textContent = selectedNotes.size;
  }
  if (event.target.id === 'note-folder') { selectedNotes.clear(); noteFolder = event.target.value; render(); }
  if (event.target.id === 'note-tag') { selectedNotes.clear(); tag = event.target.value; render(); }
});
for (const eventName of ['dragover','drop']) {
  $('#content').addEventListener(eventName,event => {
    if (!event.target.closest('#capture-form .capture-composer') || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (eventName === 'drop') addCaptureFiles(event.dataTransfer.files);
  });
}
document.addEventListener('keydown',event => {
  if (event.target.matches('.graph-stage[data-orbit]') && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) {
    event.preventDefault();
    const x = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    const y = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (orbitView.mode === 'pan') { orbitView.x += x*34; orbitView.y += y*34; }
    else { orbitView.yaw += x*.18; orbitView.pitch += y*.18; }
    updateOrbit();
    return;
  }
  const node = event.target.closest('.graph-node,.checkin-point');
  if (!node || !['Enter',' '].includes(event.key)) return;
  event.preventDefault();
  node.dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
document.addEventListener('input',event => {
  if (event.isTrusted && recognition && event.target.matches('#' + voiceForm + ' textarea')) {
    recognition.abort();
  }
  if (event.target.matches('#task-memo-form textarea')) {
    const id = event.target.closest('form').dataset.id;
    taskMemoDrafts.set(id,{text:event.target.value,base:taskMemoDrafts.get(id)?.base ?? get(id).meetingNotes ?? ''});
  }
  if (event.target.id === 'graph-color') updateCanvasColor(event.target.value);
  if (event.target.id === 'tool-search') {
    toolQuery = event.target.value;
    $('#tool-results').innerHTML = toolTable();
  }
  if (event.target.matches('#capture-form textarea')) captureText = event.target.value;
  if (event.target.matches('#calendar-plan-form textarea')) calendarPlanDraft = event.target.value;
  if (event.target.matches('#assistant-form textarea')) outputText = event.target.value;
});
const appearance = { layout:'top', theme:'google', display:'day', canvas:'#000000', collapsed:false, styleVersion:1 };
try {
  const stored = JSON.parse(localStorage.getItem('resource-desk-appearance'));
  if (['side','top'].includes(stored?.layout)) appearance.layout = stored.layout;
  if (stored?.styleVersion === 1 && ['google','blue','green','purple','amber'].includes(stored.theme)) appearance.theme = stored.theme;
  if (stored?.display === 'night' || stored?.theme === 'dark') appearance.display = 'night';
  if (validCanvasColor(stored?.canvas)) appearance.canvas = stored.canvas;
  appearance.collapsed = stored?.collapsed === true;
} catch {}
function applyAppearance(persist = false) {
  const root = document.documentElement;
  root.dataset.menu = appearance.layout;
  root.dataset.theme = appearance.display === 'night' ? 'dark' : appearance.theme;
  root.dataset.palette = appearance.theme;
  root.dataset.display = appearance.display;
  root.dataset.menuCollapsed = String(appearance.collapsed);
  $('#menu-layout').value = appearance.layout;
  $('#theme-select').value = appearance.theme;
  $('#display-mode').value = appearance.display;
  const toggle = $('#nav-toggle');
  const title = appearance.collapsed ? '展开菜单' : '折叠菜单';
  toggle.textContent = appearance.layout === 'top' ? (appearance.collapsed ? '⌄' : '⌃') : (appearance.collapsed ? '›' : '‹');
  toggle.title = title;
  toggle.setAttribute('aria-label',title);
  toggle.setAttribute('aria-expanded',String(!appearance.collapsed));
  if (persist) storeAppearance();
}
function storeAppearance() {
  try { localStorage.setItem('resource-desk-appearance',JSON.stringify(appearance)); } catch {}
}
$('#menu-layout').addEventListener('change',event => { appearance.layout = event.target.value; applyAppearance(true); });
$('#theme-select').addEventListener('change',event => { appearance.theme = event.target.value; applyAppearance(true); });
$('#display-mode').addEventListener('change',event => { appearance.display = event.target.value; applyAppearance(true); });
$('#nav-toggle').addEventListener('click',() => { appearance.collapsed = !appearance.collapsed; applyAppearance(true); });
applyAppearance();
refresh().catch(error => toast(error.message));
void pollExpansion();
function updateTimeDisplays() {
  checkAlarms();
  updateCalendarClock();
}
window.setInterval(updateCalendarClock,1000);
window.setInterval(checkAlarms,10000);
document.addEventListener('visibilitychange',() => { if (!document.hidden) updateTimeDisplays(); });
$('#content').addEventListener('wheel',event => {
  if (!event.deltaY || !event.target.closest('.graph-stage')) return;
  event.preventDefault();
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
  const delta = Math.max(-120,Math.min(120,event.deltaY*units));
  zoomGraph(Math.exp(-delta*.0025),event);
},{passive:false});
$('#content').addEventListener('pointerdown',event => {
  if (!event.isPrimary || event.button !== 0) return;
  ignoreOrbitClick = false;
  const stage = event.target.closest('.graph-stage[data-orbit]');
  if (!stage) return;
  const svg = stage.querySelector('svg');
  orbitDrag = {stage,svg,id:event.pointerId,x:event.clientX,y:event.clientY,started:false,mode:event.shiftKey ? 'pan' : orbitView.mode};
});
document.addEventListener('pointermove',event => {
  const drag = orbitDrag;
  if (!drag || event.pointerId !== drag.id || !drag.stage.isConnected) return;
  const dx = event.clientX-drag.x, dy = event.clientY-drag.y;
  if (!drag.started) {
    if (Math.hypot(dx,dy) < 5) return;
    drag.stage.setPointerCapture(event.pointerId);
    drag.started = true;
    drag.stage.classList.add('is-dragging');
  }
  event.preventDefault();
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (drag.mode === 'pan') {
    const unit = drag.svg.viewBox.baseVal.width/drag.svg.getBoundingClientRect().width;
    orbitView.x += dx*unit;
    orbitView.y += dy*unit;
  } else {
    orbitView.yaw += dx*.01;
    orbitView.pitch += dy*.01;
  }
  updateOrbit();
});
for (const name of ['pointerup','pointercancel']) document.addEventListener(name,event => {
  if (event.pointerId !== orbitDrag?.id) return;
  orbitDrag.stage.classList.remove('is-dragging');
  ignoreOrbitClick = name === 'pointerup' && orbitDrag.started;
  orbitDrag = undefined;
});
$('#content').addEventListener('click',event => {
  if (!ignoreOrbitClick || !event.target.closest('.graph-stage[data-orbit]') || !event.detail) return;
  ignoreOrbitClick = false;
  event.stopPropagation();
},true);


if (mobileAccess) {
  const storageButton = document.querySelector('.storage-settings-button');
  const logout = document.createElement('form');
  logout.id = 'mobile-logout-form';
  logout.method = 'POST';
  logout.action = '/mobile-logout';
  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = '退出手机访问';
  logout.append(button);
  storageButton.replaceWith(logout);
}

document.addEventListener('click',event => {
  const current = event.target.closest('.task-actions-dropdown');
  for (const menu of document.querySelectorAll('.task-actions-dropdown[open]')) {
    if (menu !== current) menu.open = false;
  }
});
document.addEventListener('keydown',event => {
  if (event.key !== 'Escape') return;
  for (const menu of document.querySelectorAll('.task-actions-dropdown[open]')) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});
