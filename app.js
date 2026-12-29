import { FFmpeg } from 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js';
import { fetchFile } from 'https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js';

const $ = s => document.querySelector(s);
const ff = new FFmpeg();
let loaded = false, busy = false, file = null, selected = 'vertical', resultUrl = null;

const PRESETS = [
  { id:'vertical',  icon:'📱', name:'Vertical 9:16',       desc:'Reels / Shorts • 720×1280' },
  { id:'square',    icon:'⬛', name:'Square 1:1',          desc:'Instagram Post • 720×720' },
  { id:'fast15',    icon:'⚡', name:'Fast Promo',          desc:'15s • 1.5× speed • Vertical' },
  { id:'trim10',    icon:'✂️', name:'Trim 10 Seconds',     desc:'Keep first 10s of video' },
  { id:'compress',  icon:'📦', name:'Compress 720p',       desc:'Smaller MP4 for WhatsApp' },
  { id:'speed',     icon:'🔇', name:'1.5× Speed + Mute',   desc:'Shorter clip, no audio' },
  { id:'slowmo',    icon:'🐢', name:'Slow-Mo 0.5× + Mute', desc:'Half speed smooth video' },
  { id:'title',     icon:'🔤', name:'Title / Watermark',   desc:'Burn text banner on video' },
  { id:'audio',     icon:'🎵', name:'Extract Audio (M4A)', desc:'Save soundtrack only' },
  { id:'gif',       icon:'🖼️', name:'Convert to GIF',      desc:'First 5s • 480px • 12fps' },
  { id:'custom',    icon:'🛠️', name:'Custom Auto Rule',    desc:'Your own FFmpeg args' }
];

function openLogs(){ const d = document.querySelector('.log-card'); if(d) d.open = true; }
function log(m){
  const b = $('#logBox');
  if(!b) return;
  b.textContent = (b.textContent + '\n' + m).slice(-4000);
  b.scrollTop = b.scrollHeight;
}
function setStatus(m){ const e = $('#statusText'); if(e) e.textContent = m; }
function setProg(p){ const e = $('#progressBar'); if(e) e.style.width = Math.max(0, Math.min(100, p)) + '%'; }

function buildPresets(){
  $('#presetGrid').innerHTML = PRESETS.map(p =>
    `<button type="button" class="preset-btn ${p.id === selected ? 'on' : ''}" data-id="${p.id}">
      <span class="pi">${p.icon}</span>
      <b>${p.name}</b>
      <small>${p.desc}</small>
    </button>`
  ).join('');
  document.querySelectorAll('.preset-btn').forEach(b => {
    b.onclick = () => {
      selected = b.dataset.id;
      buildPresets();
      $('#customBox').classList.toggle('hidden', selected !== 'custom');
    };
  });
}
buildPresets();

$('#fileInput').onchange = e => {
  const f = e.target.files[0];
  if(!f) return;
  file = f;
  if(resultUrl){ URL.revokeObjectURL(resultUrl); resultUrl = null; }
  $('#resultCard').classList.add('hidden');
  const v = $('#preview');
  v.src = URL.createObjectURL(f);
  v.classList.remove('hidden');
  $('#fileInfo').classList.remove('hidden');
  v.onloadedmetadata = () => {
    const dur = Math.round(v.duration || 0);
    $('#fileInfo').textContent = `📹 ${f.name} • ${(f.size/1048576).toFixed(1)} MB • ${v.videoWidth}×${v.videoHeight} • ${dur}s`;
    $('#runBtn').disabled = busy;
    setStatus('Ready to auto-edit');
  };
};

async function ensureEngine(){
  if(loaded) return;
  setStatus('Loading video engine (~31 MB, once)...');
  openLogs();
  ff.on('log', ({ message }) => { if(message && message.length < 240) log(message); });
  ff.on('progress', ({ progress }) => {
    if(progress >= 0 && progress <= 1) setProg(Math.round(progress * 100));
  });

  // Direct ESM URLs. Do NOT blobify worker.js (it has relative imports).
  const coreBase = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';
  log('Using ESM core: ' + coreBase);

  const loadPromise = ff.load({
    coreURL: `${coreBase}/ffmpeg-core.js`,
    wasmURL: `${coreBase}/ffmpeg-core.wasm`
  });

  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Engine load timed out after 90s. Check network/VPN and try a full Chrome tab.')), 90000)
  );

  await Promise.race([loadPromise, timeout]);
  loaded = true;
  log('✅ FFmpeg engine ready!');
}

function makeTitlePng(w, h, text){
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const t = text.trim();
  if(t){
    const fs = Math.max(22, Math.round(w * 0.058));
    ctx.font = `800 ${fs}px system-ui,Arial`;
    const maxW = w * 0.86;
    const words = t.split(/\s+/);
    let lines = [], cur = '';
    for(const wd of words){
      const test = cur ? cur + ' ' + wd : wd;
      if(ctx.measureText(test).width > maxW && cur){ lines.push(cur); cur = wd; }
      else cur = test;
    }
    if(cur) lines.push(cur);
    const lh = Math.round(fs * 1.25);
    const boxH = lines.length * lh + fs * 0.8;
    const padX = Math.round(w * 0.05);
    const y0 = h - boxH - Math.round(h * 0.06);
    ctx.fillStyle = 'rgba(6,20,24,0.75)';
    ctx.fillRect(padX, y0, w - padX * 2, boxH);
    ctx.fillStyle = '#00D2A8';
    ctx.fillRect(padX, y0, 6, boxH);
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    lines.forEach((ln, i) => ctx.fillText(ln, padX + 18, y0 + fs * 0.55 + i * lh));
  }
  return new Promise(res => c.toBlob(res, 'image/png'));
}

function buildCmd(inName, outName){
  const st = Math.max(0, Number($('#startSec').value) || 0);
  const du = Math.max(0, Number($('#durSec').value) || 0);
  const pre = st > 0 ? ['-ss', String(st)] : [];
  const dur = du > 0 ? ['-t', String(du)] : [];

  if(selected === 'custom'){
    const raw = $('#customArgs').value.trim() || '-vf scale=720:-2 -crf 24 -c:a aac {in} {out}';
    const parts = raw.replace(/\{in\}/g, inName).replace(/\{out\}/g, outName).split(/\s+/);
    return { args: ['-y', ...parts], out: outName, mime: 'video/mp4' };
  }
  if(selected === 'vertical'){
    return { out:'out.mp4', mime:'video/mp4', args:['-y',...pre,...dur,'-i',inName,
      '-vf','scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280',
      '-c:v','libx264','-preset','veryfast','-crf','23','-c:a','aac','-b:a','128k','-movflags','+faststart',outName] };
  }
  if(selected === 'square'){
    return { out:'out.mp4', mime:'video/mp4', args:['-y',...pre,...dur,'-i',inName,
      '-vf','scale=720:720:force_original_aspect_ratio=increase,crop=720:720',
      '-c:v','libx264','-preset','veryfast','-crf','23','-c:a','aac','-b:a','128k','-movflags','+faststart',outName] };
  }
  if(selected === 'fast15'){
    const d = du > 0 ? ['-t', String(du)] : ['-t', '15'];
    return { out:'out.mp4', mime:'video/mp4', args:['-y',...pre,...d,'-i',inName,
      '-vf','scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setpts=0.666*PTS',
      '-an','-c:v','libx264','-preset','veryfast','-crf','24','-movflags','+faststart',outName] };
  }
  if(selected === 'trim10'){
    const d = du > 0 ? ['-t', String(du)] : ['-t', '10'];
    return { out:'out.mp4', mime:'video/mp4', args:['-y',...pre,...d,'-i',inName,
      '-c:v','libx264','-preset','veryfast','-crf','23','-c:a','aac','-b:a','128k','-movflags','+faststart',outName] };
  }
  if(selected === 'compress'){
    return { out:'out.mp4', mime:'video/mp4', args:['-y',...pre,...dur,'-i',inName,
      '-vf',"scale='min(720,iw)':-2",'-c:v','libx264','-preset','veryfast','-crf','28',
      '-c:a','aac','-b:a','96k','-movflags','+faststart',outName] };
  }
  if(selected === 'speed'){
    return { out:'out.mp4', mime:'video/mp4', args:['-y',...pre,...dur,'-i',inName,
      '-vf','setpts=0.666*PTS','-an','-c:v','libx264','-preset','veryfast','-crf','24','-movflags','+faststart',outName] };
  }
  if(selected === 'slowmo'){
    return { out:'out.mp4', mime:'video/mp4', args:['-y',...pre,...dur,'-i',inName,
      '-vf','setpts=2.0*PTS','-an','-c:v','libx264','-preset','veryfast','-crf','24','-movflags','+faststart',outName] };
  }
  if(selected === 'audio'){
    return { out:'out.m4a', mime:'audio/mp4', args:['-y',...pre,...dur,'-i',inName,
      '-vn','-c:a','aac','-b:a','128k',outName] };
  }
  if(selected === 'gif'){
    const d = du > 0 ? ['-t', String(du)] : ['-t', '5'];
    return { out:'out.gif', mime:'image/gif', args:['-y',...pre,...d,'-i',inName,
      '-vf','fps=12,scale=480:-1:flags=lanczos',outName] };
  }
  if(selected === 'title'){
    return { needsTitle: true, out:'out.mp4', mime:'video/mp4' };
  }
  return { out:'out.mp4', mime:'video/mp4', args:['-y','-i',inName,'-c','copy',outName] };
}

async function run(){
  if(busy || !file) return;
  busy = true; $('#runBtn').disabled = true;
  $('#resultCard').classList.add('hidden');
  setProg(0);
  try{
    await ensureEngine();
    const v = $('#preview');
    const ext = (file.name.match(/\.[a-z0-9]+$/i) || ['.mp4'])[0];
    const inName = 'input' + ext;
    log('Writing input ' + file.name);
    await ff.writeFile(inName, await fetchFile(file));
    const cmd = buildCmd(inName, 'out');

    if(selected === 'title'){
      const title = $('#titleText').value.trim();
      const w = v.videoWidth || 720, h = v.videoHeight || 1280;
      const png = await makeTitlePng(w, h, title);
      await ff.writeFile('title.png', await fetchFile(png));
      cmd.args = ['-y','-i',inName,'-i','title.png',
        '-filter_complex','[0:v][1:v]overlay=0:0:format=auto[v]',
        '-map','[v]','-map','0:a?','-c:v','libx264','-preset','veryfast','-crf','23',
        '-c:a','aac','-b:a','128k','-movflags','+faststart','out.mp4'];
      cmd.out = 'out.mp4'; cmd.mime = 'video/mp4';
    } else if(selected === 'fast15' && $('#titleText').value.trim()){
      const png = await makeTitlePng(720, 1280, $('#titleText').value.trim());
      await ff.writeFile('title.png', await fetchFile(png));
      cmd.args = ['-y','-t','15','-i',inName,'-i','title.png',
        '-filter_complex','[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setpts=0.666*PTS[v0];[v0][1:v]overlay=0:0:format=auto[v]',
        '-map','[v]','-an','-c:v','libx264','-preset','veryfast','-crf','24','-movflags','+faststart','out.mp4'];
    }

    setStatus('Auto-editing... keep screen open');
    log('Exec: ' + cmd.args.join(' '));
    await ff.exec(cmd.args);

    const data = await ff.readFile(cmd.out);
    const blob = new Blob([data.buffer], { type: cmd.mime });
    if(resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = URL.createObjectURL(blob);
    const resultName = 'autocut_' + selected + '_' + Date.now() + cmd.out.replace('out', '');

    showResult(blob, resultUrl, resultName, cmd.mime);
    await ff.deleteFile(inName).catch(() => {});
    await ff.deleteFile(cmd.out).catch(() => {});
    await ff.deleteFile('title.png').catch(() => {});
    setProg(100); setStatus('Done! Download or share below.');
  }catch(err){
    log('ERROR: ' + (err && err.message || err));
    setStatus('Error — check Engine Logs');
    openLogs();
  }finally{
    busy = false; $('#runBtn').disabled = false;
  }
}

function showResult(blob, url, name, mime){
  const box = $('#resultBox');
  let media = '';
  if(mime.startsWith('video/')) media = `<video src="${url}" controls playsinline></video>`;
  else if(mime.startsWith('audio/')) media = `<audio src="${url}" controls></audio>`;
  else media = `<img src="${url}" alt="GIF result">`;

  box.innerHTML = media +
    `<div class="res-actions">
      <a class="btn-dl" href="${url}" download="${name}">⬇️ Download</a>
      <button class="btn-share" id="shareBtn" type="button">📤 Share</button>
    </div>
    <small class="hint">File: ${name} • ${(blob.size/1048576).toFixed(2)} MB</small>`;

  $('#resultCard').classList.remove('hidden');
  $('#shareBtn').onclick = async () => {
    try{
      const f = new File([blob], name, { type: mime });
      if(navigator.canShare && navigator.canShare({ files: [f] })){
        await navigator.share({ files: [f], title: 'AutoCut Result' });
      }else{
        alert('Sharing files is not supported here — use Download instead.');
      }
    }catch(e){}
  };
  $('#resultCard').scrollIntoView({ behavior: 'smooth' });
}

$('#runBtn').onclick = run;ait fetchFile(png));
      cmd.args = ['-y','-t','15','-i',inName,'-i','title.png',
        '-filter_complex','[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setpts=0.666*PTS[v0];[v0][1:v]overlay=0:0:format=auto[v]',
        '-map','[v]','-an','-c:v','libx264','-preset','veryfast','-crf','24','-movflags','+faststart','out.mp4'];
    }

    setStatus('Auto-editing... keep screen open');
    log('Exec: ' + cmd.args.join(' '));
    await ff.exec(cmd.args);

    const data = await ff.readFile(cmd.out);
    const blob = new Blob([data.buffer], { type: cmd.mime });
    if(resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = URL.createObjectURL(blob);
    const resultName = 'autocut_' + selected + '_' + Date.now() + cmd.out.replace('out', '');

    showResult(blob, resultUrl, resultName, cmd.mime);
    await ff.deleteFile(inName).catch(() => {});
    await ff.deleteFile(cmd.out).catch(() => {});
    await ff.deleteFile('title.png').catch(() => {});
    setProg(100); setStatus('Done! Download or share below.');
  }catch(err){
    log('ERROR: ' + (err && err.message || err));
    setStatus('Error — check Engine Logs');
    openLogs();
  }finally{
    busy = false; $('#runBtn').disabled = false;
  }
}

function showResult(blob, url, name, mime){
  const box = $('#resultBox');
  let media = '';
  if(mime.startsWith('video/')) media = `<video src="${url}" controls playsinline></video>`;
  else if(mime.startsWith('audio/')) media = `<audio src="${url}" controls></audio>`;
  else media = `<img src="${url}" alt="GIF result">`;

  box.innerHTML = media +
    `<div class="res-actions">
      <a class="btn-dl" href="${url}" download="${name}">⬇️ Download</a>
      <button class="btn-share" id="shareBtn" type="button">📤 Share</button>
    </div>
    <small class="hint">File: ${name} • ${(blob.size/1048576).toFixed(2)} MB</small>`;

  $('#resultCard').classList.remove('hidden');
  $('#shareBtn').onclick = async () => {
    try{
      const f = new File([blob], name, { type: mime });
      if(navigator.canShare && navigator.canShare({ files: [f] })){
        await navigator.share({ files: [f], title: 'AutoCut Result' });
      }else{
        alert('Sharing files is not supported here — use Download instead.');
      }
    }catch(e){}
  };
  $('#resultCard').scrollIntoView({ behavior: 'smooth' });
}

$('#runBtn').onclick = run;
