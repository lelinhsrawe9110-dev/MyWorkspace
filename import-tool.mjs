import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run = promisify(execFile);
const manifests = ['package.json','pyproject.toml','Cargo.toml','README.md','README.txt'];
const maxText = 256 * 1024;
export const packageExtension = name => ['.exe','.zip','.msi','.7z'].includes(path.extname(name).toLowerCase());
function readSmall(file) {
  if (!fs.existsSync(file)) return '';
  const stat = fs.statSync(file);
  return stat.isFile() && stat.size <= maxText ? fs.readFileSync(file,'utf8') : '';
}
function metadata(contents,filename) {
  let npm = {};
  try { npm = JSON.parse(contents['package.json'] || '{}') ?? {}; } catch {}
  const toml = contents['pyproject.toml'] || contents['Cargo.toml'] || '';
  const section = /(?:^|\n)\[(?:project|package|tool\.poetry)\][^\n]*\n([\s\S]*?)(?=\n\s*\[|$)/.exec(toml)?.[1] ?? '';
  const field = name => new RegExp('^\\s*' + name + '\\s*=\\s*["\\\']([^"\\\']+)','m').exec(section)?.[1];
  const readme = contents['README.md'] || contents['README.txt'] || '';
  const readmeTitle = /^#\s+(.+)$/m.exec(readme)?.[1];
  const filenameVersion = /(?:^|[-_ ])v?(\d+\.\d+(?:\.\d+){0,2}(?:[-.](?:alpha|beta|rc)[-\d.]*)?)(?=$|[-_ ])/i.exec(filename)?.[0].trim().replace(/^[-_]/,'');
  const version = [npm.version,field('version'),filenameVersion].find(value => typeof value === 'string' && /^[vV]?\d[\w.+-]{0,47}$/.test(value)) ?? '';
  const title = [npm.productName,npm.name,field('name'),readmeTitle,filenameVersion ? filename.slice(0,filename.lastIndexOf(filenameVersion)).replace(/[-_ ]+$/,'') : filename,filename]
    .find(value => typeof value === 'string' && value.trim()).trim().slice(0,150);
  const description = [npm.description,field('description')].find(value => typeof value === 'string' && value.trim());
  return {title,version,notes:[description,readme.trim().slice(0,10000)].filter(Boolean).join('\n\n')};
}
export async function inspectTool(location,name) {
  const contents = {};
  const isDirectory = fs.statSync(location).isDirectory();
  const extension = path.extname(name).toLowerCase();
  const filename = isDirectory ? name : path.basename(name,extension);
  if (isDirectory) {
    const locations = new Map(fs.readdirSync(location).map(entry => [entry.toLowerCase(),entry]));
    for (const manifest of manifests) {
      const actual = locations.get(manifest.toLowerCase());
      if (actual) contents[manifest] = readSmall(path.join(location,actual));
    }
  } else if (extension === '.zip') {
    const {stdout} = await run('tar.exe',['-tf',location],{maxBuffer:2 * 1024 * 1024,timeout:20000,env:{...process.env,LANG:'en_US.UTF-8'}});
    const entries = stdout.split(/\r?\n/).filter(entry => {
      const parts = entry.replace(/^\.\//,'').split('/');
      return parts.length <= 3 && !parts.some(part => !part || part === '..' || /[\\*?\[\]\x00-\x1f]/.test(part) || /^(?:node_modules|\.git|__macosx)$/i.test(part));
    }).sort((a,b) => a.split('/').length-b.split('/').length || a.localeCompare(b));
    const primary = entries.find(entry => manifests.slice(0,3).some(manifest => manifest.toLowerCase() === path.posix.basename(entry).toLowerCase()))
      || entries.find(entry => /^readme\.(?:txt|md)$/i.test(path.posix.basename(entry)));
    if (primary) {
      const folder = path.posix.dirname(primary);
      for (const manifest of manifests) {
        const member = entries.find(entry => path.posix.dirname(entry) === folder && path.posix.basename(entry).toLowerCase() === manifest.toLowerCase());
        if (!member) continue;
        try {
          const result = await run('tar.exe',['-xOf',location,'--',member],{maxBuffer:maxText,timeout:12000,env:{...process.env,LANG:'en_US.UTF-8'}});
          contents[manifest] = result.stdout;
        } catch {}
      }
    }
  }
  return metadata(contents,filename);
}
