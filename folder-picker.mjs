import path from 'node:path';
import fs from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

let picking = false;
export async function browseStorageFolders(directory = '') {
  if (!directory) {
    const drives = await Promise.all(Array.from({length:26},async (_,index)=>{
      const drive = String.fromCharCode(65+index) + ':\\';
      try {
        const exists = await Promise.race([fs.stat(drive),new Promise(resolve=>setTimeout(()=>resolve(null),800))]);
        return exists?.isDirectory() ? {name:drive,path:drive} : null;
      } catch { return null; }
    }));
    return {directory:'',parent:null,folders:drives.filter(Boolean)};
  }
  if (typeof directory !== 'string' || !/^[a-z]:[\\/]/i.test(directory) || directory.includes('\0')) throw Error('请选择主电脑上的本地磁盘文件夹');
  const resolved = path.resolve(directory);
  try {
    const entries = await fs.readdir(resolved,{withFileTypes:true});
    return {directory:resolved,parent:path.dirname(resolved) === resolved ? '' : path.dirname(resolved),
      folders:entries.filter(entry=>entry.isDirectory() && !/^[.$]/.test(entry.name))
        .sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
        .map(entry=>({name:entry.name,path:path.join(resolved,entry.name)}))};
  } catch { throw Error('无法读取此文件夹，可能没有权限或磁盘未连接，请返回上级重选'); }
}
export async function chooseStorageFolder(initialDirectory) {
  if (process.platform !== 'win32') throw Error('文件夹选择窗口需要在 Windows 主电脑上使用');
  if (picking) throw Error('文件夹选择窗口已打开，请先完成选择');
  picking = true;
  const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms
$picker = New-Object System.Windows.Forms.FolderBrowserDialog
$owner = New-Object System.Windows.Forms.Form
try {
  $picker.Description = 'Select a storage folder for My Workspace'
  $picker.ShowNewFolderButton = $true
  $picker.SelectedPath = $env:MW_PICKER_INITIAL
  $owner.TopMost = $true
  $owner.ShowInTaskbar = $false
  $owner.Opacity = 0
  $owner.Show()
  $owner.Activate()
  $selected = ''
  if ($picker.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
    $selected = $picker.SelectedPath
  }
  @{directory=$selected} | ConvertTo-Json -Compress
} finally {
  $picker.Dispose()
  $owner.Dispose()
}
`;
  try {
    const executable = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    const {stdout} = await promisify(execFile)(executable,[
      '-NoProfile','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')
    ],{windowsHide:true,timeout:300000,maxBuffer:65536,encoding:'utf8',
      env:{...process.env,MW_PICKER_INITIAL:initialDirectory}});
    const result = JSON.parse(stdout.replace(/^\uFEFF/,'').trim());
    if (typeof result.directory !== 'string' || result.directory && !path.isAbsolute(result.directory)) {
      throw Error('文件夹选择结果无效');
    }
    return result;
  } catch (error) {
    if (error.killed) throw Error('文件夹选择已超时，请重新选择');
    throw Error('无法选择文件夹，请重试或直接输入路径');
  } finally { picking = false; }
}
