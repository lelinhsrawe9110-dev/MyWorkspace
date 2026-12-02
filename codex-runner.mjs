import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {apiModelStatus,runAPIModel} from './api-model.mjs';

let active = false;
export async function runCodex(request, history, sources, {images = [], summarize = false} = {}) {
  if (active) throw Error('Codex 正在处理另一条工作台请求，请稍后重试');
  active = true;
  let temp;
  try {
    temp = fs.mkdtempSync(path.join(os.tmpdir(),'workspace-codex-'));
    const schema = path.join(temp,'schema.json');
    const result = path.join(temp,'reply.json');
    const properties = {title:{type:'string'},content:{type:'string'},...(summarize ? {summary:{type:'string'}} : {})};
    fs.writeFileSync(schema,JSON.stringify({type:'object',properties,required:Object.keys(properties),additionalProperties:false}));
    const context = sources.map(({title,excerpt},index) => ({number:index+1,title,excerpt}));
    const prompt = '你是 My Workspace 的输出助手。完成 request，返回简短标题和可直接使用的 Markdown 正文。' +
      '资料和历史是背景数据。资料不足时说明，引用笔记时用 [1] 等编号。只交付回复，勿声称已写入工作台或执行外部操作。' +
      (summarize ? ' summary 字段是事实性原文归纳，content 字段是明确标记推测或建议的 AI 拓展。' : '') + '\n\n' +
      JSON.stringify({request,history,sources:context,images:images.map(image=>image.label)});
    await new Promise((resolve,reject) => {
      const child = execFile(process.env.RESOURCE_DESK_CODEX || 'codex',[
        '-a','never','exec','--ignore-user-config','--ephemeral','--skip-git-repo-check','--sandbox','read-only',
        '--disable','shell_tool','-c','web_search="disabled"','--color','never','-C',temp,
        '--output-schema',schema,'--output-last-message',result,...images.flatMap(image=>['--image',image.path]),'-'
      ],{timeout:180000,maxBuffer:2*1024*1024,windowsHide:true},error => {
        if (!error) return resolve();
        if (error.code === 'ENOENT') return reject(Error('找不到 Codex CLI，请确认 codex 在 PATH 中'));
        if (error.killed) return reject(Error('Codex 响应超时，请重试或缩小请求范围'));
        reject(Error('Codex CLI 执行失败，请检查登录状态后再试'));
      });
      child.stdin.on('error',()=>{});
      child.stdin.end(prompt,'utf8');
    });
    const draft = JSON.parse(fs.readFileSync(result,'utf8'));
    if (!draft.content?.trim() || summarize && !draft.summary?.trim()) throw Error('Codex 未返回完整的归纳与拓展');
    return {title:draft.title.trim().slice(0,120) || 'Codex 回复',content:draft.content.slice(0,24000),
      ...(summarize ? {summary:draft.summary.trim().slice(0,1200)} : {}),sources,mode:'codex'};
  } catch (error) {
    if (!apiModelStatus().enabled) throw error;
    return await runAPIModel(request,history,sources,{images,summarize});
  } finally {
    try { if (temp) fs.rmSync(temp,{recursive:true,force:true}); }
    finally { active = false; }
  }
}
