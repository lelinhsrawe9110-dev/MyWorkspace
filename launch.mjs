import path from 'node:path';
import fs from 'node:fs';
import {networkInterfaces} from 'node:os';
import {connect} from 'node:net';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.RESOURCE_DESK_PORT || 17656);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('工作台端口无效');
const url = 'http://127.0.0.1:' + port + '/';
async function startMobile() {
  const {location} = await fetch(url+'api/storage-settings',{signal:AbortSignal.timeout(1000)}).then(response=>response.json());
  const config = process.env.RESOURCE_DESK_MOBILE_CONFIG || path.join(location,'.mobile-host','host.json');
  if (!fs.existsSync(config)) return;
  const {address,port:mobilePort} = JSON.parse(fs.readFileSync(config,'utf8'));
  if (fs.existsSync(path.join(path.dirname(config),'remote.json'))) {
    await startMobileListener(config,'127.0.0.1',17659,['--tailnet']);
  }
  if (!Object.values(networkInterfaces()).flat().some(item=>item.address === address)) {
    console.error('局域网手机访问地址已更改');
    return;
  }
  await startMobileListener(config,address,mobilePort,[]);
}
async function startMobileListener(config,address,mobilePort,args) {
  const alreadyListening = await new Promise(resolve=>{
    const socket = connect(mobilePort,address);
    socket.setTimeout(1000,()=>socket.destroy());
    socket.once('connect',()=>{ resolve(true); socket.destroy(); });
    socket.once('error',()=>resolve(false));
    socket.once('close',()=>resolve(false));
  });
  if (alreadyListening) return;
  const log = fs.openSync(path.join(path.dirname(config),'mobile-host.log'),'a');
  try {
    const mobile = spawn(process.execPath,[path.join(root,'mobile-host.mjs'),...args],{
      cwd:root,detached:true,windowsHide:true,stdio:['ignore',log,log]
    });
    mobile.once('error',error=>console.error('手机访问未能启动：' + error.message));
    mobile.unref();
  } finally { fs.closeSync(log); }
}
async function ready() {
  let response;
  try { response = await fetch(url+'api/storage-settings',{signal:AbortSignal.timeout(1000)}); }
  catch { return false; }
  if (response.ok && typeof (await response.json()).location === 'string') return true;
  throw Error('端口已被其他服务占用：' + port);
}
if (!await ready()) {
  const log = fs.openSync(path.join(root,'server-start.log'),'a');
  const server = spawn(process.execPath,[path.join(root,'server.mjs')],{
    cwd:root,detached:true,windowsHide:true,stdio:['ignore',log,log]
  });
  fs.closeSync(log);
  let startError;
  server.once('error',error => { startError = error; });
  server.unref();
  for (let attempt=0;attempt<35;attempt++) {
    if (startError) throw startError;
    if (await ready()) break;
    if (attempt === 34) throw Error('工作台未能启动，请检查存储目录与端口');
    await delay(200);
  }
}
if (!process.argv.includes('--background')) {
  const browser = spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore',detached:true});
  browser.on('error',error => console.error('无法打开浏览器：' + error.message));
  browser.unref();
}
await startMobile().catch(error=>console.error(error.message));
