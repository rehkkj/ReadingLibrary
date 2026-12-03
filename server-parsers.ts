import AdmZip from 'adm-zip';
import mammoth from 'mammoth';
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface ParsedPage {
  pageNumber: number;
  chapterTitle: string;
  contentText: string;
  contentHtml: string;
  imageUrl?: string | null;
  layoutJson?: string | null;
}

export interface ParsedDocumentResult {
  title: string;
  author: string;
  synopsis: string;
  suggestedMode: string;
  suggestedCategory: string;
  coverUrl: string | null;
  pages: ParsedPage[];
  hasScannedPages: boolean;
}

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.epub',
  '.docx',
  '.txt',
  '.md',
  '.html',
  '.htm',
  '.cbz',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

export function sanitizeHtml(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/<(iframe|object|embed|form|input|button|meta|base|link)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed|form|input|button|meta|base|link)[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(javascript|vbscript|data:text\/html)[^"']*\2/gi, '$1="#"');
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|blockquote|tr)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function validateUploadedFile(filename: string, buffer: Buffer): { valid: boolean; ext: string; reason?: string } {
  const ext = path.extname(filename || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      ext,
      reason: `Formato "${ext || 'desconhecido'}" não suportado. Use PDF, EPUB, DOCX, TXT, MD, HTML, CBZ ou imagens.`,
    };
  }
  if (!buffer || buffer.length === 0) {
    return { valid: false, ext, reason: 'O arquivo enviado está vazio.' };
  }

  // Magic-byte verification to block executable / spoofed payloads
  if (ext === '.pdf') {
    const header = buffer.subarray(0, 8).toString('ascii');
    if (!header.includes('%PDF-')) {
      return { valid: false, ext, reason: 'Assinatura PDF inválida detectada pela verificação de segurança.' };
    }
  } else if (ext === '.epub' || ext === '.docx' || ext === '.cbz') {
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      return { valid: false, ext, reason: `Estrutura compactada inválida para ${ext.toUpperCase()}.` };
    }
  } else if (ext === '.png') {
    if (buffer.length < 8 || buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) {
      return { valid: false, ext, reason: 'Assinatura PNG inválida.' };
    }
  } else if (ext === '.jpg' || ext === '.jpeg') {
    if (buffer.length < 3 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
      return { valid: false, ext, reason: 'Assinatura JPEG inválida.' };
    }
  } else if (ext === '.webp') {
    if (buffer.length < 12 || buffer.subarray(0, 4).toString('ascii') !== 'RIFF' || buffer.subarray(8, 12).toString('ascii') !== 'WEBP') {
      return { valid: false, ext, reason: 'Assinatura WEBP inválida.' };
    }
  } else if (ext === '.txt' || ext === '.md' || ext === '.html' || ext === '.htm') {
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
    if (sample.includes(0x00)) {
      return { valid: false, ext, reason: 'Arquivo binário disfarçado de texto bloqueado por segurança.' };
    }
  }

  return { valid: true, ext };
}

export function generateArchivalCoverSvg(
  pubId: string,
  title: string,
  author: string,
  category: string,
  coversDir: string,
): string {
  fs.mkdirSync(coversDir, { recursive: true });
  const palettes = [
    { bg: '#1C1917', ink: '#F7F4EE', accent: '#C2410C', sub: '#A8A29E' },
    { bg: '#1E293B', ink: '#F8FAFC', accent: '#D97706', sub: '#94A3B8' },
    { bg: '#14532D', ink: '#F0FDF4', accent: '#CA8A04', sub: '#86EFAC' },
    { bg: '#312E81', ink: '#EEF2FF', accent: '#EA580C', sub: '#A5B4FC' },
    { bg: '#451A03', ink: '#FEF3C7', accent: '#B45309', sub: '#FDE68A' },
  ];
  let hash = 0;
  for (let i = 0; i < pubId.length; i++) hash = (hash * 31 + pubId.charCodeAt(i)) >>> 0;
  const pal = palettes[hash % palettes.length];
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const safeTitle = esc(title.slice(0, 64));
  const safeAuthor = esc(author.slice(0, 40));
  const safeCat = esc(category.toUpperCase().slice(0, 24));

  const words = safeTitle.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length > 18 && current) {
      lines.push(current.trim());
      current = w;
    } else {
      current = (current + ' ' + w).trim();
    }
  }
  if (current) lines.push(current.trim());

  const titleSvg = lines
    .slice(0, 4)
    .map(
      (line, idx) =>
        `<text x="64" y="${260 + idx * 54}" fill="${pal.ink}" font-family="Georgia, serif" font-size="42" font-weight="600">${line}</text>`,
    )
    .join('\n');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800">
  <rect width="600" height="800" fill="${pal.bg}"/>
  <rect x="28" y="28" width="544" height="744" fill="none" stroke="${pal.accent}" stroke-width="2" opacity="0.65"/>
  <rect x="40" y="40" width="520" height="720" fill="none" stroke="${pal.ink}" stroke-width="0.75" opacity="0.25"/>
  <line x1="64" y1="120" x2="220" y2="120" stroke="${pal.accent}" stroke-width="4"/>
  <text x="64" y="102" fill="${pal.sub}" font-family="sans-serif" font-size="16" letter-spacing="4">${safeCat}</text>
  ${titleSvg}
  <circle cx="480" cy="590" r="76" fill="none" stroke="${pal.accent}" stroke-width="1.5" opacity="0.5"/>
  <circle cx="480" cy="590" r="48" fill="${pal.accent}" opacity="0.18"/>
  <line x1="64" y1="670" x2="536" y2="670" stroke="${pal.ink}" stroke-width="1" opacity="0.22"/>
  <text x="64" y="716" fill="${pal.sub}" font-family="sans-serif" font-size="20" letter-spacing="1">${safeAuthor}</text>
</svg>`;

  const filePath = path.join(coversDir, `${pubId}.svg`);
  fs.writeFileSync(filePath, svg, 'utf-8');
  return `/api/media/covers/${pubId}.svg`;
}

function paginateTextIntoPages(
  text: string,
  chapterTitle: string,
  startPageNumber: number,
  maxChars = 1550,
): ParsedPage[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\n{2,}/);
  const pages: ParsedPage[] = [];
  let buffer = '';

  const flush = () => {
    if (!buffer.trim()) return;
    const html = buffer
      .trim()
      .split(/\n{2,}/)
      .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</p>`)
      .join('\n');
    pages.push({
      pageNumber: startPageNumber + pages.length,
      chapterTitle,
      contentText: buffer.trim(),
      contentHtml: html,
    });
    buffer = '';
  };

  for (const para of paragraphs) {
    if (buffer.length + para.length > maxChars && buffer.length > 200) {
      flush();
    }
    if (para.length > maxChars * 1.4) {
      // Split long paragraph by sentences
      const sentences = para.match(/[^.!?]+[.!?]+|\S+/g) || [para];
      for (const s of sentences) {
        if (buffer.length + s.length > maxChars && buffer.length > 150) flush();
        buffer += (buffer ? ' ' : '') + s;
      }
      buffer += '\n\n';
    } else {
      buffer += (buffer ? '\n\n' : '') + para;
    }
  }
  flush();
  return pages;
}

export async function parseUploadedDocument(
  pubId: string,
  filename: string,
  buffer: Buffer,
  mediaDir: string,
  coversDir: string,
  fallbackAuthor: string,
): Promise<ParsedDocumentResult> {
  const ext = path.extname(filename).toLowerCase();
  const baseName = path.basename(filename, ext).replace(/[_-]+/g, ' ').trim() || 'Documento sem título';
  const pubMediaDir = path.join(mediaDir, pubId);
  fs.mkdirSync(pubMediaDir, { recursive: true });

  // 1. PDF Extraction via pdfjs-dist
  if (ext === '.pdf') {
    const uint8 = new Uint8Array(buffer);
    const loadingTask = pdfjsLib.getDocument({
      data: uint8,
      useSystemFonts: true,
      disableFontFace: true,
    });
    const pdf = await loadingTask.promise;
    const meta = await pdf.getMetadata().catch(() => null);
    const info = (meta?.info || {}) as Record<string, string>;
    const title = (info.Title && info.Title.trim()) || baseName;
    const author = (info.Author && info.Author.trim()) || fallbackAuthor;

    const pages: ParsedPage[] = [];
    let emptyTextPages = 0;

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      let lastY: number | null = null;
      let line = '';
      const lines: string[] = [];

      for (const item of textContent.items as Array<{ str?: string; transform?: number[] }>) {
        if (!item.str) continue;
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
          if (line.trim()) lines.push(line.trim());
          line = item.str;
        } else {
          line += (line && !line.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str;
        }
        if (y !== null) lastY = y;
      }
      if (line.trim()) lines.push(line.trim());

      const pageText = lines.join('\n').trim();
      if (pageText.length < 25) emptyTextPages++;

      const safeText = pageText || `[Página ${i} — Conteúdo gráfico / escaneado do PDF preservado no renderizador original]`;
      const html = safeText
        .split(/\n+/)
        .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
        .join('\n');

      pages.push({
        pageNumber: i,
        chapterTitle: i === 1 ? 'Início' : `Página ${i}`,
        contentText: safeText,
        contentHtml: html,
        layoutJson: JSON.stringify({ sourceType: 'pdf', pdfPage: i }),
      });
    }

    const coverUrl = generateArchivalCoverSvg(pubId, title, author, 'Documento PDF', coversDir);
    const synopsis =
      pages
        .slice(0, 2)
        .map((p) => p.contentText)
        .join(' ')
        .slice(0, 240)
        .trim() || `Documento PDF com ${pdf.numPages} páginas processadas.`;

    return {
      title,
      author,
      synopsis,
      suggestedMode: emptyTextPages > pdf.numPages * 0.5 ? 'document' : 'book',
      suggestedCategory: 'Documentos',
      coverUrl,
      pages,
      hasScannedPages: emptyTextPages > 0,
    };
  }

  // 2. EPUB Extraction via AdmZip
  if (ext === '.epub') {
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries();
    const entryMap = new Map<string, AdmZip.IZipEntry>();
    for (const e of entries) entryMap.set(e.entryName.replace(/^\.\//, ''), e);

    let opfPath = '';
    const containerEntry = entryMap.get('META-INF/container.xml');
    if (containerEntry) {
      const xml = containerEntry.getData().toString('utf-8');
      const m = xml.match(/full-path=["']([^"']+)["']/i);
      if (m) opfPath = m[1];
    }
    if (!opfPath) {
      const found = entries.find((e) => e.entryName.endsWith('.opf'));
      if (found) opfPath = found.entryName;
    }

    let title = baseName;
    let author = fallbackAuthor;
    let synopsis = '';
    let coverUrl: string | null = null;
    const spineFiles: string[] = [];
    const opfDir = opfPath ? path.posix.dirname(opfPath) : '';

    // Extract images from epub so chapter images & cover resolve cleanly
    const imageUrlByZipPath = new Map<string, string>();
    let imgIdx = 0;
    for (const e of entries) {
      if (e.isDirectory) continue;
      const lower = e.entryName.toLowerCase();
      if (/\.(png|jpe?g|webp|gif|svg)$/.test(lower)) {
        const safeImgName = `img_${imgIdx++}${path.posix.extname(lower)}`;
        fs.writeFileSync(path.join(pubMediaDir, safeImgName), e.getData());
        const publicUrl = `/api/media/extracted/${pubId}/${safeImgName}`;
        imageUrlByZipPath.set(e.entryName.replace(/^\.\//, ''), publicUrl);
        if (!coverUrl && /cover/i.test(lower)) coverUrl = publicUrl;
      }
    }

    if (opfPath && entryMap.has(opfPath)) {
      const opfXml = entryMap.get(opfPath)!.getData().toString('utf-8');
      const tMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
      if (tMatch) title = stripHtmlToText(tMatch[1]) || title;
      const aMatch = opfXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
      if (aMatch) author = stripHtmlToText(aMatch[1]) || author;
      const dMatch = opfXml.match(/<dc:description[^>]*>([\s\S]*?)<\/dc:description>/i);
      if (dMatch) synopsis = stripHtmlToText(dMatch[1]).slice(0, 260);

      const idToHref = new Map<string, string>();
      const itemRegex = /<item\b([^>]+)\/?>/gi;
      let m: RegExpExecArray | null;
      while ((m = itemRegex.exec(opfXml)) !== null) {
        const attrs = m[1];
        const idM = attrs.match(/\bid=["']([^"']+)["']/i);
        const hrefM = attrs.match(/\bhref=["']([^"']+)["']/i);
        if (idM && hrefM) {
          const resolved = opfDir && opfDir !== '.' ? path.posix.normalize(`${opfDir}/${hrefM[1]}`) : hrefM[1];
          idToHref.set(idM[1], decodeURIComponent(resolved));
        }
      }

      const itemrefRegex = /<itemref\b[^>]*\bidref=["']([^"']+)["'][^>]*\/?>/gi;
      while ((m = itemrefRegex.exec(opfXml)) !== null) {
        const href = idToHref.get(m[1]);
        if (href) spineFiles.push(href);
      }
    }

    if (spineFiles.length === 0) {
      for (const e of entries) {
        if (!e.isDirectory && /\.(x?html?|xml)$/i.test(e.entryName) && !e.entryName.includes('META-INF')) {
          spineFiles.push(e.entryName);
        }
      }
    }

    const pages: ParsedPage[] = [];
    for (let sIdx = 0; sIdx < spineFiles.length; sIdx++) {
      const sp = spineFiles[sIdx];
      const entry = entryMap.get(sp) || entries.find((e) => e.entryName.endsWith(sp));
      if (!entry) continue;
      const rawHtml = entry.getData().toString('utf-8');
      const hMatch = rawHtml.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
      const chapterTitle = hMatch ? stripHtmlToText(hMatch[1]).slice(0, 60) || `Capítulo ${sIdx + 1}` : `Seção ${sIdx + 1}`;
      const bodyMatch = rawHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      const bodyHtml = bodyMatch ? bodyMatch[1] : rawHtml;

      // Check for image inside this spine item
      let pageImageUrl: string | null = null;
      const imgMatch = bodyHtml.match(/<img[^>]+src=["']([^"']+)["']/i) || bodyHtml.match(/xlink:href=["']([^"']+)["']/i);
      if (imgMatch) {
        const spDir = path.posix.dirname(sp);
        const target = spDir && spDir !== '.' ? path.posix.normalize(`${spDir}/${imgMatch[1]}`) : imgMatch[1];
        pageImageUrl = imageUrlByZipPath.get(target) || null;
        if (!pageImageUrl) {
          for (const [k, v] of imageUrlByZipPath.entries()) {
            if (k.endsWith(path.posix.basename(imgMatch[1]))) {
              pageImageUrl = v;
              break;
            }
          }
        }
      }

      const plain = stripHtmlToText(bodyHtml);
      if (plain.length < 15 && pageImageUrl) {
        pages.push({
          pageNumber: pages.length + 1,
          chapterTitle,
          contentText: chapterTitle,
          contentHtml: `<p>${chapterTitle}</p>`,
          imageUrl: pageImageUrl,
        });
      } else if (plain.length > 0) {
        const chunked = paginateTextIntoPages(plain, chapterTitle, pages.length + 1);
        if (chunked.length > 0 && pageImageUrl) chunked[0].imageUrl = pageImageUrl;
        pages.push(...chunked);
      }
    }

    if (pages.length === 0) {
      pages.push({
        pageNumber: 1,
        chapterTitle: 'Conteúdo',
        contentText: 'EPUB importado sem capítulos de texto legíveis.',
        contentHtml: '<p>EPUB importado sem capítulos de texto legíveis.</p>',
      });
    }

    if (!coverUrl) {
      coverUrl = imageUrlByZipPath.values().next().value || generateArchivalCoverSvg(pubId, title, author, 'Livro EPUB', coversDir);
    }

    return {
      title,
      author,
      synopsis: synopsis || pages[0].contentText.slice(0, 220),
      suggestedMode: 'book',
      suggestedCategory: 'Livros',
      coverUrl,
      pages,
      hasScannedPages: false,
    };
  }

  // 3. DOCX Extraction via Mammoth
  if (ext === '.docx') {
    let imgIdx = 0;
    const extractedImgs: string[] = [];
    const result = await mammoth.convertToHtml(
      { buffer },
      {
        convertImage: mammoth.images.imgElement(async (image) => {
          const imgBuf = await image.readAsBase64String();
          const mime = image.contentType || 'image/png';
          const imgExt = mime.includes('jpeg') ? '.jpg' : mime.includes('webp') ? '.webp' : '.png';
          const name = `docx_img_${imgIdx++}${imgExt}`;
          fs.writeFileSync(path.join(pubMediaDir, name), Buffer.from(imgBuf, 'base64'));
          const url = `/api/media/extracted/${pubId}/${name}`;
          extractedImgs.push(url);
          return { src: url };
        }),
      },
    );
    const cleanHtml = sanitizeHtml(result.value);
    const plain = stripHtmlToText(cleanHtml);
    const pages = paginateTextIntoPages(plain || 'Documento DOCX vazio.', 'Documento', 1);
    if (pages.length > 0 && extractedImgs.length > 0) {
      pages[0].imageUrl = extractedImgs[0];
    }
    const coverUrl = extractedImgs[0] || generateArchivalCoverSvg(pubId, baseName, fallbackAuthor, 'Documento DOCX', coversDir);
    return {
      title: baseName,
      author: fallbackAuthor,
      synopsis: plain.slice(0, 220) || 'Documento DOCX importado e paginado.',
      suggestedMode: 'document',
      suggestedCategory: 'Documentos',
      coverUrl,
      pages: pages.length ? pages : [{ pageNumber: 1, chapterTitle: 'Página 1', contentText: '', contentHtml: '<p></p>' }],
      hasScannedPages: false,
    };
  }

  // 4. CBZ Comic / Manga Archive
  if (ext === '.cbz') {
    const zip = new AdmZip(buffer);
    const imgEntries = zip
      .getEntries()
      .filter((e) => !e.isDirectory && /\.(png|jpe?g|webp)$/i.test(e.entryName))
      .sort((a, b) => a.entryName.localeCompare(b.entryName, undefined, { numeric: true }));

    const pages: ParsedPage[] = [];
    for (let i = 0; i < imgEntries.length; i++) {
      const e = imgEntries[i];
      const imgExt = path.posix.extname(e.entryName).toLowerCase() || '.jpg';
      const fileName = `panel_${String(i + 1).padStart(4, '0')}${imgExt}`;
      fs.writeFileSync(path.join(pubMediaDir, fileName), e.getData());
      const url = `/api/media/extracted/${pubId}/${fileName}`;
      pages.push({
        pageNumber: i + 1,
        chapterTitle: `Página ${i + 1}`,
        contentText: `Prancha ilustrada ${i + 1}`,
        contentHtml: `<p>Prancha ilustrada ${i + 1}</p>`,
        imageUrl: url,
      });
    }
    const coverUrl = pages[0]?.imageUrl || generateArchivalCoverSvg(pubId, baseName, fallbackAuthor, 'HQ / Mangá', coversDir);
    return {
      title: baseName,
      author: fallbackAuthor,
      synopsis: `Edição em quadrinhos/mangá com ${pages.length} páginas ilustradas.`,
      suggestedMode: 'comic',
      suggestedCategory: 'HQs / Gibis',
      coverUrl,
      pages: pages.length ? pages : [{ pageNumber: 1, chapterTitle: 'Página 1', contentText: 'Arquivo CBZ vazio', contentHtml: '<p>Arquivo CBZ vazio</p>' }],
      hasScannedPages: false,
    };
  }

  // 5. Image files (PNG/JPG/WEBP)
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
    const fileName = `artwork${ext}`;
    fs.writeFileSync(path.join(pubMediaDir, fileName), buffer);
    const url = `/api/media/extracted/${pubId}/${fileName}`;
    return {
      title: baseName,
      author: fallbackAuthor,
      synopsis: 'Publicação visual de página única importada.',
      suggestedMode: 'magazine',
      suggestedCategory: 'Revistas',
      coverUrl: url,
      pages: [
        {
          pageNumber: 1,
          chapterTitle: baseName,
          contentText: baseName,
          contentHtml: `<p>${baseName}</p>`,
          imageUrl: url,
        },
      ],
      hasScannedPages: false,
    };
  }

  // 6. TXT / MD / HTML
  const rawText = buffer.toString('utf-8');
  let title = baseName;
  let plain = rawText;
  if (ext === '.html' || ext === '.htm') {
    const tM = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (tM) title = stripHtmlToText(tM[1]) || title;
    const clean = sanitizeHtml(rawText);
    plain = stripHtmlToText(clean);
  }
  const pages = paginateTextIntoPages(plain || 'Arquivo sem texto.', 'Capítulo 1', 1);
  const coverUrl = generateArchivalCoverSvg(pubId, title, fallbackAuthor, 'Texto Digital', coversDir);
  return {
    title,
    author: fallbackAuthor,
    synopsis: plain.slice(0, 220) || 'Publicação de texto formatada automaticamente.',
    suggestedMode: ext === '.html' || ext === '.htm' ? 'document' : 'kindle',
    suggestedCategory: 'Livros',
    coverUrl,
    pages: pages.length ? pages : [{ pageNumber: 1, chapterTitle: 'Página 1', contentText: '', contentHtml: '<p></p>' }],
    hasScannedPages: false,
  };
}
