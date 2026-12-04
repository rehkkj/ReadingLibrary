# ReadingLibrary

ReadingLibrary é uma plataforma de biblioteca digital com catálogo, estante pessoal, leitor 3D, importação de documentos, backend Node/Express e empacotamento Android via Capacitor.

## Requisitos

- Node.js 22 LTS (recomendado)
- npm 10 ou Bun compatível com o `bun.lock`
- Java JDK 21 para Android
- Android SDK Platform 35 e Build Tools 35.0.0
- Android Studio (recomendado para abrir, testar e assinar o APK)

## Executar localmente (Windows, macOS ou Linux)

1. Extraia o ZIP.
2. Abra um terminal na pasta `ReadingLibrary`.
3. Instale as dependências:

   ```bash
   npm install
   ```

4. Copie `.env.example` para `.env` e ajuste as variáveis necessárias.
5. Inicie a aplicação:

   ```bash
   npm run dev
   ```

6. Abra o endereço local informado pelo terminal (normalmente `http://localhost:3000`).

O comando `npm run dev` inicia o servidor Express e o ambiente Vite integrado. O diretório `storage/` é criado/preenchido pelo servidor quando necessário.

## Variáveis de ambiente

- `PORT`: porta HTTP do servidor (padrão 3000).
- `APP_URL`: URL pública da aplicação, usada em links e callbacks.
- `GEMINI_API_KEY`: chave para recursos de geração de conteúdo por IA. Os recursos que dependem de IA não funcionarão sem uma chave válida.
- `CORS_ORIGINS`: origens adicionais permitidas, separadas por vírgula.
- `ADMIN_BOOTSTRAP_PASSCODE`: código opcional para inicialização administrativa.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: configuração opcional de e-mail.
- `VITE_API_URL`: URL pública do backend quando a interface for compilada para um host diferente ou para o APK. Em desenvolvimento web local, pode permanecer vazia.

Nunca publique o arquivo `.env` nem inclua chaves privadas no ZIP ou no controle de versão.

## Validar o projeto

```bash
npm test
npm run lint
npm run build
```

## Gerar APK Android de depuração

O APK precisa de um backend acessível pela internet para login, biblioteca sincronizada, uploads e recursos de servidor. Antes de compilar, configure `VITE_API_URL` com a URL HTTPS do backend.

### Windows (PowerShell)

```powershell
$env:VITE_API_URL="https://SEU-BACKEND.example.com"
npm run build
npx cap sync android
cd android
.\gradlew.bat assembleDebug
```

O arquivo será gerado em:

`android/app/build/outputs/apk/debug/app-debug.apk`

### macOS / Linux

```bash
export VITE_API_URL="https://SEU-BACKEND.example.com"
npm run build
npx cap sync android
cd android
chmod +x gradlew
./gradlew assembleDebug
```

O APK será gerado no mesmo caminho relativo: `android/app/build/outputs/apk/debug/app-debug.apk`.

## Gerar versão release

`assembleRelease` gera um pacote release, mas a distribuição exige configuração de assinatura Android. Configure keystore e credenciais de assinatura fora do repositório e nunca versione esses segredos. Um APK release não assinado ou não configurado não deve ser distribuído como versão final.

## Gerar o APK somente pelo GitHub (sem instalar nada no computador)

Você **não precisa instalar Node.js, Bun, Java, Android Studio ou Android SDK no seu computador**. O GitHub Actions prepara essas ferramentas e compila o APK nos servidores do GitHub.

1. Envie o conteúdo desta pasta `ReadingLibrary` para a raiz do seu repositório GitHub (incluindo a pasta `.github/workflows`). Não envie a pasta `.git`.
2. Faça o commit na branch `main` ou `master`. O workflow será iniciado automaticamente em **Actions**.
3. No GitHub, abra a aba **Actions** e selecione a execução chamada **Build ReadingLibrary Android APK**.
4. Quando a execução ficar verde (**Success**), abra-a e baixe o arquivo na seção **Artifacts**, item `ReadingLibrary-Android-APK`.
5. Extraia o ZIP baixado pelo próprio GitHub. Dentro estará `ReadingLibrary-debug.apk`.

Também é possível iniciar a compilação manualmente em **Actions → Build ReadingLibrary Android APK → Run workflow**.

### URL do backend

O APK precisa alcançar um backend HTTPS publicado para login, biblioteca sincronizada, uploads e recursos de servidor. O workflow aceita a URL de duas maneiras:

- Recomendada: em **Settings → Secrets and variables → Actions → Variables → New repository variable**, crie `BACKEND_URL` com a URL HTTPS pública do seu backend.
- Alternativa: ao executar manualmente o workflow, preencha o campo `backend_url`.

Se não configurar nenhum dos dois, o workflow usa `https://readinglibrary.onrender.com` como endereço padrão. Troque esse endereço se o seu backend estiver hospedado em outro serviço.

O workflow gera um **APK debug instalável para testes** e mantém o artefato disponível por 30 dias. Uma versão release assinada para distribuição pública exige um keystore e segredos de assinatura próprios; não coloque esses arquivos ou senhas no repositório.

## Estrutura importante

- `src/App.tsx`: interface principal, biblioteca e motor de leitura 3D atualmente integrado.
- `src/index.css`: estilos da aplicação.
- `server.ts`: backend Express e persistência SQLite.
- `server-parsers.ts`: validação e extração de documentos.
- `server-ai.ts`: integração com recursos de IA.
- `storage/uploads/`: arquivos enviados ao backend.
- `storage/covers/`: capas geradas/armazenadas.
- `android/`: projeto nativo Capacitor/Android.
- `docs/reference/`: protótipo HTML enviado como referência técnica adicional.

## Observação sobre o motor 3D

O projeto já contém um motor Three.js integrado, com malha de folha deformável, animação de virada, sombras, controles de leitura e adaptação a diferentes modos. O protótipo HTML separado foi incluído em `docs/reference/` para consulta. A inclusão do protótipo não significa que ele tenha sido integrado automaticamente ao motor principal.

Esta entrega é o pacote-fonte organizado do projeto fornecido. Ela não deve ser interpretada como certificação de que todos os recursos futuros de física hiper-realista, compatibilidade com todo tipo de documento ou desempenho em todos os aparelhos já foram implementados e testados. Faça as validações descritas acima antes de publicar.
