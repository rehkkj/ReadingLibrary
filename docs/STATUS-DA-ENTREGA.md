# Estado desta entrega

## Incluído

- Código-fonte do ReadingLibrary fornecido no arquivo original.
- Interface React/TypeScript e motor 3D Three.js já presentes no projeto.
- Backend Express e persistência SQLite.
- Parsers de documentos existentes no projeto.
- Projeto Android Capacitor e workflow GitHub Actions para APK debug.
- Protótipo HTML de motor de folhas enviado separadamente, guardado em `docs/reference/`.
- Instruções de execução, configuração e compilação para Windows/macOS/Linux.
- Wrapper Gradle ajustado para Gradle 8.9, compatível com a linha Android Gradle Plugin 8.7.x configurada no projeto.

## Não afirmar como concluído

- O motor do protótipo HTML não foi substituído/integrado ao motor Three.js principal.
- Não foi executada uma compilação web nesta sessão: a instalação de dependências expirou e `vite` não ficou disponível no ambiente.
- Não foi gerado nem testado um APK nesta sessão.
- Não foi feita uma bateria de testes em aparelhos Android físicos.
- Recursos que dependem de serviços externos (backend público, e-mail e chave Gemini) exigem configuração própria.
- A versão release requer assinatura Android configurada pelo proprietário do projeto.

## Próximos passos de validação

1. Instalar dependências com `npm install`.
2. Executar `npm test`, `npm run lint` e `npm run build`.
3. Configurar `VITE_API_URL` com o backend HTTPS publicado.
4. Executar `npx cap sync android` e `gradlew assembleDebug`.
5. Instalar o APK em aparelhos reais e testar gestos, rotação, retomada de leitura, importação e memória.


## Compilação do APK pelo GitHub

- O workflow `.github/workflows/build-apk.yml` compila o APK debug nos runners do GitHub Actions.
- A compilação inicia automaticamente após push nas branches `main` e `master`, ou manualmente pela aba Actions.
- O arquivo disponibilizado é `ReadingLibrary-debug.apk`, no artefato `ReadingLibrary-Android-APK`, com retenção de 30 dias.
- O proprietário do repositório não precisa instalar ferramentas Android localmente.
- A URL do backend pode ser configurada pela variável de repositório `BACKEND_URL` ou pelo input `backend_url` do workflow manual.
- O workflow foi configurado no pacote, mas a compilação remota só poderá ser confirmada depois que o ZIP for enviado ao GitHub e a execução do Actions terminar.
