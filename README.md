# ReadingLibrary

ReadingLibrary é uma biblioteca digital para explorar, organizar e ler livros, documentos, quadrinhos e mangás. A interface funciona como aplicação web e pode ser empacotada para Android com Capacitor.

## Índice

- [O que é necessário](#o-que-é-necessário)
- [Como usar](#como-usar)
- [Como gerar e baixar o APK sem instalar ferramentas no computador](#como-gerar-e-baixar-o-apk-sem-instalar-ferramentas-no-computador)
- [Como instalar no Android](#como-instalar-no-android)
- [Leitura offline e conexão](#leitura-offline-e-conexão)
- [Problemas comuns](#problemas-comuns)
- [Compilação local opcional](#compilação-local-opcional)

## O que é necessário

- Uma conta ReadingLibrary para enviar publicações privadas, salvar favoritos e sincronizar o progresso. Algumas publicações públicas podem ser exploradas sem entrar, conforme a configuração do servidor.
- Uma conexão com a internet para acessar o catálogo e os recursos que dependem do servidor.
- Para gerar o APK pela nuvem, acesso ao repositório GitHub e ao GitHub Actions. Não é necessário instalar Bun, Node.js, Java ou Android Studio no computador.
- Um celular Android para baixar e instalar o APK.

O aplicativo Android contém a interface da ReadingLibrary. O catálogo, as contas, o envio e o processamento dos arquivos e os recursos de IA dependem de um backend público e disponível. A compilação usa a URL configurada no workflow; se você tiver outro backend, informe sua URL pública HTTPS ao iniciar a compilação.

## Como usar

### 1. Entrar ou criar uma conta

Abra a ReadingLibrary e escolha **Entrar** ou **Cadastrar**. Use **Recuperar Senha** se necessário. A configuração da conta administradora é destinada a quem administra o servidor; não é necessária para uma conta de leitura comum.

### 2. Explorar o catálogo

Na aba **Explorar**, pesquise e filtre publicações por categoria, gênero ou modo de leitura. Abra uma publicação para ver seus detalhes e use **Abrir & Ler em 3D** para iniciar a leitura.

### 3. Enviar uma publicação

Em **Minha Biblioteca**, selecione um arquivo ou arraste-o para a área de envio. O aplicativo aceita PDF, EPUB, DOCX, CBZ, TXT, MD, HTML e imagens (PNG, JPG/JPEG e WebP), com limite indicado na tela de envio.

Você pode preencher título, categoria, gênero e modo de leitura ou deixar que sejam detectados automaticamente. Escolha se a publicação será privada ou pública antes de enviar. O servidor processa o arquivo e preserva o original quando aplicável.

### 4. Ler e navegar

Ao abrir um livro:

1. A capa aparece antes da leitura. Escolha **Abrir capa** para ver o interior.
2. Use **Começar a ler** para abrir as páginas.
3. Vire páginas arrastando ou tocando nos cantos da página; também é possível usar as setas na tela. Em um teclado, use as setas esquerda e direita.
4. No fim, avance para ver a contracapa. Use **Voltar à leitura** para retornar ao livro.
5. Use **Ver capa** durante a leitura para voltar à capa.

Os modos incluem **Revista**, **Livro Físico 3D**, **Mangá**, **Gibi / HQ** e **Documento Original**. Livros ocidentais seguem a leitura convencional, começando pela página da direita; o modo Mangá mantém a leitura da direita para a esquerda. O modo Documento Original é apropriado quando você quer abrir o arquivo preservado.

O progresso é salvo no servidor quando há conexão e sessão iniciada. Os controles de tema, tela cheia e personalização ajustam a experiência de leitura.

### 5. Favoritar e compartilhar

Use os controles da publicação para favoritar ou compartilhar. As publicações privadas permanecem no acervo da conta; a visibilidade pública depende da opção escolhida no envio.

### 6. Recursos de IA

O Estúdio IA pode gerar ou continuar obras quando o backend estiver configurado para isso e a conta tiver acesso ao recurso. A disponibilidade também depende do plano e das configurações do servidor.

## Como gerar e baixar o APK sem instalar ferramentas no computador

O repositório inclui o workflow [`Build ReadingLibrary Android APK`](.github/workflows/build-apk.yml), que compila o APK nos servidores do GitHub.

### Antes de iniciar

1. Confirme que o código que deseja testar está enviado para a branch `main` ou `master` do repositório GitHub.
2. Se acabou de alterar o workflow ou o aplicativo, faça commit e **Push/Sync Changes** pelo VS Code. O workflow só usa o código que foi enviado ao GitHub.
3. Confira se o GitHub Actions está habilitado para o repositório. Em repositórios privados, entre na sua conta GitHub para consultar as execuções e baixar o artefato.

### Iniciar a compilação

1. Abra a página [Actions do ReadingLibrary](https://github.com/rehkkj/ReadingLibrary/actions).
2. Selecione **Build ReadingLibrary Android APK** na lista de workflows.
3. Clique em **Run workflow**, escolha a branch `main` ou `master` e confirme.
4. O campo `backend_url` já possui a URL configurada para este projeto. Deixe o valor padrão, a menos que você tenha outro backend público HTTPS.
5. Abra a execução recém-iniciada e acompanhe o job **build-android-apk**. Se ela falhar, abra o job e consulte o passo marcado como erro; uma execução com falha não produz um APK para baixar.

Um envio de código para `main` ou `master` também inicia a compilação automaticamente. Portanto, uma nova execução pode aparecer sem clicar em **Run workflow**.

### Baixar o artefato

Quando a execução terminar com status **Success**:

1. Abra a página dessa execução no GitHub.
2. Na seção **Artifacts**, baixe **ReadingLibrary-Android-APK**.
3. O GitHub pode baixar o artefato como um arquivo ZIP. No celular, abra o ZIP pelo app Arquivos e extraia `ReadingLibrary.apk`.
4. Siga os passos de instalação abaixo.

Os artefatos ficam disponíveis por **30 dias**. Depois desse prazo, execute o workflow novamente para criar outro APK.

> **Tipo de APK:** o workflow gera uma compilação `debug`, adequada para instalar e testar diretamente. Ela não é um pacote de publicação na Google Play. Para publicar na loja é necessário preparar uma versão `release` assinada com uma chave de publicação gerenciada com segurança.

## Como instalar no Android

1. Baixe o artefato no próprio celular ou transfira o ZIP/APK para ele.
2. Se recebeu um ZIP, extraia o arquivo `ReadingLibrary.apk`.
3. Abra o APK pelo app **Arquivos** ou pelo aviso de download.
4. Se o Android pedir autorização, permita temporariamente **Instalar apps desconhecidos** para o app usado para abrir o APK (por exemplo, Arquivos ou o navegador).
5. Volte à instalação e toque em **Instalar**. Ao terminar, abra **ReadingLibrary**.
6. Se desejar, volte às configurações e desative a permissão de instalação para essa origem.

O Android pode mostrar avisos porque o APK foi baixado fora da Play Store. Instale apenas um APK que você mesmo gerou a partir do repositório em que confia.

## Leitura offline e conexão

- Use o ícone de download de uma publicação para salvá-la no dispositivo.
- As publicações salvas aparecem em **Minha Biblioteca**, na seção **Acervo Offline no Dispositivo**. Abra **Ler Offline** para acessá-las sem internet.
- A leitura offline usa o armazenamento local do aplicativo. O catálogo, novos envios, recursos de IA e sincronização do progresso precisam de conexão e de um backend disponível.
- Conecte-se novamente à internet para permitir que o aplicativo sincronize dados pendentes.
- Desinstalar o aplicativo pode apagar publicações e dados armazenados apenas naquele dispositivo. Confirme que seus dados estão sincronizados antes de removê-lo.

## Problemas comuns

### Não aparece a opção “Run workflow”

Confira se está na aba **Actions**, se o workflow está habilitado e se a branch selecionada contém `.github/workflows/build-apk.yml`. Em repositórios de terceiros, você também precisa ter permissão para executar Actions.

### A compilação terminou com falha

Abra a execução com falha, clique no job **build-android-apk** e expanda o primeiro passo marcado como falha. O texto do erro indica em que etapa parou. Corrija e envie a alteração para o GitHub antes de iniciar outra execução.

### O artefato não aparece

Só há artefato quando o workflow termina com sucesso. Verifique o status da execução e os passos **Compile Debug APK** e **Upload ReadingLibrary.apk Artifact**.

### O APK não instala por cima da versão anterior

Compilações `debug` geradas em execuções diferentes podem não ter a mesma assinatura. O Android pode impedir a atualização por cima da instalação existente. Se isso acontecer, desinstale a versão antiga e instale a nova. A desinstalação pode apagar livros salvos apenas no dispositivo; dados sincronizados com o servidor continuam associados à conta.

### O aplicativo abre, mas o catálogo ou o login não funciona

Esses recursos precisam do backend configurado e acessível pelo celular. Confirme que `backend_url` aponta para uma URL pública HTTPS válida e que o serviço do backend está ativo. Uma URL de servidor local do computador não fica automaticamente acessível no celular.

## Compilação local opcional

A compilação pela nuvem é o caminho recomendado quando você não pode instalar ferramentas no computador. Para compilar localmente, é necessário preparar Bun, Java, Android SDK e as ferramentas do Capacitor:

```bash
bun install
bun run build
bunx cap sync android
cd android
./gradlew assembleDebug
```

No Windows, use `.\gradlew.bat assembleDebug` dentro da pasta `android`. O APK de debug é gerado em `android/app/build/outputs/apk/debug/app-debug.apk`.

Para detalhes específicos do projeto móvel, consulte [`mobile/README-MOBILE.md`](mobile/README-MOBILE.md).
