import * as pdfjs from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import ePub from 'epubjs';
import './style.css';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;
const $ = s => document.querySelector(s);
const dbReq = indexedDB.open('readinglibrary-v1', 1);
let db;
dbReq.onupgradeneeded = () => {
  const d = dbReq.result;
  d.createObjectStore('books', { keyPath: 'id' });
  d.createObjectStore('blobs', { keyPath: 'id' });
};
dbReq.onsuccess = () => { db = dbReq.result; refresh(); };
const tx = (store, mode='readonly') => db.transaction(store, mode).objectStore(store);
const allBooks = () => new Promise((res,rej)=>{const r=tx('books').getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const saveBook = b => new Promise((res,rej)=>{const r=tx('books','readwrite').put(b);r.onsuccess=()=>res();r.onerror=()=>rej(r.error)});
const saveBlob = (id,blob) => new Promise((res,rej)=>{const r=tx('blobs','readwrite').put({id,blob});r.onsuccess=()=>res();r.onerror=()=>rej(r.error)});
const getBlob = id => new Promise(res=>{const r=tx('blobs').get(id);r.onsuccess=()=>res(r.result?.blob)});
let books=[], active=null, page=0, mode='library', pages=[], pdfDoc=null, epubBook=null, pointer=null, turnTimer=null;
const uid=()=>crypto.randomUUID();
const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function notify(msg){const n=$('#toast');n.textContent=msg;n.classList.add('show');setTimeout(()=>n.classList.remove('show'),2600)}
function setView(v){mode=v;document.body.dataset.view=v;$('#libraryView').hidden=v!=='library';$('#inspectView').hidden=v!=='inspect';$('#readerView').hidden=v!=='reader';}
async function refresh(){
  if(!db)return; books=await allBooks(); books.sort((a,b)=>b.added-a.added);
  $('#bookGrid').innerHTML=books.map(b=>`<article class="book-card" data-id="${b.id}">
    <button class="book-object" aria-label="Abrir ${escapeHtml(b.title)}" data-open="${b.id}">
      <span class="book3d" style="--thickness:${Math.max(9,Math.min(28,7+b.pageCount*.12))}px;--cover:${b.color}">
        <span class="book-spine"></span><span class="book-cover"><small>${escapeHtml(b.author||'READING LIBRARY')}</small><strong>${escapeHtml(b.title)}</strong><i>${b.pageCount} páginas</i></span>
      </span>
    </button>
    <div class="book-info"><b>${escapeHtml(b.title)}</b><span>${b.pageCount} páginas · ${Math.round((b.progress||0)*100)}%</span></div>
    <button class="mini" data-inspect="${b.id}">Inspecionar</button>
  </article>`).join('');
  $('#emptyState').hidden=books.length>0;
  $('#count').textContent=`${books.length} ${books.length===1?'livro':'livros'}`;
}
function textPages(text){
  const normalized=text.replace(/\r/g,'').split(/\n/);
  const out=[];let current='';
  for(const line of normalized){if((current+line).length>2300 && current){out.push(current.trim());current='';}current+=line+'\n';}
  if(current.trim())out.push(current.trim()); return out.length?out:['Documento sem texto extraível.'];
}
async function importFile(file){
  const ext=file.name.split('.').pop().toLowerCase(), id=uid(); let content={type:ext,pages:[],blob:null,pageCount:1};
  try{
    if(ext==='pdf'){
      const data=new Uint8Array(await file.arrayBuffer()); const pdf=await pdfjs.getDocument({data}).promise;
      content.blob=file;content.pageCount=pdf.numPages;content.pages=[];
    }else if(ext==='epub'){
      const book=ePub(await file.arrayBuffer());await book.ready;let extracted=[];
      for(const item of book.spine.items){try{const section=await book.load(item.href);const doc=section?.document||section;const text=(doc?.body?.innerText||doc?.documentElement?.textContent||'').trim();if(text)extracted.push(...textPages(text));}catch{}}
      await book.destroy();content.pages=extracted;content.pageCount=Math.max(1,extracted.length);
    }else if(ext==='docx'){
      const result=await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});content.pages=textPages(result.value);content.pageCount=content.pages.length;
    }else if(['txt','md','markdown','html'].includes(ext)){
      let t=await file.text();if(ext==='html')t=t.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<style[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>/g,' ');
      content.pages=textPages(t);content.pageCount=content.pages.length;
    }else if(file.type.startsWith('image/')){
      content.type='image';content.blob=file;content.pages=['[Imagem]'];content.pageCount=1;
    }else throw new Error('Formato não suportado.');
    const title=file.name.replace(/\.[^.]+$/,'').replace(/[_-]/g,' ');
    const b={id,title,author:'Importado',type:ext,pageCount:content.pageCount,pages:content.pages,added:Date.now(),progress:0,color:['#526b55','#8c5a43','#425d78','#7d6742','#695579'][books.length%5],fileName:file.name};
    await saveBook(b);if(content.blob)await saveBlob(id,content.blob);await refresh();notify('Livro adicionado à estante.');
  }catch(e){console.error(e);notify(e.message||'Não foi possível importar o arquivo.');}
}
async function openBook(id,inspect=false){
  active=books.find(b=>b.id===id);if(!active)return;
  if(inspect){setView('inspect');$('#inspectBook').textContent=active.title;$('#inspectHeading').textContent=active.title;$('#inspectMeta').textContent=`${active.author} · ${active.pageCount} páginas · ${Math.round((active.progress||0)*100)}% lido`;return;}
  page=Math.min(active.pageCount-1,Math.max(0,Math.floor((active.progress||0)*active.pageCount)));
  pages=active.pages||[];pdfDoc=null;epubBook=null;
  if(active.type==='pdf'){const blob=await getBlob(id);const data=new Uint8Array(await blob.arrayBuffer());pdfDoc=await pdfjs.getDocument({data}).promise;}
  setView('reader');$('#readerTitle').textContent=active.title;$('#readerCount').textContent=`${page+1} / ${active.pageCount}`;
  renderPage();document.documentElement.requestFullscreen?.().catch(()=>{});
}
async function renderPage(){
  if(!active)return;$('#readerCount').textContent=`${page+1} / ${active.pageCount}`;$('#pageNumber').value=page+1;
  const sheet=$('#sheet');
  $('#paper').innerHTML='<div class="loading">Preparando página…</div>';
  try{
    if(pdfDoc){const p=await pdfDoc.getPage(page+1);const viewport=p.getViewport({scale:Math.min(1.8,Math.max(.8,(innerWidth-48)/p.getViewport({scale:1}).width))});const c=document.createElement('canvas');c.width=viewport.width;c.height=viewport.height;await p.render({canvasContext:c.getContext('2d'),viewport}).promise;$('#paper').replaceChildren(c);}
    else if(active.type==='image'){const blob=await getBlob(active.id);const url=URL.createObjectURL(blob);$('#paper').innerHTML=`<img class="page-image" src="${url}">`;}
    else $('#paper').innerHTML=`<div class="page-text">${escapeHtml(pages[page]||'Fim do livro').replace(/\n/g,'<br>')}</div>`;
  }catch(e){$('#paper').textContent='Não foi possível renderizar esta página.';console.error(e)}
  active.progress=(page+1)/active.pageCount;await saveBook(active);
}
function turn(dir){if(!active||$('#sheet').classList.contains('turning'))return;const next=Math.max(0,Math.min(active.pageCount-1,page+dir));if(next===page)return;const s=$('#sheet');s.classList.add('turning');s.style.setProperty('--turn',dir>0?'-15deg':'15deg');setTimeout(()=>{page=next;s.style.setProperty('--turn','0deg');renderPage();},145);setTimeout(()=>s.classList.remove('turning'),330);}
function closeReader(){document.exitFullscreen?.().catch(()=>{});if(epubBook){epubBook.destroy();epubBook=null;}pdfDoc=null;active=null;setView('library');refresh();}
function exportBackup(){
  Promise.all([allBooks()]).then(async ([list])=>{const entries=[];for(const b of list){const blob=await getBlob(b.id);entries.push({...b,blob:blob?await blob.arrayBuffer():null});}
    const json=JSON.stringify(entries,(k,v)=>v instanceof ArrayBuffer?{_bytes:Array.from(new Uint8Array(v))}:v);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));a.download='readinglibrary-backup.json';a.click();URL.revokeObjectURL(a.href);});
}
async function importBackup(file){const data=JSON.parse(await file.text());for(const raw of data){const b={...raw};delete b.blob;await saveBook(b);if(raw.blob?._bytes)await saveBlob(b.id,new Blob([new Uint8Array(raw.blob._bytes)]));}await refresh();notify('Backup restaurado.');}
$('#upload').addEventListener('change',e=>{[...e.target.files].forEach(importFile);e.target.value='';});
$('#bookGrid').addEventListener('click',e=>{const open=e.target.closest('[data-open]'),inspect=e.target.closest('[data-inspect]');if(open)openBook(open.dataset.open);if(inspect)openBook(inspect.dataset.inspect,true);});
let inspectDrag=null;
$('#inspectVisual')?.addEventListener('pointerdown',e=>{inspectDrag={x:e.clientX,y:e.clientY,rx:-3,ry:-28};e.currentTarget.setPointerCapture(e.pointerId);});
$('#inspectVisual')?.addEventListener('pointermove',e=>{if(!inspectDrag)return;const dx=e.clientX-inspectDrag.x,dy=e.clientY-inspectDrag.y;$('#inspectBook').style.transform=`rotateY(${inspectDrag.ry+dx*.55}deg) rotateX(${inspectDrag.rx-dy*.35}deg)`;});
$('#inspectVisual')?.addEventListener('pointerup',()=>inspectDrag=null);
$('#closeInspect').onclick=()=>setView('library');$('#readInspected').onclick=()=>openBook(active.id);
$('#prev').onclick=()=>turn(-1);$('#next').onclick=()=>turn(1);$('#closeReader').onclick=closeReader;
$('#pageNumber').addEventListener('change',e=>{page=Math.max(0,Math.min(active.pageCount-1,(+e.target.value||1)-1));renderPage();});
$('#fontSize').oninput=e=>$('#paper').style.fontSize=`${e.target.value}px`;
$('#theme').onchange=e=>$('#readerView').dataset.theme=e.target.value;
$('#backupOut').onclick=exportBackup;$('#backupIn').onchange=e=>e.target.files[0]&&importBackup(e.target.files[0]);
$('#search').oninput=e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('.book-card').forEach(c=>c.hidden=!c.textContent.toLowerCase().includes(q));};
$('#deleteBook').onclick=async()=>{if(!active)return;if(!confirm('Excluir este livro da biblioteca?'))return;tx('books','readwrite').delete(active.id);tx('blobs','readwrite').delete(active.id);active=null;setView('library');refresh();};
const reader=$('#readerStage');
reader.addEventListener('pointerdown',e=>{if(!active||e.target.closest('button,input,select'))return;pointer={id:e.pointerId,x:e.clientX,y:e.clientY,start:performance.now(),width:reader.clientWidth};reader.setPointerCapture(e.pointerId);$('#sheet').classList.add('dragging');});
reader.addEventListener('pointermove',e=>{if(!pointer||e.pointerId!==pointer.id)return;const dx=e.clientX-pointer.x;const angle=Math.max(-24,Math.min(24,dx/pointer.width*38));$('#sheet').style.setProperty('--turn',`${angle}deg`);$('#sheet').style.setProperty('--shadow',`${Math.min(0.55,Math.abs(dx)/pointer.width*.7)}`);});
function endPointer(e){if(!pointer||e.pointerId!==pointer.id)return;const dx=e.clientX-pointer.x,elapsed=Math.max(1,performance.now()-pointer.start),velocity=Math.abs(dx)/elapsed;$('#sheet').classList.remove('dragging');$('#sheet').style.setProperty('--shadow','0');const threshold=Math.max(34,pointer.width*.13);if(Math.abs(dx)>threshold||velocity>.75)turn(dx<0?1:-1);else $('#sheet').style.setProperty('--turn','0deg');pointer=null;}
reader.addEventListener('pointerup',endPointer);reader.addEventListener('pointercancel',endPointer);
window.addEventListener('keydown',e=>{if(mode!=='reader')return;if(e.key==='ArrowRight'||e.key===' '){e.preventDefault();turn(1)}if(e.key==='ArrowLeft'){e.preventDefault();turn(-1)}if(e.key==='Escape')closeReader();});
window.addEventListener('resize',()=>{if(mode==='reader'&&pdfDoc)renderPage();});
setView('library');
