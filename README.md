# ReadingLibrary — reconstrução independente

Protótipo inicial independente do projeto anterior. A implementação atual demonstra:
- estante responsiva com espessura proporcional aproximada;
- inspeção/rotação 3D inicial;
- importação local de PDF, imagem, TXT e MD;
- leitura de PDF via PDF.js;
- navegação, progresso persistido em IndexedDB;
- base Capacitor e GitHub Actions para gerar APK.

## Executar
```bash
npm install
npm run dev
```

## Gerar APK pelo GitHub
1. Envie o conteúdo deste projeto para um repositório GitHub.
2. Faça push na branch `main` ou `master`, ou abra Actions e execute `Build ReadingLibrary APK`.
3. Baixe o artefato `ReadingLibrary-debug-apk`.

## Escopo honesto desta primeira entrega
A animação de página atual é um protótipo de gesto/virada, não o motor físico final. A próxima etapa deve substituir a folha CSS por uma malha deformável Three.js/WebGL com curvatura calculada pelo ponto de captura, sombra dinâmica e inércia. EPUB, DOCX, CBZ/CBR e exportação de backup ainda não estão implementados. O armazenamento é local por navegador/dispositivo; limpar os dados do navegador pode apagar a biblioteca, portanto backup deve ser implementado antes de uso como arquivo único.

## Arquitetura alvo
- React + TypeScript + Vite: interface e fluxo da aplicação.
- Three.js/WebGL: livro 3D, inspeção e motor físico de página.
- PDF.js e adaptadores de formato: normalização para páginas.
- IndexedDB: arquivos, progresso, marcadores e anotações.
- Capacitor: empacotamento Android.
