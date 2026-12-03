import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  Download,
  Edit3,
  Eye,
  FileText,
  Flag,
  Heart,
  HelpCircle,
  Home,
  Info,
  Layers,
  Library,
  Lock,
  LogOut,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Settings,
  Share2,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { APP_CONFIG, type ReaderThemePreset } from './main.tsx';

// ---------------- TYPES ----------------
interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  plan: string;
  isActive: boolean;
  avatarColor: string;
  bio: string;
  notificationsConfig: {
    newReleases: boolean;
    readingReminder: boolean;
    aiReady: boolean;
  };
  privacyLgpdAcceptedAt: string;
  createdAt: string;
}

interface PlanConfig {
  id: string;
  name: string;
  description: string;
  priceMonthly: number;
  currency: string;
  billingCycle: string;
  aiMonthlyCredits: number;
  maxStorageMb: number;
  allowAiStudio: boolean;
  allowAiCovers: boolean;
  allowAiManga: boolean;
  allowExport: boolean;
  features: string[];
}

interface Publication {
  id: string;
  owner_id: string | null;
  title: string;
  author: string;
  synopsis: string;
  category: string;
  genre: string;
  reading_mode: string;
  visibility: 'public' | 'private';
  is_featured: number;
  cover_url: string;
  original_filename: string;
  original_mime: string;
  file_size_bytes: number;
  page_count: number;
  views_count: number;
  favorites_count: number;
  ai_generated: number;
  ai_bible_json: string;
  has_scanned_pages?: number;
  is_favorited?: number;
  progress_page?: number;
  progress_percent?: number;
  created_at: string;
  updated_at: string;
}

interface PublicationPage {
  id: string;
  publication_id: string;
  page_number: number;
  chapter_title: string;
  content_text: string;
  content_html: string;
  image_url?: string | null;
  layout_json?: string | null;
}

type ThemeMode = 'system' | 'light' | 'dark';
type ReaderCoverView = 'front-closed' | 'reading' | 'back-closed';

interface ReaderCustomization {
  themeMode: ThemeMode;
  fontFamily: 'serif' | 'sans' | 'mono';
  fontSize: number;
  marginScale: number;
  paperTexture: number;
  shadowIntensity: number;
  curvature: number;
  turnSpeed: number;
  soundEnabled: boolean;
}

const DEFAULT_CUSTOMIZATION: ReaderCustomization = {
  themeMode: 'system',
  fontFamily: 'serif',
  fontSize: 18,
  marginScale: 1,
  paperTexture: 0.45,
  shadowIntensity: 0.7,
  curvature: 1,
  turnSpeed: 1,
  soundEnabled: true,
};

type NavTab = 'home' | 'explore' | 'library' | 'ai-studio' | 'customize' | 'tutorial' | 'profile' | 'admin';

const API_BASE_URL = String((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL || '').replace(
  /\/+$/,
  '',
);
const ACCOUNT_FEATURES_ENABLED = true;
const SAMPLE_BOOK_IDS = ['pub_observatorio_norte', 'pub_chuva_shinjuku', 'pub_horizonte_orbital'];

function resolveApiUrl(path: string): string {
  if (!API_BASE_URL || /^https?:\/\//i.test(path)) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

// ---------------- INDEXEDDB OFFLINE STORAGE ----------------
const IDB_NAME = 'ReadingLibraryOfflineDB';
const IDB_STORE_BOOKS = 'books';
const IDB_STORE_SYNC = 'syncQueue';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_BOOKS)) {
        db.createObjectStore(IDB_STORE_BOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(IDB_STORE_SYNC)) {
        db.createObjectStore(IDB_STORE_SYNC, { keyPath: 'publicationId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveBookOffline(pub: Publication, pages: PublicationPage[]): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_BOOKS, 'readwrite');
    tx.objectStore(IDB_STORE_BOOKS).put({
      id: pub.id,
      publication: pub,
      pages,
      savedAt: new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getOfflineBooks(): Promise<Array<{ id: string; publication: Publication; pages: PublicationPage[]; savedAt: string }>> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_BOOKS, 'readonly');
    const req = tx.objectStore(IDB_STORE_BOOKS).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function removeOfflineBook(id: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_BOOKS, 'readwrite');
    tx.objectStore(IDB_STORE_BOOKS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function queueOfflineProgress(publicationId: string, currentPage: number, totalPages: number, readerSettings: unknown) {
  const db = await openOfflineDb();
  return new Promise<void>((resolve) => {
    const tx = db.transaction(IDB_STORE_SYNC, 'readwrite');
    tx.objectStore(IDB_STORE_SYNC).put({ publicationId, currentPage, totalPages, readerSettings, updatedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function flushOfflineSyncQueue(token: string | null) {
  if (!navigator.onLine) return;
  const db = await openOfflineDb();
  const items: Array<{ publicationId: string; currentPage: number; totalPages: number; readerSettings: unknown }> = await new Promise(
    (resolve) => {
      const tx = db.transaction(IDB_STORE_SYNC, 'readonly');
      const req = tx.objectStore(IDB_STORE_SYNC).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    },
  );
  if (items.length === 0) return;

  for (const item of items) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(resolveApiUrl(`/api/publications/${item.publicationId}/progress`), {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          currentPage: item.currentPage,
          totalPages: item.totalPages,
          readerSettings: item.readerSettings,
        }),
      });
      if (res.ok) {
        const delTx = db.transaction(IDB_STORE_SYNC, 'readwrite');
        delTx.objectStore(IDB_STORE_SYNC).delete(item.publicationId);
      }
    } catch {
      // keep in queue
    }
  }
}

// ---------------- PROCEDURAL PAPER AUDIO SYNTHESIS ----------------
let sharedAudioCtx: AudioContext | null = null;
function playPaperTurnSound(intensity = 0.7) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => undefined);
    }
    const ctx = sharedAudioCtx;
    const duration = 0.24;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (b0 + b1 + white * 0.14) * env * 0.55;
    }

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1250, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(2400, ctx.currentTime + 0.12);
    filter.frequency.exponentialRampToValueAtTime(720, ctx.currentTime + duration);
    filter.Q.value = 1.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.22 * intensity, ctx.currentTime + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  } catch {
    // ignore audio block
  }
}

// ---------------- PAGE TO HIGH-DPI CANVAS TEXTURE RENDERER ----------------
function resolveActiveTheme(effectiveDark: boolean): ReaderThemePreset {
  const lightPreset = APP_CONFIG.themePresets[0];
  const darkPreset = APP_CONFIG.themePresets[1] || lightPreset;
  return effectiveDark ? darkPreset : lightPreset;
}

const imageCache = new Map<string, HTMLImageElement>();
function loadImageCached(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  if (imageCache.has(url)) return Promise.resolve(imageCache.get(url)!);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      imageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

type VisualPage = PublicationPage & {
  sourcePageNumber?: number;
  isContinuation?: boolean;
};

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedMeasureCtx) {
    const c = document.createElement('canvas');
    sharedMeasureCtx = c.getContext('2d');
  }
  return sharedMeasureCtx;
}

function getPageLayoutMetrics(
  width: number,
  height: number,
  custom: ReaderCustomization,
  readingMode: string,
  hasImage: boolean,
) {
  const widthScale = THREE.MathUtils.clamp(width / 760, 0.62, 1.0);
  const padX = Math.round(Math.min(58, Math.max(18, width * 0.068)) * custom.marginScale);
  const padY = Math.round(height * 0.052);
  const footerReserve = 74;
  const maxBodyY = height - footerReserve;
  const contentW = Math.max(120, width - padX * 2);

  const headSize = Math.round((width < 500 ? 20 : 27) * (0.84 + 0.16 * widthScale));
  const headLineH = Math.round(headSize * 1.24);

  const fontFace =
    custom.fontFamily === 'mono'
      ? '"JetBrains Mono", monospace'
      : custom.fontFamily === 'sans'
        ? '"Plus Jakarta Sans", sans-serif'
        : '"Cormorant Garamond", Georgia, serif';
  const baseScale = custom.fontFamily === 'serif' ? 1.22 : 1.04;
  const pxSize = Math.max(13, Math.round(custom.fontSize * baseScale * widthScale));
  const lineH = Math.round(pxSize * 1.52);

  const isTwoCol = readingMode === 'magazine' && width >= 680 && !hasImage;
  const colGap = 28;
  const colW = isTwoCol ? (contentW - colGap) / 2 : contentW;

  return {
    widthScale,
    padX,
    padY,
    maxBodyY,
    contentW,
    headSize,
    headLineH,
    fontFace,
    pxSize,
    lineH,
    isTwoCol,
    colGap,
    colW,
  };
}

function getLastSpreadIndex(pageCount: number, isSingle: boolean, isRtl: boolean): number {
  if (pageCount <= 0) return 0;
  if (isSingle) return pageCount - 1;
  return isRtl ? Math.floor((pageCount - 1) / 2) * 2 : Math.floor(pageCount / 2) * 2;
}

function getStartSpreadIndex(savedPage: number, isSingle: boolean, isRtl: boolean): number {
  const pageIndex = Math.max(0, savedPage - 1);
  if (isSingle) return pageIndex;
  return isRtl ? Math.floor(pageIndex / 2) * 2 : Math.ceil(pageIndex / 2) * 2;
}

function getCurrentPageIndex(spreadIndex: number, isSingle: boolean, isRtl: boolean): number {
  return !isSingle && !isRtl && spreadIndex > 0 ? spreadIndex - 1 : spreadIndex;
}

function paginatePagesForViewport(
  pages: PublicationPage[],
  custom: ReaderCustomization,
  readingMode: string,
  pageRatio: number,
): VisualPage[] {
  if (!pages.length) return [];
  const ctx = getMeasureCtx();
  const height = 1080;
  const width = Math.max(360, Math.round(height * Math.max(0.32, pageRatio)));

  if (!ctx) {
    return pages.map((p, idx) => ({ ...p, sourcePageNumber: p.page_number, page_number: idx + 1 }));
  }

  const out: VisualPage[] = [];
  let visualNum = 1;

  for (const page of pages) {
    const rawText = (page.content_text || '').trim();
    const paragraphs = rawText ? rawText.split(/\n+/).map((p) => p.trim()).filter(Boolean) : [];
    const hasImg = Boolean(page.image_url);

    // Pre-wrap all paragraphs using exact sheet layout metrics
    let sheetIdx = 0;
    const m0 = getPageLayoutMetrics(width, height, custom, readingMode, hasImg);

    // Build remaining paragraph line queues; if paragraph wraps, preserve paragraph breaks cleanly
    ctx.font = `500 ${m0.pxSize}px ${m0.fontFace}`;
    const wrappedFirst = paragraphs.map((p) => wrapLines(ctx, p, m0.colW));

    const firstStartY = (() => {
      let y = m0.padY + 42;
      if (hasImg) {
        const isGraphic = readingMode === 'manga' || readingMode === 'comic' || readingMode === 'magazine';
        const maxImgH = isGraphic && rawText.length < 220 ? Math.round(height * 0.46) : Math.round(height * 0.30);
        const cachedImg = page.image_url ? imageCache.get(page.image_url) : null;
        if (cachedImg && cachedImg.width > 0 && cachedImg.height > 0) {
          const r = Math.min(m0.contentW / cachedImg.width, maxImgH / cachedImg.height);
          y += cachedImg.height * r + 22;
        } else {
          y += maxImgH + 22;
        }
      }
      if (page.page_number === 1 || page.chapter_title) {
        ctx.font = `600 ${m0.headSize}px "Cormorant Garamond", Georgia, serif`;
        const tLines = wrapLines(ctx, page.chapter_title || '', m0.contentW).slice(0, 3);
        y += tLines.length * m0.headLineH + 10;
      }
      return y;
    })();

    // If page has no text (e.g. pure illustration), emit 1 visual sheet
    if (wrappedFirst.length === 0) {
      out.push({
        ...page,
        id: `${page.id}#0`,
        sourcePageNumber: page.page_number,
        page_number: visualNum++,
        isContinuation: false,
      });
      continue;
    }

    // Consume paragraph lines across as many sheets as needed so nothing is ever cut off
    let remainingParas: string[][] = wrappedFirst;
    while (remainingParas.length > 0) {
      const isCont = sheetIdx > 0;
      const m = isCont ? getPageLayoutMetrics(width, height, custom, readingMode, false) : m0;
      const startY = isCont ? m.padY + 46 : firstStartY;

      if (isCont && m.colW !== m0.colW) {
        // Re-wrap remaining text cleanly if continuation sheet switched to 2 columns (or wider column)
        ctx.font = `500 ${m.pxSize}px ${m.fontFace}`;
        remainingParas = remainingParas.map((lines) => wrapLines(ctx, lines.join(' '), m.colW));
      }

      const sheetParas: string[] = [];
      let col = 0;
      let colY = startY;
      const nextRemaining: string[][] = [];
      let overflowed = false;

      for (let pi = 0; pi < remainingParas.length; pi++) {
        const lines = remainingParas[pi];
        if (overflowed) {
          nextRemaining.push(lines);
          continue;
        }

        const taken: string[] = [];
        for (let li = 0; li < lines.length; li++) {
          if (colY + m.lineH * 0.4 > m.maxBodyY) {
            if (m.isTwoCol && col === 0) {
              col = 1;
              colY = startY;
            } else {
              if (taken.length) sheetParas.push(taken.join(' '));
              nextRemaining.push(lines.slice(li));
              overflowed = true;
              break;
            }
          }
          taken.push(lines[li]);
          colY += m.lineH;
        }

        if (!overflowed) {
          if (taken.length) sheetParas.push(taken.join(' '));
          colY += Math.round(m.lineH * 0.45);
        }
      }

      // Safety guard: guarantee at least 1 line per sheet so loop always terminates
      if (sheetParas.length === 0 && nextRemaining.length > 0) {
        const forced = nextRemaining[0];
        const takeCount = Math.max(1, Math.min(forced.length, 4));
        sheetParas.push(forced.slice(0, takeCount).join(' '));
        if (takeCount < forced.length) {
          nextRemaining[0] = forced.slice(takeCount);
        } else {
          nextRemaining.shift();
        }
      }

      out.push({
        ...page,
        id: `${page.id}#${sheetIdx}`,
        sourcePageNumber: page.page_number,
        page_number: visualNum++,
        image_url: isCont ? null : page.image_url,
        content_text: sheetParas.join('\n\n'),
        isContinuation: isCont,
      });

      remainingParas = nextRemaining;
      sheetIdx++;
    }
  }

  return out;
}

async function renderPageToCanvas(
  page: VisualPage | null,
  pub: Publication,
  custom: ReaderCustomization,
  side: 'left' | 'right',
  readingMode: string,
  effectiveDark: boolean,
  pageRatio = 1.98 / 2.16,
): Promise<HTMLCanvasElement> {
  const height = 1080;
  const width = Math.max(360, Math.round(height * pageRatio));
  const dpr = width < 640 ? 2 : 1.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  const theme = resolveActiveTheme(effectiveDark);

  // Paper base
  ctx.fillStyle = side === 'left' ? theme.paperBg : theme.paperAltBg;
  ctx.fillRect(0, 0, width, height);

  // Subtle paper fiber grain
  const grainAlpha = 0.032 * theme.grainIntensity * custom.paperTexture;
  if (grainAlpha > 0.002) {
    ctx.fillStyle = `rgba(90, 70, 50, ${grainAlpha})`;
    for (let i = 0; i < 1600; i++) {
      const gx = (i * 7919) % width;
      const gy = (i * 6271) % height;
      ctx.fillRect(gx, gy, 2, 1);
    }
  }

  // Spine gutter gradient shading
  const gutterW = Math.min(82, Math.round(width * 0.16));
  const gutterGrad =
    side === 'left'
      ? ctx.createLinearGradient(width - gutterW, 0, width, 0)
      : ctx.createLinearGradient(0, 0, gutterW, 0);
  if (side === 'left') {
    gutterGrad.addColorStop(0, 'rgba(0,0,0,0)');
    gutterGrad.addColorStop(1, `rgba(18,12,8,${0.20 * custom.shadowIntensity})`);
    ctx.fillStyle = gutterGrad;
    ctx.fillRect(width - gutterW, 0, gutterW, height);
  } else {
    gutterGrad.addColorStop(0, `rgba(18,12,8,${0.20 * custom.shadowIntensity})`);
    gutterGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gutterGrad;
    ctx.fillRect(0, 0, gutterW, height);
  }

  const m = getPageLayoutMetrics(width, height, custom, readingMode, Boolean(page?.image_url));

  if (!page) {
    // Magazine Endpaper / Colophon
    ctx.strokeStyle = theme.mutedColor;
    ctx.globalAlpha = 0.25;
    ctx.strokeRect(m.padX, m.padY, m.contentW, height - m.padY * 2);
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = theme.mutedColor;
    ctx.font = `italic ${width < 460 ? 19 : 26}px "Cormorant Garamond", Georgia, serif`;
    ctx.textAlign = 'center';
    const titleLines = wrapLines(ctx, pub.title, m.contentW - 16).slice(0, 3);
    let ty = height / 2 - (titleLines.length - 1) * 14;
    for (const tl of titleLines) {
      ctx.fillText(tl, width / 2, ty);
      ty += 28;
    }
    ctx.font = `${width < 460 ? 12 : 14}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(pub.author, width / 2, ty + 14);
    ctx.globalAlpha = 1;
    return canvas;
  }

  // Running Header
  ctx.fillStyle = theme.mutedColor;
  ctx.font = `600 ${width < 460 ? 10 : 12}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = side === 'left' ? 'left' : 'right';
  const maxHeaderChars = width < 460 ? 22 : 44;
  const rawHeader = (page.chapter_title || pub.title).toUpperCase();
  const headerLabel = (page.isContinuation ? `${rawHeader.slice(0, maxHeaderChars - 6)} (CONT.)` : rawHeader.slice(0, maxHeaderChars));
  ctx.fillText(headerLabel, side === 'left' ? m.padX : width - m.padX, m.padY);

  ctx.strokeStyle = theme.mutedColor;
  ctx.globalAlpha = 0.2;
  ctx.beginPath();
  ctx.moveTo(m.padX, m.padY + 12);
  ctx.lineTo(width - m.padX, m.padY + 12);
  ctx.stroke();
  ctx.globalAlpha = 1;

  let cursorY = page.isContinuation ? m.padY + 46 : m.padY + 42;

  // Magazine / Comic / Manga illustration slot
  if (page.image_url && !page.isContinuation) {
    const img = await loadImageCached(page.image_url);
    if (img) {
      const isGraphic = readingMode === 'manga' || readingMode === 'comic' || readingMode === 'magazine';
      const maxImgH =
        isGraphic && (page.content_text || '').length < 220
          ? Math.round(height * 0.46)
          : Math.round(height * 0.30);
      const ratio = Math.min(m.contentW / img.width, maxImgH / img.height);
      const drawW = img.width * ratio;
      const drawH = img.height * ratio;
      const drawX = m.padX + (m.contentW - drawW) / 2;

      ctx.save();
      if (readingMode === 'manga') {
        ctx.filter = 'grayscale(100%) contrast(1.15)';
      }
      ctx.drawImage(img, drawX, cursorY, drawW, drawH);
      ctx.restore();

      ctx.strokeStyle = theme.inkColor;
      ctx.globalAlpha = readingMode === 'manga' || readingMode === 'comic' ? 0.8 : 0.15;
      ctx.lineWidth = readingMode === 'manga' || readingMode === 'comic' ? 2.5 : 1;
      ctx.strokeRect(drawX, cursorY, drawW, drawH);
      ctx.globalAlpha = 1;
      cursorY += drawH + 22;
    }
  }

  // Chapter Heading on non-continuation sheet
  if (!page.isContinuation && (page.page_number === 1 || page.chapter_title)) {
    ctx.fillStyle = theme.inkColor;
    ctx.textAlign = 'left';
    ctx.font = `600 ${m.headSize}px "Cormorant Garamond", Georgia, serif`;
    const titleLines = wrapLines(ctx, page.chapter_title, m.contentW);
    for (const tl of titleLines.slice(0, 3)) {
      ctx.fillText(tl, m.padX, cursorY);
      cursorY += m.headLineH;
    }
    cursorY += 10;
  }

  // Body typography (pre-paginated so content fits 100% inside maxBodyY)
  ctx.fillStyle = theme.inkColor;
  ctx.font = `500 ${m.pxSize}px ${m.fontFace}`;
  ctx.textAlign = 'left';

  const paragraphs = (page.content_text || '').split(/\n+/);

  if (m.isTwoCol) {
    let col = 0;
    let colY = cursorY;
    for (const para of paragraphs) {
      if (!para.trim()) continue;
      const lines = wrapLines(ctx, para.trim(), m.colW);
      for (const l of lines) {
        if (colY + m.lineH * 0.4 > m.maxBodyY) {
          if (col === 0) {
            col = 1;
            colY = cursorY;
          } else {
            break;
          }
        }
        ctx.fillText(l, m.padX + col * (m.colW + m.colGap), colY);
        colY += m.lineH;
      }
      colY += Math.round(m.lineH * 0.45);
    }
  } else {
    for (const para of paragraphs) {
      if (!para.trim()) continue;
      const lines = wrapLines(ctx, para.trim(), m.colW);
      for (const l of lines) {
        if (colYSafe(cursorY, m.lineH, m.maxBodyY)) break;
        ctx.fillText(l, m.padX, cursorY);
        cursorY += m.lineH;
      }
      cursorY += Math.round(m.lineH * 0.45);
    }
  }

  // Page footer numeral
  ctx.fillStyle = theme.mutedColor;
  ctx.font = `500 ${width < 460 ? 11 : 13}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(`— ${page.page_number} —`, width / 2, height - 32);

  return canvas;
}

function colYSafe(cursorY: number, lineH: number, maxBodyY: number): boolean {
  return cursorY + lineH * 0.4 > maxBodyY;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// ---------------- REALISTIC 3D WEBGL PAGE-TURN PHYSICS ENGINE ----------------
interface Book3DStageProps {
  pub: Publication;
  pages: VisualPage[];
  spreadIndex: number;
  custom: ReaderCustomization;
  readingMode: string;
  forceSinglePage?: boolean;
  isDarkTheme: boolean;
  isFullscreen?: boolean;
  onPageRatioChange?: (ratio: number) => void;
  onSpreadChange: (nextIndex: number) => void;
  onStartReached?: () => void;
  onEndReached?: () => void;
  demoTriggerSeq?: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function getReaderPageRatio(readingMode: string): number {
  const pageWidth = readingMode === 'magazine' || readingMode === 'comic' ? 1.98 - 0.005 : 1.72;
  return pageWidth / 2.16;
}

const Book3DStage: React.FC<Book3DStageProps> = ({
  pub,
  pages,
  spreadIndex,
  custom,
  readingMode,
  forceSinglePage = false,
  isDarkTheme,
  isFullscreen = false,
  onPageRatioChange,
  onSpreadChange,
  onStartReached,
  onEndReached,
  demoTriggerSeq = 0,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  const modeMeta = APP_CONFIG.readingModes.find((m) => m.id === readingMode) || APP_CONFIG.readingModes[0];
  const isRtl = modeMeta.rtl;
  const isSingle = modeMeta.singlePage || forceSinglePage;

  // Mutable physics & scene refs so React state updates never recreate WebGLRenderer
  const stateRef = useRef({
    pub,
    pages,
    spreadIndex,
    custom,
    readingMode,
    isDarkTheme,
    isRtl,
    isSingle,
    isFullscreen,
    onPageRatioChange,
    onSpreadChange,
    onStartReached,
    onEndReached,
  });
  stateRef.current = {
    pub,
    pages,
    spreadIndex,
    custom,
    readingMode,
    isDarkTheme,
    isRtl,
    isSingle,
    isFullscreen,
    onPageRatioChange,
    onSpreadChange,
    onStartReached,
    onEndReached,
  };

  const engineRef = useRef<{
    tipX: number; // canonical tip X: +pageW (flat on start side) -> -pageW (flipped)
    tipY: number;
    targetTipX: number;
    targetTipY: number;
    grabV: number; // -0.5 (bottom corner) .. +0.5 (top corner)
    turnSide: 'right' | 'left';
    turnDirection: 1 | -1; // 1 = forward, -1 = backward
    isDragging: boolean;
    isHovering: boolean;
    isAnimating: boolean;
    commitOnSettle: boolean;
    settleAnim: {
      startX: number;
      startY: number;
      endX: number;
      endY: number;
      elapsed: number;
      duration: number;
      fromDrag: boolean;
    } | null;
    dragStartLocal: { x: number; y: number } | null;
    pointerDownPx: { x: number; y: number } | null;
    dragMoveMaxPx: number;
    lastDragCanonX: number;
    lastDragTimeMs: number;
    dragVelCanon: number;
    settledLeftTex: THREE.Texture | null;
    settledRightTex: THREE.Texture | null;
    restoreLeftTex: THREE.Texture | null;
    restoreRightTex: THREE.Texture | null;
    updateTextures: () => Promise<void>;
    updateViewport: () => void;
    triggerTurn: (dir: 1 | -1, cornerV?: number) => void;
    requestRender: () => void;
  } | null>(null);

  // Sync textures & camera when spreadIndex, pages, customization, mode, theme, or fullscreen change
  useEffect(() => {
    engineRef.current?.updateViewport();
    engineRef.current?.updateTextures();
  }, [pub.id, pages, spreadIndex, custom, readingMode, forceSinglePage, isDarkTheme, isFullscreen]);

  useEffect(() => {
    if (demoTriggerSeq > 0) {
      engineRef.current?.triggerTurn(1, -0.45);
    }
  }, [demoTriggerSeq]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Software WebGL detection per Three.js directives
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    const width = container.clientWidth || window.innerWidth || 1280;
    const height = container.clientHeight || window.innerHeight || 720;

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFallback(true);
    };
    const onContextRestored = () => setWebglFallback(false);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const theme0 = resolveActiveTheme(stateRef.current.isDarkTheme);
    scene.background = new THREE.Color(theme0.deskColor);
    scene.fog = new THREE.FogExp2(theme0.deskColor, 0.035);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    let pageW = 1.975;
    let pageH = 2.16;
    const spineHalfGap = 0.005;

    // ---- COMPOSITE 3D BOOK GROUP ----
    const bookGroup = new THREE.Group();
    bookGroup.rotation.x = stateRef.current.isFullscreen ? 0 : -0.18;
    scene.add(bookGroup);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    const applyCameraFrustum = (w: number, h: number) => {
      const aspect = Math.max(0.32, w / Math.max(1, h));
      camera.aspect = aspect;
      const single = stateRef.current.isSingle;
      const full = stateRef.current.isFullscreen;

      if (full) {
        bookGroup.rotation.x = 0;
        bookGroup.position.y = 0;
        const spreadW = single ? pageW : pageW * 2 + spineHalfGap * 2;
        const spreadH = pageH;
        const fillRatio = 0.98;
        const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
        const dH = (spreadH * 0.5) / (fillRatio * tanHalf);
        const dW = (spreadW * 0.5) / (fillRatio * tanHalf * aspect);
        const dist = Math.max(dH, dW);
        camera.position.set(0, 0, dist);
        camera.lookAt(0, 0, 0);
      } else {
        bookGroup.rotation.x = -0.18;
        bookGroup.position.y = h < 520 ? 0.08 : 0;
        const spreadW = single ? pageW + 0.14 : pageW * 2 + 0.20;
        const spreadH = pageH + 0.28;
        const fillRatio = h < 520 ? 0.76 : 0.86;
        const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
        const dH = (spreadH * 0.5) / (fillRatio * tanHalf);
        const dW = (spreadW * 0.5) / (fillRatio * tanHalf * aspect);
        const dist = Math.max(dH, dW);
        const tiltY = dist * 0.20;
        const tiltZ = Math.sqrt(Math.max(0.5, dist * dist - tiltY * tiltY));
        camera.position.set(0, tiltY, tiltZ);
        camera.lookAt(0, 0, 0);
      }
      camera.updateProjectionMatrix();
    };
    applyCameraFrustum(width, height);

    // 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xf6f8fc, 0x382a1e, 0.62);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff3e0, 1.18);
    keyLight.position.set(2.8, 5.2, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -3.8;
    keyLight.shadow.camera.right = 3.8;
    keyLight.shadow.camera.top = 3.2;
    keyLight.shadow.camera.bottom = -3.2;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.015;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe0ecff, 0.36);
    rimLight.position.set(-4.0, 2.6, -2.5);
    scene.add(rimLight);

    // Desk surface
    const deskGeo = new THREE.PlaneGeometry(28, 28);
    const deskMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(theme0.deskColor),
      roughness: 0.9,
      metalness: 0.04,
    });
    const desk = new THREE.Mesh(deskGeo, deskMat);
    desk.rotation.x = -Math.PI / 2;
    desk.position.y = -0.22;
    desk.receiveShadow = true;
    scene.add(desk);

    // Contact shadow plane under the book
    const contactCanvas = document.createElement('canvas');
    contactCanvas.width = 256;
    contactCanvas.height = 256;
    const cctx = contactCanvas.getContext('2d')!;
    const rg = cctx.createRadialGradient(128, 128, 30, 128, 128, 126);
    rg.addColorStop(0, 'rgba(0,0,0,0.55)');
    rg.addColorStop(0.7, 'rgba(0,0,0,0.2)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = rg;
    cctx.fillRect(0, 0, 256, 256);
    const contactTex = new THREE.CanvasTexture(contactCanvas);
    const contactPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 3.4),
      new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false, opacity: 0.85 }),
    );
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = -0.21;
    scene.add(contactPlane);

    // Page-stack edge texture (fine horizontal sheet lines)
    const edgeCanvas = document.createElement('canvas');
    edgeCanvas.width = 64;
    edgeCanvas.height = 128;
    const ectx = edgeCanvas.getContext('2d')!;
    ectx.fillStyle = '#FFFFFF';
    ectx.fillRect(0, 0, 64, 128);
    for (let y = 0; y < 128; y += 3) {
      ectx.fillStyle = y % 6 === 0 ? 'rgba(0,0,0,0.10)' : 'rgba(0,0,0,0.04)';
      ectx.fillRect(0, y, 64, 1);
    }
    const edgeTex = new THREE.CanvasTexture(edgeCanvas);
    edgeTex.colorSpace = THREE.SRGBColorSpace;
    edgeTex.wrapS = THREE.RepeatWrapping;
    edgeTex.wrapT = THREE.RepeatWrapping;
    edgeTex.repeat.set(1, 3);

    const coverMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(theme0.coverColor),
      roughness: 0.72,
      metalness: 0.08,
    });
    const spineMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(theme0.spineColor),
      roughness: 0.62,
      metalness: 0.14,
    });
    const edgeStackMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(theme0.paperAltBg),
      map: edgeTex,
      roughness: 0.92,
      metalness: 0.0,
    });

    // Left & Right Hardcover Boards
    const leftCover = new THREE.Mesh(new THREE.BoxGeometry(pageW + 0.07, pageH + 0.09, 0.042), coverMat);
    leftCover.position.set(-(pageW + 0.07) / 2 - 0.018, 0, -0.072);
    leftCover.castShadow = true;
    leftCover.receiveShadow = true;
    bookGroup.add(leftCover);

    const rightCover = new THREE.Mesh(new THREE.BoxGeometry(pageW + 0.07, pageH + 0.09, 0.042), coverMat);
    rightCover.position.set((pageW + 0.07) / 2 + 0.018, 0, -0.072);
    rightCover.castShadow = true;
    rightCover.receiveShadow = true;
    bookGroup.add(rightCover);

    // Spine Cylinder Bridge
    const spineMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, pageH + 0.09, 20), spineMat);
    spineMesh.position.set(0, 0, -0.062);
    spineMesh.castShadow = true;
    bookGroup.add(spineMesh);

    // Silk Bookmark Ribbon
    const ribbonMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.036, pageH + 0.2, 0.006),
      new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.45, metalness: 0.15 }),
    );
    ribbonMesh.position.set(0.01, -0.09, -0.025);
    bookGroup.add(ribbonMesh);

    // Left & Right Paper Stacks
    const leftStack = new THREE.Mesh(new THREE.BoxGeometry(pageW, pageH, 0.048), edgeStackMat);
    leftStack.position.set(-pageW / 2 - spineHalfGap, 0, -0.028);
    leftStack.castShadow = true;
    leftStack.receiveShadow = true;
    bookGroup.add(leftStack);

    const rightStack = new THREE.Mesh(new THREE.BoxGeometry(pageW, pageH, 0.048), edgeStackMat);
    rightStack.position.set(pageW / 2 + spineHalfGap, 0, -0.028);
    rightStack.castShadow = true;
    rightStack.receiveShadow = true;
    bookGroup.add(rightStack);

    const makeEmptyTex = () => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const cx = c.getContext('2d')!;
      cx.fillStyle = theme0.paperBg;
      cx.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };

    const leftBedMat = new THREE.MeshPhysicalMaterial({
      map: makeEmptyTex(),
      roughness: theme0.roughness,
      sheen: theme0.sheen,
      metalness: 0,
    });
    const rightBedMat = new THREE.MeshPhysicalMaterial({
      map: makeEmptyTex(),
      roughness: theme0.roughness,
      sheen: theme0.sheen,
      metalness: 0,
    });

    const segX = isSoftwareGl ? 28 : 56;
    const segY = isSoftwareGl ? 22 : 44;

    const leftBed = new THREE.Mesh(new THREE.PlaneGeometry(pageW, pageH, segX, 1), leftBedMat);
    leftBed.position.set(-pageW / 2 - spineHalfGap, 0, 0.001);
    leftBed.receiveShadow = true;
    bookGroup.add(leftBed);

    const rightBed = new THREE.Mesh(new THREE.PlaneGeometry(pageW, pageH, segX, 1), rightBedMat);
    rightBed.position.set(pageW / 2 + spineHalfGap, 0, 0.001);
    rightBed.receiveShadow = true;
    bookGroup.add(rightBed);

    const getArchHeight = () => (stateRef.current.isFullscreen && !stateRef.current.isSingle ? 0.007 : 0.018);
    const bedArchZ = (u: number) => Math.sin(Math.min(1, u * 3.5) * Math.PI) * getArchHeight() * (1 - u * 0.6);

    const applyGutterArch = (geo: THREE.PlaneGeometry, isLeft: boolean) => {
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const u = isLeft ? (pageW / 2 - x) / pageW : (x + pageW / 2) / pageW;
        pos.setZ(i, bedArchZ(u));
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    };
    applyGutterArch(leftBed.geometry as THREE.PlaneGeometry, true);
    applyGutterArch(rightBed.geometry as THREE.PlaneGeometry, false);

    // ---- HIGH-RESOLUTION DEFORMABLE TURNING LEAF ----
    let leafGeoFront = new THREE.PlaneGeometry(pageW, pageH, segX, segY);
    let leafGeoBack = new THREE.PlaneGeometry(pageW, pageH, segX, segY);

    const setupLeafGeometries = () => {
      const backUvAttr = leafGeoBack.attributes.uv;
      for (let i = 0; i < backUvAttr.count; i++) {
        backUvAttr.setX(i, 1 - backUvAttr.getX(i));
      }
      backUvAttr.needsUpdate = true;

      const uvs = new Float32Array(leafGeoFront.attributes.position.count * 2);
      const fPos = leafGeoFront.attributes.position;
      for (let i = 0; i < fPos.count; i++) {
        uvs[i * 2] = (fPos.getX(i) + pageW / 2) / pageW;
        uvs[i * 2 + 1] = fPos.getY(i) / pageH;
      }
      return uvs;
    };
    let baseUVs = setupLeafGeometries();

    const leafFrontMat = new THREE.MeshPhysicalMaterial({
      map: makeEmptyTex(),
      roughness: theme0.roughness,
      sheen: theme0.sheen,
      metalness: 0,
      side: THREE.FrontSide,
    });
    const leafBackMat = new THREE.MeshPhysicalMaterial({
      map: makeEmptyTex(),
      roughness: theme0.roughness,
      sheen: theme0.sheen,
      metalness: 0,
      side: THREE.BackSide,
    });

    const leafGroup = new THREE.Group();
    const leafFrontMesh = new THREE.Mesh(leafGeoFront, leafFrontMat);
    const leafBackMesh = new THREE.Mesh(leafGeoBack, leafBackMat);
    leafFrontMesh.castShadow = false;
    leafFrontMesh.receiveShadow = false;
    leafBackMesh.castShadow = false;
    leafBackMesh.receiveShadow = false;
    leafGroup.add(leafFrontMesh, leafBackMesh);
    leafGroup.visible = false;
    bookGroup.add(leafGroup);

    // Soft Gaussian directional cast shadow directly underneath the lifted corner curl
    const curlShadowCanvas = document.createElement('canvas');
    curlShadowCanvas.width = 256;
    curlShadowCanvas.height = 256;
    const sctx = curlShadowCanvas.getContext('2d')!;
    const sGrad = sctx.createRadialGradient(128, 128, 12, 128, 128, 122);
    sGrad.addColorStop(0, 'rgba(12,8,4,0.65)');
    sGrad.addColorStop(0.5, 'rgba(12,8,4,0.28)');
    sGrad.addColorStop(1, 'rgba(12,8,4,0)');
    sctx.fillStyle = sGrad;
    sctx.fillRect(0, 0, 256, 256);
    const curlShadowTex = new THREE.CanvasTexture(curlShadowCanvas);

    const leafShadowMat = new THREE.MeshBasicMaterial({
      map: curlShadowTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const leafShadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.2), leafShadowMat);
    leafShadowPlane.position.set(0, 0, 0.025);
    bookGroup.add(leafShadowPlane);

    // ---- INEXTENSIBLE BOUND-PAGE CORNER PEEL + SMOOTH SPINE UNROLL ----
    const getGrabAnchorY = (grabV: number) =>
      grabV > 0.14 ? pageH * 0.5 : grabV < -0.14 ? -pageH * 0.5 : grabV * pageH * 0.35;

    const clampTipToPaper = (rawX: number, rawY: number, grabV: number) => {
      const yc = getGrabAnchorY(grabV);
      let tx = THREE.MathUtils.clamp(rawX, -pageW, pageW - 0.004);
      let ty = rawY;
      // Enforce exact paper inextensibility from both top & bottom spine corners so the spine never tears or stretches
      const rTopMax = Math.hypot(pageW, pageH * 0.5 - yc) * 0.992;
      const rBotMax = Math.hypot(pageW, -pageH * 0.5 - yc) * 0.992;
      for (let k = 0; k < 3; k++) {
        const dt = Math.hypot(tx, ty - pageH * 0.5);
        if (dt > rTopMax) {
          tx = (tx / dt) * rTopMax;
          ty = pageH * 0.5 + ((ty - pageH * 0.5) / dt) * rTopMax;
        }
        const db = Math.hypot(tx, ty + pageH * 0.5);
        if (db > rBotMax) {
          tx = (tx / db) * rBotMax;
          ty = -pageH * 0.5 + ((ty + pageH * 0.5) / db) * rBotMax;
        }
      }
      return { x: tx, y: ty, yc };
    };

    const deformTurningLeaf = (
      rawTipX: number,
      rawTipY: number,
      grabV: number,
      turnSide: 'right' | 'left',
      singleMode: boolean,
    ) => {
      const curvature = stateRef.current.custom.curvature || 1;
      const clamped = clampTipToPaper(rawTipX, rawTipY, grabV);
      const tipX = clamped.x;
      const tipY = clamped.y;
      const yc = clamped.yc;

      const p = THREE.MathUtils.clamp((pageW - tipX) / (2 * pageW), 0, 1);

      // Continuous motion across the entire p in [0, 1] range so the leaf never stalls early or snaps flat
      const hingeT = smoothstep(0.22, 0.98, p);
      const thetaHinge = hingeT * Math.PI;
      const cosH = Math.cos(thetaHinge);
      const sinH = Math.sin(thetaHinge);

      const curlEnv = 1 - smoothstep(0.28, 0.94, p);
      const rawDx = Math.max(0.008, pageW - tipX);
      const maxDy = rawDx * 1.95 + 0.04;
      const rawDy = THREE.MathUtils.clamp(yc - tipY, -maxDy, maxDy);

      const rawLen = Math.hypot(rawDx, rawDy);
      const nx = rawDx / rawLen;
      const ny = rawDy / rawLen;
      const pullLen = rawLen * curlEnv;

      // Scale curl radius proportionally to page width so portrait mobile & wide desktop look crisp
      const widthScale = THREE.MathUtils.clamp(pageW / 1.45, 0.36, 1.15);
      const targetR =
        (0.024 + 0.095 * Math.sin(Math.min(1, p * 1.75) * Math.PI * 0.5)) *
        widthScale *
        curvature *
        (0.15 + 0.85 * curlEnv);
      const R = Math.max(0.010, Math.min(targetR, 0.010 + 0.22 * pullLen));
      const piR = Math.PI * R;
      const creaseDistFromCorner = 0.5 * (pullLen + Math.min(pullLen, piR));

      const mx = pageW - creaseDistFromCorner * nx;
      const my = yc - creaseDistFromCorner * ny;

      const fAttr = leafGeoFront.attributes.position;
      const bAttr = leafGeoBack.attributes.position;
      const sheetClearance = 0.0085;

      for (let i = 0; i < fAttr.count; i++) {
        const u = baseUVs[i * 2]; // 0 = spine, 1 = outer edge
        const v = baseUVs[i * 2 + 1]; // -0.5 bottom .. +0.5 top
        const x0 = u * pageW;
        const y0 = v * pageH;

        const d = (x0 - mx) * nx + (y0 - my) * ny;

        let x1 = x0;
        let y1 = y0;
        let z1 = 0;

        if (d > 0 && pullLen > 0.002) {
          if (d <= piR) {
            const phi = d / R;
            const deltaD = R * Math.sin(phi) - d;
            x1 = x0 + deltaD * nx;
            y1 = y0 + deltaD * ny;
            z1 = R * (1 - Math.cos(phi));
          } else {
            const over = d - piR;
            const deltaD = -over - d;
            x1 = x0 + deltaD * nx;
            y1 = y0 + deltaD * ny;
            z1 = 2 * R * (1 - Math.tanh(over * 0.7) * 0.36);
          }
        }

        const bowLift = Math.sin(u * Math.PI * 0.9) * 0.075 * widthScale * sinH * curvature;
        const xCan = cosH * x1 - sinH * z1;

        // Strictly evaluate the physical height of whichever bed lies underneath xCan so the page below NEVER pokes through!
        const uWorld = THREE.MathUtils.clamp(Math.abs(xCan) / Math.max(0.05, pageW), 0, 1);
        const bedZAtWorldX = 0.001 + bedArchZ(uWorld);
        const minAllowedZ = bedZAtWorldX + sheetClearance;

        const liftedZ =
          minAllowedZ +
          sinH * Math.max(0, x1) +
          Math.max(0, cosH) * z1 +
          Math.max(0, -cosH) * (z1 * 0.32) +
          bowLift;
        const zCan = Math.max(minAllowedZ, liftedZ);
        const yCan = y1;

        const spineOffset = (1 - 2 * hingeT) * spineHalfGap;
        let finalX: number;
        if (singleMode) {
          finalX = -pageW * 0.5 + xCan;
        } else {
          finalX = turnSide === 'right' ? xCan + spineOffset : -xCan - spineOffset;
        }

        fAttr.setXYZ(i, finalX, yCan, zCan);
      }

      fAttr.needsUpdate = true;
      leafGeoFront.computeVertexNormals();

      // Keep both Front and Back sheet surfaces cleanly above minAllowedZ without clipping into the bed below
      const fNorm = leafGeoFront.attributes.normal;
      for (let i = 0; i < bAttr.count; i++) {
        const fx = fAttr.getX(i);
        const fy = fAttr.getY(i);
        const fz = fAttr.getZ(i);
        const nzNorm = fNorm.getZ(i);
        const bx = fx - fNorm.getX(i) * 0.0014;
        const by = fy - fNorm.getY(i) * 0.0014;
        const bz = fz - nzNorm * 0.0014;
        fAttr.setXYZ(i, fx + fNorm.getX(i) * 0.0014, fy + fNorm.getY(i) * 0.0014, fz + nzNorm * 0.0014);
        bAttr.setXYZ(i, bx, by, bz);
      }
      fAttr.needsUpdate = true;
      bAttr.needsUpdate = true;
      leafGeoBack.computeVertexNormals();

      // Position & scale soft cast shadow directly beneath the lifted curl
      const shadowIntensity = stateRef.current.custom.shadowIntensity;
      const liftVisibility = Math.min(1, p * 4.5) * (1 - smoothstep(0.84, 0.98, p));
      leafShadowMat.opacity = liftVisibility * 0.42 * shadowIntensity;

      const shadowXCan = cosH * Math.max(0.15, mx - 0.08);
      const shadowX = singleMode
        ? -pageW * 0.5 + shadowXCan
        : turnSide === 'right'
          ? shadowXCan + spineHalfGap
          : -shadowXCan - spineHalfGap;
      leafShadowPlane.position.set(shadowX, THREE.MathUtils.clamp(my, -pageH * 0.42, pageH * 0.42), 0.022);
      leafShadowPlane.rotation.z = (turnSide === 'left' && !singleMode ? -1 : 1) * Math.atan2(ny, nx);
      const sScale = 0.5 + 0.8 * Math.sin(Math.min(1, p * 1.4) * Math.PI * 0.5);
      leafShadowPlane.scale.set(sScale, 0.6 + 0.5 * sScale, 1);
    };

    const pageTexCache = new Map<string, THREE.CanvasTexture>();
    const makeTexCacheKey = (pageNumIdx: number, side: 'left' | 'right', ratioRounded: string) => {
      const s = stateRef.current;
      const pageObj = pageNumIdx >= 0 && pageNumIdx < s.pages.length ? s.pages[pageNumIdx] : null;
      return `${s.pub.id}|${pageObj?.id || 'empty'}|${side}|${s.readingMode}|${s.isDarkTheme ? 'd' : 'l'}|${ratioRounded}|${JSON.stringify(s.custom)}`;
    };

    const rebuildBookGeometry = (newW: number, newH: number, clearTexCache: boolean) => {
      pageW = newW;
      pageH = newH;

      leftCover.geometry.dispose();
      rightCover.geometry.dispose();
      spineMesh.geometry.dispose();
      ribbonMesh.geometry.dispose();
      leftStack.geometry.dispose();
      rightStack.geometry.dispose();
      leftBed.geometry.dispose();
      rightBed.geometry.dispose();
      leafGeoFront.dispose();
      leafGeoBack.dispose();

      leftCover.geometry = new THREE.BoxGeometry(pageW + 0.07, pageH + 0.09, 0.042);
      rightCover.geometry = new THREE.BoxGeometry(pageW + 0.07, pageH + 0.09, 0.042);
      spineMesh.geometry = new THREE.CylinderGeometry(0.038, 0.038, pageH + 0.06, 18);
      ribbonMesh.geometry = new THREE.BoxGeometry(0.034, pageH + 0.16, 0.006);
      leftStack.geometry = new THREE.BoxGeometry(pageW, pageH, 0.048);
      rightStack.geometry = new THREE.BoxGeometry(pageW, pageH, 0.048);
      leftBed.geometry = new THREE.PlaneGeometry(pageW, pageH, segX, 1);
      rightBed.geometry = new THREE.PlaneGeometry(pageW, pageH, segX, 1);
      applyGutterArch(leftBed.geometry as THREE.PlaneGeometry, true);
      applyGutterArch(rightBed.geometry as THREE.PlaneGeometry, false);

      leafGeoFront = new THREE.PlaneGeometry(pageW, pageH, segX, segY);
      leafGeoBack = new THREE.PlaneGeometry(pageW, pageH, segX, segY);
      baseUVs = setupLeafGeometries();
      leafFrontMesh.geometry = leafGeoFront;
      leafBackMesh.geometry = leafGeoBack;

      leftCover.position.x = -(pageW + 0.07) / 2 - 0.018;
      rightCover.position.x = (pageW + 0.07) / 2 + 0.018;
      leftStack.position.x = -pageW / 2 - spineHalfGap;
      rightStack.position.x = pageW / 2 + spineHalfGap;
      leftBed.position.x = -pageW / 2 - spineHalfGap;
      rightBed.position.x = pageW / 2 + spineHalfGap;

      if (clearTexCache) {
        for (const tex of pageTexCache.values()) tex.dispose();
        pageTexCache.clear();
      }
    };

    let lastArchFullscreen = stateRef.current.isFullscreen && !stateRef.current.isSingle;
    let lastReportedRatio = pageW / pageH;
    const updateCameraForViewport = (w: number, h: number) => {
      const archMode = stateRef.current.isFullscreen && !stateRef.current.isSingle;
      const aspect = Math.max(0.32, w / Math.max(1, h));
      const single = stateRef.current.isSingle;
      const full = stateRef.current.isFullscreen;
      const targetPageH = 2.16;
      const targetPageW = full
        ? Math.max(0.46, targetPageH * aspect * (single ? 1 : 0.5) - spineHalfGap)
        : getReaderPageRatio(stateRef.current.readingMode) * targetPageH;
      const nextRatio = targetPageW / Math.max(0.1, targetPageH);
      const ratioChanged = Math.abs(nextRatio - pageW / pageH) > 0.03;
      if (Math.abs(targetPageW - pageW) > 0.008 || Math.abs(targetPageH - pageH) > 0.008) {
        rebuildBookGeometry(targetPageW, targetPageH, ratioChanged);
        lastArchFullscreen = archMode;
      } else if (archMode !== lastArchFullscreen) {
        lastArchFullscreen = archMode;
        applyGutterArch(leftBed.geometry as THREE.PlaneGeometry, true);
        applyGutterArch(rightBed.geometry as THREE.PlaneGeometry, false);
      }
      applyCameraFrustum(w, h);
      if (Math.abs(nextRatio - lastReportedRatio) > 0.025) {
        lastReportedRatio = nextRatio;
        stateRef.current.onPageRatioChange?.(nextRatio);
      }
    };

    const getTextureForPage = async (pageNumIdx: number, side: 'left' | 'right') => {
      const s = stateRef.current;
      const pageObj = pageNumIdx >= 0 && pageNumIdx < s.pages.length ? s.pages[pageNumIdx] : null;
      const pageRatio = pageW / Math.max(0.1, pageH);
      const ratioRounded = pageRatio.toFixed(2);
      const cacheKey = makeTexCacheKey(pageNumIdx, side, ratioRounded);
      if (pageTexCache.has(cacheKey)) return pageTexCache.get(cacheKey)!;

      const c = await renderPageToCanvas(pageObj, s.pub, s.custom, side, s.readingMode, s.isDarkTheme, pageRatio);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      if (pageTexCache.size > 30) {
        const firstKey = pageTexCache.keys().next().value;
        if (firstKey) {
          pageTexCache.get(firstKey)?.dispose();
          pageTexCache.delete(firstKey);
        }
      }
      pageTexCache.set(cacheKey, tex);
      return tex;
    };

    let renderBusy = false;
    let renderDirty = false;
    let frameId = 0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const updateTextures = async () => {
      updateCameraForViewport(container.clientWidth || 1280, container.clientHeight || 720);
      if (engineRef.current?.isDragging || engineRef.current?.isAnimating) return;

      const s = stateRef.current;
      const theme = resolveActiveTheme(s.isDarkTheme);
      scene.background = new THREE.Color(theme.deskColor);
      if (scene.fog instanceof THREE.FogExp2) scene.fog.color.set(theme.deskColor);
      deskMat.color.set(theme.deskColor);
      coverMat.color.set(theme.coverColor);
      spineMat.color.set(theme.spineColor);
      edgeStackMat.color.set(theme.paperAltBg);

      leftBedMat.roughness = theme.roughness;
      leftBedMat.sheen = theme.sheen;
      rightBedMat.roughness = theme.roughness;
      rightBedMat.sheen = theme.sheen;
      leafFrontMat.roughness = theme.roughness;
      leafFrontMat.sheen = theme.sheen;
      leafBackMat.roughness = theme.roughness;
      leafBackMat.sheen = theme.sheen;

      const total = Math.max(1, s.pages.length);
      const ratio = THREE.MathUtils.clamp(s.spreadIndex / total, 0.05, 0.95);
      leftStack.scale.z = 0.4 + ratio * 1.4;
      rightStack.scale.z = 0.4 + (1 - ratio) * 1.4;

      if (s.isSingle) {
        leftCover.visible = false;
        leftStack.visible = false;
        leftBed.visible = false;
        spineMesh.visible = false;
        ribbonMesh.visible = false;
        rightCover.visible = true;
        rightStack.visible = true;
        rightCover.position.x = 0;
        rightStack.position.x = 0;
        rightBed.position.x = 0;
        const t = await getTextureForPage(s.spreadIndex, 'right');
        rightBedMat.map = t;
        rightBedMat.needsUpdate = true;

        void Promise.all([
          s.spreadIndex + 1 < s.pages.length ? getTextureForPage(s.spreadIndex + 1, 'right') : null,
          s.spreadIndex - 1 >= 0 ? getTextureForPage(s.spreadIndex - 1, 'right') : null,
        ]);
      } else {
        leftCover.visible = true;
        rightCover.visible = true;
        leftStack.visible = true;
        rightStack.visible = true;
        ribbonMesh.visible = true;
        leftBed.visible = true;
        spineMesh.visible = true;
        rightCover.position.x = (pageW + 0.07) / 2 + 0.018;
        rightStack.position.x = pageW / 2 + spineHalfGap;
        rightBed.position.x = pageW / 2 + spineHalfGap;

        const leftIdx = s.isRtl ? s.spreadIndex + 1 : s.spreadIndex - 1;
        const rightIdx = s.spreadIndex;
        const [lt, rt] = await Promise.all([getTextureForPage(leftIdx, 'left'), getTextureForPage(rightIdx, 'right')]);
        leftBedMat.map = lt;
        rightBedMat.map = rt;
        leftBedMat.needsUpdate = true;
        rightBedMat.needsUpdate = true;

        const nextIdx = s.spreadIndex + 2;
        const prevIdx = s.spreadIndex - 2;
        if (nextIdx <= getLastSpreadIndex(s.pages.length, s.isSingle, s.isRtl)) {
          if (s.isRtl) {
            void getTextureForPage(nextIdx + 1, 'right');
            void getTextureForPage(nextIdx, 'left');
          } else {
            void getTextureForPage(nextIdx - 1, 'left');
            void getTextureForPage(nextIdx, 'right');
          }
        }
        if (prevIdx >= 0) {
          if (s.isRtl) {
            void getTextureForPage(prevIdx + 1, 'right');
            void getTextureForPage(prevIdx, 'left');
          } else {
            void getTextureForPage(prevIdx - 1, 'left');
            void getTextureForPage(prevIdx, 'right');
          }
        }
      }

      requestRender();
    };

    const prepareLeafForTurn = async (dir: 1 | -1): Promise<{ ok: boolean; turnSide: 'right' | 'left' }> => {
      const s = stateRef.current;
      const eng = engineRef.current;
      const step = s.isSingle ? 1 : 2;
      const nextIdx = s.spreadIndex + dir * step;
      const lastSpreadIndex = getLastSpreadIndex(s.pages.length, s.isSingle, s.isRtl);
      if (nextIdx < 0) {
        s.onStartReached?.();
        return { ok: false, turnSide: 'right' };
      }
      if (nextIdx > lastSpreadIndex) {
        s.onEndReached?.();
        return { ok: false, turnSide: 'right' };
      }

      const turnSide: 'right' | 'left' = s.isSingle
        ? 'right'
        : s.isRtl
          ? dir === 1
            ? 'left'
            : 'right'
          : dir === 1
            ? 'right'
            : 'left';

      leafFrontMat.side = THREE.FrontSide;
      leafBackMat.side = THREE.BackSide;

      if (eng) {
        eng.restoreLeftTex = leftBedMat.map;
        eng.restoreRightTex = rightBedMat.map;
      }

      if (s.isSingle) {
        if (dir === 1) {
          const frontTex = await getTextureForPage(s.spreadIndex, 'right');
          const backTex = await getTextureForPage(nextIdx, 'right');
          leafFrontMat.map = frontTex;
          leafBackMat.map = backTex;
          rightBedMat.map = backTex;
          if (eng) {
            eng.settledLeftTex = null;
            eng.settledRightTex = backTex;
          }
        } else {
          const prevTex = await getTextureForPage(nextIdx, 'right');
          const currTex = await getTextureForPage(s.spreadIndex, 'right');
          leafFrontMat.map = prevTex;
          leafBackMat.map = currTex;
          rightBedMat.map = currTex;
          if (eng) {
            eng.settledLeftTex = null;
            eng.settledRightTex = prevTex;
          }
        }
      } else if (turnSide === 'right') {
        // Leaf starts flat on Right, lifts & flips across to Left
        const rightFaceIdx = s.spreadIndex;
        const backFaceIdx = s.isRtl ? nextIdx + 1 : s.spreadIndex + 1;
        const underRightIdx = nextIdx;
        const [ft, bt, ut] = await Promise.all([
          getTextureForPage(rightFaceIdx, 'right'),
          getTextureForPage(backFaceIdx, 'left'),
          getTextureForPage(underRightIdx, 'right'),
        ]);
        leafFrontMat.map = ft;
        leafBackMat.map = bt;
        rightBedMat.map = ut;
        if (eng) {
          eng.settledLeftTex = bt;
          eng.settledRightTex = ut;
        }
      } else {
        // Leaf starts flat on Left, lifts & flips across to Right
        const leftFaceIdx = s.isRtl ? s.spreadIndex + 1 : s.spreadIndex - 1;
        const frontFaceIdx = nextIdx;
        const underLeftIdx = s.isRtl ? nextIdx + 1 : nextIdx - 1;
        const [ft, bt, ut] = await Promise.all([
          getTextureForPage(frontFaceIdx, 'right'),
          getTextureForPage(leftFaceIdx, 'left'),
          getTextureForPage(underLeftIdx, 'left'),
        ]);
        leafFrontMat.map = ft;
        leafBackMat.map = bt;
        leftBedMat.map = ut;
        if (eng) {
          eng.settledLeftTex = ut;
          eng.settledRightTex = ft;
        }
      }

      leafFrontMat.needsUpdate = true;
      leafBackMat.needsUpdate = true;
      leftBedMat.needsUpdate = true;
      rightBedMat.needsUpdate = true;
      leafGroup.visible = true;
      return { ok: true, turnSide };
    };

    // Normalized Continuous Page-Turn Physics & Release Transition Loop
    const clock = new THREE.Clock();
    let animActive = false;

    const stepPhysics = () => {
      if (!animActive) return;
      const eng = engineRef.current!;
      const dt = Math.min(clock.getDelta(), 0.05);

      if (eng.isDragging || eng.isHovering) {
        const followRate = 1 - Math.exp(-28 * dt);
        eng.tipX += (eng.targetTipX - eng.tipX) * followRate;
        eng.tipY += (eng.targetTipY - eng.tipY) * followRate;
      } else if (eng.settleAnim) {
        eng.settleAnim.elapsed += dt;
        const rawU = THREE.MathUtils.clamp(eng.settleAnim.elapsed / Math.max(0.05, eng.settleAnim.duration), 0, 1);
        // If released mid-drag, carry natural finger momentum (easeOutQuart); if tapped/clicked, smooth lift-and-land (easeInOutCubic)
        const eased = eng.settleAnim.fromDrag
          ? 1 - Math.pow(1 - rawU, 3.0)
          : rawU < 0.5
            ? 4 * rawU * rawU * rawU
            : 1 - Math.pow(-2 * rawU + 2, 3) * 0.5;

        eng.tipX = eng.settleAnim.startX + (eng.settleAnim.endX - eng.settleAnim.startX) * eased;
        eng.tipY = eng.settleAnim.startY + (eng.settleAnim.endY - eng.settleAnim.startY) * eased;

        if (rawU >= 1) {
          eng.tipX = eng.settleAnim.endX;
          eng.tipY = eng.settleAnim.endY;
          eng.settleAnim = null;
          animActive = false;
          eng.isAnimating = false;
          leafGroup.visible = false;
          leafShadowMat.opacity = 0;

          if (eng.commitOnSettle) {
            const s = stateRef.current;
            if (eng.settledLeftTex) {
              leftBedMat.map = eng.settledLeftTex;
              leftBedMat.needsUpdate = true;
            }
            if (eng.settledRightTex) {
              rightBedMat.map = eng.settledRightTex;
              rightBedMat.needsUpdate = true;
            }
            renderer.render(scene, camera);

            const step = s.isSingle ? 1 : 2;
            const nextIdx = THREE.MathUtils.clamp(
              s.spreadIndex + eng.turnDirection * step,
              0,
              getLastSpreadIndex(s.pages.length, s.isSingle, s.isRtl),
            );
            s.onSpreadChange(nextIdx);
          } else {
            if (eng.restoreLeftTex) {
              leftBedMat.map = eng.restoreLeftTex;
              leftBedMat.needsUpdate = true;
            }
            if (eng.restoreRightTex) {
              rightBedMat.map = eng.restoreRightTex;
              rightBedMat.needsUpdate = true;
            }
            renderer.render(scene, camera);
          }
          requestRender();
          return;
        }
      } else {
        animActive = false;
        eng.isAnimating = false;
        return;
      }

      deformTurningLeaf(eng.tipX, eng.tipY, eng.grabV, eng.turnSide, stateRef.current.isSingle);
      renderer.render(scene, camera);

      if (animActive) {
        if (isSoftwareGl) afterDraw(stepPhysics);
        else frameId = requestAnimationFrame(stepPhysics);
      }
    };

    const startPhysicsLoop = () => {
      if (animActive) return;
      animActive = true;
      clock.getDelta();
      stepPhysics();
    };

    const triggerTurn = async (dir: 1 | -1, cornerV = -0.42) => {
      const eng = engineRef.current;
      if (!eng || eng.isDragging || eng.isAnimating) return;
      eng.isHovering = false;
      const prep = await prepareLeafForTurn(dir);
      if (!prep.ok) return;

      const s = stateRef.current;
      const speedMul = s.custom.turnSpeed || 1;
      eng.turnDirection = dir;
      eng.turnSide = prep.turnSide;
      eng.grabV = cornerV;
      const cornerY = getGrabAnchorY(cornerV);

      const startX = s.isSingle && dir === -1 ? -pageW * 0.98 : pageW - Math.min(0.04, pageW * 0.03);
      const endX = s.isSingle && dir === -1 ? pageW : -pageW;
      eng.tipX = startX;
      eng.tipY = cornerY;
      eng.targetTipX = endX;
      eng.targetTipY = cornerY;
      eng.settleAnim = {
        startX,
        startY: cornerY,
        endX,
        endY: cornerY,
        elapsed: 0,
        duration: 0.62 / speedMul,
        fromDrag: false,
      };
      eng.commitOnSettle = true;
      eng.isAnimating = true;
      deformTurningLeaf(startX, cornerY, cornerV, prep.turnSide, s.isSingle);
      if (s.custom.soundEnabled) playPaperTurnSound(0.8);
      startPhysicsLoop();
    };

    engineRef.current = {
      tipX: pageW,
      tipY: -pageH * 0.5,
      targetTipX: pageW,
      targetTipY: -pageH * 0.5,
      grabV: -0.45,
      turnSide: 'right',
      turnDirection: 1,
      isDragging: false,
      isHovering: false,
      isAnimating: false,
      commitOnSettle: false,
      settleAnim: null,
      dragStartLocal: null,
      pointerDownPx: null,
      dragMoveMaxPx: 0,
      lastDragCanonX: 0,
      lastDragTimeMs: 0,
      dragVelCanon: 0,
      settledLeftTex: null,
      settledRightTex: null,
      restoreLeftTex: null,
      restoreRightTex: null,
      updateTextures,
      updateViewport: () => {
        const nw = container.clientWidth || window.innerWidth || 1280;
        const nh = container.clientHeight || window.innerHeight || 720;
        updateCameraForViewport(nw, nh);
        renderer.setSize(nw, nh);
        requestRender();
      },
      triggerTurn,
      requestRender,
    };

    // ---- RAYCASTING CORNER GRAB, HOVER PEEK & DIRECT POINTER TRACKING ----
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const hitPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hitPoint = new THREE.Vector3();

    const getBookCoords = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointer.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const normal = new THREE.Vector3(0, 0, 1).applyEuler(bookGroup.rotation);
      hitPlane.setFromNormalAndCoplanarPoint(normal, bookGroup.position);
      raycaster.ray.intersectPlane(hitPlane, hitPoint);
      bookGroup.worldToLocal(hitPoint);
      return { x: hitPoint.x, y: hitPoint.y };
    };

    const toCanonicalX = (bookX: number, turnSide: 'right' | 'left', singleMode: boolean) => {
      if (singleMode) return bookX + pageW * 0.5;
      return turnSide === 'right' ? bookX - spineHalfGap : -bookX - spineHalfGap;
    };

    let activeGrabSeq = 0;
    let pendingTouch: { seq: number; dir: 1 | -1; grabV: number; releasedEarly: boolean } | null = null;

    const launchSettleAnimation = (eng: NonNullable<typeof engineRef.current>, isImmediateTap = false) => {
      const s = stateRef.current;
      const p = THREE.MathUtils.clamp((pageW - eng.tipX) / (2 * pageW), 0, 1);
      const isTap = isImmediateTap || eng.dragMoveMaxPx < 10;
      const yc = getGrabAnchorY(eng.grabV);
      const speedMul = s.custom.turnSpeed || 1;
      const recentDrag = performance.now() - eng.lastDragTimeMs < 120;
      const flickTowardComplete = recentDrag && eng.dragVelCanon < -0.55;

      let shouldComplete: boolean;
      let endX: number;
      if (s.isSingle && eng.turnDirection === -1) {
        shouldComplete = isTap || (recentDrag && eng.dragVelCanon > 0.55) || p < 0.76;
        endX = shouldComplete ? pageW : -pageW;
      } else {
        shouldComplete = isTap || flickTowardComplete || p > 0.24;
        endX = shouldComplete ? -pageW : pageW;
      }

      const distNorm = Math.abs(endX - eng.tipX) / Math.max(0.1, 2 * pageW);
      const duration = isTap
        ? 0.58 / speedMul
        : Math.max(0.28, 0.22 + distNorm * 0.48) / speedMul;

      eng.commitOnSettle = shouldComplete;
      eng.targetTipX = endX;
      eng.targetTipY = yc;
      eng.settleAnim = {
        startX: eng.tipX,
        startY: eng.tipY,
        endX,
        endY: yc,
        elapsed: 0,
        duration,
        fromDrag: !isTap && distNorm < 0.92,
      };
      eng.isAnimating = true;
      if (eng.commitOnSettle && s.custom.soundEnabled) playPaperTurnSound(0.75);
      startPhysicsLoop();
    };

    const onPointerDown = async (e: PointerEvent) => {
      const eng = engineRef.current;
      if (!eng || eng.isAnimating) return;
      const mySeq = ++activeGrabSeq;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const pt = getBookCoords(e.clientX, e.clientY);
      eng.pointerDownPx = { x: e.clientX, y: e.clientY };
      eng.dragMoveMaxPx = 0;
      eng.dragVelCanon = 0;

      const s = stateRef.current;
      const isRightSide = pt.x >= 0;
      const dir: 1 | -1 = s.isSingle
        ? isRightSide
          ? 1
          : -1
        : s.isRtl
          ? isRightSide
            ? -1
            : 1
          : isRightSide
            ? 1
            : -1;
      const grabV = THREE.MathUtils.clamp(pt.y / pageH, -0.5, 0.5);

      const alreadyHoverPrepared = eng.isHovering && eng.turnDirection === dir && leafGroup.visible;
      eng.isHovering = false;
      pendingTouch = { seq: mySeq, dir, grabV, releasedEarly: false };

      let turnSide = eng.turnSide;
      if (!alreadyHoverPrepared) {
        const prep = await prepareLeafForTurn(dir);
        if (mySeq !== activeGrabSeq || !prep.ok) {
          pendingTouch = null;
          return;
        }
        turnSide = prep.turnSide;
      }

      const releasedEarly = pendingTouch?.seq === mySeq && pendingTouch.releasedEarly;
      pendingTouch = null;

      eng.turnDirection = dir;
      eng.turnSide = turnSide;
      eng.dragStartLocal = { x: pt.x, y: pt.y };
      eng.grabV = grabV;
      eng.lastDragCanonX = toCanonicalX(pt.x, turnSide, s.isSingle);
      eng.lastDragTimeMs = performance.now();
      const yc = getGrabAnchorY(grabV);
      const initialLift = Math.min(0.08, pageW * 0.06);

      if (s.isSingle && dir === -1) {
        eng.tipX = -pageW * 0.85;
        eng.targetTipX = -pageW * 0.85;
      } else {
        const startCurl = alreadyHoverPrepared ? eng.tipX : pageW - initialLift;
        eng.tipX = startCurl;
        eng.targetTipX = startCurl;
      }
      eng.tipY = yc;
      eng.targetTipY = yc;
      deformTurningLeaf(eng.tipX, eng.tipY, eng.grabV, eng.turnSide, s.isSingle);

      if (releasedEarly) {
        // User tapped or flicked faster than texture prep: ALWAYS run the full 3D page-turn animation!
        eng.isDragging = false;
        launchSettleAnimation(eng, true);
      } else {
        eng.isDragging = true;
        startPhysicsLoop();
      }
    };

    const onPointerMove = async (e: PointerEvent) => {
      const eng = engineRef.current;
      if (!eng || eng.isAnimating) return;
      const pt = getBookCoords(e.clientX, e.clientY);
      const s = stateRef.current;

      if (eng.isDragging && eng.dragStartLocal) {
        if (eng.pointerDownPx) {
          eng.dragMoveMaxPx = Math.max(
            eng.dragMoveMaxPx,
            Math.hypot(e.clientX - eng.pointerDownPx.x, e.clientY - eng.pointerDownPx.y),
          );
        }

        const yc = getGrabAnchorY(eng.grabV);
        const initialLift = Math.min(0.08, pageW * 0.06);
        const nowMs = performance.now();
        const canonNow = toCanonicalX(pt.x, eng.turnSide, s.isSingle);
        const dtMs = Math.max(4, nowMs - eng.lastDragTimeMs);
        const instVel = ((canonNow - eng.lastDragCanonX) / dtMs) * 1000;
        eng.dragVelCanon = eng.dragVelCanon * 0.55 + instVel * 0.45;
        eng.lastDragCanonX = canonNow;
        eng.lastDragTimeMs = nowMs;

        if (s.isSingle && eng.turnDirection === -1) {
          const movedRight = pt.x - eng.dragStartLocal.x;
          const clamped = clampTipToPaper(-pageW * 0.85 + movedRight * 1.85, yc + (pt.y - eng.dragStartLocal.y), eng.grabV);
          eng.targetTipX = clamped.x;
          eng.targetTipY = clamped.y;
        } else {
          const canonStart = toCanonicalX(eng.dragStartLocal.x, eng.turnSide, s.isSingle);
          const dragScale = s.isSingle ? 1.85 : 1.15;
          const directTip = pageW - initialLift - (canonStart - canonNow) * dragScale;
          const clamped = clampTipToPaper(directTip, yc + (pt.y - eng.dragStartLocal.y), eng.grabV);
          eng.targetTipX = clamped.x;
          eng.targetTipY = clamped.y;
        }
        return;
      }

      // Subtle desktop hover dog-ear lift when pointer approaches any outer corner/edge
      if (e.pointerType === 'mouse' && !pendingTouch) {
        const inVerticalRange = Math.abs(pt.y) <= pageH * 0.54;
        const nearRightEdge = pt.x >= (s.isSingle ? pageW * 0.22 : pageW * 0.64) && pt.x <= pageW + 0.25;
        const nearLeftEdge = !s.isSingle && pt.x <= -pageW * 0.64 && pt.x >= -pageW - 0.25;

        if (inVerticalRange && (nearRightEdge || nearLeftEdge)) {
          const dir: 1 | -1 = s.isSingle ? 1 : nearRightEdge ? (s.isRtl ? -1 : 1) : s.isRtl ? 1 : -1;
          if (!eng.isHovering || eng.turnDirection !== dir) {
            const prep = await prepareLeafForTurn(dir);
            if (!prep.ok || eng.isDragging || eng.isAnimating || pendingTouch) return;
            eng.isHovering = true;
            eng.turnDirection = dir;
            eng.turnSide = prep.turnSide;
            eng.tipX = pageW;
            eng.tipY = THREE.MathUtils.clamp(pt.y, -pageH * 0.5, pageH * 0.5);
          }
          eng.grabV = THREE.MathUtils.clamp(pt.y / pageH, -0.5, 0.5);
          const yc = getGrabAnchorY(eng.grabV);
          eng.targetTipX = pageW - Math.min(0.14, pageW * 0.14);
          eng.targetTipY = yc + (pt.y - yc) * 0.18;
          startPhysicsLoop();
        } else if (eng.isHovering) {
          const yc = getGrabAnchorY(eng.grabV);
          eng.isHovering = false;
          eng.commitOnSettle = false;
          eng.targetTipX = pageW;
          eng.targetTipY = yc;
          eng.settleAnim = {
            startX: eng.tipX,
            startY: eng.tipY,
            endX: pageW,
            endY: yc,
            elapsed: 0,
            duration: 0.22,
            fromDrag: true,
          };
          eng.isAnimating = true;
          startPhysicsLoop();
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const eng = engineRef.current;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (pendingTouch) {
        // Finger lifted before prepareLeafForTurn resolved — let onPointerDown finish and animate the full turn!
        pendingTouch.releasedEarly = true;
        return;
      }
      activeGrabSeq++;
      if (!eng || !eng.isDragging) return;
      eng.isDragging = false;
      launchSettleAnimation(eng);
    };

    const onPointerLeave = () => {
      const eng = engineRef.current;
      if (!eng || eng.isDragging || eng.isAnimating || !eng.isHovering) return;
      const yc = getGrabAnchorY(eng.grabV);
      eng.isHovering = false;
      eng.commitOnSettle = false;
      eng.targetTipX = pageW;
      eng.targetTipY = yc;
      eng.settleAnim = {
        startX: eng.tipX,
        startY: eng.tipY,
        endX: pageW,
        endY: yc,
        elapsed: 0,
        duration: 0.22,
        fromDrag: true,
      };
      eng.isAnimating = true;
      startPhysicsLoop();
    };

    const onArrowKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'ArrowRight') {
        engineRef.current?.triggerTurn(stateRef.current.isRtl ? -1 : 1, -0.42);
      } else if (e.key === 'ArrowLeft') {
        engineRef.current?.triggerTurn(stateRef.current.isRtl ? 1 : -1, -0.42);
      }
    };
    window.addEventListener('keydown', onArrowKey);

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);

    const onResize = () => {
      if (!container) return;
      const nw = container.clientWidth || window.innerWidth || 1280;
      const nh = container.clientHeight || window.innerHeight || 720;
      renderer.setSize(nw, nh);
      void updateTextures();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    resizeObs?.observe(container);

    updateTextures();

    return () => {
      animActive = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.removeEventListener('keydown', onArrowKey);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      for (const tex of pageTexCache.values()) tex.dispose();
      pageTexCache.clear();
      contactTex.dispose();
      curlShadowTex.dispose();
      edgeTex.dispose();
      deskGeo.dispose();
      deskMat.dispose();
      leftCover.geometry.dispose();
      rightCover.geometry.dispose();
      spineMesh.geometry.dispose();
      ribbonMesh.geometry.dispose();
      leftStack.geometry.dispose();
      rightStack.geometry.dispose();
      leftBed.geometry.dispose();
      rightBed.geometry.dispose();
      leafGeoFront.dispose();
      leafGeoBack.dispose();
      leafShadowPlane.geometry.dispose();
      coverMat.dispose();
      spineMat.dispose();
      edgeStackMat.dispose();
      leftBedMat.dispose();
      rightBedMat.dispose();
      leafFrontMat.dispose();
      leafBackMat.dispose();
      leafShadowMat.dispose();
      renderer.dispose();
    };
  }, [pub.id]);

  if (webglFallback) {
    const leftPage = isSingle
      ? pages[spreadIndex]
      : pages[isRtl ? spreadIndex + 1 : spreadIndex - 1];
    const rightPage = isSingle ? null : pages[spreadIndex];
    return (
      <div className="w-full h-full flex flex-col md:flex-row items-stretch justify-center gap-4 p-6 bg-[#1C1917] text-[#F7F4EE]">
        <div className="flex-1 bg-[#FAF7F0] text-[#1C1917] p-8 rounded-lg shadow-lg overflow-y-auto">
          <div className="text-xs uppercase tracking-widest text-stone-500 mb-3">{leftPage?.chapter_title}</div>
          <p className="whitespace-pre-line leading-relaxed">{leftPage?.content_text}</p>
        </div>
        {!isSingle && rightPage && (
          <div className="flex-1 bg-[#F3EFE6] text-[#1C1917] p-8 rounded-lg shadow-lg overflow-y-auto">
            <div className="text-xs uppercase tracking-widest text-stone-500 mb-3">{rightPage.chapter_title}</div>
            <p className="whitespace-pre-line leading-relaxed">{rightPage.content_text}</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative w-full h-full select-none">
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      <button
        type="button"
        aria-label={isRtl ? 'Próxima página' : 'Página anterior'}
        onClick={() => engineRef.current?.triggerTurn(isRtl ? 1 : -1, -0.42)}
        className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/35 text-white/90 hover:bg-black/65 flex items-center justify-center transition-colors z-10 cursor-pointer"
      >
        <ArrowLeft className="w-5 h-5" />
      </button>
      <button
        type="button"
        aria-label={isRtl ? 'Página anterior' : 'Próxima página'}
        onClick={() => engineRef.current?.triggerTurn(isRtl ? -1 : 1, -0.42)}
        className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/35 text-white/90 hover:bg-black/65 flex items-center justify-center transition-colors z-10 cursor-pointer"
      >
        <ArrowRight className="w-5 h-5" />
      </button>
    </div>
  );
};

// ---------------- 3D PHYSICAL BOOK INSPECTOR (APPROACH & 360° ROTATION) ----------------
function formatFileSizeBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getBookBindingPalette(pub: Publication): { cloth: string; clothDark: string; accent: string; ink: string } {
  const key = `${pub.category} ${pub.genre} ${pub.reading_mode}`.toLowerCase();
  if (key.includes('fantasia') || key.includes('aventura')) {
    return { cloth: '#241B17', clothDark: '#16100D', accent: '#D97706', ink: '#F7F2E8' };
  }
  if (key.includes('ficção') || key.includes('tecnologia')) {
    return { cloth: '#151D28', clothDark: '#0D131A', accent: '#38BDF8', ink: '#F1F5F9' };
  }
  if (key.includes('terror') || key.includes('suspense')) {
    return { cloth: '#1D1215', clothDark: '#110A0C', accent: '#DC2626', ink: '#F5EFEF' };
  }
  if (key.includes('mangá') || key.includes('hq') || key.includes('gibi')) {
    return { cloth: '#1B1918', clothDark: '#100F0E', accent: '#EA580C', ink: '#FAF7F2' };
  }
  if (key.includes('romance')) {
    return { cloth: '#29191D', clothDark: '#190E11', accent: '#F59E0B', ink: '#FAF4F0' };
  }
  return { cloth: '#1E1A16', clothDark: '#120F0C', accent: '#C25E28', ink: '#F7F3EA' };
}

function generateDeterministicIsbn(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  const partA = String(100 + (hash % 899));
  const partB = String(10000 + ((hash >>> 8) % 89999));
  const check = String(hash % 9);
  return `978-85-${partA}-${partB}-${check}`;
}

async function renderInspectorFrontCanvas(pub: Publication): Promise<HTMLCanvasElement> {
  const width = 768;
  const height = 1104;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const palette = getBookBindingPalette(pub);

  // Base cloth binding background
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.cloth);
  grad.addColorStop(1, palette.clothDark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Draw real cover artwork if present
  if (pub.cover_url) {
    const img = await loadImageCached(pub.cover_url);
    if (img && img.width > 0 && img.height > 0) {
      const scale = Math.max(width / img.width, height / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
    }
  } else {
    // Classic embossed hardcover framing when no cover image is attached
    ctx.strokeStyle = palette.accent;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 42, width - 84, height - 84);
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(56, 56, width - 112, height - 112);
    ctx.globalAlpha = 1;
  }

  // Spine French groove & subtle cover paper fiber
  const groove = ctx.createLinearGradient(0, 0, 44, 0);
  groove.addColorStop(0, 'rgba(255,255,255,0.16)');
  groove.addColorStop(0.28, 'rgba(0,0,0,0.48)');
  groove.addColorStop(0.55, 'rgba(255,255,255,0.10)');
  groove.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = groove;
  ctx.fillRect(0, 0, 44, height);

  // Scrim at bottom for clean editorial front details
  const scrim = ctx.createLinearGradient(0, height * 0.48, 0, height);
  scrim.addColorStop(0, 'rgba(10,8,6,0)');
  scrim.addColorStop(0.45, 'rgba(10,8,6,0.58)');
  scrim.addColorStop(1, 'rgba(10,8,6,0.92)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, height * 0.48, width, height * 0.52);

  // Top subtle scrim for edition label
  const topScrim = ctx.createLinearGradient(0, 0, 0, 140);
  topScrim.addColorStop(0, 'rgba(10,8,6,0.68)');
  topScrim.addColorStop(1, 'rgba(10,8,6,0)');
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, width, 140);

  // Front Cover minimal info: edition kicker + title + author + page count
  const modeLabel = APP_CONFIG.readingModes.find((m) => m.id === pub.reading_mode)?.label || pub.reading_mode;
  ctx.fillStyle = 'rgba(247, 243, 234, 0.85)';
  ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${pub.category.toUpperCase()}  ·  ${pub.genre.toUpperCase()}`, 56, 68);

  ctx.fillStyle = '#FAF7F0';
  ctx.font = '600 54px "Cormorant Garamond", Georgia, serif';
  const titleLines = wrapLines(ctx, pub.title, width - 112).slice(0, 3);
  let ty = height - 134 - (titleLines.length - 1) * 58;
  for (const tl of titleLines) {
    ctx.fillText(tl, 56, ty);
    ty += 58;
  }

  ctx.fillStyle = 'rgba(245, 240, 232, 0.86)';
  ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${pub.author}`, 56, height - 74);

  ctx.fillStyle = palette.accent;
  ctx.font = '600 17px "JetBrains Mono", monospace';
  ctx.fillText(`${pub.page_count} PÁGINAS  ·  ${modeLabel.toUpperCase()}`, 56, height - 42);

  return canvas;
}

function renderInspectorSpineCanvas(pub: Publication): HTMLCanvasElement {
  const width = 192;
  const height = 1104;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const palette = getBookBindingPalette(pub);

  const grad = ctx.createLinearGradient(0, 0, width, 0);
  grad.addColorStop(0, palette.clothDark);
  grad.addColorStop(0.5, palette.cloth);
  grad.addColorStop(1, palette.clothDark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle cloth weave texture
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < height; y += 4) {
    ctx.fillRect(0, y, width, 1);
  }

  // Raised bookbinding ribs (nervuras)
  const ribPositions = [110, 210, height - 210, height - 110];
  for (const ry of ribPositions) {
    const rGrad = ctx.createLinearGradient(0, ry - 8, 0, ry + 8);
    rGrad.addColorStop(0, 'rgba(0,0,0,0.55)');
    rGrad.addColorStop(0.45, 'rgba(255,255,255,0.16)');
    rGrad.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = rGrad;
    ctx.fillRect(0, ry - 8, width, 16);

    ctx.fillStyle = palette.accent;
    ctx.globalAlpha = 0.72;
    ctx.fillRect(14, ry - 1, width - 28, 2);
    ctx.globalAlpha = 1;
  }

  // Vertical title along spine
  ctx.save();
  ctx.translate(width / 2, height * 0.52);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.ink;
  ctx.font = '600 32px "Cormorant Garamond", Georgia, serif';
  const spineTitle = pub.title.length > 34 ? `${pub.title.slice(0, 32)}…` : pub.title;
  ctx.fillText(spineTitle, 0, -10);
  ctx.fillStyle = palette.accent;
  ctx.font = '500 16px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(pub.author.slice(0, 28), 0, 22);
  ctx.restore();

  // Top & bottom colophon crest
  ctx.fillStyle = palette.accent;
  ctx.font = '700 16px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('RL', width / 2, height - 56);
  ctx.fillStyle = 'rgba(245,240,232,0.55)';
  ctx.font = '500 12px "JetBrains Mono", monospace';
  ctx.fillText(`${pub.page_count}p`, width / 2, 64);

  return canvas;
}

function renderInspectorBackCanvas(pub: Publication): HTMLCanvasElement {
  const width = 768;
  const height = 1104;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const palette = getBookBindingPalette(pub);

  // Back cover hardcover board base
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.cloth);
  grad.addColorStop(1, palette.clothDark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Fine linen texture grain
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let i = 0; i < 2400; i++) {
    ctx.fillRect((i * 7919) % width, (i * 6271) % height, 2, 1);
  }

  // Right-edge spine crease highlight (when looking at back cover, spine is on the right edge)
  const groove = ctx.createLinearGradient(width - 42, 0, width, 0);
  groove.addColorStop(0, 'rgba(0,0,0,0)');
  groove.addColorStop(0.5, 'rgba(255,255,255,0.10)');
  groove.addColorStop(0.75, 'rgba(0,0,0,0.45)');
  groove.addColorStop(1, 'rgba(255,255,255,0.14)');
  ctx.fillStyle = groove;
  ctx.fillRect(width - 42, 0, 42, height);

  // Subtle gold/copper inner border
  ctx.strokeStyle = palette.accent;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(42, 42, width - 84, height - 84);
  ctx.globalAlpha = 1;

  const padX = 72;
  const contentW = width - padX * 2;
  let y = 94;

  // Editorial kicker
  const modeLabel = APP_CONFIG.readingModes.find((m) => m.id === pub.reading_mode)?.label || pub.reading_mode;
  ctx.fillStyle = palette.accent;
  ctx.font = '600 16px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`CONTRACAPA  ·  ${pub.category.toUpperCase()}  ·  ${pub.genre.toUpperCase()}`, padX, y);
  y += 38;

  // Book title & author on back cover
  ctx.fillStyle = palette.ink;
  ctx.font = '600 40px "Cormorant Garamond", Georgia, serif';
  const backTitleLines = wrapLines(ctx, pub.title, contentW).slice(0, 2);
  for (const line of backTitleLines) {
    ctx.fillText(line, padX, y);
    y += 44;
  }
  ctx.fillStyle = 'rgba(245, 240, 232, 0.72)';
  ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`por ${pub.author}`, padX, y);
  y += 28;

  // Divider rule
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(width - padX, y);
  ctx.stroke();
  y += 38;

  // Synopsis Section
  ctx.fillStyle = palette.accent;
  ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('SINOPSE', padX, y);
  y += 30;

  ctx.fillStyle = 'rgba(247, 243, 234, 0.92)';
  ctx.font = '500 24px "Cormorant Garamond", Georgia, serif';
  const synopsisText = pub.synopsis?.trim() || 'Obra disponível na ReadingLibrary com leitura tridimensional interativa.';
  const synLines = wrapLines(ctx, synopsisText, contentW).slice(0, 11);
  for (const line of synLines) {
    ctx.fillText(line, padX, y);
    y += 32;
  }
  y += 18;

  // Original Book Details Card Box on Back Cover
  const boxTop = Math.max(y, 608);
  const boxH = 266;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fillRect(padX, boxTop, contentW, boxH);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(padX, boxTop, contentW, boxH);

  let dy = boxTop + 34;
  ctx.fillStyle = palette.accent;
  ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('DETALHES ORIGINAIS DA EDIÇÃO', padX + 22, dy);
  dy += 34;

  const sizeLabel = formatFileSizeBytes(pub.file_size_bytes);
  const sourceOrigin = pub.original_filename
    ? `${pub.original_filename}${sizeLabel ? ` (${sizeLabel})` : ''}`
    : pub.ai_generated
      ? 'Criação Original · Estúdio Editorial IA'
      : 'Edição Digital Original · ReadingLibrary';
  const pubDate = pub.created_at ? new Date(pub.created_at).toLocaleDateString('pt-BR') : 'Edição Atual';
  const detailRows: Array<[string, string]> = [
    ['Autor', pub.author],
    ['Formato / Modo', `${pub.category} · ${modeLabel}`],
    ['Gênero & Páginas', `${pub.genre} · ${pub.page_count} páginas`],
    ['Arquivo Original', sourceOrigin.slice(0, 42)],
    ['Publicação', `${pubDate} · ${pub.visibility === 'public' ? 'Acervo Público' : 'Biblioteca Privada'}`],
    ['Leituras & Favoritos', `${pub.views_count} leituras · ${pub.favorites_count} favoritos`],
  ];

  for (const [label, val] of detailRows) {
    ctx.fillStyle = 'rgba(245, 240, 232, 0.58)';
    ctx.font = '500 15px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, padX + 22, dy);

    ctx.fillStyle = '#FAF7F0';
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(val, width - padX - 22, dy);
    dy += 33;
  }
  ctx.textAlign = 'left';

  // Bottom ISBN Barcode & Publisher Seal
  const isbn = generateDeterministicIsbn(pub.id);
  const bcW = 236;
  const bcH = 112;
  const bcX = width - padX - bcW;
  const bcY = height - 166;
  ctx.fillStyle = '#FAF7F0';
  ctx.fillRect(bcX, bcY, bcW, bcH);

  // Draw realistic barcode stripes
  ctx.fillStyle = '#14110F';
  let bx = bcX + 18;
  let seed = 7;
  for (let i = 0; i < pub.id.length; i++) seed = (seed * 33 + pub.id.charCodeAt(i)) >>> 0;
  while (bx < bcX + bcW - 20) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const barW = 2 + (seed % 4);
    const gapW = 2 + ((seed >>> 4) % 4);
    if (bx + barW <= bcX + bcW - 18) {
      ctx.fillRect(bx, bcY + 14, barW, 66);
    }
    bx += barW + gapW;
  }
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`ISBN ${isbn}`, bcX + bcW / 2, bcY + 98);

  // Editorial Seal bottom-left
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.font = '600 24px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('ReadingLibrary', padX, height - 112);
  ctx.fillStyle = 'rgba(245, 240, 232, 0.62)';
  ctx.font = '400 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Edição Universal · Preservação Original', padX, height - 86);

  return canvas;
}

function renderInspectorPaperEdgeCanvas(vertical: boolean): HTMLCanvasElement {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#EFE8DA';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 240; i++) {
    const tone = i % 3 === 0 ? '#E3D9C6' : i % 2 === 0 ? '#F7F2E7' : '#D9CCB7';
    ctx.fillStyle = tone;
    if (vertical) {
      ctx.fillRect((i / 240) * w, 0, 1.5, h);
    } else {
      ctx.fillRect(0, (i / 240) * h, w, 1.5);
    }
  }
  return canvas;
}

const BookInspectStage: React.FC<{
  pub: Publication;
  viewTarget: { rotY: number; rotX: number; seq: number } | null;
  autoSpin: boolean;
  onUserInteract?: () => void;
}> = ({ pub, viewTarget, autoSpin, onUserInteract }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  const controlsRef = useRef<{
    setViewPreset: (rotY: number, rotX: number) => void;
    setAutoSpin: (val: boolean) => void;
  } | null>(null);

  useEffect(() => {
    if (viewTarget) {
      controlsRef.current?.setViewPreset(viewTarget.rotY, viewTarget.rotX);
    }
  }, [viewTarget]);

  useEffect(() => {
    controlsRef.current?.setAutoSpin(autoSpin);
  }, [autoSpin]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: true,
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    const width = container.clientWidth || window.innerWidth || 1280;
    const height = container.clientHeight || window.innerHeight || 720;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFallback(true);
    };
    const onContextRestored = () => setWebglFallback(false);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(34, Math.max(0.4, width / Math.max(1, height)), 0.1, 40);
    let targetCamDist = width < 640 ? 5.2 : 4.25;
    let camDist = targetCamDist + 1.2;
    camera.position.set(0, 0.18, camDist);
    camera.lookAt(0, 0, 0);

    // 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x3a2c20, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e2, 1.32);
    keyLight.position.set(3.2, 4.4, 4.6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.56);
    rimLight.position.set(-3.8, 2.2, -3.5);
    scene.add(rimLight);

    // Ground radial contact shadow
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256;
    shadowCanvas.height = 256;
    const sCtx = shadowCanvas.getContext('2d')!;
    const sGrad = sCtx.createRadialGradient(128, 128, 12, 128, 128, 122);
    sGrad.addColorStop(0, 'rgba(0,0,0,0.55)');
    sGrad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
    sGrad.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = sGrad;
    sCtx.fillRect(0, 0, 256, 256);
    const contactShadowTex = new THREE.CanvasTexture(shadowCanvas);
    const contactShadowGeo = new THREE.PlaneGeometry(3.4, 2.2);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.75,
    });
    const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, -1.42, 0);
    scene.add(contactShadow);

    // ---- COMPOSITE MULTI-PART PHYSICAL BOOK GROUP ----
    const bookGroup = new THREE.Group();
    scene.add(bookGroup);

    const palette = getBookBindingPalette(pub);
    const bookW = 1.62;
    const bookH = 2.34;
    const bookD = THREE.MathUtils.clamp(0.048 + Math.max(1, pub.page_count) * 0.00045, 0.06, 0.42);
    const boardT = 0.024;
    const overhang = 0.036;
    const blockD = bookD - boardT * 2;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const clothMat = new THREE.MeshStandardMaterial({
      color: palette.cloth,
      roughness: 0.78,
      metalness: 0.05,
    });
    const innerEndpaperMat = new THREE.MeshStandardMaterial({
      color: '#EAE2D3',
      roughness: 0.9,
      metalness: 0.0,
    });

    const frontTex = new THREE.CanvasTexture(document.createElement('canvas'));
    frontTex.colorSpace = THREE.SRGBColorSpace;
    frontTex.anisotropy = maxAniso;
    const frontFaceMat = new THREE.MeshPhysicalMaterial({
      color: palette.cloth,
      roughness: 0.38,
      metalness: 0.04,
      clearcoat: 0.34,
      clearcoatRoughness: 0.26,
    });

    const backCanvas = renderInspectorBackCanvas(pub);
    const backTex = new THREE.CanvasTexture(backCanvas);
    backTex.colorSpace = THREE.SRGBColorSpace;
    backTex.anisotropy = maxAniso;
    const backFaceMat = new THREE.MeshPhysicalMaterial({
      map: backTex,
      roughness: 0.44,
      metalness: 0.04,
      clearcoat: 0.24,
      clearcoatRoughness: 0.32,
    });

    const spineCanvas = renderInspectorSpineCanvas(pub);
    const spineTex = new THREE.CanvasTexture(spineCanvas);
    spineTex.colorSpace = THREE.SRGBColorSpace;
    spineTex.anisotropy = maxAniso;
    const spineMat = new THREE.MeshPhysicalMaterial({
      map: spineTex,
      roughness: 0.58,
      metalness: 0.08,
      clearcoat: 0.18,
    });

    const pageVertTex = new THREE.CanvasTexture(renderInspectorPaperEdgeCanvas(true));
    pageVertTex.colorSpace = THREE.SRGBColorSpace;
    pageVertTex.anisotropy = maxAniso;
    const pageHorizTex = new THREE.CanvasTexture(renderInspectorPaperEdgeCanvas(false));
    pageHorizTex.colorSpace = THREE.SRGBColorSpace;
    pageHorizTex.anisotropy = maxAniso;

    const foreEdgeMat = new THREE.MeshStandardMaterial({ map: pageVertTex, roughness: 0.88, metalness: 0 });
    const topBotEdgeMat = new THREE.MeshStandardMaterial({ map: pageHorizTex, roughness: 0.88, metalness: 0 });
    const paperInnerMat = new THREE.MeshStandardMaterial({ color: '#EFE8DA', roughness: 0.9 });

    // 1. Front Cover Board (+Z)
    const frontCoverGeo = new THREE.BoxGeometry(bookW, bookH, boardT);
    const frontCoverMesh = new THREE.Mesh(frontCoverGeo, [
      clothMat,
      clothMat,
      clothMat,
      clothMat,
      frontFaceMat, // +Z (front cover)
      innerEndpaperMat,
    ]);
    frontCoverMesh.position.set(0, 0, blockD * 0.5 + boardT * 0.5);
    frontCoverMesh.castShadow = !isSoftwareGl;
    bookGroup.add(frontCoverMesh);

    // 2. Back Cover Board (-Z)
    const backCoverGeo = new THREE.BoxGeometry(bookW, bookH, boardT);
    const backCoverMesh = new THREE.Mesh(backCoverGeo, [
      clothMat,
      clothMat,
      clothMat,
      clothMat,
      innerEndpaperMat,
      backFaceMat, // -Z (back cover synopsis + original details)
    ]);
    backCoverMesh.position.set(0, 0, -(blockD * 0.5 + boardT * 0.5));
    backCoverMesh.castShadow = !isSoftwareGl;
    bookGroup.add(backCoverMesh);

    // 3. Curved Spine (left side connecting front & back covers)
    const spineR = bookD * 0.5;
    const spineGeo = new THREE.CylinderGeometry(spineR, spineR, bookH, 24, 1, false, Math.PI, Math.PI);
    const spineMesh = new THREE.Mesh(spineGeo, spineMat);
    spineMesh.position.set(-bookW * 0.5 + 0.004, 0, 0);
    spineMesh.castShadow = !isSoftwareGl;
    bookGroup.add(spineMesh);

    // 4. Recessed Paper Page Block
    const blockW = bookW - overhang;
    const blockH = bookH - overhang * 2;
    const paperBlockGeo = new THREE.BoxGeometry(blockW, blockH, blockD);
    const paperBlockMesh = new THREE.Mesh(paperBlockGeo, [
      foreEdgeMat, // +X fore-edge
      paperInnerMat, // -X spine inner edge
      topBotEdgeMat, // +Y top edge
      topBotEdgeMat, // -Y bottom edge
      paperInnerMat,
      paperInnerMat,
    ]);
    paperBlockMesh.position.set(-overhang * 0.48, 0, 0);
    bookGroup.add(paperBlockMesh);

    // 5 & 6. Top & Bottom Woven Headbands (Tranchefila)
    const headbandMat = new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.72, metalness: 0.1 });
    const headbandGeo = new THREE.CylinderGeometry(0.016, 0.016, blockD * 0.88, 12);
    headbandGeo.rotateX(Math.PI / 2);
    const topHeadband = new THREE.Mesh(headbandGeo, headbandMat);
    topHeadband.position.set(-bookW * 0.5 + 0.02, blockH * 0.5 + 0.004, 0);
    const botHeadband = new THREE.Mesh(headbandGeo, headbandMat);
    botHeadband.position.set(-bookW * 0.5 + 0.02, -blockH * 0.5 - 0.004, 0);
    bookGroup.add(topHeadband, botHeadband);

    // 7. Silk Bookmark Ribbon peeking below the bottom pages
    const ribbonGeo = new THREE.BoxGeometry(0.056, 0.22, 0.008);
    const ribbonMat = new THREE.MeshStandardMaterial({ color: '#9A3412', roughness: 0.45, metalness: 0.08 });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.position.set(0.24, -bookH * 0.5 - 0.06, 0.01);
    ribbonMesh.rotation.z = -0.06;
    bookGroup.add(ribbonMesh);

    // Approach & 360° Interaction State
    let disposed = false;
    let rotY = -0.68;
    let targetRotY = -0.18;
    let rotX = 0.16;
    let targetRotX = 0.04;
    let velY = 0;
    let velX = 0;
    let posZ = -4.2;
    let scaleVal = 0.58;
    let isDragging = false;
    let lastPx = { x: 0, y: 0 };
    let localAutoSpin = autoSpin;

    bookGroup.position.z = posZ;
    bookGroup.scale.setScalar(scaleVal);
    bookGroup.rotation.set(rotX, rotY, 0);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let animRunning = false;
    let lastTimeMs = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const stepLoop = () => {
      if (disposed) return;
      renderDirty = false;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimeMs) / 1000));
      lastTimeMs = now;

      // Smooth approach animation ("se aproxima da tela")
      posZ = THREE.MathUtils.damp(posZ, 0, 6.2, dt);
      scaleVal = THREE.MathUtils.damp(scaleVal, 1, 6.2, dt);
      camDist = THREE.MathUtils.damp(camDist, targetCamDist, 7.5, dt);

      if (localAutoSpin && !isDragging) {
        targetRotY += dt * 0.48;
      } else if (!isDragging && (Math.abs(velY) > 0.0005 || Math.abs(velX) > 0.0005)) {
        targetRotY += velY * dt * 60;
        targetRotX = THREE.MathUtils.clamp(targetRotX + velX * dt * 60, -0.68, 0.68);
        const decay = Math.exp(-5.2 * dt);
        velY *= decay;
        velX *= decay;
      }

      rotY = THREE.MathUtils.damp(rotY, targetRotY, isDragging ? 18 : 8.5, dt);
      rotX = THREE.MathUtils.damp(rotX, targetRotX, isDragging ? 18 : 8.5, dt);

      bookGroup.position.set(0, Math.sin(now * 0.0015) * 0.018 * scaleVal, posZ);
      bookGroup.scale.setScalar(scaleVal);
      bookGroup.rotation.set(rotX, rotY, 0);

      camera.position.set(0, 0.16, camDist);
      camera.lookAt(0, 0, 0);

      contactShadow.scale.set(0.7 + scaleVal * 0.3, 0.7 + scaleVal * 0.3, 1);
      contactShadowMat.opacity = 0.2 + scaleVal * 0.52;

      renderer.render(scene, camera);

      const stillSettling =
        Math.abs(posZ) > 0.002 ||
        Math.abs(1 - scaleVal) > 0.002 ||
        Math.abs(camDist - targetCamDist) > 0.004 ||
        Math.abs(rotY - targetRotY) > 0.001 ||
        Math.abs(rotX - targetRotX) > 0.001 ||
        Math.abs(velY) > 0.0008 ||
        Math.abs(velX) > 0.0008 ||
        isDragging ||
        localAutoSpin;

      const finishFrame = () => {
        renderBusy = false;
        if (disposed) return;
        if (renderDirty || stillSettling) {
          animRunning = true;
          frameId = requestAnimationFrame(stepLoop);
        } else {
          animRunning = false;
        }
      };

      if (isSoftwareGl) afterDraw(finishFrame);
      else finishFrame();
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy || animRunning) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      lastTimeMs = performance.now();
      frameId = requestAnimationFrame(stepLoop);
    };

    controlsRef.current = {
      setViewPreset: (presetRotY: number, presetRotX: number) => {
        localAutoSpin = false;
        velY = 0;
        velX = 0;
        // Choose nearest equivalent angle so book rotates cleanly without unwinding multiple loops
        const twoPi = Math.PI * 2;
        const currentMod = ((rotY % twoPi) + twoPi) % twoPi;
        let delta = presetRotY - currentMod;
        if (delta > Math.PI) delta -= twoPi;
        if (delta < -Math.PI) delta += twoPi;
        targetRotY = rotY + delta;
        targetRotX = presetRotX;
        requestRender();
      },
      setAutoSpin: (val: boolean) => {
        localAutoSpin = val;
        if (val) requestRender();
      },
    };

    // Async load & paint high-res Front Cover artwork
    void renderInspectorFrontCanvas(pub).then((fc) => {
      if (disposed) return;
      const loadedFrontTex = new THREE.CanvasTexture(fc);
      loadedFrontTex.colorSpace = THREE.SRGBColorSpace;
      loadedFrontTex.anisotropy = maxAniso;
      frontFaceMat.map = loadedFrontTex;
      frontFaceMat.color.set('#ffffff');
      frontFaceMat.needsUpdate = true;
      frontTex.dispose();
      requestRender();
    });

    // Pointer Drag 360° Rotation
    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      localAutoSpin = false;
      onUserInteract?.();
      velY = 0;
      velX = 0;
      lastPx = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture?.(e.pointerId);
      requestRender();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastPx.x;
      const dy = e.clientY - lastPx.y;
      lastPx = { x: e.clientX, y: e.clientY };
      const stepY = dx * 0.0095;
      const stepX = dy * 0.007;
      targetRotY += stepY;
      targetRotX = THREE.MathUtils.clamp(targetRotX + stepX, -0.68, 0.68);
      velY = stepY * 0.45;
      velX = stepX * 0.45;
      requestRender();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
      requestRender();
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetCamDist = THREE.MathUtils.clamp(targetCamDist + e.deltaY * 0.0028, 2.75, 6.2);
      requestRender();
    };

    const onResize = () => {
      if (!container || disposed) return;
      const nw = container.clientWidth || window.innerWidth || 1280;
      const nh = container.clientHeight || window.innerHeight || 720;
      camera.aspect = Math.max(0.4, nw / Math.max(1, nh));
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      requestRender();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', onResize);

    // Kick off initial surreal approach animation
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      frontCoverGeo.dispose();
      backCoverGeo.dispose();
      spineGeo.dispose();
      paperBlockGeo.dispose();
      headbandGeo.dispose();
      ribbonGeo.dispose();
      contactShadowGeo.dispose();

      frontFaceMat.map?.dispose();
      frontFaceMat.dispose();
      frontTex.dispose();
      backTex.dispose();
      backFaceMat.dispose();
      spineTex.dispose();
      spineMat.dispose();
      pageVertTex.dispose();
      pageHorizTex.dispose();
      foreEdgeMat.dispose();
      topBotEdgeMat.dispose();
      paperInnerMat.dispose();
      clothMat.dispose();
      innerEndpaperMat.dispose();
      headbandMat.dispose();
      ribbonMat.dispose();
      contactShadowTex.dispose();
      contactShadowMat.dispose();
      renderer.dispose();
    };
  }, [pub.id]);

  if (webglFallback) {
    return (
      <div className="w-full h-full flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#1C1917] border border-white/15 rounded-xl p-6 space-y-4 text-[#F7F4EE]">
          <div className="text-xs uppercase tracking-widest text-[#EA580C]">
            {pub.category} · {pub.genre}
          </div>
          <h2 className="font-display text-3xl font-semibold">{pub.title}</h2>
          <p className="text-sm text-stone-300 leading-relaxed">{pub.synopsis}</p>
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing select-none" />;
};

interface AnimatedHardCoverStageProps {
  publication: Publication;
  side: 'front' | 'back';
  isSinglePage: boolean;
  isRtl: boolean;
  onOpen: () => void;
  onClose: () => void;
}

const AnimatedHardCoverStage: React.FC<AnimatedHardCoverStageProps> = ({
  publication,
  side,
  isSinglePage,
  isRtl,
  onOpen,
  onClose,
}) => {
  const [progress, setProgress] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const progressRef = useRef(0);
  const dragRef = useRef<{ pointerId: number; startX: number; startProgress: number; moved: boolean } | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const isBackCover = side === 'back';

  useEffect(
    () => () => {
      if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
    },
    [],
  );

  const animateOpen = () => {
    dragRef.current = null;
    setIsDragging(false);
    progressRef.current = 1;
    setProgress(1);
    if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 40 : 880;
    openTimerRef.current = window.setTimeout(onOpen, duration);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startProgress: progressRef.current,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const opensToRight = isBackCover !== isRtl;
    const delta = opensToRight ? event.clientX - drag.startX : drag.startX - event.clientX;
    if (Math.abs(delta) > 6) drag.moved = true;
    if (!drag.moved) return;
    const nextProgress = Math.min(1, Math.max(0, drag.startProgress + delta / Math.max(1, event.currentTarget.clientWidth)));
    progressRef.current = nextProgress;
    setProgress(nextProgress);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved || progressRef.current >= 0.22) {
      animateOpen();
      return;
    }
    dragRef.current = null;
    setIsDragging(false);
    progressRef.current = 0;
    setProgress(0);
  };

  const handlePointerCancel = () => {
    dragRef.current = null;
    setIsDragging(false);
    progressRef.current = 0;
    setProgress(0);
  };

  const angle = (isBackCover !== isRtl ? 164 : -164) * progress;
  const title = isBackCover ? 'Retomar a leitura' : 'Abrir o livro';
  const instruction = isBackCover ? 'Arraste a contracapa para voltar às páginas' : 'Arraste a capa para abrir o livro';
  const coverClassName = [
    'reader-cover-book',
    isBackCover ? 'reader-cover-book--back' : '',
    isSinglePage ? 'reader-cover-book--single' : '',
    isRtl ? 'reader-cover-book--rtl' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="reader-cover-overlay">
      <button
        type="button"
        onClick={onClose}
        className="reader-cover-close"
        aria-label="Fechar leitor"
        title="Fechar leitor"
      >
        <X className="h-5 w-5" />
      </button>

      <div className="reader-cover-layout">
        <div className="reader-cover-scene">
          <div className={coverClassName}>
            <div className="reader-cover-spine" aria-hidden="true" />
            <div className="reader-cover-pages" aria-hidden="true" />
            <div
              className={`reader-cover-leaf ${isDragging ? 'reader-cover-leaf--dragging' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={`${instruction}. Toque ou pressione Enter para abrir.`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  animateOpen();
                }
              }}
              style={{ transform: `rotateY(${angle}deg) translateZ(8px)` }}
            >
              <div className="reader-cover-face reader-cover-face--front">
                {isBackCover ? (
                  <div className="reader-cover-back-art">
                    <span className="reader-cover-kicker">READING LIBRARY · FIM</span>
                    <h1>{publication.title}</h1>
                    <p>{publication.synopsis || 'Obrigado por ler.'}</p>
                    <span className="reader-cover-author">{publication.author}</span>
                  </div>
                ) : publication.cover_url ? (
                  <>
                    <img src={publication.cover_url} alt="" draggable={false} />
                    <div className="reader-cover-front-caption">
                      <span>{publication.author}</span>
                      <strong>{publication.title}</strong>
                    </div>
                  </>
                ) : (
                  <div className="reader-cover-front-art">
                    <span className="reader-cover-kicker">{publication.category} · {publication.genre}</span>
                    <h1>{publication.title}</h1>
                    <span className="reader-cover-author">{publication.author}</span>
                  </div>
                )}
              </div>
              <div className="reader-cover-face reader-cover-face--inside">
                <span className="reader-cover-kicker">{isBackCover ? 'FIM DA LEITURA' : 'FOLHA DE ROSTO'}</span>
                <strong>{publication.title}</strong>
                <span>{publication.author}</span>
              </div>
              <div className="reader-cover-board-edge" aria-hidden="true" />
            </div>
          </div>
        </div>

        <div className="reader-cover-instruction" aria-live="polite">
          <span className="reader-cover-instruction-kicker">{title}</span>
          <p>{instruction}</p>
          <span className="reader-cover-instruction-hint">
            {isBackCover ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
            Deslize a capa em direção à lombada
          </span>
        </div>
      </div>
    </div>
  );
};

// ---------------- MAIN APPLICATION ----------------
export default function App() {
  const isNativeApp = Capacitor.isNativePlatform();
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );
  const [activeTab, setActiveTab] = useState<NavTab>(() => (isNativeApp ? 'library' : 'home'));
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  // Auth & Plans
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [needsAdminBootstrap, setNeedsAdminBootstrap] = useState(false);
  const [hasEnvAdminPasscode, setHasEnvAdminPasscode] = useState(false);
  const [plans, setPlans] = useState<PlanConfig[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string; description: string }>>([]);

  // Auth Modal
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authView, setAuthView] = useState<'login' | 'register' | 'forgot' | 'admin-setup'>('login');
  const [authForm, setAuthForm] = useState({
    name: '',
    email: '',
    password: '',
    lgpdAccepted: true,
    resetCode: '',
    newPassword: '',
    adminPasscode: '',
  });
  const [authMsg, setAuthMsg] = useState<{ type: 'error' | 'info'; text: string } | null>(null);
  const [forgotStep, setForgotStep] = useState<'email' | 'code'>('email');

  // Catalog & Library Data
  const [publications, setPublications] = useState<Publication[]>([]);
  const [sampleBooks, setSampleBooks] = useState<Publication[]>([]);
  const [sampleBooksLoading, setSampleBooksLoading] = useState(true);
  const [sampleBooksError, setSampleBooksError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{
    continueReading: Publication[];
    myPublications: Publication[];
    favorites: Publication[];
    recommendations: Publication[];
  }>({ continueReading: [], myPublications: [], favorites: [], recommendations: [] });
  const [offlineBooks, setOfflineBooks] = useState<Array<{ id: string; publication: Publication; pages: PublicationPage[]; savedAt: string }>>([]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todas');
  const [selectedGenre, setSelectedGenre] = useState('Todos');
  const [selectedModeFilter, setSelectedModeFilter] = useState('all');
  const [sortBy, setSortBy] = useState('featured');

  // Active 3D Reader Modal
  const [readerOpen, setReaderOpen] = useState(false);
  const [readerCoverView, setReaderCoverView] = useState<ReaderCoverView>('front-closed');
  const [readerPub, setReaderPub] = useState<Publication | null>(null);
  const [readerPages, setReaderPages] = useState<PublicationPage[]>([]);
  const [spreadIndex, setSpreadIndex] = useState(0);
  const [readerMode, setReaderMode] = useState('magazine');
  const [isFullscreen, setIsFullscreen] = useState(true);
  const [readerPageRatio, setReaderPageRatio] = useState(() => getReaderPageRatio('magazine'));
  const [isCompactReaderViewport, setIsCompactReaderViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 700,
  );
  const [siteFullscreen, setSiteFullscreen] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [editingPageMode, setEditingPageMode] = useState(false);
  const [pageEditDraft, setPageEditDraft] = useState({ chapterTitle: '', contentText: '' });
  const [aiContinueInput, setAiContinueInput] = useState('');
  const [aiWorking, setAiWorking] = useState(false);
  const readerContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const updateCompactReaderViewport = () => setIsCompactReaderViewport(window.innerWidth <= 700);
    window.addEventListener('resize', updateCompactReaderViewport);
    window.addEventListener('orientationchange', updateCompactReaderViewport);
    return () => {
      window.removeEventListener('resize', updateCompactReaderViewport);
      window.removeEventListener('orientationchange', updateCompactReaderViewport);
    };
  }, []);

  // 3D Physical Book Showcase Inspector (Approach & 360° Rotation)
  const [inspectPub, setInspectPub] = useState<Publication | null>(null);
  const [inspectViewTarget, setInspectViewTarget] = useState<{ rotY: number; rotX: number; seq: number } | null>(null);
  const [inspectAutoSpin, setInspectAutoSpin] = useState(false);
  const [inspectDetailsOpen, setInspectDetailsOpen] = useState(false);

  // Customization (Unified Light / Dark / System theme)
  const [customization, setCustomization] = useState<ReaderCustomization>(() => {
    let savedMode: ThemeMode = 'system';
    try {
      const raw = localStorage.getItem('rl_theme_mode');
      if (raw === 'system' || raw === 'light' || raw === 'dark') savedMode = raw;
    } catch {
      // ignore storage errors
    }
    return { ...DEFAULT_CUSTOMIZATION, themeMode: savedMode };
  });

  const effectiveDark =
    customization.themeMode === 'dark' || (customization.themeMode === 'system' && systemDark);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setCustomization((c) => ({ ...c, themeMode: mode }));
    try {
      localStorage.setItem('rl_theme_mode', mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const cycleThemeMode = useCallback(() => {
    const next: ThemeMode =
      customization.themeMode === 'system'
        ? 'light'
        : customization.themeMode === 'light'
          ? 'dark'
          : 'system';
    setThemeMode(next);
  }, [customization.themeMode, setThemeMode]);

  // Upload
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadMeta, setUploadMeta] = useState({
    title: '',
    author: '',
    category: '',
    genre: 'Educação',
    readingMode: '',
    visibility: 'private',
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // AI Story Studio
  const [aiStudioForm, setAiStudioForm] = useState({
    prompt: '',
    format: 'livro',
    genre: 'Fantasia',
    tone: 'Épico e literário',
    numPages: 4,
    visualStyle: 'Gravura editorial clássica',
    visibility: 'private',
  });
  const [aiResultPub, setAiResultPub] = useState<Publication | null>(null);
  const [aiStatusBanner, setAiStatusBanner] = useState<string | null>(null);

  // Tutorial
  const [tutorialStep, setTutorialStep] = useState(0);
  const [tutorialDemoSeq, setTutorialDemoSeq] = useState(0);

  // Report Modal
  const [reportTarget, setReportTarget] = useState<Publication | null>(null);
  const [reportForm, setReportForm] = useState({ reason: 'Direitos Autorais (DMCA)', details: '' });

  // Admin Dashboard Data
  const [adminOverview, setAdminOverview] = useState<{
    stats: Record<string, number>;
    jobs: Array<Record<string, unknown>>;
    aiLogs: Array<Record<string, unknown>>;
  } | null>(null);
  const [adminUsers, setAdminUsers] = useState<Array<Record<string, unknown>>>([]);
  const [adminPubs, setAdminPubs] = useState<Publication[]>([]);
  const [adminReports, setAdminReports] = useState<Array<Record<string, unknown>>>([]);
  const [adminNewCat, setAdminNewCat] = useState('');
  const [editingPlan, setEditingPlan] = useState<PlanConfig | null>(null);
  const [planFeaturesText, setPlanFeaturesText] = useState('');

  // PWA Install & Mobile Modal
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: string }>;
  } | null>(null);
  const [isInstalledPwa, setIsInstalledPwa] = useState(false);
  const [mobileModalOpen, setMobileModalOpen] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const showToast = useCallback((msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ type, msg });
    window.setTimeout(() => setToast(null), 4200);
  }, []);

  const apiFetch = useCallback(
    async (url: string, opts: RequestInit = {}) => {
      const headers = new Headers(opts.headers || {});
      if (authToken && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${authToken}`);
      }
      if (!(opts.body instanceof FormData) && opts.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(resolveApiUrl(url), {
        ...opts,
        headers,
        credentials: ACCOUNT_FEATURES_ENABLED ? 'include' : 'omit',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erro HTTP ${res.status}`);
      }
      return data;
    },
    [authToken],
  );

  // Listen to OS/browser dark mode preference & sync <html> class
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else mq.removeListener(onChange);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', effectiveDark);
  }, [effectiveDark]);

  // PWA install & Online/Offline listeners
  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalledPwa(isStandalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as unknown as typeof deferredInstallPrompt);
    };
    const onInstalled = () => {
      setIsInstalledPwa(true);
      setDeferredInstallPrompt(null);
    };
    const onOnline = () => {
      setIsOnline(true);
      if (ACCOUNT_FEATURES_ENABLED) flushOfflineSyncQueue(authToken);
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [authToken]);

  const loadOfflineCache = useCallback(async () => {
    try {
      const items = await getOfflineBooks();
      setOfflineBooks(items);
    } catch {
      // ignore idb unavailable
    }
  }, []);

  const refreshAllData = useCallback(async () => {
    try {
      const [statusData, catData, sumData] = await Promise.all([
        apiFetch('/api/auth/status'),
        apiFetch('/api/categories'),
        apiFetch('/api/library/summary'),
      ]);
      setUser(ACCOUNT_FEATURES_ENABLED ? statusData.user : null);
      setNeedsAdminBootstrap(ACCOUNT_FEATURES_ENABLED && Boolean(statusData.needsAdminBootstrap));
      setHasEnvAdminPasscode(ACCOUNT_FEATURES_ENABLED && Boolean(statusData.hasEnvAdminPasscode));
      setPlans(statusData.plans || []);
      const pro = (statusData.plans || []).find((p: PlanConfig) => p.id === 'pro');
      if (pro) {
        setEditingPlan(pro);
        setPlanFeaturesText((pro.features || []).join('\n'));
      }
      setCategories(catData.categories || []);
      setSummary({
        continueReading: sumData.continueReading || [],
        myPublications: sumData.myPublications || [],
        favorites: sumData.favorites || [],
        recommendations: sumData.recommendations || [],
      });
    } catch {
      // offline fallback
    }
    loadOfflineCache();
  }, [apiFetch, loadOfflineCache]);

  const fetchPublications = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (selectedCategory !== 'Todas') params.set('category', selectedCategory);
      if (selectedGenre !== 'Todos') params.set('genre', selectedGenre);
      if (selectedModeFilter !== 'all') params.set('reading_mode', selectedModeFilter);
      params.set('sort', sortBy);
      const data = await apiFetch(`/api/publications?${params.toString()}`);
      setPublications(data.publications || []);
    } catch {
      // fallback to offline books if offline
      if (!navigator.onLine) {
        setPublications(offlineBooks.map((b) => b.publication));
      }
    }
  }, [apiFetch, searchQuery, selectedCategory, selectedGenre, selectedModeFilter, sortBy, offlineBooks]);

  useEffect(() => {
    refreshAllData();
  }, [refreshAllData]);

  useEffect(() => {
    fetchPublications();
  }, [fetchPublications]);

  useEffect(() => {
    if (ACCOUNT_FEATURES_ENABLED) return;
    let active = true;

    const loadSampleBooks = async () => {
      setSampleBooksLoading(true);
      try {
        const data = await apiFetch('/api/publications?sort=featured');
        if (!active) return;
        setSampleBooks((data.publications || []).filter((publication: Publication) => SAMPLE_BOOK_IDS.includes(publication.id)));
        setSampleBooksError(null);
      } catch (error) {
        if (!active) return;
        setSampleBooks([]);
        setSampleBooksError(error instanceof Error ? error.message : 'Erro inesperado ao carregar os livros de exemplo.');
      } finally {
        if (active) setSampleBooksLoading(false);
      }
    };

    void loadSampleBooks();
    return () => {
      active = false;
    };
  }, [apiFetch]);

  useEffect(() => {
    if (!inspectPub) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectPub(null);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [inspectPub]);

  const openBookInspector = async (pub: Publication) => {
    setInspectPub(pub);
    setInspectViewTarget(null);
    setInspectAutoSpin(false);
    setInspectDetailsOpen(false);
    try {
      const data = await apiFetch(`/api/publications/${pub.id}`);
      if (data?.publication) {
        setInspectPub((prev) => (prev && prev.id === pub.id ? { ...prev, ...data.publication } : prev));
      }
    } catch {
      // Keep cached publication details if offline
    }
  };

  // Open a publication in the 3D WebGL Reader
  const openInReader = async (pubId: string, overrideMode?: string) => {
    try {
      let pub: Publication;
      let pages: PublicationPage[];
      let savedPage = 1;
      try {
        const data = await apiFetch(`/api/publications/${pubId}`);
        pub = data.publication;
        pages = data.pages || [];
        if (data.progress?.current_page) savedPage = data.progress.current_page;
        if (data.progress?.reader_settings_json) {
          try {
            const parsedSettings = JSON.parse(data.progress.reader_settings_json);
            if (parsedSettings && typeof parsedSettings === 'object') {
              setCustomization((prev) => ({
                ...prev,
                fontFamily:
                  parsedSettings.fontFamily === 'sans' || parsedSettings.fontFamily === 'mono'
                    ? parsedSettings.fontFamily
                    : prev.fontFamily,
                fontSize: typeof parsedSettings.fontSize === 'number' ? parsedSettings.fontSize : prev.fontSize,
                marginScale:
                  typeof parsedSettings.marginScale === 'number' ? parsedSettings.marginScale : prev.marginScale,
                paperTexture:
                  typeof parsedSettings.paperTexture === 'number' ? parsedSettings.paperTexture : prev.paperTexture,
                shadowIntensity:
                  typeof parsedSettings.shadowIntensity === 'number'
                    ? parsedSettings.shadowIntensity
                    : prev.shadowIntensity,
                curvature: typeof parsedSettings.curvature === 'number' ? parsedSettings.curvature : prev.curvature,
                turnSpeed: typeof parsedSettings.turnSpeed === 'number' ? parsedSettings.turnSpeed : prev.turnSpeed,
                soundEnabled:
                  typeof parsedSettings.soundEnabled === 'boolean'
                    ? parsedSettings.soundEnabled
                    : prev.soundEnabled,
              }));
            }
          } catch {
            // ignore
          }
        }
      } catch {
        const off = offlineBooks.find((b) => b.id === pubId);
        if (!off) throw new Error('Publicação indisponível offline. Salve-a para leitura offline antes.');
        pub = off.publication;
        pages = off.pages;
      }

      const rawMode = overrideMode || pub.reading_mode || 'magazine';
      const mode = rawMode === 'kindle' ? 'magazine' : rawMode;
      const modeMeta = APP_CONFIG.readingModes.find((m) => m.id === mode);
      const isSingle = Boolean(modeMeta?.singlePage) || window.innerWidth <= 700;
      const isRtl = Boolean(modeMeta?.rtl);
      const startIdx = getStartSpreadIndex(savedPage, isSingle, isRtl);

      setReaderPub(pub);
      setReaderPages(pages);
      setReaderMode(mode);
      setReaderPageRatio(getReaderPageRatio(mode));
      setSpreadIndex(startIdx);
      setReaderCoverView('front-closed');
      setIsFullscreen(true);
      setReaderOpen(true);
      setEditingPageMode(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao abrir publicação.', 'err');
    }
  };

  // Responsive auto-pagination: if content exceeds one sheet at current viewport ratio & font settings, spill seamlessly onto the next sheet
  const visualPages = useMemo(
    () => paginatePagesForViewport(readerPages, customization, readerMode, readerPageRatio),
    [readerPages, customization, readerMode, readerPageRatio],
  );
  const activeReaderMode = APP_CONFIG.readingModes.find((m) => m.id === readerMode);
  const readerIsSingle = Boolean(activeReaderMode?.singlePage) || isCompactReaderViewport;
  const readerIsRtl = Boolean(activeReaderMode?.rtl);
  const previousReaderSingleRef = useRef(readerIsSingle);
  useEffect(() => {
    if (previousReaderSingleRef.current !== readerIsSingle) {
      const currentPageIndex = getCurrentPageIndex(spreadIndex, previousReaderSingleRef.current, readerIsRtl);
      setSpreadIndex(
        readerIsSingle
          ? currentPageIndex
          : getStartSpreadIndex(currentPageIndex + 1, false, readerIsRtl),
      );
      previousReaderSingleRef.current = readerIsSingle;
    }
  }, [readerIsSingle, readerIsRtl, spreadIndex]);
  const currentReaderPageIndex = getCurrentPageIndex(spreadIndex, readerIsSingle, readerIsRtl);
  const currentReaderPageNumber =
    visualPages[currentReaderPageIndex]?.page_number ?? currentReaderPageIndex + 1;
  const lastReaderSpreadIndex = getLastSpreadIndex(visualPages.length, readerIsSingle, readerIsRtl);

  // Clamp spreadIndex whenever responsive reflow changes visualPages count (e.g. rotating phone portrait <-> landscape)
  useEffect(() => {
    if (!visualPages.length) return;
    const lastValid = getLastSpreadIndex(visualPages.length, readerIsSingle, readerIsRtl);
    if (spreadIndex > lastValid) {
      setSpreadIndex(lastValid);
    }
  }, [visualPages.length, spreadIndex, readerIsSingle, readerIsRtl]);

  // Save reading progress whenever spreadIndex changes inside reader
  const handleSpreadChange = useCallback(
    async (nextIdx: number) => {
      setSpreadIndex(nextIdx);
      if (!readerPub) return;
      const modeMeta = APP_CONFIG.readingModes.find((m) => m.id === readerMode);
      const currentPageIndex = getCurrentPageIndex(
        nextIdx,
        Boolean(modeMeta?.singlePage),
        Boolean(modeMeta?.rtl),
      );
      const currentPage = visualPages[currentPageIndex]?.sourcePageNumber ?? currentPageIndex + 1;
      const total = Math.max(1, readerPages.length);
      if (!navigator.onLine || !user) {
        await queueOfflineProgress(readerPub.id, currentPage, total, customization);
        return;
      }
      try {
        await apiFetch(`/api/publications/${readerPub.id}/progress`, {
          method: 'PUT',
          body: JSON.stringify({ currentPage, totalPages: total, readerSettings: customization }),
        });
      } catch {
        await queueOfflineProgress(readerPub.id, currentPage, total, customization);
      }
    },
    [readerPub, readerPages.length, visualPages, readerMode, user, customization, apiFetch],
  );

  // Sync native browser fullscreen exit (ESC)
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setSiteFullscreen(active);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard navigation in 3D Reader
  useEffect(() => {
    if (!readerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (editingPageMode) return;
      if (e.key === 'Escape') {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
        else if (isFullscreen) setIsFullscreen(false);
        else setReaderOpen(false);
      } else if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((d) => !d);
      } else if (e.key === 'f' || e.key === 'F') {
        setIsFullscreen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readerOpen, editingPageMode, isFullscreen]);

  const toggleFullscreen = () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    if (next) {
      const target = readerContainerRef.current || document.documentElement;
      target.requestFullscreen?.().catch(() => undefined);
    } else if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => undefined);
    }
  };

  const toggleSiteFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement
        .requestFullscreen?.()
        .then(() => setSiteFullscreen(true))
        .catch(() => {
          setSiteFullscreen((v) => !v);
        });
    } else {
      document.exitFullscreen?.().then(() => setSiteFullscreen(false)).catch(() => {
        setSiteFullscreen(false);
      });
    }
  };

  // ---- AUTH HANDLERS ----
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ACCOUNT_FEATURES_ENABLED) return;
    setAuthMsg(null);
    try {
      if (authView === 'login') {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: authForm.email, password: authForm.password }),
        });
        setUser(res.user);
        setAuthToken(res.token);
        setAuthModalOpen(false);
        showToast(`Bem-vindo(a), ${res.user.name}!`);
        refreshAllData();
      } else if (authView === 'register') {
        const res = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            name: authForm.name,
            email: authForm.email,
            password: authForm.password,
            lgpdAccepted: authForm.lgpdAccepted,
          }),
        });
        setUser(res.user);
        setAuthToken(res.token);
        setAuthModalOpen(false);
        showToast('Conta criada com sucesso!');
        refreshAllData();
      } else if (authView === 'admin-setup') {
        const res = await apiFetch('/api/auth/admin-bootstrap', {
          method: 'POST',
          body: JSON.stringify({
            name: authForm.name,
            email: authForm.email,
            password: authForm.password,
            passcode: authForm.adminPasscode,
          }),
        });
        setUser(res.user);
        setAuthToken(res.token);
        setNeedsAdminBootstrap(false);
        setAuthModalOpen(false);
        showToast('Conta administradora configurada!');
        refreshAllData();
      } else if (authView === 'forgot') {
        if (forgotStep === 'email') {
          const res = await apiFetch('/api/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ email: authForm.email }),
          });
          setForgotStep('code');
          setAuthMsg({
            type: 'info',
            text: res.previewResetCode
              ? `${res.message} Código: ${res.previewResetCode}`
              : res.message,
          });
        } else {
          const res = await apiFetch('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({
              email: authForm.email,
              code: authForm.resetCode,
              newPassword: authForm.newPassword,
            }),
          });
          setAuthMsg({ type: 'info', text: res.message });
          setAuthView('login');
          setForgotStep('email');
        }
      }
    } catch (err) {
      setAuthMsg({ type: 'error', text: err instanceof Error ? err.message : 'Erro na autenticação.' });
    }
  };

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
    setAuthToken(null);
    if (activeTab === 'admin') setActiveTab('home');
    showToast('Sessão encerrada.');
    refreshAllData();
  };

  // ---- UPLOAD HANDLER ----
  const handleFileUpload = async (file: File) => {
    if (!ACCOUNT_FEATURES_ENABLED) {
      showToast('O envio de arquivos está temporariamente desativado.', 'err');
      return;
    }
    if (!user) {
      setAuthView('login');
      setAuthModalOpen(true);
      showToast('Faça login para enviar arquivos para sua biblioteca.', 'err');
      return;
    }
    setUploadBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (uploadMeta.title) fd.append('title', uploadMeta.title);
      if (uploadMeta.author) fd.append('author', uploadMeta.author);
      if (uploadMeta.category) fd.append('category', uploadMeta.category);
      if (uploadMeta.genre) fd.append('genre', uploadMeta.genre);
      if (uploadMeta.readingMode) fd.append('readingMode', uploadMeta.readingMode);
      fd.append('visibility', uploadMeta.visibility);

      const res = await apiFetch('/api/publications/upload', { method: 'POST', body: fd });
      showToast(`"${res.publication.title}" convertido (${res.pageCount} páginas) e pronto para leitura 3D!`);
      setUploadMeta({ title: '', author: '', category: '', genre: 'Educação', readingMode: '', visibility: 'private' });
      await Promise.all([refreshAllData(), fetchPublications()]);
      openInReader(res.publication.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao enviar arquivo.', 'err');
    } finally {
      setUploadBusy(false);
    }
  };

  // ---- AI STUDIO HANDLERS ----
  const handleGenerateAiStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ACCOUNT_FEATURES_ENABLED) return;
    if (!user) {
      setAuthView('login');
      setAuthModalOpen(true);
      return;
    }
    setAiWorking(true);
    setAiStatusBanner('A IA está compondo enredo, bíblia visual de personagens, capítulos, ilustrações e capa...');
    try {
      const res = await apiFetch('/api/ai/generate-story', {
        method: 'POST',
        body: JSON.stringify(aiStudioForm),
      });
      setAiResultPub(res.publication);
      setAiStatusBanner(null);
      showToast(`Obra "${res.publication.title}" gerada com sucesso!`);
      refreshAllData();
      fetchPublications();
    } catch (err) {
      setAiStatusBanner(null);
      showToast(err instanceof Error ? err.message : 'Erro ao gerar história.', 'err');
    } finally {
      setAiWorking(false);
    }
  };

  const handleContinueStoryInReader = async () => {
    if (!readerPub) return;
    setAiWorking(true);
    try {
      const res = await apiFetch(`/api/ai/continue-story/${readerPub.id}`, {
        method: 'POST',
        body: JSON.stringify({ instruction: aiContinueInput, numNewPages: 2 }),
      });
      setReaderPages(res.pages);
      setAiContinueInput('');
      showToast(`${res.addedCount} novas páginas geradas mantendo consistência!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao continuar história.', 'err');
    } finally {
      setAiWorking(false);
    }
  };

  const handleRegenerateCurrentPage = async () => {
    if (!readerPub) return;
    const sourceNum =
      visualPages[currentReaderPageIndex]?.sourcePageNumber ?? readerPages[currentReaderPageIndex]?.page_number;
    const current = readerPages.find((p) => p.page_number === sourceNum);
    if (!current) return;
    setAiWorking(true);
    try {
      const res = await apiFetch(`/api/ai/regenerate-page/${readerPub.id}/${current.page_number}`, {
        method: 'POST',
        body: JSON.stringify({ refinement: 'Aprimore os diálogos, descrição sensorial e detalhe da ilustração.' }),
      });
      setReaderPages((prev) => prev.map((p) => (p.page_number === current.page_number ? res.page : p)));
      showToast('Página regenerada mantendo a bíblia dos personagens!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao regenerar página.', 'err');
    } finally {
      setAiWorking(false);
    }
  };

  const handleSaveManualPageEdit = async () => {
    if (!readerPub) return;
    const sourceNum =
      visualPages[currentReaderPageIndex]?.sourcePageNumber ?? readerPages[currentReaderPageIndex]?.page_number;
    const current = readerPages.find((p) => p.page_number === sourceNum);
    if (!current) return;
    try {
      const res = await apiFetch(`/api/publications/${readerPub.id}/pages/${current.page_number}`, {
        method: 'PUT',
        body: JSON.stringify(pageEditDraft),
      });
      setReaderPages((prev) => prev.map((p) => (p.page_number === current.page_number ? res.page : p)));
      setEditingPageMode(false);
      showToast('Página salva com sucesso.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar página.', 'err');
    }
  };

  // ---- FAVORITE, OFFLINE, SHARE & REPORT ----
  const handleToggleFavorite = async (pubId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!ACCOUNT_FEATURES_ENABLED) return;
    if (!user) {
      setAuthView('login');
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiFetch(`/api/publications/${pubId}/favorite`, { method: 'POST' });
      setInspectPub((prev) =>
        prev && prev.id === pubId
          ? {
              ...prev,
              is_favorited: res.favorited ? 1 : 0,
              favorites_count: Math.max(0, prev.favorites_count + (res.favorited ? 1 : -1)),
            }
          : prev,
      );
      showToast(res.favorited ? 'Adicionado aos favoritos.' : 'Removido dos favoritos.');
      refreshAllData();
      fetchPublications();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao favoritar.', 'err');
    }
  };

  const handleSaveOffline = async (pubId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      const data = await apiFetch(`/api/publications/${pubId}`);
      await saveBookOffline(data.publication, data.pages || []);
      await loadOfflineCache();
      showToast(`"${data.publication.title}" salvo para leitura offline no dispositivo.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar offline.', 'err');
    }
  };

  const handleShare = async (pub: Publication, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const shareUrl = `${window.location.origin}/?obra=${pub.id}`;
    if (navigator.share) {
      navigator.share({ title: pub.title, text: pub.synopsis, url: shareUrl }).catch(() => undefined);
    } else {
      await navigator.clipboard?.writeText(shareUrl).catch(() => undefined);
      showToast('Link da publicação copiado para a área de transferência.');
    }
  };

  // Deep-link ?obra=<id>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const obra = params.get('obra');
    if (obra) openInReader(obra);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- ADMIN FETCHERS ----
  const loadAdminData = useCallback(async () => {
    if (!user || user.role !== 'admin') return;
    try {
      const [ov, us, pb, rp] = await Promise.all([
        apiFetch('/api/admin/overview'),
        apiFetch('/api/admin/users'),
        apiFetch('/api/admin/publications'),
        apiFetch('/api/admin/reports'),
      ]);
      setAdminOverview(ov);
      setAdminUsers(us.users || []);
      setAdminPubs(pb.publications || []);
      setAdminReports(rp.reports || []);
    } catch {
      // ignore
    }
  }, [user, apiFetch]);

  useEffect(() => {
    if (activeTab === 'admin') loadAdminData();
  }, [activeTab, loadAdminData]);

  const paidPlan = useMemo(() => plans.find((p) => p.id === 'pro') || plans[1], [plans]);
  const hasAiAccess = useMemo(() => {
    if (!user) return false;
    if (user.role === 'admin') return true;
    const myPlan = plans.find((p) => p.id === user.plan);
    return Boolean(myPlan?.allowAiStudio);
  }, [user, plans]);

  const activeTheme = useMemo(() => resolveActiveTheme(effectiveDark), [effectiveDark]);

  const renderPublicationCard = (pub: Publication, _compact = false) => {
    const isOffline = offlineBooks.some((b) => b.id === pub.id);
    const modeLabel = APP_CONFIG.readingModes.find((m) => m.id === pub.reading_mode)?.label || pub.reading_mode;
    const handleBookPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch') return;
      const el = e.currentTarget.querySelector('.book-3d-card') as HTMLElement | null;
      const shadowEl = e.currentTarget.querySelector('.book-shelf-shadow') as HTMLElement | null;
      if (!el) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
      el.classList.add('is-interacting');
      el.style.setProperty('--book-rx', `${(-ny * 15).toFixed(2)}deg`);
      el.style.setProperty('--book-ry', `${(nx * 22 - 4).toFixed(2)}deg`);
      el.style.setProperty('--book-lift', '-16px');
      el.style.setProperty('--book-z', '40px');
      el.style.setProperty('--sheen-x', `${((nx + 0.5) * 100).toFixed(1)}%`);
      el.style.setProperty('--sheen-y', `${((ny + 0.5) * 100).toFixed(1)}%`);
      el.style.setProperty('--sheen-op', '1');
      if (shadowEl) {
        shadowEl.style.setProperty('--shadow-x', `${(-nx * 16).toFixed(1)}px`);
      }
    };
    const handleBookPointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
      const el = e.currentTarget.querySelector('.book-3d-card') as HTMLElement | null;
      const shadowEl = e.currentTarget.querySelector('.book-shelf-shadow') as HTMLElement | null;
      if (el) {
        el.classList.remove('is-interacting');
        el.style.removeProperty('--book-rx');
        el.style.removeProperty('--book-ry');
        el.style.removeProperty('--book-lift');
        el.style.removeProperty('--book-z');
        el.style.removeProperty('--sheen-op');
      }
      if (shadowEl) {
        shadowEl.style.removeProperty('--shadow-x');
      }
    };

    return (
      <article key={pub.id} className="group flex flex-col">
        {/* 3D Floating Movie-Poster Physical Book Cover */}
        <div
          role="button"
          tabIndex={0}
          aria-label={`Inspecionar livro 3D: ${pub.title}`}
          onClick={() => openBookInspector(pub)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openBookInspector(pub);
            }
          }}
          onPointerMove={handleBookPointerMove}
          onPointerLeave={handleBookPointerLeave}
          className="book-shelf-stage cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9A3412] rounded-xl pt-2 pb-1 px-1"
        >
          <div className="book-3d-card aspect-[2/3] w-full">
            {/* 3D Physical Spine, Fore-edge Page Stack & Bottom Paper Thickness */}
            <div className="book-3d-spine rounded-l-[3px]" aria-hidden="true" />
            <div className="book-3d-foreedge" aria-hidden="true" />
            <div className="book-3d-bottom-pages" aria-hidden="true" />

            {/* Front Hardcover Face: ONLY Cover Art + Essential Front Details */}
            <div className="book-3d-front w-full h-full rounded-r-lg rounded-l-[3px] overflow-hidden bg-stone-900">
              {pub.cover_url ? (
                <img
                  src={pub.cover_url}
                  alt={pub.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-5 bg-gradient-to-br from-[#241B17] via-[#1C1613] to-[#110D0B] text-stone-100 text-center border border-amber-500/20">
                  <BookOpen className="w-9 h-9 mb-3 text-amber-400/80" />
                  <span className="font-display text-2xl leading-tight">{pub.title}</span>
                  <span className="mt-2 text-xs text-stone-400">{pub.author}</span>
                </div>
              )}

              {/* Subtle Spine Hinge Groove */}
              <div
                className="absolute inset-y-0 left-0 w-4 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(255,255,255,0.22) 0%, rgba(0,0,0,0.45) 35%, rgba(255,255,255,0.08) 60%, transparent 100%)',
                }}
              />

              {/* Top & Bottom Editorial Scrims */}
              <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/65 via-black/25 to-transparent pointer-events-none" />
              <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/92 via-black/55 to-transparent pointer-events-none" />

              {/* Specular Glossy Light Sweep Following Mouse */}
              <div className="book-3d-sheen" aria-hidden="true" />

              {/* Minimal Top Cover Info */}
              <div className="absolute top-3 left-4 right-3 flex items-center justify-between text-[11px] font-medium text-white/85 pointer-events-none">
                <span className="truncate">
                  {pub.category} · {modeLabel}
                </span>
                <span className="font-mono-tabular shrink-0">{pub.page_count} pág</span>
              </div>

              {/* Minimal Bottom Front Cover Info (Title + Author) */}
              <div className="absolute bottom-3.5 left-4 right-3.5 pointer-events-none">
                <h3 className="font-display text-xl sm:text-[22px] font-semibold leading-[1.12] text-white line-clamp-2 drop-shadow-sm">
                  {pub.title}
                </h3>
                <div className="mt-1 flex items-center justify-between gap-2 text-xs text-stone-300">
                  <span className="truncate">{pub.author}</span>
                  <span className="text-[11px] text-amber-300/90 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    Girar 3D
                  </span>
                </div>
              </div>

              {pub.progress_percent ? (
                <div className="absolute bottom-0 inset-x-0 h-1 bg-black/40">
                  <div className="h-full bg-[#EA580C]" style={{ width: `${pub.progress_percent}%` }} />
                </div>
              ) : null}
            </div>
          </div>
          <div className="book-shelf-shadow" aria-hidden="true" />
        </div>

        {/* Clean Unboxed Action Strip Below the Book Shadow */}
        <div className="flex items-center justify-between px-1.5 pt-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openInReader(pub.id);
            }}
            className="text-xs font-semibold text-[#9A3412] dark:text-[#EA580C] hover:underline whitespace-nowrap cursor-pointer"
          >
            Ler em 3D
          </button>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              title="Inspecionar e girar livro 3D"
              onClick={(e) => {
                e.stopPropagation();
                openBookInspector(pub);
              }}
              className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-stone-200 transition-colors cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            {ACCOUNT_FEATURES_ENABLED && (
              <button
                type="button"
                title="Salvar offline"
                onClick={(e) => handleSaveOffline(pub.id, e)}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  isOffline ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
            {ACCOUNT_FEATURES_ENABLED && (
              <button
                type="button"
                title="Favoritar"
                onClick={(e) => handleToggleFavorite(pub.id, e)}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  pub.is_favorited ? 'text-[#9A3412] dark:text-[#EA580C]' : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${pub.is_favorited ? 'fill-current' : ''}`} />
              </button>
            )}
            <button
              type="button"
              title="Compartilhar"
              onClick={(e) => handleShare(pub, e)}
              className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-stone-200 transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Denunciar / Direitos Autorais"
              onClick={(e) => {
                e.stopPropagation();
                setReportTarget(pub);
              }}
              className="p-1.5 rounded-lg text-stone-400 hover:text-red-700 dark:hover:text-red-400 transition-colors cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </article>
    );
  };

  const tutorialSteps = [
    {
      title: '01. Envie Qualquer Formato de Leitura',
      body: 'Arraste PDFs (com texto ou imagens escaneadas), EPUB, DOCX, CBZ de quadrinhos, HTML ou TXT em "Minha Biblioteca". O backend verifica assinaturas de segurança, extrai texto, capítulos, imagens embutidas e gera a capa preservando o arquivo original.',
      actionLabel: 'Ir para Upload',
      action: () => setActiveTab('library'),
    },
    {
      title: '02. Segure e Vire a Folha em Física 3D Real',
      body: 'Clique ou toque no canto superior, meio ou inferior direito de qualquer página no Leitor 3D e arraste em direção à lombada. A folha de papel deforma com curvatura cônica natural, sombra dinâmica na página oposta e som sutil de papel.',
      actionLabel: 'Testar Virada 3D Agora',
      action: () => {
        if (publications[0]) openInReader(publications[0].id);
      },
    },
    {
      title: '03. Modos de Revista, Livro, Mangá e Tela Cheia',
      body: 'Alterne instantaneamente entre Revista em 2 páginas preenchendo a tela, Livro Físico 3D com lombada, Mangá (leitura da direita para a esquerda), Gibi/HQ e Documento Original preservado.',
      actionLabel: 'Abrir Guia Oficial no Leitor',
      action: () => openInReader('pub_manual_leitura_universal', 'magazine'),
    },
    {
      title: '04. Crie Livros, Mangás e HQs com IA',
      body: 'Assinantes do plano pago configurado no Painel Admin podem descrever uma ideia e gerar enredo, bíblia visual consistente dos personagens, capítulos, falas, quadros ilustrados e capa — podendo continuar ou regenerar páginas sem perder nada.',
      actionLabel: 'Conhecer Estúdio IA',
      action: () => setActiveTab('ai-studio'),
    },
    {
      title: '05. Tema Claro, Escuro ou Automático do Sistema',
      body: 'Use o tema editorial único nos modos Claro, Escuro ou Automático (seguindo o tema do seu dispositivo) e ajuste tipografia, curvatura 3D da folha, margens e áudio realista na aba Personalização.',
      actionLabel: 'Abrir Personalização',
      action: () => setActiveTab('customize'),
    },
    {
      title: '06. Baixar e Instalar o APK no Android',
      body: 'O ReadingLibrary.apk não aparece sozinho no app Arquivos. No celular, abra a página do GitHub Actions pelo botão abaixo, entre na execução mais recente com status Success, role até Artifacts e baixe ReadingLibrary-Android-APK. O download é um ZIP: encontre-o em Arquivos > Downloads, extraia-o e toque em ReadingLibrary.apk para instalar. Se não houver Artifact, a compilação falhou.',
      actionLabel: 'Abrir GitHub Actions e Baixar APK',
      action: () => {
        window.open('https://github.com/rehkkj/ReadingLibrary/actions', '_blank', 'noopener,noreferrer');
      },
    },
  ];
  const visibleTutorialSteps = tutorialSteps.filter(
    (step) =>
      (ACCOUNT_FEATURES_ENABLED ||
        (step.title !== '01. Envie Qualquer Formato de Leitura' &&
          step.title !== '04. Crie Livros, Mangás e HQs com IA')) &&
      (!isNativeApp || step.title !== '06. Baixar e Instalar o APK no Android'),
  );
  const desktopNavTabs = [
    ['home', 'Início'],
    ['explore', 'Explorar'],
    ['library', 'Minha Biblioteca'],
    ['ai-studio', 'Criar com IA'],
    ['customize', 'Personalização'],
  ] as const;
  const visibleDesktopNavTabs = desktopNavTabs.filter(
    ([tab]) => ACCOUNT_FEATURES_ENABLED || tab !== 'ai-studio',
  );
  const mobileNavTabs = ACCOUNT_FEATURES_ENABLED
    ? ([
        ['home', 'Início', Home],
        ['explore', 'Explorar', Compass],
        ['library', 'Biblioteca', Library],
        ['ai-studio', 'Criar IA', Sparkles],
        ['profile', 'Perfil', User],
      ] as const)
    : ([
        ['home', 'Início', Home],
        ['explore', 'Explorar', Compass],
        ['library', 'Biblioteca', Library],
        ['customize', 'Tema', Settings],
        ['tutorial', 'Ajuda', HelpCircle],
      ] as const);

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#F7F4EE] text-[#1C1917] dark:bg-[#12100E] dark:text-[#F5F2EB] paper-grain pb-20 md:pb-0">
      {/* TOP BAR (Full-width 3-zone contract, zero pills) */}
      <header
        className="sticky top-0 z-30 w-full bg-[#F7F4EE]/95 dark:bg-[#12100E]/95 border-b border-stone-200 dark:border-stone-800"
        style={isNativeApp ? { paddingTop: 'env(safe-area-inset-top)' } : undefined}
      >
        <div className="w-full px-4 sm:px-8 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setActiveTab(isNativeApp ? 'library' : 'home')}
            className="font-display text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            ReadingLibrary
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600 dark:text-stone-300">
            {visibleDesktopNavTabs.map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  activeTab === tab
                    ? 'border-[#9A3412] text-stone-900 dark:border-[#EA580C] dark:text-white font-semibold'
                    : 'border-transparent hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={cycleThemeMode}
              title={`Aparência: ${
                customization.themeMode === 'system'
                  ? 'Sistema'
                  : customization.themeMode === 'light'
                    ? 'Claro'
                    : 'Escuro'
              } (clique para alternar)`}
              className="px-2.5 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {customization.themeMode === 'system' ? (
                <Monitor className="w-3.5 h-3.5" />
              ) : customization.themeMode === 'light' ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {customization.themeMode === 'system'
                  ? 'Sistema'
                  : customization.themeMode === 'light'
                    ? 'Claro'
                    : 'Escuro'}
              </span>
            </button>
            <button
              type="button"
              onClick={toggleSiteFullscreen}
              title={siteFullscreen ? 'Sair da tela inteira' : 'Tela inteira'}
              className="px-2.5 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {siteFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{siteFullscreen ? 'Janela' : 'Tela Inteira'}</span>
            </button>
            {ACCOUNT_FEATURES_ENABLED &&
              (user ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('profile')}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#1C1917] text-[#F7F4EE] dark:bg-[#F5F2EB] dark:text-[#12100E] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {user.role === 'admin' ? 'Perfil & Admin' : user.name.split(' ')[0]}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAuthView(needsAdminBootstrap ? 'admin-setup' : 'login');
                    setAuthModalOpen(true);
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#9A3412] text-white hover:bg-[#7C2D12] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {needsAdminBootstrap ? 'Configurar Conta' : 'Entrar'}
                </button>
              ))}
          </div>
        </div>
      </header>

      {/* OFFLINE BANNER */}
      {!isOnline && (
        <div className="bg-amber-900 text-amber-50 text-xs py-2 px-4 text-center flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            {ACCOUNT_FEATURES_ENABLED
              ? 'Modo Offline ativo — suas obras baixadas permanecem disponíveis e o progresso será sincronizado ao reconectar.'
            : 'Sem conexão com o servidor. Os livros públicos podem ficar indisponíveis até a reconexão.'}
          </span>
        </div>
      )}

      {/* MAIN WORKSPACE */}
      <main className="flex-1 w-full px-4 sm:px-8 py-8">
        {/* ==================== HOME ==================== */}
        {activeTab === 'home' && (
          <div className="space-y-14">
            {/* Editorial Split Hero */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-between bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-8 lg:p-10">
                <div className="space-y-5">
                  <p className="text-xs uppercase tracking-widest text-stone-500 dark:text-stone-400">
                    {ACCOUNT_FEATURES_ENABLED ? 'Acervo Universal · Física 3D Tátil · Estúdio IA' : 'Leitura aberta · Livros de exemplo'}
                  </p>
                  <h1 className="font-display text-4xl sm:text-5xl font-semibold leading-[1.08] text-stone-900 dark:text-stone-50">
                    A sensação de segurar e virar cada página, em qualquer formato.
                  </h1>
                  <p className="text-base leading-relaxed text-stone-600 dark:text-stone-300 max-w-xl">
                    {ACCOUNT_FEATURES_ENABLED
                      ? 'Envie PDFs, EPUBs, DOCX, mangás em CBZ, revistas ou textos e leia em um motor tridimensional com curvatura real de papel, múltiplos modos de leitura, sincronização na nuvem e criação guiada por IA.'
                      : 'Explore o catálogo e leia os livros de exemplo sem criar uma conta. Abra uma publicação para experimentar os modos de leitura e a virada de páginas em 3D.'}
                  </p>
                </div>

                <div className="pt-8 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const target = summary.continueReading[0] || publications[0];
                      if (target) openInReader(target.id);
                    }}
                    className="px-5 py-3 text-sm font-semibold rounded-lg bg-[#9A3412] text-white hover:bg-[#7C2D12] transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" />
                    Abrir Leitor 3D
                  </button>
                  {ACCOUNT_FEATURES_ENABLED && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('library')}
                      className="px-5 py-3 text-sm font-semibold rounded-lg border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      Enviar Arquivo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('tutorial')}
                    className="px-4 py-3 text-sm font-medium text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <HelpCircle className="w-4 h-4" />
                    Tutorial Interativo
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-stone-200 dark:border-stone-800 min-h-[320px]">
                <img
                  src={APP_CONFIG.heroImage}
                  alt="Livro físico aberto sobre mesa de pedra travertino"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                <div className="absolute bottom-6 left-6 right-6 text-white">
                  <div className="text-xs uppercase tracking-widest text-stone-300 mb-1">
                    Destaque da Edição · Motor WebGL 3D
                  </div>
                  <div className="font-display text-2xl font-semibold">
                    Puxe os cantos, sinta a resistência do papel e escolha seu modo de leitura.
                  </div>
                </div>
              </div>
            </section>

            {/* Continuar Lendo */}
            {summary.continueReading.length > 0 && (
              <section className="space-y-5">
                <div className="flex items-end justify-between border-b border-stone-200 dark:border-stone-800 pb-3">
                  <div>
                    <h2 className="font-display text-3xl font-semibold">Continuar Lendo</h2>
                    <p className="text-sm text-stone-500 dark:text-stone-400">
                      Progresso sincronizado automaticamente entre navegador e celular.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {summary.continueReading.slice(0, 4).map((p) => renderPublicationCard(p, true))}
                </div>
              </section>
            )}

            {/* Destaques */}
            <section className="space-y-5">
              <div className="flex items-end justify-between border-b border-stone-200 dark:border-stone-800 pb-3">
                <div>
                  <h2 className="font-display text-3xl font-semibold">Publicações em Destaque</h2>
                  <p className="text-sm text-stone-500 dark:text-stone-400">
                    Livros, mangás RTL, revistas de arquitetura e obras interativas selecionadas.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('explore')}
                  className="text-sm font-medium text-[#9A3412] dark:text-[#EA580C] hover:underline whitespace-nowrap cursor-pointer"
                >
                  Explorar todo o catálogo
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {publications.slice(0, 4).map((p) => renderPublicationCard(p))}
              </div>
            </section>

            {/* Categorias & Gêneros */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-4">
                <h2 className="font-display text-2xl font-semibold">Categorias &amp; Formatos</h2>
                <p className="text-sm text-stone-600 dark:text-stone-400">
                  Navegue por formato ou gênero literário para abrir instantaneamente no modo ideal.
                </p>
                <div className="flex flex-wrap gap-2">
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat.name);
                        setActiveTab('explore');
                      }}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-900 hover:text-white dark:hover:bg-stone-100 dark:hover:text-stone-900 transition-colors cursor-pointer"
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
                <div className="pt-3 border-t border-stone-200 dark:border-stone-800">
                  <div className="text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2">Gêneros</div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                    {APP_CONFIG.genres.slice(1).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => {
                          setSelectedGenre(g);
                          setActiveTab('explore');
                        }}
                        className="text-stone-700 dark:text-stone-300 hover:text-[#9A3412] dark:hover:text-[#EA580C] underline-offset-4 hover:underline cursor-pointer"
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 space-y-5">
                <div className="flex items-end justify-between border-b border-stone-200 dark:border-stone-800 pb-3">
                  <h2 className="font-display text-2xl font-semibold">Recomendações &amp; Populares</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  {(summary.recommendations.length ? summary.recommendations : publications).slice(0, 2).map((p) =>
                    renderPublicationCard(p),
                  )}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ==================== EXPLORE ==================== */}
        {activeTab === 'explore' && (
          <div className="space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-stone-200 dark:border-stone-800 pb-6">
              <div>
                <h1 className="font-display text-4xl font-semibold">Explorar Catálogo Universal</h1>
                <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                  Pesquise por título, autor ou sinopse e filtre por formato, gênero e modo de leitura.
                </p>
              </div>
              <div className="relative w-full md:w-80">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar obra ou autor..."
                  className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917] focus:outline-none focus:ring-2 focus:ring-[#9A3412]"
                />
              </div>
            </div>

            {/* Filter Bar */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 p-1 bg-stone-200/70 dark:bg-stone-800/80 rounded-lg overflow-x-auto max-w-full">
                {['Todas', ...categories.map((c) => c.name)].map((catName) => (
                  <button
                    key={catName}
                    type="button"
                    onClick={() => setSelectedCategory(catName)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                      selectedCategory === catName
                        ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-sm'
                        : 'text-stone-600 dark:text-stone-300 hover:text-stone-900'
                    }`}
                  >
                    {catName}
                  </button>
                ))}
              </div>

              <select
                value={selectedGenre}
                onChange={(e) => setSelectedGenre(e.target.value)}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
              >
                {APP_CONFIG.genres.map((g) => (
                  <option key={g} value={g}>
                    Gênero: {g}
                  </option>
                ))}
              </select>

              <select
                value={selectedModeFilter}
                onChange={(e) => setSelectedModeFilter(e.target.value)}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
              >
                <option value="all">Modo: Todos</option>
                {APP_CONFIG.readingModes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
              >
                <option value="featured">Ordenar: Destaques</option>
                <option value="popular">Mais Populares</option>
                <option value="recent">Novidades</option>
              </select>
            </div>

            {publications.length === 0 ? (
              <div className="p-12 text-center border border-dashed border-stone-300 dark:border-stone-700 rounded-xl">
                <p className="text-stone-600 dark:text-stone-400">
                  Nenhuma publicação encontrada para os filtros selecionados.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {publications.map((p) => renderPublicationCard(p))}
              </div>
            )}
          </div>
        )}

        {/* ==================== MY LIBRARY & UNIVERSAL UPLOAD ==================== */}
        {activeTab === 'library' && (
          <div className="space-y-10">
            <section className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-[0.18em] text-stone-500">
                    {!user && !ACCOUNT_FEATURES_ENABLED ? 'Biblioteca de demonstração' : 'Seu acervo'}
                  </p>
                  <h1 className="font-display text-3xl font-semibold">
                    {!user && !ACCOUNT_FEATURES_ENABLED ? 'Livros de exemplo' : 'Minha Estante'}
                  </h1>
                  <p className="mt-1 text-sm text-stone-500">
                    {!user && !ACCOUNT_FEATURES_ENABLED
                      ? 'Leia estes três livros sem criar uma conta.'
                      : 'Suas publicações organizadas pelas capas.'}
                  </p>
                </div>
                <span className="font-mono-tabular text-sm text-stone-500">
                  {!user && !ACCOUNT_FEATURES_ENABLED ? sampleBooks.length : summary.myPublications.length} livros
                </span>
              </div>

              {!user ? (
                ACCOUNT_FEATURES_ENABLED ? (
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-stone-200 bg-[#FCFBF8] p-6 text-sm text-stone-600 dark:border-stone-800 dark:bg-[#1C1917] dark:text-stone-400">
                    <span>Entre na sua conta para ver e gerenciar sua estante.</span>
                    <button
                      type="button"
                      onClick={() => setAuthModalOpen(true)}
                      className="cursor-pointer rounded-lg bg-[#9A3412] px-4 py-2 text-xs font-semibold text-white"
                    >
                      Entrar
                    </button>
                  </div>
                ) : sampleBooksError ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                    Não foi possível carregar os livros de exemplo: {sampleBooksError}
                  </div>
                ) : sampleBooksLoading ? (
                  <div className="rounded-xl border border-dashed border-stone-300 p-10 text-center text-sm text-stone-500 dark:border-stone-700">
                    Carregando os livros de exemplo...
                  </div>
                ) : sampleBooks.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-300 p-10 text-center text-sm text-stone-500 dark:border-stone-700">
                    Os livros de exemplo não estão disponíveis no servidor.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8">
                    {sampleBooks.map((book) => renderPublicationCard(book))}
                  </div>
                )
              ) : summary.myPublications.length === 0 ? (
                <div className="rounded-xl border border-dashed border-stone-300 p-10 text-center text-sm text-stone-500 dark:border-stone-700">
                  Sua estante está vazia. Envie um livro ou crie uma obra com IA para começar.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8">
                  {summary.myPublications.map((pub) => {
                    const isOffline = offlineBooks.some((book) => book.id === pub.id);
                    return (
                      <article key={pub.id} className="group min-w-0">
                        <button
                          type="button"
                          onClick={() => openBookInspector(pub)}
                          aria-label={`Ver detalhes de ${pub.title}`}
                          className="relative block aspect-[2/3] w-full cursor-pointer overflow-hidden rounded-md bg-gradient-to-br from-[#3D2B23] to-[#171311] text-left shadow-md ring-1 ring-black/10 transition duration-200 hover:-translate-y-1 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A3412]"
                        >
                          {pub.cover_url ? (
                            <img
                              src={pub.cover_url}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full flex-col items-center justify-center p-3 text-center text-stone-100">
                              <BookOpen className="mb-3 h-7 w-7 text-amber-300" />
                              <span className="line-clamp-4 font-display text-base font-semibold">{pub.title}</span>
                              <span className="mt-2 line-clamp-2 text-[10px] text-stone-300">{pub.author}</span>
                            </div>
                          )}
                          <span className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-gradient-to-r from-black/50 to-transparent" />
                          {pub.progress_percent ? (
                            <span className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                              <span
                                className="block h-full bg-[#EA580C]"
                                style={{ width: `${pub.progress_percent}%` }}
                              />
                            </span>
                          ) : null}
                        </button>
                        <button
                          type="button"
                          onClick={() => openBookInspector(pub)}
                          className="mt-2 block h-9 w-full cursor-pointer text-left text-xs font-semibold leading-4 text-stone-800 hover:text-[#9A3412] dark:text-stone-100 dark:hover:text-[#EA580C]"
                          title={pub.title}
                        >
                          <span className="line-clamp-2">{pub.title}</span>
                        </button>
                        <p className="mt-0.5 truncate text-[10px] text-stone-500">
                          {pub.author} · {pub.page_count} pág.
                        </p>
                        <button
                          type="button"
                          onClick={() => openInReader(pub.id)}
                          className="mt-2 w-full cursor-pointer rounded-md bg-[#9A3412] px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-[#7C2D12]"
                        >
                          Ler
                        </button>
                        <div className="mt-1 flex items-center justify-between">
                          <button
                            type="button"
                            title={isOffline ? 'Salvo para leitura offline' : 'Salvar offline'}
                            aria-label={isOffline ? `Salvo offline: ${pub.title}` : `Salvar offline: ${pub.title}`}
                            onClick={(event) => handleSaveOffline(pub.id, event)}
                            className={`cursor-pointer p-1.5 ${isOffline ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-200'}`}
                          >
                            {isOffline ? <Check className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            title={pub.visibility === 'public' ? 'Tornar privada' : 'Publicar'}
                            aria-label={`${pub.visibility === 'public' ? 'Tornar privada' : 'Publicar'}: ${pub.title}`}
                            onClick={async () => {
                              const nextVis = pub.visibility === 'public' ? 'private' : 'public';
                              await apiFetch(`/api/publications/${pub.id}`, {
                                method: 'PUT',
                                body: JSON.stringify({ visibility: nextVis }),
                              });
                              refreshAllData();
                              fetchPublications();
                              showToast(`Visibilidade alterada para ${nextVis === 'public' ? 'Pública' : 'Privada'}.`);
                            }}
                            className="cursor-pointer p-1.5 text-stone-500 hover:text-stone-900 dark:hover:text-stone-200"
                          >
                            {pub.visibility === 'public' ? <Eye className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            title="Excluir publicação"
                            aria-label={`Excluir ${pub.title}`}
                            onClick={async () => {
                              await apiFetch(`/api/publications/${pub.id}`, { method: 'DELETE' });
                              refreshAllData();
                              fetchPublications();
                              showToast('Publicação excluída.');
                            }}
                            className="cursor-pointer p-1.5 text-stone-500 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {ACCOUNT_FEATURES_ENABLED && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Upload & Auto-Conversion Panel */}
              {ACCOUNT_FEATURES_ENABLED && (
                <div className="lg:col-span-5 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-5">
                <div>
                  <h1 className="font-display text-3xl font-semibold">Enviar para Biblioteca</h1>
                  <p className="text-xs text-stone-600 dark:text-stone-400 mt-1">
                    Suporte real a PDF, EPUB, DOCX, CBZ (HQ/Mangá), HTML, TXT, MD e imagens. Conversão automática com
                    preservação do arquivo original.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <input
                    type="text"
                    placeholder="Título (opcional, detecta automático)"
                    value={uploadMeta.title}
                    onChange={(e) => setUploadMeta((p) => ({ ...p, title: e.target.value }))}
                    className="col-span-2 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                  />
                  <select
                    value={uploadMeta.category}
                    onChange={(e) => setUploadMeta((p) => ({ ...p, category: e.target.value }))}
                    className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
                  >
                    <option value="">Categoria automática</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={uploadMeta.genre}
                    onChange={(e) => setUploadMeta((p) => ({ ...p, genre: e.target.value }))}
                    className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
                  >
                    {APP_CONFIG.genres.slice(1).map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  <select
                    value={uploadMeta.readingMode}
                    onChange={(e) => setUploadMeta((p) => ({ ...p, readingMode: e.target.value }))}
                    className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
                  >
                    <option value="">Modo automático</option>
                    {APP_CONFIG.readingModes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={uploadMeta.visibility}
                    onChange={(e) => setUploadMeta((p) => ({ ...p, visibility: e.target.value }))}
                    className="px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
                  >
                    <option value="private">Biblioteca Privada</option>
                    <option value="public">Publicar na Comunidade</option>
                  </select>
                </div>

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleFileUpload(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-stone-300 dark:border-stone-700 rounded-xl p-8 text-center cursor-pointer hover:border-[#9A3412] transition-colors"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.epub,.docx,.txt,.md,.html,.htm,.cbz,.png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                  <Upload className="w-8 h-8 mx-auto mb-3 text-[#9A3412] dark:text-[#EA580C]" />
                  <div className="text-sm font-semibold">
                    {uploadBusy ? 'Processando e paginando arquivo...' : 'Clique ou arraste um arquivo aqui'}
                  </div>
                  <div className="text-xs text-stone-500 mt-1">PDF, EPUB, DOCX, CBZ, TXT, HTML, PNG/JPG (até 45 MB)</div>
                </div>
                </div>
              )}

              {/* Offline & Personal Library Management */}
              <div className="lg:col-span-7 space-y-6">
                <div className="bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-2xl font-semibold">Acervo Offline no Dispositivo</h2>
                    <span className="text-xs font-mono-tabular text-stone-500">
                      {offlineBooks.length} obra(s) offline
                    </span>
                  </div>
                  {offlineBooks.length === 0 ? (
                    <p className="text-sm text-stone-500">
                      Toque no ícone de download em qualquer publicação para lê-la sem internet no site ou no app mobile.
                    </p>
                  ) : (
                    <div className="divide-y divide-stone-200 dark:divide-stone-800">
                      {offlineBooks.map((item) => (
                        <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate">{item.publication.title}</div>
                            <div className="text-xs text-stone-500">
                              {item.pages.length} páginas · Salvo em {new Date(item.savedAt).toLocaleDateString('pt-BR')}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => openInReader(item.id)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#9A3412] text-white cursor-pointer"
                            >
                              Ler Offline
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await removeOfflineBook(item.id);
                                loadOfflineCache();
                              }}
                              className="p-1.5 text-stone-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {ACCOUNT_FEATURES_ENABLED && summary.favorites.length > 0 && (
                  <div className="space-y-4">
                    <h2 className="font-display text-2xl font-semibold">Favoritos ({summary.favorites.length})</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {summary.favorites.map((p) => renderPublicationCard(p, true))}
                    </div>
                  </div>
                )}
              </div>
            </div>
            )}
          </div>
        )}

        {/* ==================== AI STORY STUDIO (PAID PLAN GATED) ==================== */}
        {activeTab === 'ai-studio' && ACCOUNT_FEATURES_ENABLED && (
          <div className="space-y-8">
            <div className="border-b border-stone-200 dark:border-stone-800 pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-widest text-stone-500">Estúdio Editorial por Inteligência Artificial</p>
                <h1 className="font-display text-4xl font-semibold mt-1">
                  Crie Livros, Mangás, HQs e Revistas Completos
                </h1>
              </div>
              {paidPlan && (
                <div className="text-sm text-stone-600 dark:text-stone-300 font-mono-tabular">
                  {paidPlan.name}: {paidPlan.currency} {paidPlan.priceMonthly.toFixed(2)} / {paidPlan.billingCycle}
                </div>
              )}
            </div>

            {!hasAiAccess ? (
              /* PAID PLAN PAYWALL (Reflecting live Admin settings!) */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
                <div className="lg:col-span-7 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-8 space-y-6">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#9A3412] dark:text-[#EA580C]">
                    <Lock className="w-4 h-4" />
                    Recurso exclusivo do Plano Pago
                  </div>
                  <h2 className="font-display text-3xl font-semibold">
                    {paidPlan?.name || 'Plano Estúdio Criador IA'}
                  </h2>
                  <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                    {paidPlan?.description ||
                      'Desbloqueie a criação automática de histórias completas com bíblia visual de personagens, ilustrações, quadros e capas.'}
                  </p>
                  <ul className="space-y-2.5 text-sm">
                    {(paidPlan?.features || []).map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#9A3412] dark:text-[#EA580C] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="pt-4 flex flex-wrap items-center gap-4 border-t border-stone-200 dark:border-stone-800">
                    <div>
                      <div className="text-xs text-stone-500">Valor definido pelo administrador</div>
                      <div className="font-display text-3xl font-bold font-mono-tabular">
                        {paidPlan?.currency || 'BRL'} {(paidPlan?.priceMonthly ?? 29.9).toFixed(2)}
                        <span className="text-sm font-normal text-stone-500"> / {paidPlan?.billingCycle || 'mês'}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!user) {
                          setAuthView('register');
                          setAuthModalOpen(true);
                          return;
                        }
                        try {
                          const res = await apiFetch('/api/auth/upgrade-plan', {
                            method: 'POST',
                            body: JSON.stringify({ planId: paidPlan?.id || 'pro' }),
                          });
                          setUser(res.user);
                          showToast(res.message);
                          refreshAllData();
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Erro ao ativar plano.', 'err');
                        }
                      }}
                      className="px-6 py-3 rounded-lg bg-[#9A3412] text-white text-sm font-semibold hover:bg-[#7C2D12] transition-colors cursor-pointer"
                    >
                      {user ? 'Ativar Plano Pago Agora' : 'Criar Conta e Assinar'}
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-5 bg-[#EBE6DF] dark:bg-[#1B1815] border border-stone-200 dark:border-stone-800 rounded-xl p-8 flex flex-col justify-between space-y-6">
                  <div className="space-y-3">
                    <h3 className="font-display text-2xl font-semibold">Permissões Ativas Neste Plano</h3>
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between py-2 border-b border-stone-300/60 dark:border-stone-700">
                        <span>Gerações mensais de IA</span>
                        <span className="font-mono-tabular font-semibold">{paidPlan?.aiMonthlyCredits || 60} créditos</span>
                      </div>
                      <div className="flex justify-between py-2 border-b border-stone-300/60 dark:border-stone-700">
                        <span>Armazenamento em nuvem</span>
                        <span className="font-mono-tabular font-semibold">{paidPlan?.maxStorageMb || 5120} MB</span>
                      </div>
                      <div className="flex justify-between py-2 border-b border-stone-300/60 dark:border-stone-700">
                        <span>Capas e ilustrações IA</span>
                        <span>{paidPlan?.allowAiCovers ? 'Incluído' : 'Não incluído'}</span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span>Mangás e HQs com quadros</span>
                        <span>{paidPlan?.allowAiManga ? 'Incluído' : 'Não incluído'}</span>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-stone-500">
                    Nota para o administrador: você pode alterar o preço, créditos e todas as permissões deste plano em
                    tempo real na aba Admin.
                  </p>
                </div>
              </div>
            ) : (
              /* PAID USER / ADMIN AI CREATION WORKSPACE */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <form
                  onSubmit={handleGenerateAiStory}
                  className="lg:col-span-7 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 sm:p-8 space-y-5"
                >
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2">
                      Ideia, Enredo ou Briefing da Obra
                    </label>
                    <textarea
                      required
                      rows={4}
                      value={aiStudioForm.prompt}
                      onChange={(e) => setAiStudioForm((p) => ({ ...p, prompt: e.target.value }))}
                      placeholder="Ex: Um mangá cyberpunk ambientado em Recife submersa no ano 2140, onde uma mergulhadora encontra um farol subaquático que guarda memórias humanas..."
                      className="w-full p-3.5 text-sm rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent focus:outline-none focus:ring-2 focus:ring-[#9A3412]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div>
                      <label className="block font-semibold text-stone-500 mb-1">Formato</label>
                      <select
                        value={aiStudioForm.format}
                        onChange={(e) => setAiStudioForm((p) => ({ ...p, format: e.target.value }))}
                        className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
                      >
                        <option value="livro">Livro Ilustrado</option>
                        <option value="manga">Mangá (Dir → Esq)</option>
                        <option value="hq">HQ / Gibi em Quadros</option>
                        <option value="revista">Revista Editorial</option>
                        <option value="conto">Conto Literário</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-500 mb-1">Gênero</label>
                      <select
                        value={aiStudioForm.genre}
                        onChange={(e) => setAiStudioForm((p) => ({ ...p, genre: e.target.value }))}
                        className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
                      >
                        {APP_CONFIG.genres.slice(1).map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-500 mb-1">Páginas iniciais</label>
                      <select
                        value={aiStudioForm.numPages}
                        onChange={(e) => setAiStudioForm((p) => ({ ...p, numPages: Number(e.target.value) }))}
                        className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
                      >
                        <option value={3}>3 páginas</option>
                        <option value={4}>4 páginas</option>
                        <option value={6}>6 páginas</option>
                        <option value={8}>8 páginas</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div>
                      <label className="block font-semibold text-stone-500 mb-1">Tom Narrativo</label>
                      <input
                        type="text"
                        value={aiStudioForm.tone}
                        onChange={(e) => setAiStudioForm((p) => ({ ...p, tone: e.target.value }))}
                        className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-500 mb-1">Estilo Visual</label>
                      <input
                        type="text"
                        value={aiStudioForm.visualStyle}
                        onChange={(e) => setAiStudioForm((p) => ({ ...p, visualStyle: e.target.value }))}
                        className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-500 mb-1">Visibilidade</label>
                      <select
                        value={aiStudioForm.visibility}
                        onChange={(e) => setAiStudioForm((p) => ({ ...p, visibility: e.target.value }))}
                        className="w-full px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-[#FCFBF8] dark:bg-[#1C1917]"
                      >
                        <option value="private">Privada (só eu)</option>
                        <option value="public">Publicar no catálogo</option>
                      </select>
                    </div>
                  </div>

                  {aiStatusBanner && (
                    <div className="p-3 rounded-lg bg-stone-100 dark:bg-stone-800 text-xs text-stone-700 dark:text-stone-200 flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                      <span>{aiStatusBanner}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={aiWorking}
                    className="w-full sm:w-auto px-6 py-3 rounded-lg bg-[#9A3412] text-white text-sm font-semibold hover:bg-[#7C2D12] disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    {aiWorking ? 'Gerando Obra Completa...' : 'Gerar História, Capa e Ilustrações'}
                  </button>
                </form>

                {/* Result & Character Bible */}
                <div className="lg:col-span-5 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-5">
                  <h2 className="font-display text-2xl font-semibold">Resultado &amp; Bíblia Visual</h2>
                  {aiResultPub ? (
                    <div className="space-y-4">
                      <div className="flex gap-4">
                        <img
                          src={aiResultPub.cover_url}
                          alt={aiResultPub.title}
                          referrerPolicy="no-referrer"
                          className="w-24 h-32 object-cover rounded-lg border border-stone-200 dark:border-stone-700 shrink-0"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs text-stone-500">
                            {aiResultPub.category} · {aiResultPub.genre}
                          </div>
                          <h3 className="font-display text-xl font-semibold">{aiResultPub.title}</h3>
                          <p className="text-xs text-stone-600 dark:text-stone-400 line-clamp-3">
                            {aiResultPub.synopsis}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                          Personagens Preservados na Bíblia
                        </div>
                        {(() => {
                          try {
                            const bible = JSON.parse(aiResultPub.ai_bible_json || '[]') as Array<{
                              name: string;
                              role: string;
                              appearance: string;
                            }>;
                            return bible.map((c, i) => (
                              <div key={i} className="p-2.5 rounded-lg bg-stone-100 dark:bg-stone-800/70 text-xs">
                                <span className="font-semibold">{c.name}</span> ({c.role}) — {c.appearance}
                              </div>
                            ));
                          } catch {
                            return null;
                          }
                        })()}
                      </div>

                      <button
                        type="button"
                        onClick={() => openInReader(aiResultPub.id)}
                        className="w-full py-2.5 rounded-lg bg-[#1C1917] text-white dark:bg-[#F5F2EB] dark:text-[#12100E] text-sm font-semibold cursor-pointer"
                      >
                        Abrir Obra no Leitor 3D (Editar &amp; Continuar)
                      </button>
                    </div>
                  ) : (
                    <p className="text-sm text-stone-500 leading-relaxed">
                      Ao gerar sua história, o estúdio cria automaticamente uma Bíblia Visual de Personagens para que
                      diálogos, traços físicos e paleta de cores permaneçam consistentes quando você continuar os
                      próximos capítulos dentro do Leitor 3D.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== VISUAL CUSTOMIZATION STUDIO ==================== */}
        {activeTab === 'customize' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 dark:border-stone-800 pb-6">
              <div>
                <h1 className="font-display text-4xl font-semibold">Aparência &amp; Física da Folha</h1>
                <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                  Alterne entre claro, escuro ou automático do sistema e ajuste tipografia, curvatura 3D e som do papel.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-7 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-6">
                <div>
                  <h2 className="font-display text-2xl font-semibold mb-3">Tema da Plataforma &amp; Leitor</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setThemeMode('system')}
                      className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                        customization.themeMode === 'system'
                          ? 'border-[#9A3412] ring-1 ring-[#9A3412]'
                          : 'border-stone-200 dark:border-stone-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Monitor className="w-4 h-4 text-[#9A3412] dark:text-[#EA580C]" />
                        <span className="text-xs font-semibold">Sistema</span>
                      </div>
                      <p className="text-[11px] text-stone-500">Segue o dispositivo ({systemDark ? 'Escuro' : 'Claro'})</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setThemeMode('light')}
                      className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                        customization.themeMode === 'light'
                          ? 'border-[#9A3412] ring-1 ring-[#9A3412]'
                          : 'border-stone-200 dark:border-stone-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Sun className="w-4 h-4 text-amber-700" />
                        <span className="text-xs font-semibold">Claro</span>
                      </div>
                      <p className="text-[11px] text-stone-500">Papel editorial claro</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setThemeMode('dark')}
                      className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                        customization.themeMode === 'dark'
                          ? 'border-[#9A3412] ring-1 ring-[#9A3412]'
                          : 'border-stone-200 dark:border-stone-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Moon className="w-4 h-4 text-stone-400" />
                        <span className="text-xs font-semibold">Escuro</span>
                      </div>
                      <p className="text-[11px] text-stone-500">Leitura confortável no escuro</p>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-stone-200 dark:border-stone-800 text-xs">
                  <label className="space-y-1.5">
                    <span className="font-semibold flex justify-between">
                      <span>Família Tipográfica</span>
                    </span>
                    <select
                      value={customization.fontFamily}
                      onChange={(e) =>
                        setCustomization((c) => ({ ...c, fontFamily: e.target.value as 'serif' | 'sans' | 'mono' }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                    >
                      <option value="serif">Serifa Literária (Cormorant / Garamond)</option>
                      <option value="sans">Sans Moderna (Plus Jakarta)</option>
                      <option value="mono">Monospace Técnica</option>
                    </select>
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-semibold flex justify-between">
                      <span>Tamanho da Fonte</span>
                      <span className="font-mono-tabular">{customization.fontSize}px</span>
                    </span>
                    <input
                      type="range"
                      min={13}
                      max={26}
                      value={customization.fontSize}
                      onChange={(e) => setCustomization((c) => ({ ...c, fontSize: Number(e.target.value) }))}
                      className="w-full accent-[#9A3412]"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-semibold flex justify-between">
                      <span>Margens da Página</span>
                      <span className="font-mono-tabular">{customization.marginScale.toFixed(1)}x</span>
                    </span>
                    <input
                      type="range"
                      min={0.6}
                      max={1.5}
                      step={0.1}
                      value={customization.marginScale}
                      onChange={(e) => setCustomization((c) => ({ ...c, marginScale: Number(e.target.value) }))}
                      className="w-full accent-[#9A3412]"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-semibold flex justify-between">
                      <span>Textura do Papel</span>
                      <span className="font-mono-tabular">{Math.round(customization.paperTexture * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.1}
                      value={customization.paperTexture}
                      onChange={(e) => setCustomization((c) => ({ ...c, paperTexture: Number(e.target.value) }))}
                      className="w-full accent-[#9A3412]"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-semibold flex justify-between">
                      <span>Curvatura 3D da Folha</span>
                      <span className="font-mono-tabular">{customization.curvature.toFixed(1)}x</span>
                    </span>
                    <input
                      type="range"
                      min={0.4}
                      max={1.6}
                      step={0.1}
                      value={customization.curvature}
                      onChange={(e) => setCustomization((c) => ({ ...c, curvature: Number(e.target.value) }))}
                      className="w-full accent-[#9A3412]"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-semibold flex justify-between">
                      <span>Velocidade da Virada</span>
                      <span className="font-mono-tabular">{customization.turnSpeed.toFixed(1)}x</span>
                    </span>
                    <input
                      type="range"
                      min={0.5}
                      max={1.8}
                      step={0.1}
                      value={customization.turnSpeed}
                      onChange={(e) => setCustomization((c) => ({ ...c, turnSpeed: Number(e.target.value) }))}
                      className="w-full accent-[#9A3412]"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-semibold flex justify-between">
                      <span>Intensidade de Sombra</span>
                      <span className="font-mono-tabular">{Math.round(customization.shadowIntensity * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0.1}
                      max={1.2}
                      step={0.1}
                      value={customization.shadowIntensity}
                      onChange={(e) => setCustomization((c) => ({ ...c, shadowIntensity: Number(e.target.value) }))}
                      className="w-full accent-[#9A3412]"
                    />
                  </label>

                  <div className="flex items-center justify-between pt-4">
                    <span className="font-semibold">Som Realista de Papel</span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !customization.soundEnabled;
                        setCustomization((c) => ({ ...c, soundEnabled: next }));
                        if (next) playPaperTurnSound(0.7);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {customization.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                      {customization.soundEnabled ? 'Ativado' : 'Mudo'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Preview Card */}
              <div className="lg:col-span-5 space-y-4">
                <div
                  className="rounded-xl p-8 border shadow-sm min-h-[380px] flex flex-col justify-between transition-colors"
                  style={{
                    backgroundColor: activeTheme.paperBg,
                    color: activeTheme.inkColor,
                    borderColor: activeTheme.spineColor,
                  }}
                >
                  <div className="flex justify-between text-xs opacity-60 pb-3 border-b border-current/15">
                    <span>PRÉ-VISUALIZAÇÃO DO PAPEL</span>
                    <span>{activeTheme.label}</span>
                  </div>
                  <div
                    className="my-6 leading-relaxed"
                    style={{
                      fontSize: `${customization.fontSize}px`,
                      fontFamily:
                        customization.fontFamily === 'mono'
                          ? 'JetBrains Mono, monospace'
                          : customization.fontFamily === 'sans'
                            ? 'Plus Jakarta Sans, sans-serif'
                            : 'Cormorant Garamond, Georgia, serif',
                      paddingLeft: `${(customization.marginScale - 1) * 18}px`,
                      paddingRight: `${(customization.marginScale - 1) * 18}px`,
                    }}
                  >
                    <p>
                      Ao dobrar o canto superior direito, a resistência fibrosa do papel acompanha o movimento da mão com
                      sombra suave projetada sobre a lombada.
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-xs opacity-60 pt-3 border-t border-current/15">
                    <span>
                      Modo: {activeTheme.label} ({customization.themeMode === 'system' ? 'Sistema' : 'Manual'})
                    </span>
                    <span className="font-mono-tabular">Pág. 12</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (publications[0]) openInReader(publications[0].id);
                  }}
                  className="w-full py-3 rounded-lg bg-[#9A3412] text-white text-sm font-semibold hover:bg-[#7C2D12] cursor-pointer"
                >
                  Abrir no Leitor 3D Agora
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== INTERACTIVE TUTORIAL ==================== */}
        {activeTab === 'tutorial' && (
          <div className="space-y-8">
            <div className="border-b border-stone-200 dark:border-stone-800 pb-6">
              <h1 className="font-display text-4xl font-semibold">Tutorial Interativo ReadingLibrary</h1>
              <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                Aprenda em {visibleTutorialSteps.length} etapas práticas como importar livros, virar páginas em 3D e criar histórias com IA.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 space-y-2">
                {visibleTutorialSteps.map((st, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setTutorialStep(idx)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      tutorialStep === idx
                        ? 'bg-[#FCFBF8] dark:bg-[#1C1917] border-[#9A3412]'
                        : 'border-stone-200 dark:border-stone-800 hover:bg-stone-100/70 dark:hover:bg-stone-900/50'
                    }`}
                  >
                    <div className="text-sm font-semibold">{st.title}</div>
                  </button>
                ))}
              </div>

              <div className="lg:col-span-7 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 sm:p-8 space-y-6">
                <h2 className="font-display text-3xl font-semibold">{visibleTutorialSteps[tutorialStep].title}</h2>
                <p className="text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                  {visibleTutorialSteps[tutorialStep].body}
                </p>

                {publications[0] && (
                  <div className="h-[340px] rounded-xl overflow-hidden border border-stone-200 dark:border-stone-800">
                    <Book3DStage
                      pub={publications[0]}
                      pages={[
                        {
                          id: 'tut1',
                          publication_id: publications[0].id,
                          page_number: 1,
                          chapter_title: 'Demonstração Tátil',
                          content_text:
                            'Arraste o canto direito desta página para o centro da lombada! Você pode puxar por cima, pelo meio ou por baixo.',
                          content_html: '',
                        },
                        {
                          id: 'tut2',
                          publication_id: publications[0].id,
                          page_number: 2,
                          chapter_title: 'Física Conical Real',
                          content_text:
                            'Observe a curvatura 3D, o retorno elástico e a sombra projetada conforme o ângulo da folha muda.',
                          content_html: '',
                        },
                        {
                          id: 'tut3',
                          publication_id: publications[0].id,
                          page_number: 3,
                          chapter_title: 'Pronto para Começar',
                          content_text: 'Envie seus próprios livros ou crie uma nova história no Estúdio de IA.',
                          content_html: '',
                        },
                      ]}
                      spreadIndex={0}
                      custom={customization}
                      readingMode="magazine"
                      isDarkTheme={effectiveDark}
                      onSpreadChange={() => undefined}
                      demoTriggerSeq={tutorialDemoSeq}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTutorialDemoSeq((s) => s + 1)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg border border-stone-300 dark:border-stone-700 cursor-pointer"
                    >
                      Demonstrar Virada Automática
                    </button>
                    <button
                      type="button"
                      onClick={visibleTutorialSteps[tutorialStep].action}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#9A3412] text-white cursor-pointer"
                    >
                      {visibleTutorialSteps[tutorialStep].actionLabel}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={tutorialStep === 0}
                      onClick={() => setTutorialStep((s) => Math.max(0, s - 1))}
                      className="px-3 py-1.5 text-xs rounded-lg border border-stone-300 dark:border-stone-700 disabled:opacity-40 cursor-pointer"
                    >
                      Anterior
                    </button>
                    <button
                      type="button"
                      disabled={tutorialStep === visibleTutorialSteps.length - 1}
                      onClick={() => setTutorialStep((s) => Math.min(visibleTutorialSteps.length - 1, s + 1))}
                      className="px-3 py-1.5 text-xs rounded-lg border border-stone-300 dark:border-stone-700 disabled:opacity-40 cursor-pointer"
                    >
                      Próximo
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== PROFILE, MOBILE APP & LGPD ==================== */}
        {activeTab === 'profile' && ACCOUNT_FEATURES_ENABLED && (
          <div className="space-y-8">
            <div className="border-b border-stone-200 dark:border-stone-800 pb-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-4xl font-semibold">
                  {isNativeApp ? 'Perfil & Sincronização' : 'Perfil, Sincronização & App Mobile'}
                </h1>
                <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
                  {isNativeApp
                    ? 'Gerencie sua conta, notificações, privacidade LGPD e progresso de leitura.'
                    : 'Gerencie sua conta, notificações, privacidade LGPD e instalação em Android e iOS.'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin')}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#1C1917] text-white dark:bg-[#F5F2EB] dark:text-[#12100E] inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Shield className="w-4 h-4" />
                    Abrir Painel Admin
                  </button>
                )}
                {user && (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Sair
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {!isNativeApp && (
                <div className="lg:col-span-6 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-5">
                  <div className="flex items-center gap-3">
                    <Smartphone className="w-6 h-6 text-[#9A3412] dark:text-[#EA580C]" />
                    <div>
                      <h2 className="font-display text-2xl font-semibold">Aplicativo Mobile Android &amp; iOS</h2>
                      <p className="text-xs text-stone-500">Conectado ao mesmo backend, biblioteca e sincronização.</p>
                    </div>
                  </div>
                  <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                    Você pode instalar a versão web como aplicativo pelo navegador. Para baixar o APK nativo Android
                    sem instalar ferramentas no computador, use o GitHub Actions e siga o guia abaixo.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {!isInstalledPwa && deferredInstallPrompt && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deferredInstallPrompt.prompt();
                          await deferredInstallPrompt.userChoice;
                        }}
                        className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#9A3412] text-white cursor-pointer"
                      >
                        Instalar Aplicativo Agora
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMobileModalOpen(true)}
                      className="px-4 py-2.5 text-xs font-semibold rounded-lg border border-stone-300 dark:border-stone-700 cursor-pointer"
                    >
                      Ver Guia Android / iOS &amp; Pacote Nativo
                    </button>
                  </div>
                </div>
              )}

              {/* User Account, Plan, Notifications & LGPD */}
              <div
                className={`${isNativeApp ? 'lg:col-span-12' : 'lg:col-span-6'} bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-5`}
              >
                {!user ? (
                  <div className="space-y-4">
                    <h2 className="font-display text-2xl font-semibold">Acesse sua Conta</h2>
                    <p className="text-sm text-stone-600 dark:text-stone-400">
                      Entre ou cadastre-se para sincronizar seu progresso e gerenciar sua biblioteca pessoal.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthView(needsAdminBootstrap ? 'admin-setup' : 'login');
                        setAuthModalOpen(true);
                      }}
                      className="px-5 py-2.5 rounded-lg bg-[#9A3412] text-white text-sm font-semibold cursor-pointer"
                    >
                      Entrar / Cadastrar
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs text-stone-500 uppercase tracking-wider">
                          {user.role === 'admin' ? 'Administrador' : 'Leitor'} · Plano {user.plan.toUpperCase()}
                        </div>
                        <h2 className="font-display text-2xl font-semibold">{user.name}</h2>
                        <div className="text-xs text-stone-500">{user.email}</div>
                      </div>
                      {user.plan === 'free' && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('ai-studio')}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#9A3412] text-white cursor-pointer"
                        >
                          Assinar Plano IA
                        </button>
                      )}
                    </div>

                    <div className="space-y-2 pt-3 border-t border-stone-200 dark:border-stone-800 text-xs">
                      <div className="font-semibold uppercase tracking-wider text-stone-500">
                        Notificações Configuráveis
                      </div>
                      {(
                        [
                          ['newReleases', 'Novos capítulos e lançamentos públicos'],
                          ['readingReminder', 'Lembretes diários de leitura'],
                          ['aiReady', 'Avisar quando história de IA finalizar'],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className="flex items-center justify-between py-1 cursor-pointer">
                          <span>{label}</span>
                          <input
                            type="checkbox"
                            checked={Boolean(user.notificationsConfig?.[key])}
                            onChange={async (e) => {
                              const nextCfg = { ...user.notificationsConfig, [key]: e.target.checked };
                              if (e.target.checked && 'Notification' in window && Notification.permission === 'default') {
                                await Notification.requestPermission().catch(() => undefined);
                              }
                              const res = await apiFetch('/api/auth/profile', {
                                method: 'PUT',
                                body: JSON.stringify({ notificationsConfig: nextCfg }),
                              });
                              setUser(res.user);
                              showToast('Preferências de notificação atualizadas.');
                            }}
                            className="accent-[#9A3412]"
                          />
                        </label>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-3 pt-4 border-t border-stone-200 dark:border-stone-800">
                      <button
                        type="button"
                        onClick={async () => {
                          const data = await apiFetch('/api/auth/export-data');
                          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `readinglibrary-lgpd-${user.id}.json`;
                          a.click();
                          URL.revokeObjectURL(url);
                          showToast('Dados LGPD exportados em JSON.');
                        }}
                        className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 cursor-pointer"
                      >
                        Exportar Meus Dados (LGPD)
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm('Tem certeza? Todos os seus dados e biblioteca privada serão removidos.')) return;
                          await apiFetch('/api/auth/account', { method: 'DELETE' });
                          setUser(null);
                          setAuthToken(null);
                          refreshAllData();
                          showToast('Conta excluída conforme LGPD.');
                        }}
                        className="px-3 py-2 text-xs font-medium rounded-lg border border-red-300 text-red-700 dark:border-red-800 dark:text-red-400 cursor-pointer"
                      >
                        Excluir Conta (LGPD)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== ADMIN DASHBOARD ==================== */}
        {activeTab === 'admin' && user?.role === 'admin' && (
          <div className="space-y-10">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 dark:border-stone-800 pb-6">
              <div>
                <p className="text-xs uppercase tracking-widest text-[#9A3412] dark:text-[#EA580C] font-semibold">
                  Painel Administrativo ReadingLibrary
                </p>
                <h1 className="font-display text-4xl font-semibold mt-1">
                  Controle da Plataforma, Plano Pago IA &amp; Moderação
                </h1>
              </div>
              <button
                type="button"
                onClick={loadAdminData}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-stone-300 dark:border-stone-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Atualizar Métricas
              </button>
            </div>

            {/* Stats Row */}
            {adminOverview && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  ['Usuários Totais', adminOverview.stats.usersTotal],
                  ['Assinantes Pagos', adminOverview.stats.paidUsers],
                  ['Publicações', adminOverview.stats.pubsTotal],
                  ['Páginas Processadas', adminOverview.stats.pagesTotal],
                  ['Armazenamento (MB)', (adminOverview.stats.storageBytes / (1024 * 1024)).toFixed(2)],
                  ['Gerações de IA', adminOverview.stats.aiCallsTotal],
                  ['Tokens IA Estimados', adminOverview.stats.aiTokensTotal],
                  ['Denúncias Abertas', adminOverview.stats.openReports],
                ].map(([label, val], idx) => (
                  <div
                    key={idx}
                    className="p-4 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl"
                  >
                    <div className="text-xs text-stone-500">{label}</div>
                    <div className="font-mono-tabular text-2xl font-bold mt-1">{val}</div>
                  </div>
                ))}
              </div>
            )}

            {/* PAID PLAN EDITOR (Price, Credits, Permissions, Features) */}
            {editingPlan && (
              <section className="bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-5">
                <div>
                  <h2 className="font-display text-2xl font-semibold">
                    Configurar Plano Pago (Criação de Histórias com IA)
                  </h2>
                  <p className="text-xs text-stone-500 mt-1">
                    Defina o preço, moeda, créditos mensais, armazenamento e tudo o que o plano pago pode fazer.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <label className="space-y-1">
                    <span className="font-semibold">Nome do Plano</span>
                    <input
                      type="text"
                      value={editingPlan.name}
                      onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold">Preço Mensal</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={editingPlan.priceMonthly}
                      onChange={(e) => setEditingPlan({ ...editingPlan, priceMonthly: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent font-mono-tabular"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold">Moeda</span>
                    <input
                      type="text"
                      value={editingPlan.currency}
                      onChange={(e) => setEditingPlan({ ...editingPlan, currency: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold">Créditos IA / mês (0 = ilimitado)</span>
                    <input
                      type="number"
                      min="0"
                      value={editingPlan.aiMonthlyCredits}
                      onChange={(e) => setEditingPlan({ ...editingPlan, aiMonthlyCredits: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent font-mono-tabular"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold">Armazenamento (MB)</span>
                    <input
                      type="number"
                      min="50"
                      value={editingPlan.maxStorageMb}
                      onChange={(e) => setEditingPlan({ ...editingPlan, maxStorageMb: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent font-mono-tabular"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold">Ciclo</span>
                    <input
                      type="text"
                      value={editingPlan.billingCycle}
                      onChange={(e) => setEditingPlan({ ...editingPlan, billingCycle: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2">
                  {(
                    [
                      ['allowAiStudio', 'Criar Histórias com IA'],
                      ['allowAiCovers', 'Gerar Capas e Ilustrações IA'],
                      ['allowAiManga', 'Gerar Mangás & HQs'],
                      ['allowExport', 'Exportação & Offline'],
                    ] as const
                  ).map(([field, label]) => (
                    <label
                      key={field}
                      className="flex items-center gap-2 p-2.5 rounded-lg border border-stone-200 dark:border-stone-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(editingPlan[field])}
                        onChange={(e) => setEditingPlan({ ...editingPlan, [field]: e.target.checked })}
                        className="accent-[#9A3412]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <label className="space-y-1">
                    <span className="font-semibold">Descrição Comercial</span>
                    <textarea
                      rows={3}
                      value={editingPlan.description}
                      onChange={(e) => setEditingPlan({ ...editingPlan, description: e.target.value })}
                      className="w-full p-3 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold">Lista de Benefícios (1 por linha)</span>
                    <textarea
                      rows={3}
                      value={planFeaturesText}
                      onChange={(e) => setPlanFeaturesText(e.target.value)}
                      className="w-full p-3 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const features = planFeaturesText
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean);
                      const res = await apiFetch(`/api/admin/plans/${editingPlan.id}`, {
                        method: 'PUT',
                        body: JSON.stringify({ ...editingPlan, features }),
                      });
                      setPlans(res.plans);
                      showToast('Configurações do plano pago salvas e publicadas!');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Erro ao salvar plano.', 'err');
                    }
                  }}
                  className="px-5 py-2.5 rounded-lg bg-[#9A3412] text-white text-xs font-semibold hover:bg-[#7C2D12] cursor-pointer"
                >
                  Salvar Alterações do Plano Pago
                </button>
              </section>
            )}

            {/* Users & Categories */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <section className="lg:col-span-7 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-4">
                <h2 className="font-display text-2xl font-semibold">Usuários Cadastrados ({adminUsers.length})</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-stone-800 text-stone-500">
                        <th className="py-2 pr-3">Usuário</th>
                        <th className="py-2 pr-3">Papel</th>
                        <th className="py-2 pr-3">Plano</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200/70 dark:divide-stone-800">
                      {adminUsers.map((u) => (
                        <tr key={String(u.id)}>
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold">{String(u.name)}</div>
                            <div className="text-stone-500">{String(u.email)}</div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <select
                              value={String(u.role)}
                              onChange={async (e) => {
                                await apiFetch(`/api/admin/users/${u.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ role: e.target.value }),
                                });
                                loadAdminData();
                              }}
                              className="px-2 py-1 rounded border border-stone-300 dark:border-stone-700 bg-transparent"
                            >
                              <option value="user">user</option>
                              <option value="admin">admin</option>
                            </select>
                          </td>
                          <td className="py-2.5 pr-3">
                            <select
                              value={String(u.plan)}
                              onChange={async (e) => {
                                await apiFetch(`/api/admin/users/${u.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ plan: e.target.value }),
                                });
                                loadAdminData();
                              }}
                              className="px-2 py-1 rounded border border-stone-300 dark:border-stone-700 bg-transparent"
                            >
                              <option value="free">free</option>
                              <option value="pro">pro (Pago)</option>
                            </select>
                          </td>
                          <td className="py-2.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/users/${u.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ is_active: !u.is_active }),
                                });
                                loadAdminData();
                              }}
                              className="underline cursor-pointer"
                            >
                              {u.is_active ? 'Ativo' : 'Suspenso'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="lg:col-span-5 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-4">
                <h2 className="font-display text-2xl font-semibold">Categorias</h2>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Nova categoria..."
                    value={adminNewCat}
                    onChange={(e) => setAdminNewCat(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!adminNewCat.trim()) return;
                      const res = await apiFetch('/api/admin/categories', {
                        method: 'POST',
                        body: JSON.stringify({ name: adminNewCat }),
                      });
                      setCategories(res.categories);
                      setAdminNewCat('');
                    }}
                    className="px-3 py-2 text-xs font-semibold rounded-lg bg-[#9A3412] text-white cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <div className="divide-y divide-stone-200 dark:divide-stone-800 max-h-64 overflow-y-auto text-xs">
                  {categories.map((c) => (
                    <div key={c.id} className="py-2 flex items-center justify-between">
                      <span>{c.name}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiFetch(`/api/admin/categories/${c.id}`, { method: 'DELETE' });
                          setCategories(res.categories);
                        }}
                        className="text-stone-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* Reports & Publications */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <section className="lg:col-span-6 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-4">
                <h2 className="font-display text-2xl font-semibold">Denúncias &amp; Direitos Autorais</h2>
                {adminReports.length === 0 ? (
                  <p className="text-xs text-stone-500">Nenhuma denúncia registrada.</p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {adminReports.map((r) => (
                      <div key={String(r.id)} className="p-3 rounded-lg border border-stone-200 dark:border-stone-700 space-y-2">
                        <div className="flex justify-between font-semibold">
                          <span>{String(r.publication_title || r.publication_id)}</span>
                          <span>{String(r.status)}</span>
                        </div>
                        <p className="text-stone-500">
                          {String(r.reason)} — {String(r.details)}
                        </p>
                        {r.status === 'open' && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/reports/${r.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ status: 'resolved', hidePublication: true }),
                                });
                                loadAdminData();
                              }}
                              className="px-2.5 py-1 rounded bg-red-700 text-white cursor-pointer"
                            >
                              Ocultar Obra e Resolver
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/reports/${r.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ status: 'dismissed' }),
                                });
                                loadAdminData();
                              }}
                              className="px-2.5 py-1 rounded border border-stone-300 dark:border-stone-700 cursor-pointer"
                            >
                              Dispensar
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="lg:col-span-6 bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-4">
                <h2 className="font-display text-2xl font-semibold">Moderação de Publicações</h2>
                <div className="divide-y divide-stone-200 dark:divide-stone-800 max-h-72 overflow-y-auto text-xs">
                  {adminPubs.map((p) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{p.title}</div>
                        <div className="text-stone-500">
                          {p.author} · {p.visibility} · {p.page_count} pág
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/admin/publications/${p.id}/feature`, {
                              method: 'PUT',
                              body: JSON.stringify({ isFeatured: !p.is_featured }),
                            });
                            loadAdminData();
                            fetchPublications();
                          }}
                          className="px-2 py-1 rounded border border-stone-300 dark:border-stone-700 cursor-pointer"
                        >
                          {p.is_featured ? 'Remover Destaque' : 'Destacar'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/publications/${p.id}`, { method: 'DELETE' });
                            loadAdminData();
                            fetchPublications();
                          }}
                          className="text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      {!isNativeApp && (
        <footer className="border-t border-stone-200 dark:border-stone-800 py-8 px-4 sm:px-8 text-xs text-stone-500 dark:text-stone-400">
          <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-4">
            <span>ReadingLibrary — Plataforma Universal de Leitura Digital 3D</span>
            <div className="flex items-center gap-6">
              <button type="button" onClick={() => setActiveTab('tutorial')} className="hover:underline cursor-pointer">
                Tutorial
              </button>
              <button type="button" onClick={() => setMobileModalOpen(true)} className="hover:underline cursor-pointer">
                App Mobile
              </button>
              {ACCOUNT_FEATURES_ENABLED && (
                <button type="button" onClick={() => setActiveTab('profile')} className="hover:underline cursor-pointer">
                  LGPD &amp; Privacidade
                </button>
              )}
            </div>
          </div>
        </footer>
      )}

      {/* MOBILE BOTTOM THUMB BAR (<= 15% viewport height) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#FCFBF8]/95 dark:bg-[#12100E]/95 border-t border-stone-200 dark:border-stone-800 pb-safe">
        <div className="grid grid-cols-5 h-14 items-center text-[10px] font-medium">
          {mobileNavTabs.map(([tab, label, Icon]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`flex flex-col items-center justify-center h-full gap-0.5 ${
                activeTab === tab ? 'text-[#9A3412] dark:text-[#EA580C] font-semibold' : 'text-stone-500 dark:text-stone-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </nav>

      {/* ==================== 3D BOOK SHOWCASE INSPECTOR (APPROACH & 360° ROTATION) ==================== */}
      {inspectPub && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#0D0B0A]/94 text-[#F5F2EB]">
          {/* Minimal Studio Header */}
          <div className="flex items-center justify-between gap-4 px-4 sm:px-6 h-14 border-b border-white/10 bg-[#14110F]/95 shrink-0 z-20">
            <div className="min-w-0">
              <div className="font-display text-lg sm:text-xl font-semibold truncate">{inspectPub.title}</div>
              <div className="text-[11px] text-stone-400 truncate">
                {inspectPub.author} · {inspectPub.category} · {inspectPub.genre} ·{' '}
                <span className="font-mono-tabular">{inspectPub.page_count} pág</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setInspectDetailsOpen((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  inspectDetailsOpen
                    ? 'bg-white/15 border-white/30 text-white'
                    : 'border-white/15 text-stone-200 hover:bg-white/10'
                }`}
              >
                <Info className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Detalhes Originais</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectPub(null)}
                className="p-2 rounded-lg hover:bg-white/10 text-stone-200 cursor-pointer"
                title="Fechar inspeção 3D"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* 100% Unobstructed 3D Book Rotation Stage */}
          <div className="relative flex-1 overflow-hidden">
            <BookInspectStage
              pub={inspectPub}
              viewTarget={inspectViewTarget}
              autoSpin={inspectAutoSpin}
              onUserInteract={() => setInspectAutoSpin(false)}
            />

            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-md bg-black/55 border border-white/10 text-[11px] text-stone-300 pointer-events-none whitespace-nowrap">
              Arraste para girar 360° · Veja capa, lombada e sinopse na contracapa
            </div>

            {/* Optional Selectable DOM Drawer for Original Book Details & Synopsis */}
            {inspectDetailsOpen && (
              <aside className="absolute inset-y-0 right-0 w-full max-w-md bg-[#181412]/97 border-l border-white/15 p-6 overflow-y-auto z-30 space-y-5">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-widest text-[#EA580C]">Ficha Técnica Original</div>
                    <h3 className="font-display text-2xl font-semibold mt-0.5">{inspectPub.title}</h3>
                  </div>
                  <button type="button" onClick={() => setInspectDetailsOpen(false)} className="p-1.5 cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="text-xs uppercase tracking-wider text-stone-400">Sinopse</div>
                  <p className="text-sm leading-relaxed text-stone-200">{inspectPub.synopsis}</p>
                </div>

                <div className="border-t border-white/10 pt-4 space-y-2.5 text-xs">
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400">Autor</span>
                    <span className="text-stone-100 font-medium text-right">{inspectPub.author}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400">Categoria / Gênero</span>
                    <span className="text-stone-100 text-right">
                      {inspectPub.category} · {inspectPub.genre}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400">Modo Original</span>
                    <span className="text-stone-100 text-right">
                      {APP_CONFIG.readingModes.find((m) => m.id === inspectPub.reading_mode)?.label ||
                        inspectPub.reading_mode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400">Páginas</span>
                    <span className="font-mono-tabular text-stone-100">{inspectPub.page_count}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400">Arquivo Original</span>
                    <span className="font-mono-tabular text-stone-100 text-right truncate max-w-[230px]">
                      {inspectPub.original_filename
                        ? `${inspectPub.original_filename}${
                            inspectPub.file_size_bytes ? ` (${formatFileSizeBytes(inspectPub.file_size_bytes)})` : ''
                          }`
                        : inspectPub.ai_generated
                          ? 'Estúdio Editorial IA'
                          : 'Edição Original ReadingLibrary'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400">ISBN Editorial</span>
                    <span className="font-mono-tabular text-stone-100">{generateDeterministicIsbn(inspectPub.id)}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400">Publicado em</span>
                    <span className="font-mono-tabular text-stone-100">
                      {inspectPub.created_at ? new Date(inspectPub.created_at).toLocaleDateString('pt-BR') : 'Atual'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400">Popularidade</span>
                    <span className="font-mono-tabular text-stone-100">
                      {inspectPub.views_count} leituras · {inspectPub.favorites_count} favoritos
                    </span>
                  </div>
                </div>

                {inspectPub.original_filename && (
                  <a
                    href={`/api/publications/${inspectPub.id}/original`}
                    download={inspectPub.original_filename}
                    className="w-full py-2.5 px-4 rounded-lg border border-white/20 hover:bg-white/10 text-xs font-semibold flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    Baixar Arquivo Original ({inspectPub.original_filename})
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const targetId = inspectPub.id;
                    setInspectPub(null);
                    openInReader(targetId);
                  }}
                  className="w-full py-3 rounded-lg bg-[#9A3412] hover:bg-[#7C2D12] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" />
                  Abrir &amp; Ler em 3D
                </button>
              </aside>
            )}

            {/* Unified Bottom Inspector Control Dock */}
            <div className="absolute left-1/2 -translate-x-1/2 bottom-4 z-20 w-[min(940px,95vw)]">
              <div className="bg-[#181412]/95 border border-white/15 rounded-xl px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs shadow-2xl">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setInspectAutoSpin(false);
                      setInspectViewTarget((v) => ({ rotY: 0, rotX: 0.03, seq: (v?.seq || 0) + 1 }));
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-stone-100 whitespace-nowrap cursor-pointer"
                  >
                    Capa (Frente)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectAutoSpin(false);
                      setInspectViewTarget((v) => ({ rotY: Math.PI * 0.48, rotX: 0.02, seq: (v?.seq || 0) + 1 }));
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-stone-100 whitespace-nowrap cursor-pointer"
                  >
                    Lombada
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectAutoSpin(false);
                      setInspectViewTarget((v) => ({ rotY: Math.PI, rotX: 0.03, seq: (v?.seq || 0) + 1 }));
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-stone-100 whitespace-nowrap cursor-pointer"
                  >
                    Contracapa (Sinopse)
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectAutoSpin((s) => !s)}
                    className={`px-2.5 py-1.5 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      inspectAutoSpin ? 'bg-[#EA580C] text-white font-semibold' : 'bg-white/10 hover:bg-white/20 text-stone-100'
                    }`}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Girar 360°
                  </button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                  {ACCOUNT_FEATURES_ENABLED && (
                    <button
                      type="button"
                      title="Favoritar"
                      onClick={(e) => handleToggleFavorite(inspectPub.id, e)}
                      className={`p-2 rounded-lg bg-black/40 border border-white/15 cursor-pointer ${
                        inspectPub.is_favorited ? 'text-[#EA580C]' : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${inspectPub.is_favorited ? 'fill-current' : ''}`} />
                    </button>
                  )}
                  {ACCOUNT_FEATURES_ENABLED && (
                    <button
                      type="button"
                      title="Salvar offline"
                      onClick={(e) => handleSaveOffline(inspectPub.id, e)}
                      className="p-2 rounded-lg bg-black/40 border border-white/15 text-stone-300 hover:text-white cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Compartilhar"
                    onClick={(e) => handleShare(inspectPub, e)}
                    className="p-2 rounded-lg bg-black/40 border border-white/15 text-stone-300 hover:text-white cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = inspectPub.id;
                      setInspectPub(null);
                      openInReader(targetId);
                    }}
                    className="px-4 py-2 rounded-lg bg-[#9A3412] hover:bg-[#7C2D12] text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" />
                    Abrir &amp; Ler em 3D
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 3D IMMERSIVE READER MODAL (FULLSCREEN & WINDOWED) ==================== */}
      {readerOpen && readerPub && (
        <div
          ref={readerContainerRef}
          className={`fixed inset-0 z-50 flex flex-col transition-all ${
            isFullscreen ? 'w-full h-full bg-[#161311] p-0' : 'bg-black/80 p-2 sm:p-6 items-center justify-center'
          } text-[#F5F2EB]`}
        >
          <div
            className={`flex flex-col bg-[#161311] overflow-hidden ${
              isFullscreen
                ? 'w-full h-full'
                : 'w-full h-full max-w-[1980px] rounded-2xl border border-white/15 shadow-2xl'
            }`}
          >
            {/* Full Header when in Windowed / Normal Mode */}
            {!isFullscreen && (
              <div className="flex items-center justify-between gap-4 px-4 sm:px-6 h-14 bg-black/50 border-b border-white/10 shrink-0 z-20">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
                      setReaderOpen(false);
                    }}
                    className="p-2 rounded-lg hover:bg-white/10 text-stone-200 cursor-pointer"
                    title="Fechar leitor"
                  >
                    <X className="w-5 h-5" />
                  </button>
                  <div className="min-w-0">
                    <div className="font-display text-lg font-semibold truncate">{readerPub.title}</div>
                    <div className="text-[11px] text-stone-400 truncate">
                      {readerPub.author} · Página {currentReaderPageNumber} de {visualPages.length}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={readerMode}
                    onChange={(e) => {
                      setReaderMode(e.target.value);
                      setReaderPageRatio(getReaderPageRatio(e.target.value));
                    }}
                    className="px-2.5 py-1.5 text-xs rounded-lg bg-white/10 border border-white/15 text-white"
                  >
                    {APP_CONFIG.readingModes.map((m) => (
                      <option key={m.id} value={m.id} className="bg-stone-900 text-white">
                        {m.label}
                      </option>
                    ))}
                  </select>
                  {(user?.id === readerPub.owner_id || user?.role === 'admin') && (
                    <button
                      type="button"
                      onClick={() => {
                        const srcNum = visualPages[currentReaderPageIndex]?.sourcePageNumber;
                        const p =
                          readerPages.find((pg) => pg.page_number === srcNum) || readerPages[currentReaderPageIndex];
                        setPageEditDraft({ chapterTitle: p?.chapter_title || '', contentText: p?.content_text || '' });
                        setEditingPageMode((v) => !v);
                      }}
                      className="px-2.5 py-1.5 text-xs rounded-lg bg-white/10 hover:bg-white/20 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Editar</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#9A3412] text-white hover:bg-[#7C2D12] inline-flex items-center gap-1.5 cursor-pointer"
                    title="Preencher tela inteira"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Tela Inteira</span>
                  </button>
                </div>
              </div>
            )}

            {/* 3D Canvas OR Original Document Viewer */}
            <div className="relative flex-1 overflow-hidden">
              {/* Compact Floating Corner Bar when in Fullscreen Mode */}
              {isFullscreen && readerCoverView === 'reading' && (
                <div className="absolute top-3 right-3 z-30 flex items-center gap-2 bg-black/50 backdrop-blur-md border border-white/15 rounded-lg px-2.5 py-1.5 text-xs">
                  <span className="font-mono-tabular text-stone-300 px-1.5">
                    {currentReaderPageNumber}/{visualPages.length}
                  </span>
                  <button
                    type="button"
                    onClick={cycleThemeMode}
                    className="px-2 py-1 rounded hover:bg-white/15 text-stone-200 inline-flex items-center gap-1 cursor-pointer"
                    title="Alternar tema: Sistema / Claro / Escuro"
                  >
                    {customization.themeMode === 'system' ? (
                      <Monitor className="w-3.5 h-3.5" />
                    ) : customization.themeMode === 'light' ? (
                      <Sun className="w-3.5 h-3.5" />
                    ) : (
                      <Moon className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {customization.themeMode === 'system'
                        ? 'Sistema'
                        : customization.themeMode === 'light'
                          ? 'Claro'
                          : 'Escuro'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    title="Sair da tela inteira"
                  >
                    <Minimize2 className="w-3.5 h-3.5" />
                    <span>Sair da Tela Inteira</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
                      setReaderOpen(false);
                    }}
                    className="p-1.5 rounded hover:bg-white/15 text-stone-200 cursor-pointer"
                    title="Fechar leitor"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {readerMode === 'document' &&
              readerPub.original_filename &&
              readerCoverView === 'reading' ? (
                <div className="w-full h-full flex flex-col bg-stone-900">
                  {readerPub.original_mime === 'application/pdf' ? (
                    <iframe
                      title={readerPub.title}
                      src={`/api/publications/${readerPub.id}/original`}
                      className="w-full h-full border-0 bg-white"
                    />
                  ) : (
                    <div className="flex-1 overflow-y-auto p-6 sm:p-10 max-w-4xl mx-auto w-full bg-white text-stone-900 my-4 rounded-lg shadow-xl">
                      {readerPages.map((pg) => (
                        <div key={pg.id} className="mb-10 pb-8 border-b border-stone-200">
                          <div className="text-xs uppercase tracking-widest text-stone-400 mb-3">
                            {pg.chapter_title} · Pág. {pg.page_number}
                          </div>
                          {pg.image_url && (
                            <img src={pg.image_url} alt={pg.chapter_title} className="max-h-96 mx-auto mb-6 rounded" />
                          )}
                          <div
                            className="prose prose-stone max-w-none leading-relaxed"
                            dangerouslySetInnerHTML={{ __html: pg.content_html }}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Book3DStage
                    pub={readerPub}
                    pages={visualPages}
                    spreadIndex={spreadIndex}
                    custom={customization}
                    readingMode={readerMode}
                    forceSinglePage={isCompactReaderViewport}
                    isDarkTheme={effectiveDark}
                    isFullscreen={isFullscreen}
                    onPageRatioChange={setReaderPageRatio}
                    onSpreadChange={handleSpreadChange}
                    onStartReached={() => setReaderCoverView('front-closed')}
                    onEndReached={() => setReaderCoverView('back-closed')}
                  />
                  {readerCoverView !== 'reading' && (
                    <AnimatedHardCoverStage
                      publication={readerPub}
                      side={readerCoverView === 'back-closed' ? 'back' : 'front'}
                      isSinglePage={readerIsSingle}
                      isRtl={readerIsRtl}
                      onOpen={() => setReaderCoverView('reading')}
                      onClose={() => {
                        if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
                        setReaderOpen(false);
                      }}
                    />
                  )}
                </>
              )}

              {/* Inline Page / AI Edit Drawer */}
              {editingPageMode && (
                <div className="absolute inset-y-0 right-0 w-full max-w-md bg-[#1C1917] border-l border-white/15 p-5 flex flex-col gap-4 z-30 overflow-y-auto">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-xl font-semibold">Editar &amp; Continuar Obra</h3>
                    <button type="button" onClick={() => setEditingPageMode(false)} className="p-1 cursor-pointer">
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <input
                    type="text"
                    value={pageEditDraft.chapterTitle}
                    onChange={(e) => setPageEditDraft((p) => ({ ...p, chapterTitle: e.target.value }))}
                    placeholder="Título do capítulo"
                    className="px-3 py-2 text-xs rounded-lg bg-black/40 border border-white/15"
                  />
                  <textarea
                    rows={9}
                    value={pageEditDraft.contentText}
                    onChange={(e) => setPageEditDraft((p) => ({ ...p, contentText: e.target.value }))}
                    className="p-3 text-xs rounded-lg bg-black/40 border border-white/15 leading-relaxed"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleSaveManualPageEdit}
                      className="flex-1 py-2 text-xs font-semibold rounded-lg bg-[#9A3412] text-white cursor-pointer"
                    >
                      Salvar Página
                    </button>
                    {readerPub.ai_generated ? (
                      <button
                        type="button"
                        disabled={aiWorking}
                        onClick={handleRegenerateCurrentPage}
                        className="px-3 py-2 text-xs font-semibold rounded-lg border border-white/20 hover:bg-white/10 cursor-pointer"
                      >
                        {aiWorking ? '...' : 'Regenerar IA'}
                      </button>
                    ) : null}
                  </div>

                  {readerPub.ai_generated ? (
                    <div className="pt-4 border-t border-white/15 space-y-2">
                      <div className="text-xs font-semibold text-stone-300">Continuar História (Sem Perder Nada)</div>
                      <textarea
                        rows={3}
                        value={aiContinueInput}
                        onChange={(e) => setAiContinueInput(e.target.value)}
                        placeholder="Descreva o que acontece nos próximos capítulos..."
                        className="w-full p-2.5 text-xs rounded-lg bg-black/40 border border-white/15"
                      />
                      <button
                        type="button"
                        disabled={aiWorking}
                        onClick={handleContinueStoryInReader}
                        className="w-full py-2 text-xs font-semibold rounded-lg bg-stone-100 text-stone-900 cursor-pointer"
                      >
                        {aiWorking ? 'Gerando continuação...' : 'Gerar +2 Páginas com IA'}
                      </button>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Collapsible Bottom Control Dock (only shown in Windowed Mode so Fullscreen stays 100% unobstructed) */}
              {!isFullscreen && (
                <div
                  className={`absolute left-1/2 -translate-x-1/2 bottom-4 z-20 w-[min(900px,94vw)] transition-transform duration-200 ${
                    dockCollapsed ? 'translate-y-[calc(100%-26px)]' : 'translate-y-0'
                  }`}
                >
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setDockCollapsed((d) => !d)}
                      className="px-4 py-1 rounded-t-lg bg-[#1C1917]/95 border border-b-0 border-white/15 text-[11px] text-stone-300 cursor-pointer"
                    >
                      {dockCollapsed ? '▴ Mostrar Controles' : '▾ Ocultar Controles (H)'}
                    </button>
                  </div>
                  <div className="bg-[#1C1917]/95 border border-white/15 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3 flex-1 min-w-[200px]">
                      <span className="font-mono-tabular text-stone-400 shrink-0">
                        {currentReaderPageNumber}/{visualPages.length}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={lastReaderSpreadIndex}
                        step={readerIsSingle ? 1 : 2}
                        value={spreadIndex}
                        onChange={(e) => handleSpreadChange(Number(e.target.value))}
                        className="w-full accent-[#EA580C]"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={cycleThemeMode}
                        className="px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/15 inline-flex items-center gap-1.5 text-xs cursor-pointer"
                        title="Alternar tema: Sistema / Claro / Escuro"
                      >
                        {customization.themeMode === 'system' ? (
                          <>
                            <Monitor className="w-3.5 h-3.5" />
                            <span>Sistema</span>
                          </>
                        ) : customization.themeMode === 'light' ? (
                          <>
                            <Sun className="w-3.5 h-3.5" />
                            <span>Claro</span>
                          </>
                        ) : (
                          <>
                            <Moon className="w-3.5 h-3.5" />
                            <span>Escuro</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomization((c) => ({ ...c, soundEnabled: !c.soundEnabled }))}
                        className="p-1.5 rounded-lg bg-black/40 border border-white/15 cursor-pointer"
                        title="Som de papel"
                      >
                        {customization.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                      </button>
                      {ACCOUNT_FEATURES_ENABLED && (
                        <button
                          type="button"
                          onClick={() => handleSaveOffline(readerPub.id)}
                          className="p-1.5 rounded-lg bg-black/40 border border-white/15 cursor-pointer"
                          title="Salvar offline"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== AUTH / RECOVERY / ADMIN SETUP MODAL ==================== */}
      {authModalOpen && ACCOUNT_FEATURES_ENABLED && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold">
                {authView === 'login' && 'Entrar na ReadingLibrary'}
                {authView === 'register' && 'Criar Conta Gratuita'}
                {authView === 'forgot' && 'Recuperar Senha'}
                {authView === 'admin-setup' && 'Configurar Conta Administradora'}
              </h2>
              <button type="button" onClick={() => setAuthModalOpen(false)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-2 border-b border-stone-200 dark:border-stone-800 pb-2 text-xs">
              <button
                type="button"
                onClick={() => setAuthView('login')}
                className={`px-3 py-1.5 rounded-md cursor-pointer ${authView === 'login' ? 'bg-[#9A3412] text-white font-semibold' : ''}`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => setAuthView('register')}
                className={`px-3 py-1.5 rounded-md cursor-pointer ${authView === 'register' ? 'bg-[#9A3412] text-white font-semibold' : ''}`}
              >
                Cadastrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthView('forgot');
                  setForgotStep('email');
                }}
                className={`px-3 py-1.5 rounded-md cursor-pointer ${authView === 'forgot' ? 'bg-[#9A3412] text-white font-semibold' : ''}`}
              >
                Recuperar Senha
              </button>
              {(needsAdminBootstrap || hasEnvAdminPasscode) && (
                <button
                  type="button"
                  onClick={() => setAuthView('admin-setup')}
                  className={`px-3 py-1.5 rounded-md cursor-pointer ${authView === 'admin-setup' ? 'bg-stone-900 text-white font-semibold' : ''}`}
                >
                  Admin
                </button>
              )}
            </div>

            {authMsg && (
              <div
                className={`p-3 rounded-lg text-xs ${
                  authMsg.type === 'error'
                    ? 'bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200'
                    : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                }`}
              >
                {authMsg.text}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-3.5 text-sm">
              {(authView === 'register' || authView === 'admin-setup') && (
                <input
                  type="text"
                  required
                  placeholder="Nome completo"
                  value={authForm.name}
                  onChange={(e) => setAuthForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                />
              )}

              <input
                type="email"
                required
                placeholder="Seu e-mail"
                value={authForm.email}
                onChange={(e) => setAuthForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
              />

              {authView !== 'forgot' && (
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Senha (mínimo 6 caracteres)"
                  value={authForm.password}
                  onChange={(e) => setAuthForm((f) => ({ ...f, password: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                />
              )}

              {authView === 'admin-setup' && hasEnvAdminPasscode && (
                <input
                  type="password"
                  required
                  placeholder="Código ADMIN_BOOTSTRAP_PASSCODE"
                  value={authForm.adminPasscode}
                  onChange={(e) => setAuthForm((f) => ({ ...f, adminPasscode: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                />
              )}

              {authView === 'forgot' && forgotStep === 'code' && (
                <>
                  <input
                    type="text"
                    required
                    placeholder="Código de 6 dígitos"
                    value={authForm.resetCode}
                    onChange={(e) => setAuthForm((f) => ({ ...f, resetCode: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent font-mono-tabular"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Nova senha"
                    value={authForm.newPassword}
                    onChange={(e) => setAuthForm((f) => ({ ...f, newPassword: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
                  />
                </>
              )}

              {authView === 'register' && (
                <label className="flex items-start gap-2 text-xs text-stone-600 dark:text-stone-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={authForm.lgpdAccepted}
                    onChange={(e) => setAuthForm((f) => ({ ...f, lgpdAccepted: e.target.checked }))}
                    className="mt-0.5 accent-[#9A3412]"
                  />
                  <span>
                    Concordo com os Termos de Uso, Política de Direitos Autorais e tratamento de dados pessoais conforme
                    a LGPD.
                  </span>
                </label>
              )}

              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#9A3412] text-white font-semibold hover:bg-[#7C2D12] cursor-pointer"
              >
                {authView === 'login' && 'Entrar'}
                {authView === 'register' && 'Criar Conta'}
                {authView === 'admin-setup' && 'Ativar Conta Administradora'}
                {authView === 'forgot' && (forgotStep === 'email' ? 'Gerar Código de Recuperação' : 'Redefinir Senha')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ==================== REPORT / COPYRIGHT MODAL ==================== */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold">Denunciar / Direitos Autorais</h3>
              <button type="button" onClick={() => setReportTarget(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-stone-500">Obra: {reportTarget.title}</p>
            <select
              value={reportForm.reason}
              onChange={(e) => setReportForm((r) => ({ ...r, reason: e.target.value }))}
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
            >
              <option>Direitos Autorais (DMCA)</option>
              <option>Conteúdo Impróprio ou Ilegal</option>
              <option>Arquivo Corrompido ou Malicioso</option>
            </select>
            <textarea
              rows={3}
              placeholder="Descreva os detalhes da solicitação..."
              value={reportForm.details}
              onChange={(e) => setReportForm((r) => ({ ...r, details: e.target.value }))}
              className="w-full p-3 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent"
            />
            <button
              type="button"
              onClick={async () => {
                await apiFetch(`/api/publications/${reportTarget.id}/report`, {
                  method: 'POST',
                  body: JSON.stringify(reportForm),
                });
                setReportTarget(null);
                showToast('Solicitação enviada à moderação.');
              }}
              className="w-full py-2.5 rounded-lg bg-[#9A3412] text-white text-xs font-semibold cursor-pointer"
            >
              Enviar Denúncia
            </button>
          </div>
        </div>
      )}

      {/* ==================== MOBILE APP & CAPACITOR PACKAGING MODAL ==================== */}
      {mobileModalOpen && !isNativeApp && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#FCFBF8] dark:bg-[#1C1917] border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold">Aplicativo Mobile Android &amp; iOS</h3>
              <button type="button" onClick={() => setMobileModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs leading-relaxed text-stone-600 dark:text-stone-300">
              <p>
                <strong>1. Instalação pelo navegador (PWA):</strong> Esta plataforma já funciona
                como aplicativo instalável offline com Service Worker, cache em IndexedDB e sincronização automática. No
                iPhone/iPad, toque em <em>Compartilhar &rarr; Adicionar à Tela de Início</em>. No Android, use o botão
                Instalar do navegador.
              </p>
              <p>
                <strong>2. APK nativo Android:</strong> O APK não fica automaticamente na pasta Arquivos do celular.
                Primeiro, abra o GitHub Actions pelo link abaixo e escolha a execução mais recente com status
                <strong> Success</strong>. Na página da execução, role até <strong>Artifacts</strong> e toque em
                <code> ReadingLibrary-Android-APK</code>.
              </p>
              <p>
                O celular baixa um ZIP. Abra <strong>Arquivos &gt; Downloads</strong>, extraia o ZIP e toque em
                <code> ReadingLibrary.apk</code>. Se o Android pedir, permita temporariamente a instalação pelo navegador
                ou pelo app Arquivos. Se a execução do Actions falhou, ela não tem Artifact para baixar.
              </p>
            </div>
            <a
              href="https://github.com/rehkkj/ReadingLibrary/actions"
              target="_blank"
              rel="noreferrer"
              className="block w-full rounded-lg border border-stone-300 px-4 py-2.5 text-center text-xs font-semibold text-[#9A3412] hover:bg-stone-100 dark:border-stone-700 dark:text-[#EA580C] dark:hover:bg-stone-900"
            >
              Abrir GitHub Actions
            </a>
            <button
              type="button"
              onClick={() => setMobileModalOpen(false)}
              className="w-full py-2.5 rounded-lg bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900 text-xs font-semibold cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}

      {/* TOAST FEEDBACK */}
      {toast && (
        <div
          className={`fixed bottom-20 md:bottom-6 right-6 z-50 px-4 py-3 rounded-xl text-xs font-medium shadow-lg border ${
            toast.type === 'err'
              ? 'bg-red-900 text-red-50 border-red-700'
              : 'bg-[#1C1917] text-[#F7F4EE] border-stone-700'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
