import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const root = path.dirname(fileURLToPath(import.meta.url));
const localPath = path.join(root,'.recognition-local.json');
const local = fs.existsSync(localPath) ? JSON.parse(fs.readFileSync(localPath,'utf8')) : {};
const run = promisify(execFile);
const textExtensions = new Set(['.txt','.md','.markdown','.csv','.tsv','.json','.xml','.log','.srt','.vtt','.html','.htm']);
const images = new Set(['.png','.jpg','.jpeg','.webp','.gif','.bmp','.avif','.tiff','.tif']);
const videos = new Set(['.mp4','.webm','.mov','.m4v','.mkv','.avi','.wmv','.mpeg','.mpg','.ts']);
const audio = new Set(['.mp3','.wav','.m4a','.aac','.flac','.ogg','.opus','.wma','.amr']);
const ffmpeg = () => process.env.RESOURCE_DESK_FFMPEG || path.join(root,'runtime/media/ffmpeg.exe');
const ffprobe = () => process.env.RESOURCE_DESK_FFPROBE || path.join(root,'runtime/media/ffprobe.exe');
const protocols = ['-protocol_whitelist','file,pipe'];
const formats = ['-format_whitelist','mov,matroska,avi,asf,mpeg,mpegts,mp3,wav,aac,flac,ogg,amr'];
const quiet = ['-hide_banner','-nostdin','-loglevel','error'];
const options = (cwd,timeout=20000) => ({cwd,timeout,maxBuffer:4*1024*1024,windowsHide:true});
function entities(text) {
  const map = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
  return text.replace(/&(amp|lt|gt|quot|apos);/g,(_,key)=>map[key]);
}
async function readSmall(file) {
  const handle = await fs.promises.open(file,'r');
  try {
    const buffer = Buffer.alloc(256*1024);
    const {bytesRead} = await handle.read(buffer);
    if (buffer[0] === 255 && buffer[1] === 254) return buffer.subarray(2,bytesRead).toString('utf16le');
    return buffer.subarray(0,bytesRead).toString('utf8').replace(/^\uFEFF/,'');
  } finally { await handle.close(); }
}
async function office(file,extension,temp) {
  const tar = process.platform === 'win32' ? 'tar.exe' : 'tar';
  const list = (await run(tar,['-tf',file],options(temp))).stdout.split(/\r?\n/);
  const filter = extension === '.docx' ? /^word\/document\.xml$/ : extension === '.pptx'
    ? /^ppt\/slides\/slide\d+\.xml$/ : /^xl\/(?:sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/;
  const members = list.filter(name=>filter.test(name)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).slice(0,30);
  const blocks = [];
  let shared = [];
  for (const member of members) {
    const xml = (await run(tar,['-xOf',file,'--',member],options(temp))).stdout;
    if (member === 'xl/sharedStrings.xml') {
      shared = [...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(entry=>entities(entry[1].replace(/<[^>]+>/g,'')));
    } else if (extension === '.xlsx') {
      const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(row=>
        [...row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].map(cell=>{
          const value = /<v>([\s\S]*?)<\/v>/.exec(cell[2])?.[1] ?? '';
          if (/\bt="s"/.test(cell[1])) return shared[Number(value)] ?? '';
          return entities(value || cell[2].replace(/<[^>]+>/g,''));
        }).join('\t')).join('\n');
      blocks.push(rows);
    } else {
      blocks.push(entities(xml.replace(/<\/(?:w|a):p>/g,'\n').replace(/<[^>]+>/g,'')).trim());
    }
  }
  return blocks.filter(Boolean).join('\n\n');
}
async function media(file,isVideo,index,temp,imageCount) {
  const {stdout} = await run(ffprobe(),['-v','error',...protocols,...formats,'-show_entries','stream=codec_type:format=duration','-of','json',file],options(temp));
  const metadata = JSON.parse(stdout);
  const result = {text:'',views:[],warnings:[]};
  if (isVideo && metadata.streams.some(stream=>stream.codec_type === 'video')) {
    const duration = Number(metadata.format?.duration) || 0;
    const times = duration > 3 ? [.06,.34,.66,.91].map(fraction=>duration*fraction) : [0];
    for (const [slot,second] of times.slice(0,imageCount).entries()) {
      const frame = path.join(temp,'frame-' + index + '-' + slot + '.jpg');
      try {
        await run(ffmpeg(),[...quiet,...protocols,...formats,'-ss',second.toFixed(3),'-i',file,'-map','0:v:0',
          '-frames:v','1','-vf','scale=1280:1280:force_original_aspect_ratio=decrease','-q:v','3',frame],options(temp,30000));
        if (fs.existsSync(frame)) result.views.push({path:frame,label:'视频画面 ' + Math.round(second) + ' 秒'});
      } catch {}
    }
    if (!result.views.length) result.warnings.push('未提取到视频画面');
  }
  if (metadata.streams.some(stream=>stream.codec_type === 'audio')) {
    const model = process.env.RESOURCE_DESK_WHISPER_MODEL || path.join(root,'models','ggml-base-q5_1.bin');
    if (!fs.existsSync(model)) result.warnings.push('找不到 Whisper 转写模型');
    else {
      const alias = path.join(temp,'whisper-model.bin');
      if (!fs.existsSync(alias)) {
        try { await fs.promises.link(model,alias); }
        catch { await fs.promises.copyFile(model,alias); }
      }
      const transcript = 'transcript-' + index + '.srt';
      try {
        await run(ffmpeg(),[...quiet,...protocols,...formats,'-i',file,'-map','0:a:0','-vn','-sn',
          '-af','whisper=model=whisper-model.bin:destination=' + transcript + ':format=srt:language=auto:queue=25:use_gpu=false',
          '-f','null','-'],options(temp,12*60*1000));
        result.text = (await readSmall(path.join(temp,transcript))).split(/\r?\n/)
          .filter(line=>line.trim() && !/^\d+$|-->/u.test(line)).join('\n').trim();
        if (!result.text) result.warnings.push('音轨未识别到可用语音');
      } catch { result.warnings.push('音轨转写未完成'); }
    }
  } else if (!isVideo) result.warnings.push('未找到可识别的音轨');
  return result;
}
export async function readAttachments(files,blobs,temp) {
  const source = [];
  const views = [];
  const warnings = [];
  for (const [index,asset] of files.entries()) {
    const extension = path.extname(asset.name).toLowerCase();
    const file = path.join(blobs,asset.id);
    let extracted = '', visual = [], notes = [];
    try {
      if (textExtensions.has(extension)) {
        extracted = await readSmall(file);
        if (['.html','.htm'].includes(extension)) extracted = entities(extracted.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi,'').replace(/<[^>]+>/g,' '));
      } else if (['.docx','.pptx','.xlsx'].includes(extension)) extracted = await office(file,extension,temp);
      else if (extension === '.pdf') {
        const python = process.env.RESOURCE_DESK_PDF_PYTHON || local.pdfPython || path.join(root,'runtime/python/python.exe');
        const pdf = JSON.parse((await run(python,[path.join(root,'pdf-content.py'),file,temp,String(index),String(Math.max(0,10-views.length))],options(temp,35000))).stdout);
        extracted = pdf.text;
        visual = pdf.images.map((image,index)=>({path:image,label:'PDF 第 ' + (index+1) + ' 页'}));
      } else if (images.has(extension) && views.length < 10) {
        const image = path.join(temp,'image-' + index + '.jpg');
        if (['.jpg','.jpeg','.png'].includes(extension) && fs.statSync(file).size <= 12*1024*1024) {
          const original = path.join(temp,'image-' + index + extension);
          await fs.promises.copyFile(file,original);
          visual = [{path:original,label:'原图'}];
        } else {
          await run(ffmpeg(),[...quiet,...protocols,'-i',file,'-frames:v','1','-vf',
            'scale=1600:1600:force_original_aspect_ratio=decrease','-q:v','3',image],options(temp));
          visual = [{path:image,label:'原图'}];
        }
      } else if (videos.has(extension) || audio.has(extension)) {
        const parsed = await media(file,videos.has(extension),index,temp,Math.max(0,10-views.length));
        extracted = parsed.text;
        visual = parsed.views;
        notes = parsed.warnings;
      } else notes.push(images.has(extension) ? '本次图片数量达到上限' : '该格式暂未解析');
    } catch {
      notes.push(extension === '.pdf' ? 'PDF 解析失败，请检查 Python 与 PyMuPDF' : '无法读取附件内容');
    }
    if (extracted.trim() || visual.length) {
      source.push({name:asset.name,text:extracted.trim(),views:visual.length});
      views.push(...visual.map(item=>({...item,label:asset.name+' · '+item.label})));
    } else if (!notes.length) notes.push('未提取到可用内容');
    for (const note of notes) warnings.push(asset.name + '：' + note);
  }
  return {source,views,warnings};
}
