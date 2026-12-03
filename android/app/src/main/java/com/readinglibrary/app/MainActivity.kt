package com.readinglibrary.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.weight
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.ArrowForward
import androidx.compose.material.icons.filled.Book
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat

private val Paper = Color(0xFFF7F4EE)
private val CardPaper = Color(0xFFFCFBF8)
private val Ink = Color(0xFF1C1917)
private val MutedInk = Color(0xFF6B625A)
private val Accent = Color(0xFF9A3412)
private val Border = Color(0xFFE6DFD6)

private data class SamplePage(val title: String, val text: String)

private data class SampleBook(
    val id: String,
    val title: String,
    val author: String,
    val genre: String,
    val synopsis: String,
    val cover: Color,
    val accent: Color,
    val pages: List<SamplePage>,
)

private val sampleBooks = listOf(
    SampleBook(
        id = "garden",
        title = "O Jardim das Estrelas",
        author = "Lia Monteiro",
        genre = "Fantasia",
        synopsis = "Uma jovem jardineira encontra constelações escondidas entre as flores.",
        cover = Color(0xFF18332F),
        accent = Color(0xFFE5BD72),
        pages = listOf(
            SamplePage("A semente azul", "Na noite em que a última estrela desapareceu do céu, Amara encontrou uma semente azul no fundo do regador.\n\nEla a plantou no lugar mais silencioso do jardim e, antes do amanhecer, um pequeno brilho surgiu entre a terra."),
            SamplePage("Um mapa de folhas", "As folhas novas não apontavam para o sol. Formavam linhas delicadas, como um mapa desenhado por mãos invisíveis.\n\nAmara seguiu o caminho até a velha estufa, onde cada vidro refletia um pedaço diferente do céu."),
            SamplePage("A visita da noite", "Quando a lua nasceu, uma luz desceu devagar sobre os canteiros. Era uma viajante perdida que já não se lembrava de como voltar para casa.\n\nAmara ofereceu-lhe abrigo entre as pétalas."),
            SamplePage("O céu floresce", "Ao primeiro canto dos pássaros, a viajante subiu novamente ao céu. Outras luzes responderam ao seu chamado.\n\nDesde então, o jardim floresce à noite, e cada flor guarda uma pequena constelação."),
        ),
    ),
    SampleBook(
        id = "letters",
        title = "A Última Carta de Lisboa",
        author = "Rafael Nogueira",
        genre = "Romance",
        synopsis = "Cartas esquecidas conduzem duas pessoas por ruas, lembranças e encontros inesperados.",
        cover = Color(0xFF3B2630),
        accent = Color(0xFFE7AA8D),
        pages = listOf(
            SamplePage("A caixa no sótão", "Tomás encontrou a caixa numa tarde de chuva, atrás de um baú coberto por lençóis. Dentro havia cartas amarradas com uma fita cor de vinho.\n\nNenhuma tinha selo. Todas começavam com o mesmo nome: Clara."),
            SamplePage("A rua das janelas verdes", "O endereço escrito no envelope levava a uma rua estreita, onde as fachadas pareciam guardar segredos antigos.\n\nNa porta de janelas verdes, Clara ouviu o próprio nome e reconheceu a caligrafia de sua avó."),
            SamplePage("Palavras guardadas", "As cartas contavam uma amizade interrompida antes que pudesse virar promessa. Cada página aproximava duas histórias separadas pelo tempo.\n\nTomás e Clara leram juntos, deixando que a cidade completasse as pausas."),
            SamplePage("Uma carta para hoje", "A última folha estava em branco, exceto pela data daquele dia. Clara sorriu e pediu uma caneta.\n\nDesta vez, a carta não seria uma lembrança encontrada por acaso. Seria o começo de algo que ambos escolheriam guardar."),
        ),
    ),
    SampleBook(
        id = "atlas",
        title = "Atlas das Pequenas Descobertas",
        author = "Caio Vale",
        genre = "Aventura",
        synopsis = "Uma aventura curiosa por lugares comuns que escondem fenômenos extraordinários.",
        cover = Color(0xFF253047),
        accent = Color(0xFF9FD4C0),
        pages = listOf(
            SamplePage("O bairro desconhecido", "Bia conhecia o caminho da escola de olhos fechados, até notar uma passagem entre duas casas que nunca vira antes.\n\nDo outro lado, encontrou uma praça minúscula, com um relógio parado e um banco cheio de marcas."),
            SamplePage("O colecionador de sons", "Um senhor chamado Nilo guardava sons em pequenos frascos: chuva no telhado, passos na neve e o riso de uma plateia distante.\n\nEle explicou que os sons não ficavam presos; apenas esperavam alguém disposto a escutá-los."),
            SamplePage("A escada para lugar nenhum", "Atrás da praça havia uma escada que terminava numa porta sem parede. Bia a abriu e ouviu o vento contar histórias de outros bairros.\n\nCada degrau revelava um detalhe que sempre estivera ali, mas passara despercebido."),
            SamplePage("O mapa continua", "Nilo entregou a Bia um caderno vazio. “Um atlas não mostra tudo”, disse ele. “Mostra o que alguém teve curiosidade de procurar.”\n\nNa volta para casa, Bia começou a desenhar o primeiro caminho."),
        ),
    ),
)

// Native account and login screens are intentionally omitted from this demo build.
private enum class Destination(val title: String) {
    Home("Início"),
    Library("Biblioteca"),
    Explore("Explorar"),
    About("Sobre"),
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = android.graphics.Color.rgb(247, 244, 238)
        window.navigationBarColor = android.graphics.Color.rgb(247, 244, 238)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
        setContent {
            MaterialTheme(colorScheme = lightColorScheme(
                primary = Accent,
                onPrimary = Color.White,
                background = Paper,
                onBackground = Ink,
                surface = CardPaper,
                onSurface = Ink,
                secondary = MutedInk,
            )) {
                ReadingLibraryApp()
            }
        }
    }
}

@Composable
private fun ReadingLibraryApp() {
    var destination by rememberSaveable { mutableStateOf(Destination.Home) }
    var selectedBookId by rememberSaveable { mutableStateOf<String?>(null) }
    val selectedBook = sampleBooks.firstOrNull { it.id == selectedBookId }

    if (selectedBook != null) {
        BookReader(book = selectedBook, onClose = { selectedBookId = null })
        return
    }

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        contentWindowInsets = WindowInsets.safeDrawing,
        containerColor = Paper,
        topBar = {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Paper)
                    .statusBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column {
                    Text("ReadingLibrary", fontSize = 21.sp, fontWeight = FontWeight.Bold, color = Ink)
                    Text("SUA BIBLIOTECA DE LEITURA", fontSize = 9.sp, letterSpacing = 1.5.sp, color = MutedInk)
                }
                Text(
                    "DEMONSTRAÇÃO",
                    fontSize = 9.sp,
                    letterSpacing = 1.sp,
                    fontWeight = FontWeight.Bold,
                    color = Accent,
                    modifier = Modifier
                        .clip(RoundedCornerShape(20.dp))
                        .background(Color(0xFFF2E5D9))
                        .padding(horizontal = 11.dp, vertical = 7.dp),
                )
            }
        },
        bottomBar = {
            NavigationBar(containerColor = CardPaper) {
                Destination.entries.forEach { item ->
                    val icon = when (item) {
                        Destination.Home -> Icons.Filled.Home
                        Destination.Library -> Icons.Filled.Book
                        Destination.Explore -> Icons.Filled.Search
                        Destination.About -> Icons.Filled.Info
                    }
                    NavigationBarItem(
                        selected = destination == item,
                        onClick = { destination = item },
                        icon = { Icon(icon, contentDescription = item.title) },
                        label = { Text(item.title) },
                    )
                }
            }
        },
    ) { padding ->
        when (destination) {
            Destination.Home -> HomeScreen(
                modifier = Modifier.padding(padding),
                onOpenBook = { selectedBookId = it.id },
                onLibrary = { destination = Destination.Library },
            )
            Destination.Library -> LibraryScreen(
                modifier = Modifier.padding(padding),
                onOpenBook = { selectedBookId = it.id },
            )
            Destination.Explore -> ExploreScreen(
                modifier = Modifier.padding(padding),
                onOpenBook = { selectedBookId = it.id },
            )
            Destination.About -> AboutScreen(Modifier.padding(padding))
        }
    }
}

@Composable
private fun HomeScreen(modifier: Modifier, onOpenBook: (SampleBook) -> Unit, onLibrary: () -> Unit) {
    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 18.dp, end = 18.dp, bottom = 22.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(22.dp))
                    .background(Brush.linearGradient(listOf(Color(0xFF33241F), Color(0xFF75412B))))
                    .padding(22.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text("Um bom livro muda o ritmo do dia.", color = Color.White, fontSize = 25.sp, fontWeight = FontWeight.SemiBold)
                Text("Explore sua estante e continue de onde a imaginação levar.", color = Color(0xFFE9D9CB), fontSize = 14.sp)
                Button(
                    onClick = onLibrary,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFF7F4EE), contentColor = Ink),
                ) {
                    Text("Abrir minha biblioteca")
                }
            }
        }
        item {
            SectionHeading("Para começar", "3 livros incluídos no aplicativo")
        }
        items(sampleBooks.chunked(2)) { rowBooks ->
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                rowBooks.forEach { book ->
                    BookCard(book = book, onClick = { onOpenBook(book) }, modifier = Modifier.weight(1f))
                }
                if (rowBooks.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun LibraryScreen(modifier: Modifier, onOpenBook: (SampleBook) -> Unit) {
    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 22.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            SectionHeading("Minha Biblioteca", "Sua estante de demonstração")
        }
        items(sampleBooks.chunked(2)) { rowBooks ->
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                rowBooks.forEach { book ->
                    BookCard(book = book, onClick = { onOpenBook(book) }, modifier = Modifier.weight(1f))
                }
                if (rowBooks.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun ExploreScreen(modifier: Modifier, onOpenBook: (SampleBook) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    val filteredBooks = sampleBooks.filter {
        it.title.contains(query, ignoreCase = true) ||
            it.author.contains(query, ignoreCase = true) ||
            it.genre.contains(query, ignoreCase = true)
    }
    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 22.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeading("Explorar", "Encontre uma história para hoje")
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = CardPaper,
                    border = androidx.compose.foundation.BorderStroke(1.dp, Border),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Filled.Search, contentDescription = null, tint = MutedInk)
                        Spacer(Modifier.width(10.dp))
                        BasicTextField(
                            value = query,
                            onValueChange = { query = it },
                            singleLine = true,
                            textStyle = MaterialTheme.typography.bodyMedium.copy(color = Ink),
                            decorationBox = { inner ->
                                if (query.isEmpty()) Text("Buscar por título, autor ou gênero", color = MutedInk, fontSize = 14.sp)
                                inner()
                            },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
        }
        if (filteredBooks.isEmpty()) {
            item { Text("Nenhum livro encontrado.", color = MutedInk, modifier = Modifier.padding(vertical = 18.dp)) }
        } else {
            items(filteredBooks.chunked(2)) { rowBooks ->
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    rowBooks.forEach { book ->
                        BookCard(book = book, onClick = { onOpenBook(book) }, modifier = Modifier.weight(1f))
                    }
                    if (rowBooks.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun AboutScreen(modifier: Modifier) {
    Column(
        modifier = modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        SectionHeading("Sobre o aplicativo", "Leitura digital feita para Android")
        Card(colors = CardDefaults.cardColors(containerColor = CardPaper), shape = RoundedCornerShape(18.dp)) {
            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Modo demonstração", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    "Esta versão Android é um aplicativo nativo e funciona sem login. Ela inclui três livros de exemplo que podem ser lidos no dispositivo.",
                    color = MutedInk,
                    fontSize = 14.sp,
                )
                HorizontalDivider(color = Border)
                Text(
                    "Envio de arquivos, contas, sincronização e criação com IA estão temporariamente desativados nesta versão.",
                    color = MutedInk,
                    fontSize = 14.sp,
                )
            }
        }
    }
}

@Composable
private fun SectionHeading(title: String, subtitle: String) {
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(title, fontSize = 25.sp, fontWeight = FontWeight.SemiBold, color = Ink)
        Text(subtitle, fontSize = 13.sp, color = MutedInk)
    }
}

@Composable
private fun BookCard(book: SampleBook, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier = modifier) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(0.68f)
                .clip(RoundedCornerShape(12.dp))
                .background(Brush.linearGradient(listOf(book.cover, Color(0xFF171311))))
                .clickable(onClick = onClick),
        ) {
            Canvas(Modifier.fillMaxSize()) {
                drawCircle(book.accent.copy(alpha = 0.18f), radius = size.width * 0.54f, center = androidx.compose.ui.geometry.Offset(size.width * 0.85f, size.height * 0.3f))
                drawCircle(book.accent.copy(alpha = 0.68f), radius = size.width * 0.28f, center = androidx.compose.ui.geometry.Offset(size.width * 0.84f, size.height * 0.31f), style = Stroke(width = 1.5.dp.toPx()))
                drawLine(book.accent.copy(alpha = 0.6f), androidx.compose.ui.geometry.Offset(size.width * 0.12f, size.height * 0.12f), androidx.compose.ui.geometry.Offset(size.width * 0.88f, size.height * 0.12f), strokeWidth = 1.dp.toPx())
            }
            Column(
                modifier = Modifier.align(Alignment.BottomStart).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Text("READINGLIBRARY", color = book.accent, fontSize = 8.sp, letterSpacing = 1.2.sp, fontWeight = FontWeight.Bold)
                Text(book.title, color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, lineHeight = 21.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
                Text(book.author, color = Color(0xFFE9DED1), fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Text(book.genre.uppercase(), color = Accent, fontSize = 9.sp, letterSpacing = 1.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 9.dp))
        Text(book.title, color = Ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
        Text("${book.pages.size} páginas · ${book.author}", color = MutedInk, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            "Ler agora",
            color = Accent,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.clickable(onClick = onClick).padding(top = 8.dp, bottom = 4.dp),
        )
    }
}

@Composable
private fun BookReader(book: SampleBook, onClose: () -> Unit) {
    var pageIndex by remember(book.id) { mutableIntStateOf(-1) }
    BackHandler {
        if (pageIndex >= 0 && pageIndex < book.pages.size) pageIndex--
        else onClose()
    }
    val isFrontCover = pageIndex == -1
    val isBackCover = pageIndex == book.pages.size
    val progress = when {
        isFrontCover -> 0f
        isBackCover -> 1f
        else -> (pageIndex + 1).toFloat() / book.pages.size
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Ink)
            .padding(WindowInsets.safeDrawing.asPaddingValues())
            .padding(horizontal = 18.dp, vertical = 12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onClose) {
                Icon(Icons.Filled.ArrowBack, contentDescription = "Voltar para a biblioteca", tint = Color.White)
            }
            Column(Modifier.weight(1f)) {
                Text(book.title, color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(if (isFrontCover) "CAPA" else if (isBackCover) "CONTRACAPA" else "PÁGINA ${pageIndex + 1} DE ${book.pages.size}", color = Color(0xFFC9BBAE), fontSize = 10.sp, letterSpacing = 1.sp)
            }
        }
        LinearProgressIndicator(
            progress = progress,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp),
            color = book.accent,
            trackColor = Color.White.copy(alpha = 0.16f),
        )
        Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
            when {
                isFrontCover -> BookCover(book, Modifier.fillMaxHeight(0.82f).aspectRatio(0.68f))
                isBackCover -> Card(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 20.dp),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color(0xFF292320)),
                ) {
                    Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Text("SOBRE ESTA HISTÓRIA", color = book.accent, fontSize = 10.sp, letterSpacing = 1.5.sp, fontWeight = FontWeight.Bold)
                        Text(book.title, color = Color.White, fontSize = 25.sp, fontWeight = FontWeight.SemiBold)
                        Text(book.synopsis, color = Color(0xFFE7DED5), fontSize = 15.sp, lineHeight = 24.sp)
                        Text("Por ${book.author}", color = Color(0xFFC9BBAE), fontSize = 13.sp)
                    }
                }
                else -> {
                    val page = book.pages[pageIndex]
                    Card(
                        modifier = Modifier.fillMaxWidth().fillMaxHeight(0.92f),
                        shape = RoundedCornerShape(10.dp),
                        colors = CardDefaults.cardColors(containerColor = Paper),
                    ) {
                        Column(
                            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 25.dp, vertical = 30.dp),
                            verticalArrangement = Arrangement.spacedBy(18.dp),
                        ) {
                            Text("CAPÍTULO ${pageIndex + 1}", color = Accent, fontSize = 10.sp, letterSpacing = 1.5.sp, fontWeight = FontWeight.Bold)
                            Text(page.title, color = Ink, fontSize = 27.sp, lineHeight = 32.sp, fontWeight = FontWeight.SemiBold)
                            HorizontalDivider(color = Border)
                            Text(page.text, color = Ink, fontSize = 17.sp, lineHeight = 29.sp)
                        }
                    }
                }
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            OutlinedButton(
                onClick = { pageIndex = if (isBackCover) book.pages.lastIndex else if (pageIndex > 0) pageIndex - 1 else -1 },
                enabled = !isFrontCover,
                modifier = Modifier.weight(1f),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White, disabledContentColor = Color.Gray),
            ) {
                Icon(Icons.Filled.ArrowBack, contentDescription = null)
                Text("Anterior", modifier = Modifier.padding(start = 6.dp))
            }
            Button(
                onClick = {
                    pageIndex = when {
                        isFrontCover -> 0
                        isBackCover -> -1
                        pageIndex < book.pages.lastIndex -> pageIndex + 1
                        else -> book.pages.size
                    }
                },
                modifier = Modifier.weight(1f),
                colors = ButtonDefaults.buttonColors(containerColor = book.accent, contentColor = Ink),
            ) {
                Text(
                    when {
                        isFrontCover -> "Abrir livro"
                        isBackCover -> "Fechar capa"
                        pageIndex == book.pages.lastIndex -> "Contracapa"
                        else -> "Próxima",
                    },
                    maxLines = 1,
                )
                Icon(Icons.Filled.ArrowForward, contentDescription = null, modifier = Modifier.padding(start = 6.dp))
            }
        }
    }
}

@Composable
private fun BookCover(book: SampleBook, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .background(Brush.linearGradient(listOf(book.cover, Color(0xFF15110F)))),
    ) {
        Canvas(Modifier.fillMaxSize()) {
            drawCircle(book.accent.copy(alpha = 0.2f), radius = size.width * 0.6f, center = androidx.compose.ui.geometry.Offset(size.width * 0.86f, size.height * 0.32f))
            drawCircle(book.accent.copy(alpha = 0.75f), radius = size.width * 0.3f, center = androidx.compose.ui.geometry.Offset(size.width * 0.86f, size.height * 0.32f), style = Stroke(width = 2.dp.toPx()))
            drawRect(book.accent.copy(alpha = 0.5f), style = Stroke(width = 1.dp.toPx()))
        }
        Column(
            modifier = Modifier.align(Alignment.BottomStart).padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("READINGLIBRARY", color = book.accent, fontSize = 10.sp, letterSpacing = 2.sp, fontWeight = FontWeight.Bold)
            Text(book.title, color = Color.White, fontSize = 29.sp, lineHeight = 34.sp, fontWeight = FontWeight.SemiBold)
            Text(book.author, color = Color(0xFFE9DED1), fontSize = 14.sp)
            Text("EDIÇÃO DE DEMONSTRAÇÃO", color = book.accent, fontSize = 9.sp, letterSpacing = 1.5.sp, modifier = Modifier.padding(top = 10.dp))
        }
    }
}
