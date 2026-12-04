import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  continueStoryWithGemini,
  generateFullStoryWithGemini,
  regeneratePageWithGemini,
} from './server-ai.ts';
import {
  generateArchivalCoverSvg,
  parseUploadedDocument,
  sanitizeHtml,
  validateUploadedFile,
} from './server-parsers.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'storage');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const EXTRACTED_DIR = path.join(DATA_DIR, 'extracted');
const COVERS_DIR = path.join(DATA_DIR, 'covers');
const DB_PATH = path.join(DATA_DIR, 'readinglibrary.db');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(EXTRACTED_DIR, { recursive: true });
fs.mkdirSync(COVERS_DIR, { recursive: true });

const SESSION_COOKIE = 'rl_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export interface DbUser {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: 'user' | 'admin';
  plan: string;
  is_active: number;
  avatar_color: string;
  bio: string;
  notifications_config_json: string;
  privacy_lgpd_accepted_at: string;
  created_at: string;
}

export function initDatabase(dbFilePath = DB_PATH): Database.Database {
  const db = new Database(dbFilePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      plan TEXT NOT NULL DEFAULT 'free',
      is_active INTEGER NOT NULL DEFAULT 1,
      avatar_color TEXT NOT NULL DEFAULT '#9A3412',
      bio TEXT NOT NULL DEFAULT '',
      notifications_config_json TEXT NOT NULL DEFAULT '{"newReleases":true,"readingReminder":false,"aiReady":true}',
      privacy_lgpd_accepted_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      device_info TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS plans_config (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      price_monthly REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'BRL',
      billing_cycle TEXT NOT NULL DEFAULT 'mensal',
      ai_monthly_credits INTEGER NOT NULL DEFAULT 0,
      max_storage_mb INTEGER NOT NULL DEFAULT 150,
      allow_ai_studio INTEGER NOT NULL DEFAULT 0,
      allow_ai_covers INTEGER NOT NULL DEFAULT 0,
      allow_ai_manga INTEGER NOT NULL DEFAULT 0,
      allow_export INTEGER NOT NULL DEFAULT 1,
      features_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS publications (
      id TEXT PRIMARY KEY,
      owner_id TEXT,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      synopsis TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Livros',
      genre TEXT NOT NULL DEFAULT 'Ficção Científica',
      reading_mode TEXT NOT NULL DEFAULT 'book',
      visibility TEXT NOT NULL DEFAULT 'public',
      is_featured INTEGER NOT NULL DEFAULT 0,
      cover_url TEXT NOT NULL DEFAULT '',
      original_filename TEXT NOT NULL DEFAULT '',
      original_mime TEXT NOT NULL DEFAULT '',
      original_path TEXT NOT NULL DEFAULT '',
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      page_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ready',
      views_count INTEGER NOT NULL DEFAULT 0,
      favorites_count INTEGER NOT NULL DEFAULT 0,
      ai_generated INTEGER NOT NULL DEFAULT 0,
      ai_bible_json TEXT NOT NULL DEFAULT '[]',
      has_scanned_pages INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS publication_pages (
      id TEXT PRIMARY KEY,
      publication_id TEXT NOT NULL,
      page_number INTEGER NOT NULL,
      chapter_title TEXT NOT NULL DEFAULT '',
      content_text TEXT NOT NULL DEFAULT '',
      content_html TEXT NOT NULL DEFAULT '',
      image_url TEXT,
      layout_json TEXT,
      FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_pages_pub ON publication_pages(publication_id, page_number);

    CREATE TABLE IF NOT EXISTS reading_progress (
      user_id TEXT NOT NULL,
      publication_id TEXT NOT NULL,
      current_page INTEGER NOT NULL DEFAULT 1,
      total_pages INTEGER NOT NULL DEFAULT 1,
      percent INTEGER NOT NULL DEFAULT 0,
      reader_settings_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, publication_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL,
      publication_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, publication_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      publication_id TEXT NOT NULL,
      reporter_id TEXT,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_usage_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      publication_id TEXT,
      action TEXT NOT NULL,
      model TEXT NOT NULL,
      tokens_estimate INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS processing_jobs (
      id TEXT PRIMARY KEY,
      publication_id TEXT,
      user_id TEXT,
      filename TEXT NOT NULL,
      status TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
  `);

  const now = new Date().toISOString();

  // Seed plans if empty
  const planCount = (db.prepare('SELECT COUNT(*) as c FROM plans_config').get() as { c: number }).c;
  if (planCount === 0) {
    const insPlan = db.prepare(`
      INSERT INTO plans_config (id, name, description, price_monthly, currency, billing_cycle, ai_monthly_credits, max_storage_mb, allow_ai_studio, allow_ai_covers, allow_ai_manga, allow_export, features_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insPlan.run(
      'free',
      'Leitor Essencial',
      'Leitura universal em 3D, biblioteca pessoal, sincronização entre dispositivos e leitura offline.',
      0,
      'BRL',
      'mensal',
      0,
      150,
      0,
      0,
      0,
      1,
      JSON.stringify([
        'Envio ilimitado de PDF, EPUB, DOCX, TXT, HTML e CBZ (até 150 MB)',
        'Motor de virada de páginas 3D ultrarrealista',
        'Todos os 7 modos de leitura e temas visuais',
        'Sincronização na nuvem e leitura offline no app',
      ]),
      now,
    );
    insPlan.run(
      'pro',
      'Estúdio Criador IA',
      'Plano completo com criação de livros, mangás, HQs e revistas por Inteligência Artificial e armazenamento expandido.',
      29.9,
      'BRL',
      'mensal',
      60,
      5120,
      1,
      1,
      1,
      1,
      JSON.stringify([
        'Criação completa de livros, contos e revistas com IA',
        'Estúdio de Mangás e HQs com quadros, falas e consistência visual',
        'Geração de capas artísticas e ilustrações em cada capítulo',
        'Continuação inteligente e regeneração de páginas sem perder progresso',
        '5 GB de biblioteca privada na nuvem',
      ]),
      now,
    );
  }

  // Seed categories if empty
  const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
  if (catCount === 0) {
    const cats = [
      ['Livros', 'livros', 'Romances, ficção literária, ensaios e obras clássicas.', 1],
      ['Mangás', 'mangas', 'Leitura oriental da direita para a esquerda com retículas.', 2],
      ['Manhwas', 'manhwas', 'Quadrinhos coreanos em fluxo contínuo ou paginado.', 3],
      ['Webtoons', 'webtoons', 'Narrativas digitais verticais otimizadas para toque.', 4],
      ['HQs / Gibis', 'hqs-gibis', 'Histórias em quadrinhos ocidentais e graphic novels.', 5],
      ['Revistas', 'revistas', 'Publicações editoriais, fotografia, cultura e design.', 6],
      ['Apostilas', 'apostilas', 'Materiais didáticos, cursos e guias de estudo.', 7],
      ['Artigos', 'artigos', 'Papers científicos, ensaios técnicos e periódicos.', 8],
      ['Contos', 'contos', 'Narrativas curtas para leitura imersiva em uma sessão.', 9],
      ['Documentos', 'documentos', 'PDFs, relatórios e arquivos preservados em layout fiel.', 10],
    ] as const;
    const insCat = db.prepare('INSERT INTO categories (id, name, slug, description, sort_order) VALUES (?, ?, ?, ?, ?)');
    for (const [name, slug, desc, order] of cats) {
      insCat.run(`cat_${slug}`, name, slug, desc, order);
    }
  }

  // Seed curated showcase publications if empty
  const pubCount = (db.prepare('SELECT COUNT(*) as c FROM publications').get() as { c: number }).c;
  if (pubCount === 0) {
    seedShowcasePublications(db, now);
  }

  return db;
}

function seedShowcasePublications(db: Database.Database, now: string) {
  const insertPub = db.prepare(`
    INSERT INTO publications (id, owner_id, title, author, synopsis, category, genre, reading_mode, visibility, is_featured, cover_url, original_filename, original_mime, original_path, file_size_bytes, page_count, status, views_count, favorites_count, ai_generated, ai_bible_json, created_at, updated_at)
    VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'public', ?, ?, '', 'text/plain', '', ?, ?, 'ready', ?, ?, 0, '[]', ?, ?)
  `);
  const insertPage = db.prepare(`
    INSERT INTO publication_pages (id, publication_id, page_number, chapter_title, content_text, content_html, image_url, layout_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const showcase = [
    {
      id: 'pub_observatorio_norte',
      title: 'O Observatório das Brumas do Norte',
      author: 'Helena Vasconcelos',
      synopsis:
        'Em uma cordilheira esquecida além do paralelo sessenta, um cartógrafo encontra um observatório de pedra que registra mapas de céus que ainda não existem.',
      category: 'Livros',
      genre: 'Fantasia',
      readingMode: 'book',
      featured: 1,
      coverUrl: '/src/assets/images/cover_fantasy_chronicle_1796314498871.jpg',
      views: 1840,
      favs: 312,
      pages: [
        {
          chapter: 'Capítulo I — A Subida pelo Pinheiral',
          text: 'Quando a neblina descia dos picos cinzentos, a trilha de pedra desaparecia sob um tapete silencioso de líquen e geada. Mateus ajustou a alça da pasta de couro onde carregava os sextantes herdados de seu avô e ergueu a lanterna contra o crepúsculo.\n\nLá em cima, recortada contra o violeta frio do céu nórdico, a cúpula de bronze do antigo observatório começava a brilhar. Ninguém havia subido aquela encosta nos últimos quarenta invernos, mas uma janela estreita no terceiro pavimento pulsava com luz âmbar.',
          image: null,
        },
        {
          chapter: 'Capítulo I — As Lentes de Obsidiana',
          text: 'A porta de carvalho não tinha fechadura, apenas um entalhe circular onde a mão se encaixava com precisão inquietante. Lá dentro, o cheiro de pergaminho envelhecido e ozônio preenchia o salão circular.\n\nSobre a mesa central repousava um atlas aberto em papel grosso, cujas bordas pareciam ter sido costuradas à mão. Cada página mostrava constelações desconhecidas ligadas por linhas douradas que mudavam sutilmente de posição conforme o vento girava a cúpula acima.',
          image: '/src/assets/images/cover_fantasy_chronicle_1796314498871.jpg',
        },
        {
          chapter: 'Capítulo II — O Guardião do Pêndulo',
          text: '— Você demorou três dias a mais do que o previsto nos cálculos — disse uma voz calma vinda da galeria superior.\n\nMateus virou-se devagar. Um homem de casaco de lã escura descia a escada em espiral segurando um relógio de bolso sem ponteiros. No lugar dos números, havia pequenas fases lunares gravadas em marfim.\n\n— O céu não espera pelos que duvidam das próprias medidas — completou o desconhecido, apontando para o mapa aberto sobre a mesa.',
          image: null,
        },
        {
          chapter: 'Capítulo II — A Primeira Virada',
          text: 'Ao tocar a folha direita do atlas, Mateus sentiu a resistência áspera da fibra de algodão sob os dedos. A página curvou-se com peso real, revelando uma projeção cartográfica detalhada do vale abaixo — não como ele era naquela noite, mas como seria cem anos depois.\n\nAli, onde hoje havia apenas pinheiros e neve, desenhavam-se canais iluminados e pontes suspensas entre as montanhas. A história do observatório não pertencia ao passado; era um diário escrito de trás para frente.',
          image: null,
        },
      ],
    },
    {
      id: 'pub_chuva_shinjuku',
      title: 'Ecos da Chuva em Shinjuku — Vol. 1',
      author: 'Kenji Takahashi',
      synopsis:
        'Mangá noir em leitura tradicional da direita para a esquerda. Um mensageiro noturno descobre transmissões clandestinas gravadas nas gotas de chuva sobre os telhados de Tóquio.',
      category: 'Mangás',
      genre: 'Suspense',
      readingMode: 'manga',
      featured: 1,
      coverUrl: '/src/assets/images/cover_manga_eclipse_1796314499387.jpg',
      views: 2490,
      favs: 528,
      pages: [
        {
          chapter: 'Capítulo 01 — Frequência Zero',
          text: 'QUADRO 1 (Plano aberto do terraço sob chuva intensa): Os cabos elétricos cortam o céu escuro acima dos letreiros em néon.\nNARRAÇÃO: "Às duas da manhã, toda a cidade parece dormir — menos as antenas no alto do bloco 7."\nQUADRO 2 (Close nos olhos de Ren): A mochila impermeável pesa nas costas enquanto ele ajusta o receptor portátil.',
          image: '/src/assets/images/cover_manga_eclipse_1796314499387.jpg',
        },
        {
          chapter: 'Capítulo 01 — O Beco Molhado',
          text: 'QUADRO 1: Dois vultos com guarda-chuvas transparentes atravessam o beco estreito refletindo placas luminosas no asfalto.\nREN: "Se o pacote chegar antes do amanhecer, ninguém no distrito sul vai precisar saber quem ligou o transmissor."\nSFX: *SHHHHHH* (chuva batendo nas telhas metálicas).',
          image: null,
        },
        {
          chapter: 'Capítulo 01 — Sinal Interceptado',
          text: 'QUADRO 1 (Ângulo holandês): O visor do aparelho pisca com uma onda sonora perfeita.\nVOZ NO RÁDIO: "Estação Eclipse respondendo. Você está ouvindo do telhado certo, garoto."\nQUADRO 2 (Silhueta contra os arranha-céus): Ren dá um passo até a grade metálica, olhando o horizonte chuvoso.',
          image: null,
        },
        {
          chapter: 'Capítulo 02 — A Chave de Grafite',
          text: 'QUADRO 1: Dentro da cabine de manutenção, pilhas de cadernos com anotações em nanquim repousam secas sob uma lona.\nREN: "Então foi aqui que o antigo arquivista escondeu as matrizes originais."\nNARRAÇÃO: A próxima página revelaria o mapa completo da rede subterrânea.',
          image: null,
        },
      ],
    },
    {
      id: 'pub_horizonte_orbital',
      title: 'Horizonte Orbital: Crônicas de Épsilon',
      author: 'Dr. Arthur Pendelton',
      synopsis:
        'Ficção científica clássica sobre a construção do primeiro anel orbital habitável acima de um planeta desértico de óxido vermelho.',
      category: 'Livros',
      genre: 'Ficção Científica',
      readingMode: 'book',
      featured: 1,
      coverUrl: '/src/assets/images/cover_scifi_horizon_1796314500048.jpg',
      views: 1520,
      favs: 289,
      pages: [
        {
          chapter: 'Prólogo — A Curvatura do Silêncio',
          text: 'Visto da estação central, o planeta Épsilon IV parecia uma esfera de terracota polida flutuando no veludo absoluto do vácuo. O anel de titânio que o circundava completara sua última solda orbital há apenas seis horas.\n\nClara observou os dados de telemetria estabilizarem em verde suave. Dez mil engenheiros e colonos aguardavam nos módulos pressurizados o anúncio oficial de rotação gravitacional.',
          image: '/src/assets/images/cover_scifi_horizon_1796314500048.jpg',
        },
        {
          chapter: 'Capítulo I — Tempestade de Silício',
          text: 'Lá embaixo, nas planícies avermelhadas, uma frente de poeira com quatrocentos quilômetros de extensão começava a girar em espiral. Os sensores atmosféricos captaram um pulso eletromagnético regular vindo exatamente do centro da depressão.\n\nNão era um fenômeno meteorológico comum. A frequência obedecia a uma progressão matemática prima.',
          image: null,
        },
        {
          chapter: 'Capítulo I — Descida em Cápsula',
          text: '— Preparar módulo de reconhecimento delta — ordenou Clara, prendendo o capacete ao colarinho magnético do traje. — Se existe uma estrutura enterrada sob aquelas dunas, precisamos mapeá-la antes que a ionosfera feche nossa janela de comunicação.',
          image: null,
        },
      ],
    },
    {
      id: 'pub_revista_monolith',
      title: 'Monolith Editorial — Arquitetura & Luz',
      author: 'Coletivo Monolith',
      synopsis:
        'Revista trimestral dedicada à arquitetura brutalista e museológica, escadarias escultóricas, acústica de galerias e design editorial impresso.',
      category: 'Revistas',
      genre: 'História',
      readingMode: 'magazine',
      featured: 1,
      coverUrl: '/src/assets/images/cover_design_magazine_1796314500905.jpg',
      views: 1310,
      favs: 245,
      pages: [
        {
          chapter: 'Editorial — O Peso da Luz Natural',
          text: 'EDIÇÃO 14 · PRIMAVERA\n\nQuando caminhamos por uma galeria revestida em calcário travertino, não observamos apenas a forma da parede — sentimos o tempo através da sombra projetada no piso.\n\nNesta edição, visitamos três museus contemporâneos onde aberturas zenitais substituem completamente a iluminação artificial durante oito horas por dia.',
          image: '/src/assets/images/cover_design_magazine_1796314500905.jpg',
        },
        {
          chapter: 'Ensaio — Geometria em Espiral',
          text: 'A escadaria helicoidal sem pilar central desafia a percepção intuitiva de equilíbrio. O concreto aparente moldado em fôrmas de madeira de pinho preserva o veio orgânico das tábuas, criando uma ponte tátil entre engenharia estrutural e artesanato.\n\nDica de leitura: alterne para o modo Revista ou Livro Físico 3D para sentir o ritmo editorial de página dupla.',
          image: null,
        },
        {
          chapter: 'Entrevista — Papel, Tinta e Permanência',
          text: 'Por que ainda projetamos edições pensadas para serem folheadas? Porque o gesto físico de virar uma página estabelece uma pausa cognitiva essencial. Nossa memória espacial lembra se uma ideia estava no topo da página esquerda ou na dobra inferior direita.',
          image: null,
        },
      ],
    },
    {
      id: 'pub_manual_leitura_universal',
      title: 'Guia da Leitura Tátil e Preservação Digital',
      author: 'ReadingLibrary Editorial',
      synopsis:
        'Manual interativo oficial explicando os modos de leitura, física de papel 3D, conversão automática de PDFs/EPUBs/DOCX e dicas de conforto visual.',
      category: 'Apostilas',
      genre: 'Educação',
      readingMode: 'magazine',
      featured: 0,
      coverUrl: '/src/assets/images/hero_reading_library_1796314499045.jpg',
      views: 980,
      favs: 194,
      pages: [
        {
          chapter: '1. Física Real de Virada de Página',
          text: 'Na ReadingLibrary, cada folha é uma malha tridimensional deformável com 1.700+ vértices calculados em tempo real. Quando você puxa o canto superior, inferior ou a borda lateral com o dedo ou mouse, o papel reage ao ângulo de tração, cria curvatura cônica natural, projeta sombra dinâmica na página oposta e retorna com amortecimento elástico realista.',
          image: '/src/assets/images/hero_reading_library_1796314499045.jpg',
        },
        {
          chapter: '2. Importação Universal Automática',
          text: 'Envie arquivos PDF (com texto ou escaneados), EPUB, DOCX, CBZ, HTML ou TXT. Nosso motor extrai capítulos, imagens embutidas e gera miniaturas automaticamente, mantendo o arquivo original intacto para leitura no modo Documento Original.',
          image: null,
        },
        {
          chapter: '3. Tema Claro/Escuro e Leitura Offline',
          text: 'Alterne entre tema Claro, Escuro ou Automático do Sistema com conforto visual em revista de duas páginas preenchidas na tela. Salve suas obras favoritas offline no celular ou computador e retome exatamente na mesma página em qualquer dispositivo.',
          image: null,
        },
      ],
    },
    {
      id: 'pub_o_ultimo_relojoeiro',
      title: 'O Último Relojoeiro da Rua Augusta',
      author: 'Marina Albuquerque',
      synopsis:
        'Um conto urbano sobre memória, engrenagens de latão e cartas antigas encontradas dentro de um relógio de parede parado desde 1968.',
      category: 'Contos',
      genre: 'Romance',
      readingMode: 'magazine',
      featured: 0,
      coverUrl: '',
      views: 740,
      favs: 166,
      pages: [
        {
          chapter: 'Parte Única',
          text: 'A vitrine estreita entre a livraria de sebos e a padaria sempre cheirava a óleo mineral fino e café torrado. Seu Antônio não consertava relógios digitais; dizia que o tempo sem engrenagens não tinha peso suficiente para ficar guardado na memória.\n\nNaquela terça-feira chuvosa, Clara trouxe um pêndulo francês envolto em jornal amarelado. Quando a tampa traseira se abriu, junto à mola principal caiu um envelope dobrado em quatro.',
          image: null,
        },
        {
          chapter: 'O Bilhete Dobrado',
          text: 'A caligrafia em tinta azul-escura havia sobrevivido intacta por quase seis décadas. Não era uma carta de despedida, como ambos temeram, mas um convite escrito para quem um dia conseguisse fazer o mecanismo voltar a bater.\n\n— O tempo só para quando ninguém tem coragem de dar corda — sorriu Antônio, devolvendo a folha à cliente.',
          image: null,
        },
      ],
    },
  ];

  for (const item of showcase) {
    const cover =
      item.coverUrl || generateArchivalCoverSvg(item.id, item.title, item.author, item.category, COVERS_DIR);
    insertPub.run(
      item.id,
      item.title,
      item.author,
      item.synopsis,
      item.category,
      item.genre,
      item.readingMode,
      item.featured,
      cover,
      1024 * item.pages.length,
      item.pages.length,
      item.views,
      item.favs,
      now,
      now,
    );
    item.pages.forEach((p, idx) => {
      const html = p.text
        .split(/\n{2,}/)
        .map((para) => `<p>${para.replace(/\n/g, '<br/>')}</p>`)
        .join('\n');
      insertPage.run(
        `${item.id}_p${idx + 1}`,
        item.id,
        idx + 1,
        p.chapter,
        p.text,
        html,
        p.image,
        null,
      );
    });
  }
}

export function createApp(dbPathOverride?: string) {
  const db = initDatabase(dbPathOverride || DB_PATH);
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'ionic://localhost',
    ...(process.env.CORS_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  ]);
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
    } else if (req.method === 'OPTIONS') {
      res.sendStatus(403);
      return;
    }
    next();
  });

  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: true, limit: '12mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 45 * 1024 * 1024 }, // 45 MB limit
  });

  // Helper: inspect auth session from Bearer or HttpOnly cookie
  function getAuthUser(req: Request): DbUser | null {
    const authHeader = req.headers.authorization;
    let rawToken = '';
    let usedCookie = false;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[SESSION_COOKIE]) {
        rawToken = cookies[SESSION_COOKIE];
        usedCookie = true;
      }
    }

    if (!rawToken) return null;

    // CSRF protection when relying on cookie auth for state-changing requests
    if (usedCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== String(host)) return null;
        } catch {
          return null;
        }
      }
    }

    const row = db
      .prepare(
        `SELECT u.* FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .get(sha256(rawToken), new Date().toISOString()) as DbUser | undefined;

    if (!row || !row.is_active) return null;
    return row;
  }

  function sanitizeUser(u: DbUser) {
    let notif = { newReleases: true, readingReminder: false, aiReady: true };
    try {
      notif = JSON.parse(u.notifications_config_json);
    } catch {
      // default
    }
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      plan: u.plan,
      isActive: Boolean(u.is_active),
      avatarColor: u.avatar_color,
      bio: u.bio,
      notificationsConfig: notif,
      privacyLgpdAcceptedAt: u.privacy_lgpd_accepted_at,
      createdAt: u.created_at,
    };
  }

  function createSession(res: Response, userId: string, req: Request): string {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    const deviceInfo = String(req.headers['user-agent'] || 'Web').slice(0, 120);
    db.prepare(
      'INSERT INTO sessions (token_hash, user_id, device_info, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(sha256(rawToken), userId, deviceInfo, expiresAt, new Date().toISOString());

    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const cookieParts = [
      `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
      'Path=/',
      'HttpOnly',
      `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (isHttps) {
      cookieParts.push('Secure', 'SameSite=None', 'Partitioned');
    } else {
      cookieParts.push('SameSite=Lax');
    }
    res.setHeader('Set-Cookie', cookieParts.join('; '));
    return rawToken;
  }

  function requireAuth(req: Request, res: Response, next: NextFunction) {
    const user = getAuthUser(req);
    if (!user) {
      res.status(401).json({ error: 'Autenticação necessária para acessar este recurso.' });
      return;
    }
    (req as Request & { user: DbUser }).user = user;
    next();
  }

  function requireAdmin(req: Request, res: Response, next: NextFunction) {
    const user = getAuthUser(req);
    if (!user || user.role !== 'admin') {
      res.status(403).json({ error: 'Acesso restrito a administradores.' });
      return;
    }
    (req as Request & { user: DbUser }).user = user;
    next();
  }

  function getPlansFormatted() {
    const rows = db.prepare('SELECT * FROM plans_config ORDER BY price_monthly ASC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description),
      priceMonthly: Number(r.price_monthly),
      currency: String(r.currency),
      billingCycle: String(r.billing_cycle),
      aiMonthlyCredits: Number(r.ai_monthly_credits),
      maxStorageMb: Number(r.max_storage_mb),
      allowAiStudio: Boolean(r.allow_ai_studio),
      allowAiCovers: Boolean(r.allow_ai_covers),
      allowAiManga: Boolean(r.allow_ai_manga),
      allowExport: Boolean(r.allow_export),
      features: (() => {
        try {
          return JSON.parse(String(r.features_json || '[]'));
        } catch {
          return [];
        }
      })(),
      updatedAt: String(r.updated_at),
    }));
  }

  // ---- MEDIA ROUTES WITH STRICT PATH CONFINEMENT ----
  app.get('/api/media/covers/:file', (req, res) => {
    const fileName = path.basename(req.params.file || '');
    const resolved = path.resolve(COVERS_DIR, fileName);
    if (!resolved.startsWith(COVERS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.sendFile(resolved);
  });

  app.get('/api/media/extracted/:pubId/:file', (req, res) => {
    const pubId = path.basename(req.params.pubId || '');
    const fileName = path.basename(req.params.file || '');
    const pub = db.prepare('SELECT visibility, owner_id FROM publications WHERE id = ?').get(pubId) as
      | { visibility: string; owner_id: string | null }
      | undefined;
    if (!pub) {
      res.status(404).end();
      return;
    }
    if (pub.visibility === 'private') {
      const user = getAuthUser(req);
      if (!user || (user.id !== pub.owner_id && user.role !== 'admin')) {
        res.status(403).end();
        return;
      }
    }
    const baseDir = path.resolve(EXTRACTED_DIR, pubId);
    const resolved = path.resolve(baseDir, fileName);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.sendFile(resolved);
  });

  // ---- AUTH & ACCOUNT ROUTES ----
  app.get('/api/auth/status', (req, res) => {
    const user = getAuthUser(req);
    const adminCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }).c;
    const hasEnvPasscode = Boolean((process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim());
    res.json({
      user: user ? sanitizeUser(user) : null,
      needsAdminBootstrap: adminCount === 0 && !hasEnvPasscode,
      hasEnvAdminPasscode: hasEnvPasscode,
      plans: getPlansFormatted(),
    });
  });

  app.post('/api/auth/admin-bootstrap', (req, res) => {
    const { name, email, password, passcode } = req.body || {};
    const envPass = (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
    const adminCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }).c;

    if (envPass) {
      if (!passcode || passcode !== envPass) {
        res.status(403).json({ error: 'Código de administrador inválido.' });
        return;
      }
    } else if (adminCount > 0) {
      res.status(403).json({ error: 'A conta administradora inicial já foi configurada. Faça login.' });
      return;
    }

    if (!name || !email || !password || String(password).length < 6) {
      res.status(400).json({ error: 'Informe nome, e-mail válido e senha com pelo menos 6 caracteres.' });
      return;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail) as { id: string } | undefined;
    const now = new Date().toISOString();
    let userId: string;

    if (existing) {
      userId = existing.id;
      db.prepare("UPDATE users SET role = 'admin', plan = 'pro', password_hash = ? WHERE id = ?").run(
        hashPassword(String(password)),
        userId,
      );
    } else {
      userId = `usr_${crypto.randomUUID().slice(0, 12)}`;
      db.prepare(
        `INSERT INTO users (id, name, email, password_hash, role, plan, is_active, avatar_color, privacy_lgpd_accepted_at, created_at)
         VALUES (?, ?, ?, ?, 'admin', 'pro', 1, '#9A3412', ?, ?)`,
      ).run(userId, String(name).trim(), cleanEmail, hashPassword(String(password)), now, now);
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
    const token = createSession(res, user.id, req);
    res.json({ user: sanitizeUser(user), token });
  });

  app.post('/api/auth/register', (req, res) => {
    const { name, email, password, lgpdAccepted } = req.body || {};
    if (!lgpdAccepted) {
      res.status(400).json({ error: 'É obrigatório aceitar os Termos de Uso e Política LGPD para criar sua conta.' });
      return;
    }
    if (!name || !email || !password || String(password).length < 6) {
      res.status(400).json({ error: 'Preencha nome, e-mail válido e senha (mínimo 6 caracteres).' });
      return;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Formato de e-mail inválido.' });
      return;
    }
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (exists) {
      res.status(409).json({ error: 'Este e-mail já está cadastrado.' });
      return;
    }

    const userId = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const colors = ['#9A3412', '#1E3A8A', '#14532D', '#78350F', '#312E81'];
    const avatarColor = colors[Math.floor(Math.random() * colors.length)];

    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, plan, is_active, avatar_color, privacy_lgpd_accepted_at, created_at)
       VALUES (?, ?, ?, ?, 'user', 'free', 1, ?, ?, ?)`,
    ).run(userId, String(name).trim(), cleanEmail, hashPassword(String(password)), avatarColor, now, now);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
    const token = createSession(res, user.id, req);
    res.status(201).json({ user: sanitizeUser(user), token });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: 'Informe e-mail e senha.' });
      return;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as DbUser | undefined;
    if (!user || !verifyPassword(String(password), user.password_hash)) {
      res.status(401).json({ error: 'E-mail ou senha incorretos.' });
      return;
    }
    if (!user.is_active) {
      res.status(403).json({ error: 'Conta desativada pelo administrador.' });
      return;
    }
    const token = createSession(res, user.id, req);
    res.json({ user: sanitizeUser(user), token });
  });

  app.post('/api/auth/logout', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization;
    const rawToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : cookies[SESSION_COOKIE] || '';
    if (rawToken) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(rawToken));
    }
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
    res.json({ ok: true });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const { email } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) {
      res.status(400).json({ error: 'Informe seu e-mail cadastrado.' });
      return;
    }
    const user = db.prepare('SELECT id, email, name FROM users WHERE email = ?').get(cleanEmail) as
      | { id: string; email: string; name: string }
      | undefined;

    if (!user) {
      // Do not leak email enumeration; return neutral message unless dev preview
      res.json({
        ok: true,
        deliveryMode: process.env.SMTP_HOST ? 'smtp' : 'preview',
        message: 'Se o e-mail existir em nossa base, um código de recuperação de 6 dígitos foi gerado.',
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    const resetId = `rst_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();

    db.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ?').run(user.id);
    db.prepare(
      'INSERT INTO password_resets (id, user_id, code_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)',
    ).run(resetId, user.id, sha256(code), expiresAt, now.toISOString());

    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
    res.json({
      ok: true,
      deliveryMode: smtpConfigured ? 'smtp_ready' : 'preview',
      message: smtpConfigured
        ? 'Código enviado para o seu e-mail via servidor SMTP.'
        : 'SMTP não configurado em Settings > Secrets. Modo de validação local ativo: use o código abaixo para redefinir sua senha.',
      previewResetCode: smtpConfigured ? undefined : code,
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const { email, code, newPassword } = req.body || {};
    if (!email || !code || !newPassword || String(newPassword).length < 6) {
      res.status(400).json({ error: 'Informe e-mail, código de 6 dígitos e nova senha (mínimo 6 caracteres).' });
      return;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const user = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail) as { id: string } | undefined;
    if (!user) {
      res.status(400).json({ error: 'Código inválido ou expirado.' });
      return;
    }
    const reset = db
      .prepare(
        'SELECT * FROM password_resets WHERE user_id = ? AND code_hash = ? AND used = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(user.id, sha256(String(code).trim()), new Date().toISOString()) as { id: string } | undefined;

    if (!reset) {
      res.status(400).json({ error: 'Código inválido ou expirado.' });
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(newPassword)), user.id);
    db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(reset.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    res.json({ ok: true, message: 'Senha redefinida com sucesso! Faça login com sua nova senha.' });
  });

  app.put('/api/auth/profile', requireAuth, (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const { name, bio, notificationsConfig } = req.body || {};
    const nextName = name ? String(name).trim().slice(0, 80) : user.name;
    const nextBio = typeof bio === 'string' ? bio.slice(0, 400) : user.bio;
    const nextNotif = notificationsConfig ? JSON.stringify(notificationsConfig) : user.notifications_config_json;

    db.prepare('UPDATE users SET name = ?, bio = ?, notifications_config_json = ? WHERE id = ?').run(
      nextName,
      nextBio,
      nextNotif,
      user.id,
    );
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as DbUser;
    res.json({ user: sanitizeUser(updated) });
  });

  app.post('/api/auth/upgrade-plan', requireAuth, (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const { planId } = req.body || {};
    const targetPlan = db.prepare('SELECT * FROM plans_config WHERE id = ?').get(String(planId || 'pro')) as
      | Record<string, unknown>
      | undefined;
    if (!targetPlan) {
      res.status(404).json({ error: 'Plano não encontrado.' });
      return;
    }
    db.prepare('UPDATE users SET plan = ? WHERE id = ?').run(String(targetPlan.id), user.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as DbUser;
    res.json({ user: sanitizeUser(updated), message: `Plano "${targetPlan.name}" ativado com sucesso.` });
  });

  app.get('/api/auth/export-data', requireAuth, (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const pubs = db.prepare('SELECT id, title, author, category, genre, visibility, created_at FROM publications WHERE owner_id = ?').all(user.id);
    const progress = db.prepare('SELECT * FROM reading_progress WHERE user_id = ?').all(user.id);
    const favs = db.prepare('SELECT * FROM favorites WHERE user_id = ?').all(user.id);
    res.json({
      lgpdExportVersion: '1.0',
      exportedAt: new Date().toISOString(),
      profile: sanitizeUser(user),
      publications: pubs,
      readingProgress: progress,
      favorites: favs,
    });
  });

  app.delete('/api/auth/account', requireAuth, (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
    res.json({ ok: true });
  });

  // ---- PLANS & CATEGORIES ----
  app.get('/api/plans', (_req, res) => {
    res.json({ plans: getPlansFormatted() });
  });

  app.get('/api/categories', (_req, res) => {
    const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all();
    res.json({ categories });
  });

  // ---- PUBLICATIONS & UNIVERSAL LIBRARY ----
  app.get('/api/publications', (req, res) => {
    const user = getAuthUser(req);
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const genre = String(req.query.genre || '').trim();
    const readingMode = String(req.query.reading_mode || '').trim();
    const scope = String(req.query.scope || 'public').trim(); // public | mine | favorites | all
    const sort = String(req.query.sort || 'featured').trim();

    const where: string[] = ["p.status = 'ready'"];
    const params: unknown[] = [];

    if (scope === 'mine') {
      if (!user) {
        res.json({ publications: [] });
        return;
      }
      where.push('p.owner_id = ?');
      params.push(user.id);
    } else if (scope === 'favorites') {
      if (!user) {
        res.json({ publications: [] });
        return;
      }
      where.push('EXISTS (SELECT 1 FROM favorites f WHERE f.publication_id = p.id AND f.user_id = ?)');
      params.push(user.id);
    } else {
      if (user) {
        where.push("(p.visibility = 'public' OR p.owner_id = ?)");
        params.push(user.id);
      } else {
        where.push("p.visibility = 'public'");
      }
    }

    if (category && category !== 'Todas') {
      where.push('p.category = ?');
      params.push(category);
    }
    if (genre && genre !== 'Todos') {
      where.push('p.genre = ?');
      params.push(genre);
    }
    if (readingMode && readingMode !== 'all') {
      where.push('p.reading_mode = ?');
      params.push(readingMode);
    }
    if (q) {
      where.push('(LOWER(p.title) LIKE ? OR LOWER(p.author) LIKE ? OR LOWER(p.synopsis) LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    let orderBy = 'p.is_featured DESC, p.views_count DESC, p.created_at DESC';
    if (sort === 'recent') orderBy = 'p.created_at DESC';
    if (sort === 'popular') orderBy = 'p.views_count DESC, p.favorites_count DESC';

    const userIdParam = user ? user.id : '';
    const rows = db
      .prepare(
        `SELECT p.*,
                EXISTS(SELECT 1 FROM favorites f WHERE f.publication_id = p.id AND f.user_id = ?) AS is_favorited,
                rp.current_page AS progress_page,
                rp.percent AS progress_percent
         FROM publications p
         LEFT JOIN reading_progress rp ON rp.publication_id = p.id AND rp.user_id = ?
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderBy}
         LIMIT 80`,
      )
      .all(userIdParam, userIdParam, ...params);

    res.json({ publications: rows });
  });

  app.get('/api/library/summary', (req, res) => {
    const user = getAuthUser(req);
    if (!user) {
      const popular = db
        .prepare("SELECT * FROM publications WHERE visibility = 'public' AND status = 'ready' ORDER BY views_count DESC LIMIT 6")
        .all();
      res.json({ continueReading: [], myPublications: [], favorites: [], history: [], recommendations: popular });
      return;
    }

    const continueReading = db
      .prepare(
        `SELECT p.*, rp.current_page AS progress_page, rp.percent AS progress_percent, rp.updated_at AS last_read_at
         FROM reading_progress rp
         JOIN publications p ON p.id = rp.publication_id
         WHERE rp.user_id = ? AND (p.visibility = 'public' OR p.owner_id = ?)
         ORDER BY rp.updated_at DESC
         LIMIT 8`,
      )
      .all(user.id, user.id);

    const myPublications = db
      .prepare(
        `SELECT p.*, rp.current_page AS progress_page, rp.percent AS progress_percent
         FROM publications p
         LEFT JOIN reading_progress rp ON rp.publication_id = p.id AND rp.user_id = ?
         WHERE p.owner_id = ?
         ORDER BY p.updated_at DESC`,
      )
      .all(user.id, user.id);

    const favorites = db
      .prepare(
        `SELECT p.*, 1 AS is_favorited, rp.current_page AS progress_page, rp.percent AS progress_percent
         FROM favorites f
         JOIN publications p ON p.id = f.publication_id
         LEFT JOIN reading_progress rp ON rp.publication_id = p.id AND rp.user_id = ?
         WHERE f.user_id = ?
         ORDER BY f.created_at DESC`,
      )
      .all(user.id, user.id);

    // Content-based recommendations matching genres of user's favorites/history
    const preferredGenres = db
      .prepare(
        `SELECT DISTINCT p.genre FROM publications p
         LEFT JOIN reading_progress rp ON rp.publication_id = p.id AND rp.user_id = ?
         LEFT JOIN favorites f ON f.publication_id = p.id AND f.user_id = ?
         WHERE rp.user_id IS NOT NULL OR f.user_id IS NOT NULL
         LIMIT 4`,
      )
      .all(user.id, user.id) as Array<{ genre: string }>;

    const genreList = preferredGenres.map((g) => g.genre);
    let recommendations: unknown[] = [];
    if (genreList.length > 0) {
      const placeholders = genreList.map(() => '?').join(',');
      recommendations = db
        .prepare(
          `SELECT * FROM publications
           WHERE visibility = 'public' AND status = 'ready' AND genre IN (${placeholders})
           ORDER BY views_count DESC LIMIT 6`,
        )
        .all(...genreList);
    }
    if (recommendations.length < 4) {
      recommendations = db
        .prepare("SELECT * FROM publications WHERE visibility = 'public' AND status = 'ready' ORDER BY favorites_count DESC LIMIT 6")
        .all();
    }

    res.json({
      continueReading,
      myPublications,
      favorites,
      history: continueReading,
      recommendations,
    });
  });

  app.get('/api/publications/:id', (req, res) => {
    const user = getAuthUser(req);
    const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id) as
      | (Record<string, unknown> & { visibility: string; owner_id: string | null })
      | undefined;

    if (!pub) {
      res.status(404).json({ error: 'Publicação não encontrada.' });
      return;
    }
    if (pub.visibility === 'private') {
      if (!user || (user.id !== pub.owner_id && user.role !== 'admin')) {
        res.status(403).json({ error: 'Esta publicação é privada.' });
        return;
      }
    }

    db.prepare('UPDATE publications SET views_count = views_count + 1 WHERE id = ?').run(pub.id);
    const pages = db
      .prepare('SELECT * FROM publication_pages WHERE publication_id = ? ORDER BY page_number ASC')
      .all(pub.id);

    let progress = null;
    let isFavorited = false;
    if (user) {
      progress = db
        .prepare('SELECT * FROM reading_progress WHERE user_id = ? AND publication_id = ?')
        .get(user.id, pub.id) || null;
      isFavorited = Boolean(
        db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND publication_id = ?').get(user.id, pub.id),
      );
    }

    res.json({ publication: pub, pages, progress, isFavorited });
  });

  app.get('/api/publications/:id/original', (req, res) => {
    const user = getAuthUser(req);
    const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id) as
      | { visibility: string; owner_id: string | null; original_path: string; original_mime: string; original_filename: string }
      | undefined;
    if (!pub || !pub.original_path) {
      res.status(404).json({ error: 'Arquivo original não disponível.' });
      return;
    }
    if (pub.visibility === 'private' && (!user || (user.id !== pub.owner_id && user.role !== 'admin'))) {
      res.status(403).json({ error: 'Sem permissão para acessar este arquivo.' });
      return;
    }
    const resolved = path.resolve(pub.original_path);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Arquivo não encontrado no armazenamento.' });
      return;
    }
    if (pub.original_mime) res.setHeader('Content-Type', pub.original_mime);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(pub.original_filename || 'documento')}"`);
    res.sendFile(resolved);
  });

  app.post('/api/publications/upload', requireAuth, upload.single('file'), async (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Selecione um arquivo compatível para enviar.' });
      return;
    }

    const validation = validateUploadedFile(file.originalname, file.buffer);
    if (!validation.valid) {
      res.status(400).json({ error: validation.reason });
      return;
    }

    // Enforce plan storage limit
    const plan = db.prepare('SELECT max_storage_mb FROM plans_config WHERE id = ?').get(user.plan) as
      | { max_storage_mb: number }
      | undefined;
    const maxBytes = (plan?.max_storage_mb || 150) * 1024 * 1024;
    const usedRow = db
      .prepare('SELECT COALESCE(SUM(file_size_bytes), 0) as used FROM publications WHERE owner_id = ?')
      .get(user.id) as { used: number };
    if (usedRow.used + file.size > maxBytes) {
      res.status(403).json({
        error: `Limite de armazenamento do seu plano (${plan?.max_storage_mb || 150} MB) atingido. Exclua arquivos antigos ou faça upgrade.`,
      });
      return;
    }

    const pubId = `pub_${crypto.randomUUID().slice(0, 12)}`;
    const jobId = `job_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const safeDiskName = `${pubId}${validation.ext}`;
    const originalPath = path.join(UPLOADS_DIR, safeDiskName);

    db.prepare(
      'INSERT INTO processing_jobs (id, publication_id, user_id, filename, status, progress, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(jobId, pubId, user.id, file.originalname, 'processing', 25, now);

    try {
      fs.writeFileSync(originalPath, file.buffer);
      const parsed = await parseUploadedDocument(
        pubId,
        file.originalname,
        file.buffer,
        EXTRACTED_DIR,
        COVERS_DIR,
        user.name,
      );

      const title = String(req.body.title || '').trim() || parsed.title;
      const author = String(req.body.author || '').trim() || parsed.author;
      const category = String(req.body.category || '').trim() || parsed.suggestedCategory;
      const genre = String(req.body.genre || '').trim() || 'Educação';
      const readingMode = String(req.body.readingMode || '').trim() || parsed.suggestedMode;
      const visibility = req.body.visibility === 'public' ? 'public' : 'private';
      const synopsis = String(req.body.synopsis || '').trim() || parsed.synopsis;

      const insertPub = db.prepare(`
        INSERT INTO publications (
          id, owner_id, title, author, synopsis, category, genre, reading_mode, visibility,
          is_featured, cover_url, original_filename, original_mime, original_path, file_size_bytes,
          page_count, status, ai_generated, has_scanned_pages, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 'ready', 0, ?, ?, ?)
      `);
      const insertPage = db.prepare(`
        INSERT INTO publication_pages (id, publication_id, page_number, chapter_title, content_text, content_html, image_url, layout_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const runTx = db.transaction(() => {
        insertPub.run(
          pubId,
          user.id,
          title,
          author,
          synopsis,
          category,
          genre,
          readingMode,
          visibility,
          parsed.coverUrl || '',
          file.originalname,
          file.mimetype || 'application/octet-stream',
          originalPath,
          file.size,
          parsed.pages.length,
          parsed.hasScannedPages ? 1 : 0,
          now,
          now,
        );
        for (const p of parsed.pages) {
          insertPage.run(
            `${pubId}_p${p.pageNumber}`,
            pubId,
            p.pageNumber,
            p.chapterTitle,
            p.contentText,
            p.contentHtml,
            p.imageUrl || null,
            p.layoutJson || null,
          );
        }
        db.prepare('UPDATE processing_jobs SET status = ?, progress = 100, completed_at = ? WHERE id = ?').run(
          'completed',
          new Date().toISOString(),
          jobId,
        );
      });
      runTx();

      const created = db.prepare('SELECT * FROM publications WHERE id = ?').get(pubId);
      res.status(201).json({ publication: created, pageCount: parsed.pages.length });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar arquivo.';
      db.prepare('UPDATE processing_jobs SET status = ?, error_message = ?, completed_at = ? WHERE id = ?').run(
        'failed',
        msg,
        new Date().toISOString(),
        jobId,
      );
      if (fs.existsSync(originalPath)) fs.unlinkSync(originalPath);
      res.status(500).json({ error: `Falha ao converter documento: ${msg}` });
    }
  });

  app.put('/api/publications/:id', requireAuth, (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id) as
      | (Record<string, unknown> & { owner_id: string | null })
      | undefined;
    if (!pub) {
      res.status(404).json({ error: 'Publicação não encontrada.' });
      return;
    }
    if (pub.owner_id !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'Sem permissão para editar esta publicação.' });
      return;
    }

    const { title, author, synopsis, category, genre, reading_mode, visibility } = req.body || {};
    db.prepare(
      `UPDATE publications
       SET title = COALESCE(?, title),
           author = COALESCE(?, author),
           synopsis = COALESCE(?, synopsis),
           category = COALESCE(?, category),
           genre = COALESCE(?, genre),
           reading_mode = COALESCE(?, reading_mode),
           visibility = COALESCE(?, visibility),
           updated_at = ?
       WHERE id = ?`,
    ).run(
      title || null,
      author || null,
      synopsis ?? null,
      category || null,
      genre || null,
      reading_mode || null,
      visibility === 'public' || visibility === 'private' ? visibility : null,
      new Date().toISOString(),
      req.params.id,
    );
    const updated = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id);
    res.json({ publication: updated });
  });

  app.put('/api/publications/:id/pages/:pageNum', requireAuth, (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const pub = db.prepare('SELECT owner_id FROM publications WHERE id = ?').get(req.params.id) as
      | { owner_id: string | null }
      | undefined;
    if (!pub || (pub.owner_id !== user.id && user.role !== 'admin')) {
      res.status(403).json({ error: 'Sem permissão para editar esta página.' });
      return;
    }
    const pageNum = Number(req.params.pageNum);
    const { chapterTitle, contentText } = req.body || {};
    const html = String(contentText || '')
      .split(/\n{2,}/)
      .map((p) => `<p>${sanitizeHtml(p).replace(/\n/g, '<br/>')}</p>`)
      .join('\n');

    db.prepare(
      'UPDATE publication_pages SET chapter_title = COALESCE(?, chapter_title), content_text = ?, content_html = ? WHERE publication_id = ? AND page_number = ?',
    ).run(chapterTitle || null, String(contentText || ''), html, req.params.id, pageNum);
    db.prepare('UPDATE publications SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), req.params.id);
    const updatedPage = db
      .prepare('SELECT * FROM publication_pages WHERE publication_id = ? AND page_number = ?')
      .get(req.params.id, pageNum);
    res.json({ page: updatedPage });
  });

  app.delete('/api/publications/:id', requireAuth, (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id) as
      | { owner_id: string | null; original_path: string }
      | undefined;
    if (!pub) {
      res.status(404).json({ error: 'Publicação não encontrada.' });
      return;
    }
    if (pub.owner_id !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'Sem permissão para excluir.' });
      return;
    }
    db.prepare('DELETE FROM publications WHERE id = ?').run(req.params.id);
    if (pub.original_path && fs.existsSync(pub.original_path)) {
      fs.unlinkSync(pub.original_path);
    }
    const extDir = path.join(EXTRACTED_DIR, path.basename(req.params.id));
    if (fs.existsSync(extDir)) fs.rmSync(extDir, { recursive: true, force: true });
    res.json({ ok: true });
  });

  app.post('/api/publications/:id/favorite', requireAuth, (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const pubId = req.params.id;
    const existing = db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND publication_id = ?').get(user.id, pubId);
    if (existing) {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND publication_id = ?').run(user.id, pubId);
      db.prepare('UPDATE publications SET favorites_count = MAX(0, favorites_count - 1) WHERE id = ?').run(pubId);
      res.json({ favorited: false });
    } else {
      db.prepare('INSERT INTO favorites (user_id, publication_id, created_at) VALUES (?, ?, ?)').run(
        user.id,
        pubId,
        new Date().toISOString(),
      );
      db.prepare('UPDATE publications SET favorites_count = favorites_count + 1 WHERE id = ?').run(pubId);
      res.json({ favorited: true });
    }
  });

  app.put('/api/publications/:id/progress', requireAuth, (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const { currentPage, totalPages, readerSettings } = req.body || {};
    const cur = Math.max(1, Number(currentPage || 1));
    const tot = Math.max(1, Number(totalPages || 1));
    const pct = Math.min(100, Math.round((cur / tot) * 100));
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO reading_progress (user_id, publication_id, current_page, total_pages, percent, reader_settings_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, publication_id) DO UPDATE SET
         current_page = excluded.current_page,
         total_pages = excluded.total_pages,
         percent = excluded.percent,
         reader_settings_json = excluded.reader_settings_json,
         updated_at = excluded.updated_at`,
    ).run(user.id, req.params.id, cur, tot, pct, JSON.stringify(readerSettings || {}), now);

    res.json({ ok: true, currentPage: cur, percent: pct });
  });

  app.post('/api/publications/:id/report', (req, res) => {
    const user = getAuthUser(req);
    const { reason, details } = req.body || {};
    if (!reason) {
      res.status(400).json({ error: 'Informe o motivo da denúncia ou solicitação de direitos autorais.' });
      return;
    }
    const id = `rep_${crypto.randomUUID().slice(0, 10)}`;
    db.prepare(
      'INSERT INTO reports (id, publication_id, reporter_id, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(id, req.params.id, user?.id || null, String(reason), String(details || ''), 'open', new Date().toISOString());
    res.status(201).json({ ok: true, reportId: id });
  });

  // ---- AI STORY STUDIO (PAID PLAN GATED & ADMIN CONFIGURABLE) ----
  function checkAiAccess(user: DbUser, format?: string): { allowed: boolean; reason?: string } {
    const plan = db.prepare('SELECT * FROM plans_config WHERE id = ?').get(user.plan) as
      | Record<string, unknown>
      | undefined;

    if (user.role !== 'admin') {
      if (!plan || !plan.allow_ai_studio) {
        return {
          allowed: false,
          reason: 'O Estúdio de Criação com IA é exclusivo para assinantes do plano pago. Confira os recursos no seu perfil.',
        };
      }
      if ((format === 'manga' || format === 'hq' || format === 'comic') && !plan.allow_ai_manga) {
        return {
          allowed: false,
          reason: 'A criação de Mangás e HQs por IA não está habilitada neste plano.',
        };
      }
      const monthPrefix = new Date().toISOString().slice(0, 7);
      const usedCount = (
        db
          .prepare('SELECT COUNT(*) as c FROM ai_usage_logs WHERE user_id = ? AND created_at LIKE ?')
          .get(user.id, `${monthPrefix}%`) as { c: number }
      ).c;
      const limit = Number(plan.ai_monthly_credits || 0);
      if (limit > 0 && usedCount >= limit) {
        return {
          allowed: false,
          reason: `Você atingiu o limite mensal de ${limit} gerações de IA do plano ${plan.name}.`,
        };
      }
    }
    return { allowed: true };
  }

  app.post('/api/ai/generate-story', requireAuth, async (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const { prompt, format, genre, tone, numPages, visualStyle, visibility } = req.body || {};
    if (!prompt || String(prompt).trim().length < 10) {
      res.status(400).json({ error: 'Descreva sua história com pelo menos 10 caracteres para a IA gerar a obra.' });
      return;
    }

    const access = checkAiAccess(user, format);
    if (!access.allowed) {
      res.status(403).json({ error: access.reason, upgradeRequired: true });
      return;
    }

    try {
      const result = await generateFullStoryWithGemini({
        prompt: String(prompt),
        format: String(format || 'livro'),
        genre: String(genre || 'Fantasia'),
        tone: String(tone || 'Cinematográfico e envolvente'),
        numPages: Number(numPages || 4),
        visualStyle: String(visualStyle || 'Editorial ilustrado'),
        authorName: user.name,
      });

      const pubId = `ai_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      const coverPath = path.join(COVERS_DIR, `${pubId}.svg`);
      fs.writeFileSync(coverPath, result.coverSvg, 'utf-8');
      const coverUrl = `/api/media/covers/${pubId}.svg`;

      const pubMediaDir = path.join(EXTRACTED_DIR, pubId);
      fs.mkdirSync(pubMediaDir, { recursive: true });

      const insertPub = db.prepare(`
        INSERT INTO publications (
          id, owner_id, title, author, synopsis, category, genre, reading_mode, visibility,
          is_featured, cover_url, original_filename, original_mime, original_path, file_size_bytes,
          page_count, status, ai_generated, ai_bible_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, '', 'application/json', '', ?, ?, 'ready', 1, ?, ?, ?)
      `);
      const insertPage = db.prepare(`
        INSERT INTO publication_pages (id, publication_id, page_number, chapter_title, content_text, content_html, image_url, layout_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const totalBytes = Buffer.byteLength(JSON.stringify(result), 'utf-8');
      const tx = db.transaction(() => {
        insertPub.run(
          pubId,
          user.id,
          result.title,
          result.authorPenName,
          result.synopsis,
          result.category,
          result.genre,
          result.readingMode,
          visibility === 'public' ? 'public' : 'private',
          coverUrl,
          totalBytes,
          result.pages.length,
          JSON.stringify(result.characterBible),
          now,
          now,
        );

        result.pages.forEach((p, idx) => {
          const pageNum = idx + 1;
          const svgFile = `ai_panel_${pageNum}.svg`;
          fs.writeFileSync(path.join(pubMediaDir, svgFile), p.illustrationSvg, 'utf-8');
          const imgUrl = `/api/media/extracted/${pubId}/${svgFile}`;

          const panelText =
            p.panels && p.panels.length > 0
              ? '\n\n' + p.panels.map((pn) => `[${pn.speaker || 'Narrador'}]: "${pn.dialogue || pn.caption}"`).join('\n')
              : '';
          const fullText = `${p.narrativeText}${panelText}`.trim();
          const html = fullText
            .split(/\n{2,}/)
            .map((para) => `<p>${sanitizeHtml(para).replace(/\n/g, '<br/>')}</p>`)
            .join('\n');

          insertPage.run(
            `${pubId}_p${pageNum}`,
            pubId,
            pageNum,
            p.chapterTitle,
            fullText,
            html,
            imgUrl,
            JSON.stringify({ pullQuote: p.pullQuote || '', panels: p.panels || [] }),
          );
        });

        db.prepare(
          'INSERT INTO ai_usage_logs (id, user_id, publication_id, action, model, tokens_estimate, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(`ail_${crypto.randomUUID().slice(0, 10)}`, user.id, pubId, 'generate_story', 'gemini-4-hydrogen', result.tokensEstimate, now);
      });
      tx();

      const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(pubId);
      const pages = db.prepare('SELECT * FROM publication_pages WHERE publication_id = ? ORDER BY page_number ASC').all(pubId);
      res.status(201).json({ publication: pub, pages, characterBible: result.characterBible });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha na geração com IA.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/ai/continue-story/:id', requireAuth, async (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id) as
      | (Record<string, unknown> & { id: string; owner_id: string; title: string; genre: string; reading_mode: string; ai_bible_json: string; page_count: number })
      | undefined;

    if (!pub || (pub.owner_id !== user.id && user.role !== 'admin')) {
      res.status(403).json({ error: 'Sem permissão para continuar esta obra.' });
      return;
    }

    const access = checkAiAccess(user, pub.reading_mode);
    if (!access.allowed) {
      res.status(403).json({ error: access.reason, upgradeRequired: true });
      return;
    }

    const existingPages = db
      .prepare('SELECT * FROM publication_pages WHERE publication_id = ? ORDER BY page_number ASC')
      .all(pub.id) as Array<{ page_number: number; chapter_title: string; content_text: string }>;

    const lastSummary = existingPages
      .slice(-2)
      .map((p) => `Pág ${p.page_number} (${p.chapter_title}): ${p.content_text.slice(0, 600)}`)
      .join('\n\n');

    let bible = [];
    try {
      bible = JSON.parse(pub.ai_bible_json || '[]');
    } catch {
      bible = [];
    }

    try {
      const cont = await continueStoryWithGemini({
        title: pub.title,
        genre: pub.genre,
        format: pub.reading_mode,
        characterBible: bible,
        previousSummary: lastSummary,
        instruction: String(req.body.instruction || ''),
        numNewPages: Number(req.body.numNewPages || 2),
      });

      const pubMediaDir = path.join(EXTRACTED_DIR, pub.id);
      fs.mkdirSync(pubMediaDir, { recursive: true });
      const now = new Date().toISOString();
      const startNum = existingPages.length + 1;

      const insertPage = db.prepare(`
        INSERT INTO publication_pages (id, publication_id, page_number, chapter_title, content_text, content_html, image_url, layout_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const tx = db.transaction(() => {
        cont.pages.forEach((p, i) => {
          const pageNum = startNum + i;
          const svgFile = `ai_panel_${pageNum}_${Date.now()}.svg`;
          fs.writeFileSync(path.join(pubMediaDir, svgFile), p.illustrationSvg, 'utf-8');
          const imgUrl = `/api/media/extracted/${pub.id}/${svgFile}`;
          const html = p.narrativeText
            .split(/\n{2,}/)
            .map((para) => `<p>${sanitizeHtml(para).replace(/\n/g, '<br/>')}</p>`)
            .join('\n');
          insertPage.run(
            `${pub.id}_p${pageNum}_${crypto.randomUUID().slice(0, 4)}`,
            pub.id,
            pageNum,
            p.chapterTitle,
            p.narrativeText,
            html,
            imgUrl,
            JSON.stringify({ pullQuote: p.pullQuote || '', panels: p.panels || [] }),
          );
        });
        db.prepare('UPDATE publications SET page_count = ?, updated_at = ? WHERE id = ?').run(
          existingPages.length + cont.pages.length,
          now,
          pub.id,
        );
        db.prepare(
          'INSERT INTO ai_usage_logs (id, user_id, publication_id, action, model, tokens_estimate, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(`ail_${crypto.randomUUID().slice(0, 10)}`, user.id, pub.id, 'continue_story', 'gemini-4-hydrogen', cont.tokensEstimate, now);
      });
      tx();

      const updatedPages = db
        .prepare('SELECT * FROM publication_pages WHERE publication_id = ? ORDER BY page_number ASC')
        .all(pub.id);
      res.json({ pages: updatedPages, addedCount: cont.pages.length });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Erro ao continuar história com IA.' });
    }
  });

  app.post('/api/ai/regenerate-page/:pubId/:pageNum', requireAuth, async (req, res) => {
    const user = (req as Request & { user: DbUser }).user;
    const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.pubId) as
      | { id: string; owner_id: string; title: string; genre: string; reading_mode: string; ai_bible_json: string }
      | undefined;
    if (!pub || (pub.owner_id !== user.id && user.role !== 'admin')) {
      res.status(403).json({ error: 'Sem permissão.' });
      return;
    }

    const access = checkAiAccess(user, pub.reading_mode);
    if (!access.allowed) {
      res.status(403).json({ error: access.reason, upgradeRequired: true });
      return;
    }

    const pageNum = Number(req.params.pageNum);
    const currentPage = db
      .prepare('SELECT * FROM publication_pages WHERE publication_id = ? AND page_number = ?')
      .get(pub.id, pageNum) as { content_text: string } | undefined;
    if (!currentPage) {
      res.status(404).json({ error: 'Página não encontrada.' });
      return;
    }

    let bible = [];
    try {
      bible = JSON.parse(pub.ai_bible_json || '[]');
    } catch {
      bible = [];
    }

    try {
      const regen = await regeneratePageWithGemini({
        title: pub.title,
        genre: pub.genre,
        characterBible: bible,
        currentPageText: currentPage.content_text,
        refinement: String(req.body.refinement || ''),
      });

      const pubMediaDir = path.join(EXTRACTED_DIR, pub.id);
      fs.mkdirSync(pubMediaDir, { recursive: true });
      const svgFile = `ai_panel_${pageNum}_${Date.now()}.svg`;
      fs.writeFileSync(path.join(pubMediaDir, svgFile), regen.page.illustrationSvg, 'utf-8');
      const imgUrl = `/api/media/extracted/${pub.id}/${svgFile}`;
      const html = regen.page.narrativeText
        .split(/\n{2,}/)
        .map((para) => `<p>${sanitizeHtml(para).replace(/\n/g, '<br/>')}</p>`)
        .join('\n');

      db.prepare(
        'UPDATE publication_pages SET chapter_title = ?, content_text = ?, content_html = ?, image_url = ? WHERE publication_id = ? AND page_number = ?',
      ).run(regen.page.chapterTitle, regen.page.narrativeText, html, imgUrl, pub.id, pageNum);

      db.prepare(
        'INSERT INTO ai_usage_logs (id, user_id, publication_id, action, model, tokens_estimate, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(`ail_${crypto.randomUUID().slice(0, 10)}`, user.id, pub.id, 'regenerate_page', 'gemini-4-hydrogen', regen.tokensEstimate, new Date().toISOString());

      const updated = db
        .prepare('SELECT * FROM publication_pages WHERE publication_id = ? AND page_number = ?')
        .get(pub.id, pageNum);
      res.json({ page: updated });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Erro ao regenerar página.' });
    }
  });

  // ---- ADMIN PANEL ROUTES ----
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const usersTotal = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const paidUsers = (db.prepare("SELECT COUNT(*) as c FROM users WHERE plan != 'free'").get() as { c: number }).c;
    const pubsTotal = (db.prepare('SELECT COUNT(*) as c FROM publications').get() as { c: number }).c;
    const pagesTotal = (db.prepare('SELECT COUNT(*) as c FROM publication_pages').get() as { c: number }).c;
    const storageBytes = (db.prepare('SELECT COALESCE(SUM(file_size_bytes), 0) as s FROM publications').get() as { s: number }).s;
    const aiCallsTotal = (db.prepare('SELECT COUNT(*) as c FROM ai_usage_logs').get() as { c: number }).c;
    const aiTokensTotal = (db.prepare('SELECT COALESCE(SUM(tokens_estimate), 0) as t FROM ai_usage_logs').get() as { t: number }).t;
    const openReports = (db.prepare("SELECT COUNT(*) as c FROM reports WHERE status = 'open'").get() as { c: number }).c;
    const jobs = db.prepare('SELECT * FROM processing_jobs ORDER BY created_at DESC LIMIT 20').all();
    const aiLogs = db
      .prepare(
        `SELECT l.*, u.name as user_name, u.email as user_email
         FROM ai_usage_logs l LEFT JOIN users u ON u.id = l.user_id
         ORDER BY l.created_at DESC LIMIT 20`,
      )
      .all();

    res.json({
      stats: {
        usersTotal,
        paidUsers,
        pubsTotal,
        pagesTotal,
        storageBytes,
        aiCallsTotal,
        aiTokensTotal,
        openReports,
      },
      jobs,
      aiLogs,
    });
  });

  app.get('/api/admin/users', requireAdmin, (_req, res) => {
    const users = db
      .prepare('SELECT id, name, email, role, plan, is_active, created_at FROM users ORDER BY created_at DESC')
      .all();
    res.json({ users });
  });

  app.put('/api/admin/users/:id', requireAdmin, (req, res) => {
    const { role, plan, is_active } = req.body || {};
    db.prepare(
      'UPDATE users SET role = COALESCE(?, role), plan = COALESCE(?, plan), is_active = COALESCE(?, is_active) WHERE id = ?',
    ).run(
      role === 'admin' || role === 'user' ? role : null,
      plan || null,
      typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null,
      req.params.id,
    );
    const updated = db
      .prepare('SELECT id, name, email, role, plan, is_active, created_at FROM users WHERE id = ?')
      .get(req.params.id);
    res.json({ user: updated });
  });

  app.get('/api/admin/plans', requireAdmin, (_req, res) => {
    res.json({ plans: getPlansFormatted() });
  });

  app.put('/api/admin/plans/:id', requireAdmin, (req, res) => {
    const {
      name,
      description,
      priceMonthly,
      currency,
      billingCycle,
      aiMonthlyCredits,
      maxStorageMb,
      allowAiStudio,
      allowAiCovers,
      allowAiManga,
      allowExport,
      features,
    } = req.body || {};

    const existing = db.prepare('SELECT * FROM plans_config WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Plano não encontrado.' });
      return;
    }

    db.prepare(
      `UPDATE plans_config SET
         name = COALESCE(?, name),
         description = COALESCE(?, description),
         price_monthly = COALESCE(?, price_monthly),
         currency = COALESCE(?, currency),
         billing_cycle = COALESCE(?, billing_cycle),
         ai_monthly_credits = COALESCE(?, ai_monthly_credits),
         max_storage_mb = COALESCE(?, max_storage_mb),
         allow_ai_studio = COALESCE(?, allow_ai_studio),
         allow_ai_covers = COALESCE(?, allow_ai_covers),
         allow_ai_manga = COALESCE(?, allow_ai_manga),
         allow_export = COALESCE(?, allow_export),
         features_json = COALESCE(?, features_json),
         updated_at = ?
       WHERE id = ?`,
    ).run(
      name || null,
      description ?? null,
      typeof priceMonthly === 'number' ? priceMonthly : null,
      currency || null,
      billingCycle || null,
      typeof aiMonthlyCredits === 'number' ? aiMonthlyCredits : null,
      typeof maxStorageMb === 'number' ? maxStorageMb : null,
      typeof allowAiStudio === 'boolean' ? (allowAiStudio ? 1 : 0) : null,
      typeof allowAiCovers === 'boolean' ? (allowAiCovers ? 1 : 0) : null,
      typeof allowAiManga === 'boolean' ? (allowAiManga ? 1 : 0) : null,
      typeof allowExport === 'boolean' ? (allowExport ? 1 : 0) : null,
      Array.isArray(features) ? JSON.stringify(features) : null,
      new Date().toISOString(),
      req.params.id,
    );

    res.json({ plans: getPlansFormatted() });
  });

  app.get('/api/admin/publications', requireAdmin, (_req, res) => {
    const publications = db
      .prepare(
        `SELECT p.*, u.name as owner_name, u.email as owner_email
         FROM publications p LEFT JOIN users u ON u.id = p.owner_id
         ORDER BY p.created_at DESC LIMIT 100`,
      )
      .all();
    res.json({ publications });
  });

  app.put('/api/admin/publications/:id/feature', requireAdmin, (req, res) => {
    const { isFeatured, visibility } = req.body || {};
    db.prepare(
      'UPDATE publications SET is_featured = COALESCE(?, is_featured), visibility = COALESCE(?, visibility) WHERE id = ?',
    ).run(
      typeof isFeatured === 'boolean' ? (isFeatured ? 1 : 0) : null,
      visibility || null,
      req.params.id,
    );
    res.json({ ok: true });
  });

  app.post('/api/admin/categories', requireAdmin, (req, res) => {
    const { name, description } = req.body || {};
    if (!name) {
      res.status(400).json({ error: 'Informe o nome da categoria.' });
      return;
    }
    const slug = String(name)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const id = `cat_${slug}_${crypto.randomUUID().slice(0, 4)}`;
    db.prepare('INSERT INTO categories (id, name, slug, description, sort_order) VALUES (?, ?, ?, ?, 99)').run(
      id,
      String(name).trim(),
      slug,
      String(description || ''),
    );
    const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all();
    res.status(201).json({ categories });
  });

  app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
    db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
    const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all();
    res.json({ categories });
  });

  app.get('/api/admin/reports', requireAdmin, (_req, res) => {
    const reports = db
      .prepare(
        `SELECT r.*, p.title as publication_title, p.author as publication_author
         FROM reports r LEFT JOIN publications p ON p.id = r.publication_id
         ORDER BY r.created_at DESC`,
      )
      .all();
    res.json({ reports });
  });

  app.put('/api/admin/reports/:id', requireAdmin, (req, res) => {
    const { status, hidePublication } = req.body || {};
    const rep = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id) as
      | { publication_id: string }
      | undefined;
    if (!rep) {
      res.status(404).json({ error: 'Denúncia não encontrada.' });
      return;
    }
    db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(status || 'resolved', req.params.id);
    if (hidePublication) {
      db.prepare("UPDATE publications SET visibility = 'private' WHERE id = ?").run(rep.publication_id);
    }
    res.json({ ok: true });
  });

  return { app, db };
}

async function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, '0.0.0.0');
  });
}

async function startServer() {
  const { app } = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const free = await isPortAvailable(PORT);
  if (!free) {
    console.log(`Port ${PORT} already occupied; skipping listener bind.`);
    return;
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ReadingLibrary full-stack server running on http://0.0.0.0:${PORT}`);
  });
}

// Start HTTP server only when executed directly (not when imported by server.test.ts)
const isDirectRun =
  process.argv[1] && (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));
if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
