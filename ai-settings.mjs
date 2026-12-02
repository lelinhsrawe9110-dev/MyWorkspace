import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

const configFile = process.env.RESOURCE_DESK_AI_CONFIG ||
  path.join(path.dirname(fileURLToPath(import.meta.url)),'.ai-local.json');
export function validateAISettings(input) {
  const url = new URL(input.baseUrl || 'http://127.0.0.1:11434');
  if (url.protocol !== 'http:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash || !['','/'].includes(url.pathname)) {
    throw Error('请输入本机 Ollama 地址，例如 http://127.0.0.1:11434');
  }
  const model = typeof input.model === 'string' ? input.model.trim() : '';
  if (model.length > 200 || /[\s\x00-\x1f]/.test(model)) throw Error('模型名称格式无效');
  if (input.enabled && !model) throw Error('请选择或填写模型名称');
  return {enabled:input.enabled === true,baseUrl:url.origin,model};
}
export function getAISettings() {
  if (fs.existsSync(configFile)) return validateAISettings(JSON.parse(fs.readFileSync(configFile,'utf8').replace(/^\uFEFF/,'')));
  return validateAISettings({enabled:Boolean(process.env.RESOURCE_DESK_AI_MODEL),model:process.env.RESOURCE_DESK_AI_MODEL || '',
    baseUrl:process.env.RESOURCE_DESK_AI_URL || 'http://127.0.0.1:11434'});
}
export function localAI() {
  const settings = getAISettings();
  return {...settings,model:settings.enabled ? settings.model : ''};
}
export async function listLocalModels(input) {
  const settings = validateAISettings({...input,enabled:false});
  const response = await fetch(settings.baseUrl + '/api/tags',{redirect:'error',signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw Error('无法读取本机模型列表，请检查 Ollama 服务');
  const result = await response.json();
  if (!Array.isArray(result.models)) throw Error('本机服务未返回有效的模型列表');
  return result.models.map(item=>({name:item.name,size:item.size})).filter(item=>typeof item.name === 'string');
}
export async function testLocalModel(input) {
  const settings = validateAISettings({...input,enabled:true});
  const response = await fetch(settings.baseUrl + '/api/chat',{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(90000),
    body:JSON.stringify({model:settings.model,stream:false,messages:[{role:'user',content:'请只回复：本机 AI 连接成功'}],options:{num_predict:64}})});
  if (!response.ok) throw Error('模型推理失败，请确认模型已下载且内存充足');
  const result = await response.json();
  if (typeof result.message?.content !== 'string' || !result.message.content.trim()) throw Error('模型未返回文字');
  return {reply:result.message.content.slice(0,500)};
}
export async function saveAISettings(input) {
  const settings = validateAISettings(input);
  if (settings.enabled) {
    const models = await listLocalModels(settings);
    if (!models.some(item=>item.name === settings.model)) throw Error('模型尚未安装，请先在 Ollama 下载，或从列表选择完整名称');
  }
  const temporary = configFile + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary,JSON.stringify(settings,null,2),{flag:'wx'});
    fs.renameSync(temporary,configFile);
  } finally { fs.rmSync(temporary,{force:true}); }
  return settings;
}
