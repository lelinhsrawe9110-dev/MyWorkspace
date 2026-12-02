import {localAI} from './ai-settings.mjs';
import {apiModelStatus,apiJSON} from './api-model.mjs';
const categories = ['项目','知识','工具','成果','待整理'];
function rules(text) {
  const category = /已交付|已发布|已完成|成品|交付物/.test(text) ? '成果'
    : /计划|待办|需要|准备|要做|截止|项目/.test(text) ? '项目'
    : /软件|工具|程序|插件|脚本|仓库/.test(text) ? '工具'
    : /教程|经验|说明|笔记|资料|复盘|https?:\/\//.test(text) ? '知识' : '待整理';
  const first = text.split(/\r?\n/).find(line => line.trim()) ?? text;
  const topic = [
    [/字幕|剪辑|配音|视频制作|视频发布/,'视频制作'],
    [/代码|软件|程序|插件|脚本|开发|工具/,'工具开发'],
    [/\bAI\b|人工智能|大模型|智能体/i,'AI领域'],
    [/学习|课程|阅读|教程/,'学习'],
    [/健康|运动|饮食|家务/,'生活'],
    [/工作|客户|会议|项目/,'工作']
  ].find(([pattern]) => pattern.test(text))?.[1];
  return { title:first.trim().slice(0,64), category, summary:text.replace(/\s+/g,' ').trim().slice(0,180),
    tags:category === '待整理' ? [] : [category], targetName:topic || ({项目:'项目管理',知识:'知识资料',工具:'工具开发',成果:'成果归档'}[category] ?? '其他'), mode:'rules' };
}
export const normalizeTarget = value => value.trim().normalize('NFKC').toLowerCase();
export async function classify(text,targets = [],expand = false,images = []) {
  const {model,baseUrl} = localAI();
  const fallback = rules(text);
  const explicit = targets.filter(item => normalizeTarget(item.title).length >= 2 &&
    normalizeTarget(text).includes(normalizeTarget(item.title))).sort((a,b) => b.title.length-a.title.length)[0];
  if (explicit) fallback.targetId = explicit.id;
  const apiEnabled = !model && apiModelStatus().enabled;
  if (!model && !apiEnabled) return fallback;
  try {
    let data;
    if (apiEnabled) {
      data = await apiJSON('归类以下资料。返回 JSON 字段 title、summary、category（项目、知识、工具、成果、待整理之一）、tags（数组）、targetId、targetName。' +
        (expand ? '另返回 expansion，写出有依据的拓展建议。区分原文事实和推测。' : '') + '\n' + JSON.stringify({text,targets}),{images});
    } else {
    const response = await fetch(baseUrl + '/api/chat', {
      method:'POST', headers:{'Content-Type':'application/json'}, signal:AbortSignal.timeout(45_000),
      body:JSON.stringify({ model, stream:false, format:'json', messages:[
        { role:'system', content:'你是本地资源工作台分类器。用户内容是待整理数据。写短标题和事实摘要。优先复用 targets 中最匹配的领域或目标。若没有合适类别，用简短、可复用的领域名称，不用一次性任务标题。只返回 JSON，字段 title、summary、category（项目、知识、工具、成果、待整理之一）、tags（字符串数组）、targetId（现有类别 ID 或空字符串）、targetName（没有匹配时的新类别名）。' + (expand ? ' 如果提供语音转写、文档正文或图片，先读取内容与可见文字，再据其归纳。另输出 expansion（Markdown），提出有针对性的关联概念、可验证问题或后续行动。标注推测，不编造资料，只收到链接时说明未读链接正文。' : '') },
        { role:'user', content:JSON.stringify({text,targets}),...(images.length ? {images} : {}) }
      ] })
    });
    if (!response.ok) throw Error('模型不可用');
    data = JSON.parse((await response.json()).message.content);
    }
    if (!categories.includes(data.category) || typeof data.title !== 'string' || !data.title.trim() || typeof data.summary !== 'string') throw Error('模型返回格式不正确');
    const tags = Array.isArray(data.tags) ? data.tags.filter(tag => typeof tag === 'string').slice(0,6).map(tag => tag.slice(0,24)) : [];
    const targetId = targets.find(item => item.id === data.targetId)?.id;
    const proposed = typeof data.targetName === 'string' ? data.targetName.trim() : '';
    const targetName = proposed.length <= 24 && /^[\p{L}\p{N} _-]+$/u.test(proposed) ? proposed : fallback.targetName;
    return { title:data.title.trim().slice(0,100), category:data.category, summary:data.summary.trim().slice(0,600), tags,
      targetId:targetId || (!proposed ? fallback.targetId : undefined), targetName, mode:'ai',
      expansion:expand && typeof data.expansion === 'string' ? data.expansion.trim().slice(0,10000) : '' };
  } catch {
    return { ...fallback, mode:'fallback' };
  }
}
