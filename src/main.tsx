import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import App from './App.tsx';

export interface ReaderThemePreset {
  id: 'light' | 'dark';
  label: string;
  paperBg: string;
  paperAltBg: string;
  inkColor: string;
  mutedColor: string;
  spineColor: string;
  coverColor: string;
  deskColor: string;
  roughness: number;
  sheen: number;
  grainIntensity: number;
}

export const APP_CONFIG = {
  brandName: 'ReadingLibrary',
  genres: [
    'Todos',
    'Fantasia',
    'Romance',
    'Terror',
    'Ficção Científica',
    'Suspense',
    'Aventura',
    'Comédia',
    'Educação',
    'História',
    'Tecnologia',
  ],
  readingModes: [
    { id: 'magazine', label: 'Revista (2 Páginas)', shortLabel: 'Revista', rtl: false, singlePage: false },
    { id: 'book', label: 'Livro Físico 3D', shortLabel: 'Livro 3D', rtl: false, singlePage: false },
    { id: 'manga', label: 'Mangá (Dir → Esq)', shortLabel: 'Mangá', rtl: true, singlePage: false },
    { id: 'comic', label: 'Gibi / HQ', shortLabel: 'Gibi / HQ', rtl: false, singlePage: false },
    { id: 'document', label: 'Documento Original', shortLabel: 'Original', rtl: false, singlePage: true },
  ],
  themePresets: [
    {
      id: 'light',
      label: 'Claro',
      paperBg: '#FAF7F0',
      paperAltBg: '#F4F0E7',
      inkColor: '#1C1917',
      mutedColor: '#6B6560',
      spineColor: '#9A3412',
      coverColor: '#1C1917',
      deskColor: '#161311',
      roughness: 0.90,
      sheen: 0.06,
      grainIntensity: 0.14,
    },
    {
      id: 'dark',
      label: 'Escuro',
      paperBg: '#191614',
      paperAltBg: '#151210',
      inkColor: '#ECE7DF',
      mutedColor: '#A8A29E',
      spineColor: '#9A3412',
      coverColor: '#0C0A09',
      deskColor: '#070605',
      roughness: 0.88,
      sheen: 0.05,
      grainIntensity: 0.08,
    },
  ] as ReaderThemePreset[],
  heroImage: '/src/assets/images/hero_reading_library_1796314499045.jpg',
};

if (typeof window !== 'undefined') {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
