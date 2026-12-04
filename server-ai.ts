import { GoogleGenAI, Type } from '@google/genai';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no servidor. Configure em Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface CharacterBibleEntry {
  name: string;
  role: string;
  appearance: string;
  personality: string;
  palette: string;
}

export interface GeneratedStoryPage {
  chapterTitle: string;
  narrativeText: string;
  dialogueLines: string[];
  pullQuote?: string;
  illustrationSvg: string;
  panels?: Array<{
    speaker: string;
    dialogue: string;
    caption: string;
    visualNote: string;
  }>;
}

export interface GeneratedStoryResult {
  title: string;
  authorPenName: string;
  synopsis: string;
  readingMode: string;
  category: string;
  genre: string;
  coverSvg: string;
  characterBible: CharacterBibleEntry[];
  pages: GeneratedStoryPage[];
  tokensEstimate: number;
}

function sanitizeSvg(svg: string): string {
  if (!svg || !svg.includes('<svg')) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800"><rect width="600" height="800" fill="#1C1917"/><circle cx="300" cy="360" r="140" fill="#9A3412" opacity="0.35"/><path d="M120 620 Q300 480 480 620" stroke="#EBE6DF" stroke-width="4" fill="none"/></svg>`;
  }
  return svg
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

export async function generateFullStoryWithGemini(params: {
  prompt: string;
  format: string;
  genre: string;
  tone: string;
  numPages: number;
  visualStyle: string;
  authorName: string;
}): Promise<GeneratedStoryResult> {
  const ai = getAiClient();
  const clampedPages = Math.max(3, Math.min(8, params.numPages || 4));
  const isVisualComic = params.format === 'manga' || params.format === 'hq' || params.format === 'comic';

  const systemInstruction = `Você é um escritor literário, roteirista de quadrinhos/mangá e diretor de arte editorial de alto nível.
Gere uma obra completa, envolvente e coerente em Português do Brasil.
REGRAS DE CONSISTÊNCIA:
1. Defina uma Bíblia de Personagens (characterBible) detalhando traços físicos, roupas e paleta de cores de cada personagem, e mantenha esses traços consistentes em todas as páginas e ilustrações SVG.
2. Para "coverSvg" e para cada "illustrationSvg", produza código SVG vetorial completo, limpo, artístico e auto-contido (com viewBox="0 0 600 800" para capa ou "0 0 600 420" para ilustrações internas, usando formas geométricas, gradientes <linearGradient>/<radialGradient>, silhuetas expressivas, hachuras e cenários atmosféricos — SEM URLs externas e SEM tags <script>).
3. Se o formato for "${params.format}" (mangá ou HQ), inclua também quadros ("panels") ricos com falas, legendas e notas visuais em cada página, e desenhe quadros estilizados dentro do SVG da página (em preto e branco contrastado com retículas se for mangá, ou colorido vibrante se for HQ).
4. Para livros/contos/revistas, escreva prosa literária fluida (220 a 320 palavras por página) com capítulos claros e citações marcantes.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Crie uma obra completa do tipo "${params.format}" no gênero "${params.genre}", tom "${params.tone}", estilo visual "${params.visualStyle}", com exatamente ${clampedPages} páginas.
Ideia / briefing do usuário:
${params.prompt}`,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          synopsis: { type: Type.STRING },
          coverSvg: { type: Type.STRING, description: 'SVG completo da capa com viewBox="0 0 600 800"' },
          characterBible: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                role: { type: Type.STRING },
                appearance: { type: Type.STRING },
                personality: { type: Type.STRING },
                palette: { type: Type.STRING },
              },
              required: ['name', 'role', 'appearance', 'personality', 'palette'],
            },
          },
          pages: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                chapterTitle: { type: Type.STRING },
                narrativeText: { type: Type.STRING },
                dialogueLines: { type: Type.ARRAY, items: { type: Type.STRING } },
                pullQuote: { type: Type.STRING },
                illustrationSvg: { type: Type.STRING, description: 'SVG artístico da cena/quadros com viewBox="0 0 600 420"' },
                panels: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      speaker: { type: Type.STRING },
                      dialogue: { type: Type.STRING },
                      caption: { type: Type.STRING },
                      visualNote: { type: Type.STRING },
                    },
                  },
                },
              },
              required: ['chapterTitle', 'narrativeText', 'illustrationSvg'],
            },
          },
        },
        required: ['title', 'synopsis', 'coverSvg', 'characterBible', 'pages'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText);

  const modeMap: Record<string, string> = {
    livro: 'book',
    conto: 'kindle',
    manga: 'manga',
    hq: 'comic',
    revista: 'magazine',
  };
  const catMap: Record<string, string> = {
    livro: 'Livros',
    conto: 'Contos',
    manga: 'Mangás',
    hq: 'HQs / Gibis',
    revista: 'Revistas',
  };

  return {
    title: parsed.title || 'História Original IA',
    authorPenName: params.authorName,
    synopsis: parsed.synopsis || params.prompt.slice(0, 220),
    readingMode: modeMap[params.format] || (isVisualComic ? 'comic' : 'book'),
    category: catMap[params.format] || 'Livros',
    genre: params.genre || 'Fantasia',
    coverSvg: sanitizeSvg(parsed.coverSvg),
    characterBible: Array.isArray(parsed.characterBible) ? parsed.characterBible : [],
    pages: (Array.isArray(parsed.pages) ? parsed.pages : []).map((p: GeneratedStoryPage, idx: number) => ({
      chapterTitle: p.chapterTitle || `Capítulo ${idx + 1}`,
      narrativeText: p.narrativeText || '',
      dialogueLines: Array.isArray(p.dialogueLines) ? p.dialogueLines : [],
      pullQuote: p.pullQuote || '',
      illustrationSvg: sanitizeSvg(p.illustrationSvg),
      panels: Array.isArray(p.panels) ? p.panels : [],
    })),
    tokensEstimate: Math.round((rawText.length + params.prompt.length) / 3.5),
  };
}

export async function continueStoryWithGemini(params: {
  title: string;
  genre: string;
  format: string;
  characterBible: CharacterBibleEntry[];
  previousSummary: string;
  instruction: string;
  numNewPages: number;
}): Promise<{ pages: GeneratedStoryPage[]; tokensEstimate: number }> {
  const ai = getAiClient();
  const count = Math.max(1, Math.min(5, params.numNewPages || 2));

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Continue a história "${params.title}" (formato: ${params.format}, gênero: ${params.genre}).
Bíblia de personagens (MANTENHA total fidelidade visual e psicológica):
${JSON.stringify(params.characterBible)}

Últimos acontecimentos da história:
${params.previousSummary}

Direção do autor para os próximos ${count} trechos/páginas:
${params.instruction || 'Continue desenvolvendo o arco narrativo com ritmo envolvente e fidelidade aos personagens.'}`,
    config: {
      systemInstruction:
        'Continue a obra mantendo continuidade perfeita de enredo, estilo, tom e consistência visual dos personagens nos SVGs (viewBox="0 0 600 420", sem scripts ou URLs externas).',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          pages: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                chapterTitle: { type: Type.STRING },
                narrativeText: { type: Type.STRING },
                dialogueLines: { type: Type.ARRAY, items: { type: Type.STRING } },
                pullQuote: { type: Type.STRING },
                illustrationSvg: { type: Type.STRING },
                panels: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      speaker: { type: Type.STRING },
                      dialogue: { type: Type.STRING },
                      caption: { type: Type.STRING },
                      visualNote: { type: Type.STRING },
                    },
                  },
                },
              },
              required: ['chapterTitle', 'narrativeText', 'illustrationSvg'],
            },
          },
        },
        required: ['pages'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText);
  return {
    pages: (Array.isArray(parsed.pages) ? parsed.pages : []).map((p: GeneratedStoryPage, idx: number) => ({
      chapterTitle: p.chapterTitle || `Continuação ${idx + 1}`,
      narrativeText: p.narrativeText || '',
      dialogueLines: Array.isArray(p.dialogueLines) ? p.dialogueLines : [],
      pullQuote: p.pullQuote || '',
      illustrationSvg: sanitizeSvg(p.illustrationSvg),
      panels: Array.isArray(p.panels) ? p.panels : [],
    })),
    tokensEstimate: Math.round((rawText.length + params.previousSummary.length) / 3.5),
  };
}

export async function regeneratePageWithGemini(params: {
  title: string;
  genre: string;
  characterBible: CharacterBibleEntry[];
  currentPageText: string;
  refinement: string;
}): Promise<{ page: GeneratedStoryPage; tokensEstimate: number }> {
  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Reescreva e re-ilustre esta página da história "${params.title}" (${params.genre}).
Personagens: ${JSON.stringify(params.characterBible)}
Texto atual da página:
${params.currentPageText}

Ajuste solicitado pelo autor:
${params.refinement || 'Aprimore a qualidade literária, diálogos e composição da ilustração SVG.'}`,
    config: {
      systemInstruction:
        'Retorne uma única página aprimorada mantendo coerência com a bíblia de personagens e um illustrationSvg expressivo com viewBox="0 0 600 420".',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          chapterTitle: { type: Type.STRING },
          narrativeText: { type: Type.STRING },
          dialogueLines: { type: Type.ARRAY, items: { type: Type.STRING } },
          pullQuote: { type: Type.STRING },
          illustrationSvg: { type: Type.STRING },
        },
        required: ['chapterTitle', 'narrativeText', 'illustrationSvg'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const p = JSON.parse(rawText);
  return {
    page: {
      chapterTitle: p.chapterTitle || 'Capítulo Revisado',
      narrativeText: p.narrativeText || params.currentPageText,
      dialogueLines: Array.isArray(p.dialogueLines) ? p.dialogueLines : [],
      pullQuote: p.pullQuote || '',
      illustrationSvg: sanitizeSvg(p.illustrationSvg),
      panels: [],
    },
    tokensEstimate: Math.round(rawText.length / 3.5),
  };
}
