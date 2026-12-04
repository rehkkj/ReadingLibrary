# ReadingLibrary — recriação independente

Biblioteca digital responsiva com importação local, estante, inspeção 3D, leitor com virada de página por gesto, backup e build Android via GitHub Actions.

## Requisitos
Node.js 22+ e npm. Para Android local: Android Studio + SDK 35 + Java 21.

## Teste local
```bash
npm ci
npm run dev
```
Abra a URL indicada pelo Vite. Faça upload de PDF, EPUB, TXT, MD, DOCX ou imagens. Os arquivos e o progresso ficam no IndexedDB do navegador.

## Build web
```bash
npm run build
npm run preview
```

## Android local
```bash
npm ci
npm run build
npx cap add android   # somente na primeira vez
npx cap sync android
npx cap open android
```
No Android Studio: Build > Build Bundle(s) / APK(s) > Build APK(s). Ou:
```bash
cd android && ./gradlew assembleDebug
```
APK: `android/app/build/outputs/apk/debug/app-debug.apk`.

## GitHub Actions
Envie o repositório para GitHub. Cada push em `main`/`master` gera o artefato `ReadingLibrary-Android-APK`. Acesse Actions > execução mais recente > Artifacts. Ao enviar uma tag `v1.0.0`, também cria um GitHub Release com APK.

## Render
Crie um **Static Site** conectado ao repositório. O `render.yaml` configura `npm ci && npm run build`, publicação de `dist` e fallback SPA. O endereço `https://readinglibrary.onrender.com/` será associado ao serviço Render já criado com esse nome (se estiver disponível na sua conta).

## Importação e limites
- PDF: renderização por PDF.js, página a página.
- EPUB: leitura por epub.js (capítulos renderizados no painel).
- TXT/MD: texto paginado automaticamente.
- DOCX: extração de texto via Mammoth.
- Imagens: cada imagem é uma página.
- Backup: exporta metadados, progresso e conteúdo textual/arquivos armazenados no IndexedDB.
- O leitor usa pré-carga limitada e libera URLs temporárias ao fechar.

A virada é uma implementação própria baseada em transformações 3D/CSS e pointer capture. Não é simulação física de tecido/papel em WebGL; o gesto é contínuo, mas a curvatura é uma aproximação visual. PDF e imagens preservam o layout original; documentos de texto são paginados de forma responsiva.
