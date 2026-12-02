import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {pipeline} from 'node:stream/promises';

const root = path.dirname(fileURLToPath(import.meta.url));
const localConfig = path.resolve(process.env.RESOURCE_DESK_STORAGE_CONFIG || path.join(root,'.storage-location.json'));
const stored = fs.existsSync(localConfig) ? JSON.parse(fs.readFileSync(localConfig,'utf8')).location : '';
const data = path.resolve(stored || process.env.RESOURCE_DESK_DATA || path.join(root,'data'));
const configuration = path.resolve(process.env.RESOURCE_DESK_MOBILE_CONFIG || path.join(data,'.mobile-host','host.json'));
const settings = JSON.parse(fs.readFileSync(configuration,'utf8').replace(String.fromCharCode(65279),''));
const dir = path.dirname(configuration);
const remoteMode = process.argv.includes('--tailnet');
const remote = remoteMode ? JSON.parse(fs.readFileSync(path.join(dir,'remote.json'),'utf8')) : null;
if (remote && (typeof remote.origin !== 'string' || !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(remote.origin))) {
  throw Error('无效的 Tailscale HTTPS 地址');
}
const address = remote ? '127.0.0.1' : settings.address;
const port = remote ? 17659 : settings.port;
const origin = remote?.origin || 'https://' + address + ':' + port;
const host = new URL(origin).host;
const localPort = Number(process.env.RESOURCE_DESK_PORT || 17656);
const salt = Buffer.from(settings.salt,'base64');
const passwordHash = Buffer.from(settings.hash,'base64');
const derive = promisify(scrypt);
const sessionFile = remote ? path.join(dir,'tailnet-sessions.json') : null;
const sessions = new Map(sessionFile && fs.existsSync(sessionFile)
  ? JSON.parse(fs.readFileSync(sessionFile,'utf8')).filter(([,session])=>session.expires > Date.now())
  : []);

function sessionKey(token) {
  return token && createHash('sha256').update(token).digest('hex');
}
function saveSessions() {
  if (!sessionFile) return;
  const temp = sessionFile + '.tmp';
  fs.writeFileSync(temp,JSON.stringify([...sessions]),{mode:0o600});
  fs.renameSync(temp,sessionFile);
}
const attempts = new Map();
const sessionAge = (remote ? 365*24 : 12)*60*60*1000;
const attemptAge = 10*60*1000;
const loginCookie = 'mw_session';
const openPaths = new Set(['/app.webmanifest','/assets/workspace-icon.png','/assets/workspace-192.png','/assets/workspace-512.png']);
const blockedApi = new Set(['storage-settings','storage-picker','storage-folders','ai-settings','ai-models','ai-test','api-model-settings','api-model-test','open']);

function reply(response,status,body,type='text/plain; charset=utf-8') {
  response.writeHead(status,{'Content-Type':type});
  response.end(body);
}
function redirect(response,location,headers={}) {
  response.writeHead(303,{Location:location,...headers});
  response.end();
}
function cookieFor(token,maxAge) {
  return loginCookie + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAge;
}
function sessionToken(request) {
  return /(?:^|;\s*)mw_session=([A-Za-z0-9_-]+)(?:;|$)/.exec(request.headers.cookie || '')?.[1];
}
function loginPage(response,message='',status=200) {
  reply(response,status,`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#f6f8fc"><title>登录 My Workspace</title><link rel="manifest" href="/app.webmanifest"><link rel="icon" href="/assets/workspace-icon.png">
  <style>body{margin:0;background:#f6f8fc;color:#202124;font:16px system-ui,sans-serif;display:grid;min-height:100dvh;place-items:center}main{width:min(85vw,340px);padding:24px;background:white;border:1px solid #dce1ec;border-radius:24px}h1{font-size:23px;margin:12px 0}label{display:grid;gap:7px}input,button{font:inherit;padding:12px;border-radius:10px;border:1px solid #b7c3d2}button{margin-top:14px;width:100%;border:0;color:white;background:#0b57d0;border-radius:24px}p{line-height:1.5}.error{color:#a12642}</style>
  <main><img src="/assets/workspace-icon.png" alt="" width="48" height="48"><h1>My Workspace</h1><p>登录电脑主机。提交的资料会保存到主机。</p>
  <form method="post" action="/mobile-login"><label>主机访问码<input type="password" name="access" autocomplete="current-password" maxlength="128" required></label>
  <button>登录</button></form>${message ? '<p class="error" role="alert">'+message+'</p>' : ''}</main></html>`,'text/html; charset=utf-8');
}
async function login(request,response) {
  const now = Date.now();
  const loginSource = remote ? request.headers['tailscale-user-login'] : request.socket.remoteAddress;
  const previous = attempts.get(loginSource);
  const bucket = previous && now-previous.time < attemptAge ? previous : {time:now,count:0};
  if (bucket.count >= 8) return loginPage(response,'尝试次数过多，请稍后重试。',429);
  bucket.count++;
  attempts.set(loginSource,bucket);
  let source = '';
  for await (const chunk of request) {
    source += chunk;
    if (source.length > 2048) return reply(response,413,'请求过大');
  }
  const pass = new URLSearchParams(source).get('access') || '';
  const candidate = await derive(pass,salt,passwordHash.length);
  if (!timingSafeEqual(candidate,passwordHash)) return loginPage(response,'访问码不正确。',401);
  attempts.delete(loginSource);
  const token = randomBytes(26).toString('base64url');
  const key = sessionKey(token);
  sessions.set(key,{expires:now+sessionAge,identity:request.headers['tailscale-user-login']});
  try { saveSessions(); }
  catch (error) { sessions.delete(key); throw error; }
  redirect(response,'/',{'Set-Cookie':cookieFor(token,sessionAge/1000)});
}
const strip = new Set(['host','origin','connection','keep-alive','transfer-encoding','upgrade','cookie','proxy-authorization','forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto','tailscale-user-login','tailscale-user-name','tailscale-user-profile-pic']);
function proxy(request,response,url) {
  const headers = Object.fromEntries(Object.entries(request.headers).filter(([key])=>!strip.has(key)));
  headers.host = '127.0.0.1:' + localPort;
  if (request.method === 'POST') headers.origin = 'http://' + headers.host;
  const upstream = http.request({hostname:'127.0.0.1',port:localPort,path:url.pathname+url.search,method:request.method,headers}, result=>{
    const outgoing = Object.fromEntries(Object.entries(result.headers).filter(([key])=>!strip.has(key)));
    outgoing['Cache-Control'] = 'no-store';
    response.writeHead(result.statusCode,outgoing);
    void pipeline(result,response).catch(()=>{});
  });
  upstream.on('error',()=>{
    if (!response.headersSent) reply(response,502,'电脑上的工作台服务暂不可用，请稍后重试。');
    else response.destroy();
  });
  request.on('aborted',()=>upstream.destroy());
  request.pipe(upstream);
}
async function handle(request,response) {
  response.setHeader('Cache-Control','no-store');
  response.setHeader('X-Content-Type-Options','nosniff');
  // Keep the Origin header on same-origin login and logout form submissions.
  response.setHeader('Referrer-Policy','same-origin');
  response.setHeader('X-Frame-Options','DENY');
  try {
    if (remote && !request.headers['tailscale-user-login']) return reply(response,403,'请在手机上连接 Tailscale 后访问');
    if (request.headers.host !== host && !(remote && request.headers.host === address + ':' + port)) {
      return reply(response,403,'请使用主机提供的 HTTPS 地址');
    }
    if (!['GET','POST'].includes(request.method)) return reply(response,405,'方法无效');
    if (request.method === 'POST' && request.headers.origin !== origin) return reply(response,403,'请求来源无效');
    const url = new URL(request.url,origin);
    const token = sessionToken(request);
    const key = sessionKey(token);
    const session = sessions.get(key);
    const authenticated = session?.expires > Date.now() && session.identity === request.headers['tailscale-user-login'];
    if (url.pathname === '/mobile-login' && request.method === 'POST') return await login(request,response);
    if (url.pathname === '/mobile-logout' && request.method === 'POST') {
      if (authenticated) {
        sessions.delete(key);
        try { saveSessions(); }
        catch (error) { sessions.set(key,session); throw error; }
      }
      return redirect(response,'/mobile-login',{'Set-Cookie':cookieFor('',0)});
    }
    if (url.pathname === '/mobile-login') return authenticated ? redirect(response,'/') : loginPage(response);
    if (!authenticated && !(request.method === 'GET' && openPaths.has(url.pathname))) {
      if (url.pathname.startsWith('/api/')) return reply(response,401,'{"error":"请重新登录主机"}','application/json; charset=utf-8');
      return redirect(response,'/mobile-login');
    }
    const route = url.pathname.split('/')[2];
    if (url.pathname.startsWith('/api/') && (blockedApi.has(route) ||
      route === 'import-tool' && request.method === 'POST' && !request.headers['x-filename'])) {
      return reply(response,403,'{"error":"此操作请在主电脑上完成"}','application/json; charset=utf-8');
    }
    proxy(request,response,url);
  } catch {
    if (!response.headersSent) reply(response,500,'主机暂时无法完成请求');
    else response.destroy();
  }
}
const server = remote
  ? http.createServer(handle)
  : https.createServer({pfx:fs.readFileSync(path.join(dir,'server.pfx')),passphrase:settings.certificatePass,minVersion:'TLSv1.2'},handle);
setInterval(()=>{
  const now = Date.now();
  for (const [token,session] of sessions) if (session.expires <= now) sessions.delete(token);
  for (const [address,attempt] of attempts) if (now-attempt.time >= attemptAge) attempts.delete(address);
},60000).unref();
server.listen(port,address,()=>console.log('My Workspace 手机访问：' + origin + '/'));
