# estudos track

Aplicativo web estático para controle de estudos para concursos, com:

- matérias e assuntos;
- aba de edital para colar/importar PDF, TXT ou HTML, filtrar o conteúdo programático do cargo/área, separar matérias cobradas de regras administrativas e gerar cronograma neutro até a prova;
- controle de questões, acertos e erros;
- logo "Estudos Track" aplicada no layout, clicável para voltar ao Painel, e configurada como ícone da aba do navegador;
- controle por dia, semana, mês e ano com seleção de período específico;
- importador de histórico externo do Aprovado por JSON/CSV, com coletor por bookmarklet;
- aba Concursos para vincular matérias a provas específicas e acompanhar horas por matéria usando a cor escolhida em cada matéria;
- objetivos com data-alvo e contagem regressiva;
- jurisprudências separadas por STJ e STF, com busca por texto, matéria e assunto;
- editor avançado em jurisprudências, leis e tabelas, com negrito, itálico, sublinhado, cores rápidas, marca-texto, alinhamento, parágrafos, tabelas editáveis e imagens;
- edição e exclusão individual de julgados e flashcards cadastrados;
- leis e tabelas de apoio cadastradas pelo usuário na aba Jurisprudências;
- colagem de tabelas vindas do Word, Excel ou editores de texto, com cópia para colar de volta no Word e exportação CSV;
- editor de documento oficial em leis, tabelas e jurisprudências, com negrito, itálico, sublinhado, alinhamento, tabelas editáveis e cores pré-fixadas;
- busca própria em leis, tabelas e imagens por texto, matéria e assunto;
- cadastro de imagens/fotos em Jurisprudências, com cópia e download;
- Pomodoro por matéria, com assunto opcional, registro de tempo, lofi tic-tac opcional, alarme ao terminar cada etapa, botão para pular etapa e descanso longo configurável;
- player de foco por link do YouTube ou Spotify;
- flashcards por matéria ou por assunto, com revisão por dificuldade, acertos, erros, repetição por contagem de cartões, sorteio aleatório de pendentes e filtro por matéria/assunto;
- anotações em layout de caderno, com marca-texto, categorias e fonte externa vinculada;
- fontes/sites com texto hospedado no app, grifos salvos, sincronização por link quando permitida, limpeza de texto e edição/exclusão;
- perfis locais separados por usuário no mesmo navegador, com entrada por nome e PIN sem lista pública de perfis;
- modo claro e modo escuro, com reforço de legibilidade para textos colados, jurisprudências, tabelas e editores;
- botão discreto para voltar ao topo da página após rolagem;
- exportação, importação e backup dos dados em JSON.
- reset global de estatísticas sem apagar cadastros, fontes e anotações;
- **ciclo de estudos**: estudar, praticar, corrigir erros, revisar e ler a lei seca, com faixa de resumo no Painel;
- **revisão espaçada** automática dos assuntos estudados, com modo de revisão ativa (lembrar primeiro, conferir depois);
- **caderno de erros** com motivo do erro, fundamento, regra para não errar de novo, refação espaçada e geração de flashcard;
- **cronograma de leitura de lei seca** com meta diária recalculada, várias leituras do mesmo texto e revisões agendadas;
- **tela Hoje** como início, com o checklist do dia e o botão **Começar o dia**;
- **plano semanal por matéria** (ciclo clássico), com peso do edital;
- **reforço automático** quando o acerto em um assunto fica baixo;
- **lembrete semanal de backup**;
- **menu agrupado** e, no celular, **barra inferior** com o painel **Mais**.
- **Flashcards com repetição por data**: quatro respostas (Errei, Difícil, Bom, Fácil), cada botão mostra quando o cartão volta; errar traz o cartão de volta hoje e o intervalo cresce a cada acerto. Cartões antigos (regra por contagem de cartões) são convertidos uma vez, a partir do dia em que você abrir esta versão. Cartões com **lacuna** (marque o trecho e cada lacuna vira um cartão, ótimo para lei seca) e o botão **Virar flashcard** em julgados, leis, tabelas e anotações.
- **Jurisprudências e Flashcards** com o mesmo menu **Matérias e assuntos** do Caderno de erros, busca própria de cada aba e janelas de cadastro (botões **Adicionar jurisprudência**, **Adicionar material** e **Novo flashcard**).

## Como publicar no GitHub

1. Crie um repositório novo no GitHub.
2. Envie estes arquivos para a raiz do repositório:
   - `index.html`
   - `styles.css`
   - `app.js`
   - `netlify.toml`
   - `CNAME` se for usar domínio personalizado no GitHub Pages
   - `README.md`
3. Faça o commit e publique.

## Como publicar no Netlify

### Opção rápida

1. Acesse https://app.netlify.com/drop.
2. Arraste a pasta do projeto inteira para a tela.
3. O Netlify vai gerar um link público.

### Opção com GitHub

1. No Netlify, escolha **Add new site**.
2. Escolha **Import an existing project**.
3. Conecte sua conta do GitHub.
4. Selecione o repositório do projeto.
5. Use estas configurações:
   - Build command: deixe em branco.
   - Publish directory: `.`
6. Clique em **Deploy**.

## Dados de cada usuário

O app é estático e salva os dados no navegador usando `localStorage`.
Cada perfil tem seu próprio espaço de dados, identificado por **nome de perfil** e **PIN**.

Se mais de uma pessoa usar o mesmo computador ou navegador, cada uma deve entrar pelo próprio **nome de perfil** e **PIN** no painel **Acesso individual**.
O app não mostra uma lista de perfis cadastrados: o usuário digita o nome e o PIN para entrar ou criar seu próprio espaço.
Ao abrir o site, o conteúdo fica bloqueado e zerado até alguém entrar em um perfil.
Perfil novo sempre começa vazio, sem importar dados antigos ou dados de outro usuário.
Depois que o usuário usa o app, as matérias, questões, flashcards, anotações e demais dados ficam salvos apenas naquele perfil local.
Mesmo que o usuário fique muito tempo sem usar, os dados permanecem salvos no navegador enquanto o armazenamento do site não for apagado; basta digitar o mesmo nome de perfil e PIN para reabrir.

Para levar dados para outro navegador, computador ou celular, use os botões **Exportar** e **Importar** dentro do app.
Também existe uma aba **Conta** com login local e geração/restauração de backup.

Para sincronizar automaticamente entre dispositivos com login e senha, será necessário adicionar um backend, como Supabase, Firebase ou outro banco com autenticação.

## Supabase para login online

Esta versão já vem preparada para Supabase. Enquanto `supabase-config.js` estiver vazio, o app continua funcionando com perfis locais por nome e PIN. Depois de configurar o Supabase, o painel **Acesso individual** passa a usar e-mail e senha, e cada usuário só carrega os próprios dados.

Passos:

1. Crie um projeto em https://supabase.com.
2. No painel do Supabase, abra **SQL Editor** e rode o conteúdo do arquivo `supabase-schema.sql`.
3. Em **Project Settings > API**, copie a **Project URL** e a chave **anon public**.
4. Abra `supabase-config.js` e preencha:

```js
window.ESTUDOS_TRACK_SUPABASE = {
  url: "https://SEU-PROJETO.supabase.co",
  anonKey: "SUA_CHAVE_ANON_PUBLIC",
  table: "study_profiles",
};
```

5. Publique novamente no GitHub Pages.

O isolamento dos dados acontece pela tabela `study_profiles` e pelas políticas de Row Level Security. Cada linha usa `user_id = auth.uid()`, então uma conta autenticada só consegue ler, salvar, atualizar ou excluir a própria linha.

Para recuperação de senha, configure também em **Authentication > URL Configuration** no Supabase:

- **Site URL**: `https://estudostrack.com.br`
- **Redirect URLs**: `https://estudostrack.com.br`

Depois disso, o botão **Esqueci a senha** envia um link para o e-mail do usuário. Ao abrir o link, o usuário volta ao Estudos Track e define uma nova senha na aba **Conta**.

## Pomodoro com alarme

O Pomodoro toca um alarme curto quando cada bloco termina: foco, pausa curta ou descanso longo.
Também há um lofi de tic-tac opcional, gerado pelo navegador, com botão para ligar ou desligar.
Durante o descanso, o círculo do temporizador mostra uma animação.

Por padrão, o app usa 25 minutos de foco, 5 minutos de pausa curta e 30 minutos de descanso longo a cada 120 minutos ou rodada configurada.
Na própria aba **Pomodoro**, o usuário pode alterar foco, pausa curta, descanso longo, intervalo do descanso longo e ciclos por rodada.
Para iniciar ou registrar tempo manualmente, basta escolher a matéria; o assunto específico continua disponível, mas é opcional.
O botão **Pular etapa** permite avançar manualmente do foco para o descanso ou do descanso para o próximo foco.

## Reset de estatísticas

Na aba **Conta**, o botão **Zerar estatísticas do site** limpa histórico de tempo, questões, relatórios e estatísticas de revisão dos flashcards.
Ele mantém matérias, assuntos, fontes, anotações, objetivos e os flashcards cadastrados.

## Controle por período e objetivos

A aba **Controle** permite selecionar:

- um dia específico;
- uma semana de referência;
- um mês específico;
- um ano específico.

Os dados exibidos mudam de acordo com o período escolhido.
Na mesma aba é possível cadastrar objetivos, como data de prova, revisão final ou qualquer meta pessoal, com contagem de dias restantes.

## Importar histórico do Aprovado

A aba **Controle** tem um painel **Importar do Aprovado**.
Use o arquivo `bookmarklet-aprovado.txt` para criar um favorito no navegador chamado `Exportar Aprovado`.
Depois:

1. Entre no Aprovado.
2. Abra a linha do tempo.
3. Role a página até carregar o período desejado.
4. Clique no favorito `Exportar Aprovado`.
5. Importe o JSON baixado no painel **Importar do Aprovado**.

O app cria matérias e assuntos que ainda não existirem e adiciona os períodos ao histórico de tempo.
Veja também `IMPORTAR-APROVADO.md`.

## Concursos e cores por matéria

Na aba **Matérias**, cada matéria tem uma cor própria editável no cadastro.
Na aba **Concursos**, cadastre a prova e vincule as matérias que pertencem a ela.
Ao usar o Pomodoro ou registrar tempo manualmente, selecione também o concurso.
O card do concurso mostra o total de horas por matéria, usando a cor da matéria para separar visualmente o tempo estudado em cada prova.

## Jurisprudências

A aba **Jurisprudências** separa julgados de STJ e STF.
Os julgados cadastrados pelo usuário podem ser pesquisados por texto livre, matéria e assunto vinculado.
O filtro funciona sobre título, tema, tese/resumo, fonte, matéria e assunto.
O seletor **Todos | STJ | STF** mostra a contagem de cada tribunal. Julgados e materiais antigos, sem matéria ou assunto, aparecem no grupo **Sem matéria**, e o botão **Organizar por matéria e assunto** abre uma janela para vinculá-los em lote, com sugestões tiradas do texto (título, tema, hashtags e ementa).
Cada julgado pode receber hashtags, como `#tema1199` ou `#improbidade`, e essas tags também entram na pesquisa.
Os julgados podem ser editados depois de salvos, mantendo o texto formatado com cores rápidas, marca-texto, alinhamento, parágrafos, tabelas coladas do Word/Excel e imagens.
Ao cadastrar jurisprudência, lei ou tabela, é possível escolher apenas a matéria e deixar o assunto em branco.

Também dá para **escrever um assunto novo** na própria janela de cadastro de jurisprudência e de lei ou tabela (campo "Ou escreva um assunto novo"). Ele vale no lugar da seleção, é criado na matéria escolhida e só é criado quando o cadastro passa nas validações. Se já existir um assunto com o mesmo nome nessa matéria (sem diferenciar maiúsculas e acentos), o existente é reaproveitado, sem duplicar. Sem matéria escolhida, o site avisa e não cria nada.
Na mesma aba, o usuário também pode cadastrar leis, tabelas de apoio e imagens/fotos, vinculando cada item a uma matéria/assunto quando quiser.
Esses materiais possuem busca própria por texto, matéria e assunto e podem ser excluídos individualmente.
O editor de leis, tabelas e jurisprudências permite preservar e ajustar formatação de documento oficial, com negrito, itálico, sublinhado, alinhamento, parágrafos, tabelas editáveis e cores rápidas: vermelho, verde, amarelo, azul e cor original.
Para tabelas, cada linha pode usar colunas separadas por `|`, `;` ou tabulação.
Também é possível colar tabela diretamente do Word, Excel ou editor de texto; o app mantém a tabela editável quando o navegador entrega HTML da tabela.
Cada tabela salva possui botões para copiar como tabela compatível com Word, copiar como texto e baixar em CSV.
Imagens/fotos podem ser escolhidas por arquivo ou coladas no campo do material, e depois copiadas ou baixadas pelo card.

## Flashcards por dificuldade

Cada flashcard pode ser marcado como:

- **Difícil**: repete a cada 4 cartões revisados por padrão.
- **Média**: repete a cada 8 cartões revisados por padrão.
- **Fácil**: repete a cada 12 cartões revisados por padrão.

Esses números podem ser alterados pelo próprio usuário na aba **Flashcards**, no painel **Intervalos por dificuldade**.

Na mesma aba, o painel **Escolher revisão** permite estudar:

- todos os flashcards pendentes;
- apenas uma matéria;
- apenas um assunto.

Também é possível escolher entre **Sortear pendentes** e **Fila por vencimento**.
Mesmo no modo aleatório, o app só sorteia cartões que já estão pendentes conforme a regra de repetição da dificuldade.
Ao cadastrar flashcards, a matéria é obrigatória e o assunto é opcional.
Cada flashcard pode ser editado individualmente, com frente e verso em texto formatado por cores, marca-texto, alinhamento e parágrafos.

## Anotações e fontes

A aba **Anotações** funciona como um caderno de estudos: a coluna esquerda reúne cadastro e lista rolável de fontes, a área principal mostra a fonte vinculada e a parte inferior fica para escrever e consultar anotações.
Ela permite cadastrar sites usados como base, como Planalto, tribunais, PDFs hospedados ou páginas de lei.
As fontes podem ser divididas por categoria e vinculadas às anotações.

Cada fonte possui um campo de texto hospedado no app: cole ali o trecho da lei ou do site, selecione a parte desejada e aplique marca-texto.
Os grifos ficam salvos na própria fonte dentro do app e continuam vinculados ao link original cadastrado.

O editor de fonte e o editor de anotação possuem marca-texto em amarelo, verde, azul e cor personalizada.
Também é possível editar ou excluir fontes/sites cadastrados e criar/excluir categorias.
Cada card de fonte possui botão para excluir a fonte inteira. Na fonte selecionada, também há botões para limpar apenas o texto/grifos salvos ou excluir a fonte inteira.

Para carregar o texto de uma fonte, use uma destas opções:

- **Importar texto do link**: o app tenta buscar o conteúdo do site e colocar no leitor da fonte.
- **Colar manualmente**: copie o trecho do site original e cole no leitor da fonte.

Ao ativar **Tentar sincronizar automaticamente pelo link**, o app verifica a fonte quando ela puder ser lida pelo navegador.
Se o texto ainda não tiver grifos, a atualização pode entrar automaticamente.
Se já houver grifos, o app preserva sua versão marcada e mostra uma atualização disponível para aplicação manual.

Alguns sites oficiais podem bloquear visualização ou sincronização dentro do app.
Nesse caso, use o botão **Abrir site base**, copie o trecho necessário e cole manualmente no leitor da fonte.


## Ciclo de estudos (revisão, caderno de erros e lei seca)

O fluxo pensado é: **estudar → resolver questões → anotar o que errou → revisar no tempo certo → ler a lei seca**.
A faixa **Ciclo de estudos** na **Visão geral** e no topo da aba **Revisão** mostra, em cinco passos, o que está pendente hoje e leva direto para cada aba.
O código fica em `ciclo.js` (carregado antes do `app.js`); os dados entram no mesmo backup, exportação e Supabase.

### Revisão

- Ao registrar estudo (Pomodoro, registro manual ou importação recente) com **10 minutos ou mais por assunto no dia**, o app agenda as revisões automaticamente. Só vale para estudos feitos a partir do primeiro acesso a esta versão; use **Gerar revisões dos últimos 14 dias** para trazer o que ficou para trás.
- **Excluir uma revisão da fila:** o botão **Excluir** da aba Revisão (com confirmação) e o botão **Dispensar** do cartão Revisões da tela Hoje (sem confirmação, porque o Desfazer aparece logo em seguida) dispensam a revisão de vez. Ela some de Revisão, de Hoje, da agenda e dos lembretes e **não é recriada**, nem ao redesenhar a tela nem ao recarregar ou sincronizar com outro aparelho. Logo depois de excluir aparece **Desfazer**. Por baixo, o registro fica guardado como "dispensada" (só para a criação automática lembrar da origem); revisões manuais saem de vez. Um reforço por acerto baixo que você excluiu só volta se você resolver novas questões ainda fracas daquele assunto. Estudar o mesmo assunto de novo em outro dia abre uma cadeia nova, porque é um estudo novo.
- **Carga dos próximos dias:** em **Próximas**, cada dia mostra quantos itens caem nele (revisões e erros do caderno juntos) e é destacado quando passa do limite diário.
- Intervalos padrão entre revisões: **1, 7, 30 e 60 dias** (editáveis em **Ajustes**). Também dá para agendar revisões à mão.
- O **modo revisão ativa** primeiro pede para você lembrar o assunto sem olhar nada (o texto fica no histórico) e só depois mostra o que você tem sobre ele: flashcards, erros abertos, leis e julgados cadastrados e a precisão em questões.
- Você avalia a lembrança: **Esqueci** (volta ao início), **Difícil** (repete a etapa com metade do intervalo), **Bom** (próxima etapa) ou **Fácil** (próxima etapa com intervalo 50% maior). Cada botão mostra quando a revisão volta.
- A **retenção dos últimos 30 dias** aparece nas estatísticas.

### Caderno de erros

- Registre matéria, assunto, banca/fonte, enunciado, o que você respondeu, a resposta correta, **o motivo do erro** (não sabia, literalidade, interpretação, atenção, confusão de institutos, jurisprudência, chute, tempo), o fundamento e **como não errar de novo**.
- Na aba **Questões**, lançamentos com erros ganham o botão **Anotar erro**, que abre o caderno já com matéria, assunto e data.
- **Refazer agora** esconde o gabarito até você tentar responder. Acertar leva o erro adiante (padrão: 1, 3, 7, 15 e 30 dias; ao fim ele vira **dominado**); errar de novo volta para o início e conta como recorrência.
- Filtros por texto, motivo e situação, gráficos de **por que erro** e **onde mais erro**, e o botão **Gerar flashcard**.
- **Menu por matéria e assunto** (à esquerda): árvore Matéria > Assunto com o total de erros e, em laranja, quantos vencem hoje. Os números respeitam os filtros de situação, motivo e busca, então batem com a lista ao clicar. Com "Todas as matérias" a lista vem agrupada por matéria; ao escolher uma matéria, agrupada por assunto. Uma trilha (Todas > Matéria > Assunto) mostra onde você está.
- **Prints**: cole a imagem com **Ctrl+V** (ou Cmd+V) dentro do formulário, ou arraste o arquivo, ou use o botão para escolher da galeria/câmera. Há um campo de prints para a **questão** e outro para o **gabarito/comentário** (até 6 em cada). Com o formulário fechado, colar um print na aba abre o formulário já na matéria/assunto selecionado no menu. O texto da questão deixa de ser obrigatório quando há print. Ao refazer, o print do gabarito fica escondido junto com o texto. Clique no print para ampliar (setas para navegar, Esc para fechar).
- Depois de salvar um erro novo, o formulário continua aberto com matéria, assunto, data e fonte mantidos, para lançar vários erros de um simulado em sequência.
- **Onde ficam os prints:** são reduzidos (no máximo 1600 px) e gravados em **IndexedDB, neste aparelho** (cache rápido). Com **conta online**, cada print também é enviado ao **Supabase Storage** (bucket privado `erro-prints`, uma pasta por usuário). No restante dos dados ficam só os metadados. Em outro aparelho, o print é baixado da conta na primeira vez que aparece e guardado no aparelho.
- **Sem internet?** O print fica na fila e é enviado quando a conexão voltar (também ao reabrir o app ou voltar para a aba). Exclusões na nuvem seguem a mesma fila. Uma linha no topo da lista diz se os prints estão "guardados na sua conta online", "enviando… N pendentes" ou se falta criar o bucket.
- **Backup em arquivo (Baixar backup / Exportar)** inclui os prints do caderno (em base64, só dentro do arquivo). Ao restaurar o arquivo, eles voltam ao aparelho e, com conta online, à nuvem. O código de backup para copiar e colar **não** leva imagens (ficaria enorme).
- **Excluir meus dados** apaga também os prints (aparelho e nuvem).
- **Configuração (uma vez):** rode `supabase-storage.sql` no SQL Editor do Supabase. Ele cria o bucket privado (limite de 5 MB por print) e as políticas para que cada usuário só acesse a própria pasta. Sem isso, o app continua funcionando só com o armazenamento local e avisa na lista.

### Lei seca

- Crie um plano com título, matéria, unidade (artigos, páginas...), intervalo (do nº ao nº), **número de leituras**, datas de início e fim e **dias da semana** de leitura. Dá para informar até onde você já leu.
- O app distribui o que falta pelos dias de leitura restantes. A **meta de hoje** não encolhe enquanto você lê; se ler menos, o restante vai para os próximos dias; se ler mais, o ritmo futuro diminui.
- Registre com **Concluí a meta de hoje** ou **Li até o nº...**; **Desfazer último registro** corrige enganos. O selo mostra se você está em dia, adiantado ou atrasado, ou se o prazo venceu.
- Cada leitura registrada pode agendar revisões espaçadas (desmarque no plano se não quiser).

### Lembretes automáticos (funciona no GitHub Pages)

O Estudos Track é um site estático, e um site estático não consegue avisar sozinho com o navegador fechado. Por isso o lembrete usa seis camadas, que se complementam (as cinco primeiras não dependem de servidor; a sexta usa o seu Supabase):

1. **Banner "Hora de revisar"** no topo de qualquer aba sempre que houver revisões ou erros vencidos, com atalho **Revisar agora**.
2. **Número de pendências no título da aba** (por exemplo, `(3) estudos track`) e, no app instalado, selo no ícone.
3. **Notificação do navegador** nos horários da manhã e da noite (Revisão > Lembretes automáticos > Ativar notificações neste dispositivo). Sai uma vez por horário, por dia, assim que o site estiver aberto; se você abrir o site depois do horário, o aviso do dia sai na hora.
4. **App instalável (PWA)**: o botão **Instalar como app** (ou "Adicionar à tela inicial" no celular) abre o site em janela própria e funciona sem internet. No iPhone, as notificações exigem o site instalado na Tela de Início.
5. **Agenda `.ics`**: **Exportar agenda (.ics)** gera os próximos **90 dias** (revisões, erros para refazer, metas de lei seca e flashcards do dia) com alarme no horário escolhido. Além do que já está agendado, ela traz as **etapas futuras previstas** de cada assunto (R2, R3, R4), supondo que você acerte as anteriores; elas aparecem marcadas como "previstas". Importe no Google Agenda ou no calendário do celular para ser avisado **mesmo com tudo fechado**. A agenda é uma foto do momento: se você errar uma revisão, a data seguinte muda; reexporte de vez em quando.
6. **Push com o site fechado (Supabase)**: uma função agendada no seu projeto Supabase avisa no horário escolhido, mesmo com o navegador e o site fechados. Exige configuração única (tabelas, chaves, função e agendamento): siga o **[PUSH-SETUP.md](PUSH-SETUP.md)**. Depois, ative em **Revisão > Lembretes automáticos > Push com o site fechado** em cada aparelho e use **Testar push**.

Cada dispositivo ativa suas próprias notificações (o navegador exige permissão por aparelho); horários e intervalos ficam na sua conta e sincronizam.

**Trilha de fixação**: na aba Revisão, cada assunto mostra em que etapa está: Aprendizado, R1 (revisão), R2 a R4 (revisões espaçadas) e Fixado, com a data da próxima.

**Voltei de uma pausa e acumulou tudo**: use **Redistribuir atrasadas**. Ele espalha as revisões vencidas pelos próximos dias, respeitando o máximo por dia que você definiu (padrão: 12) e começando pelas mais antigas.

Arquivos do app instalável: `manifest.json` e `sw.js` (publique-os na raiz do repositório, junto do `index.html`).

### Hoje, plano semanal, reforço por desempenho e backup

**Tela Hoje (início do app).** O site sempre abre em **Hoje**. Ela junta, num só lugar, as revisões vencidas, os erros para refazer, a meta de lei seca e o estudo sugerido pelo plano semanal, com o progresso do dia ("7 de 17 tarefas"), os dias que faltam para a prova (da aba Edital) e **pontos de atenção** do seu desempenho. O botão **Começar o dia** leva você pelas etapas em ordem (revisões, flashcards, caderno de erros, lei seca e estudo) e, ao terminar cada uma, já abre a próxima.

**Registro rápido de estudo.** Todo o ciclo nasce do estudo registrado, então registrar não pode dar trabalho: em **Hoje**, o botão **Registrar estudo** abre um formulário curto (matéria, assunto opcional e minutos, com atalhos de 15 a 90). Na linha de cada matéria do **Estudo do dia**, o botão **Registrar** já abre o formulário com a matéria e os minutos que o plano sugere. Com 10 minutos ou mais num assunto, a trilha de revisões dele começa sozinha. O registro aparece normalmente na lista de estudos da aba Pomodoro, onde pode ser editado ou excluído.

**Flashcards em Hoje.** Os flashcards vencidos (pela regra de rodadas que o app já usava) aparecem num cartão próprio, entram no progresso do dia, no contador do menu, no passo a passo do **Começar o dia**, na notificação e na agenda do dia.

**Plano semanal por matéria** (aba **Plano semanal**, em Planejar). Defina as horas por semana (as mesmas da aba Edital) e os dias de estudo; o tempo é dividido entre as matérias pelo **peso** de cada uma. Sem pesos definidos, o app usa o número de assuntos de cada matéria no edital (ou peso igual, se não houver edital). **Usar pesos do edital** grava esses pesos para você ajustar; peso 0 tira a matéria do plano. A cada dia o plano recalcula o que faltou para fechar a semana e sugere quanto estudar hoje; o que você registra no Pomodoro ou no estudo manual entra na conta sozinho. A semana vai de segunda a domingo.

**Reforço automático por desempenho.** Quando o acerto em um assunto fica abaixo da meta (padrão: 70%, com pelo menos 10 questões nos últimos 45 dias), o app agenda uma revisão de **Reforço** para hoje. Não duplica enquanto houver um pendente e só cria outro depois que você resolver novas questões do tema e o acerto continuar baixo. Os números e o liga/desliga ficam em **Revisão > Intervalos do ciclo**. Se um motivo de erro domina o caderno (por exemplo, 40% por confundir prazos), a tela Hoje avisa e sugere o que fazer.

**Lembrete semanal de backup.** Em **Revisão > Lembretes automáticos** você escolhe a cada quantos dias quer ser lembrado (padrão: 7; 0 desliga). O aviso aparece na tela Hoje e na notificação do dia, some assim que você baixa um backup (ou exporta os dados) e pode ser adiado para amanhã. Cada aparelho guarda a sua própria data de último backup.

**Menu.** No computador, o menu lateral é agrupado em **Planejar, Estudar, Fixar, Registrar e Acompanhar**, com contadores nas abas que têm pendências. No celular, uma barra inferior dá acesso a **Hoje, Revisar, Questões e Erros**, e o botão **Mais** abre o menu completo. A antiga tela de painel agora se chama **Visão geral**.

### Dizer o que você estudou ao terminar o Pomodoro

Não é preciso cadastrar matéria nem assunto antes de estudar. Ao terminar um foco (ou ao usar **Finalizar**), abre a janela **"O que você estudou?"**:

- a **matéria** e o **assunto** escolhidos antes de iniciar já vêm preenchidos (se você escolheu), então basta confirmar;
- em **Matéria** há **"+ Nova matéria…"** e em **Assunto** há **"+ Novo assunto…"**: você digita o nome e eles são criados na hora, já com o tempo registrado, sem passar pela aba Matérias. Se o nome já existir (sem diferenciar maiúsculas, acentos ou espaços), o app usa o que já existe em vez de duplicar;
- dá para ajustar os **minutos** e a **observação** antes de salvar.

O Pomodoro agora **inicia mesmo sem matéria escolhida**: você decide no fim. A janela traz **Decidir depois** (ou Esc), que mantém a sessão guardada neste aparelho com um aviso no topo ("Sessão para salvar") até você escolher, e **Descartar**. Se vários focos terminarem sem você salvar (por exemplo, com o site fechado), eles entram numa fila ("Sessão 1 de 3") e a escolha da primeira já vem preenchida nas seguintes.

Quem prefere o jeito antigo desliga **"Perguntar o que estudei ao terminar cada foco"** (aba Pomodoro): com matéria escolhida no início, o tempo é salvo direto; sem matéria, a janela abre mesmo assim. O **Registro manual** (aba Pomodoro) e o **Registro rápido** (tela Hoje) ganharam o campo **"Ou escreva um assunto novo"**, que vale no lugar da seleção. A fila de sessões pendentes fica só no aparelho em que o foco terminou.

### Usar em mais de um aparelho sem perder dados

Com a conta online, o celular e o computador podem ser usados ao mesmo tempo. O app **não** sobrescreve mais a conta no escuro:

- **Gravação com verificação.** Antes de gravar, o app confere se a conta continua como ele a viu. Se outro aparelho gravou no meio tempo, ele busca o que há na conta, **junta os dois lados** e grava o resultado (você vê o aviso "Combinei suas mudanças com as feitas em outro aparelho").
- **Como a junção decide:** registros novos de qualquer lado se somam; o mesmo registro editado dos dois lados fica com a versão mais avançada (uma revisão com mais histórico, um erro com mais refações, um flashcard com mais revisões, uma leitura de lei seca com mais avanço); nos ajustes (horas semanais, intervalos, pesos etc.), vale o aparelho que está gravando, e um aparelho parado adota o que o outro mudou.
- **Exclusões são lembradas** (por até 90 dias): o que você apagou em um aparelho não volta por causa de outro que ainda o tinha. Algo recriado ou restaurado depois (por exemplo, ao desfazer uma mesclagem) volta normalmente.
- **Atualização automática.** Ao voltar para a aba, ao ficar online de novo e a cada minuto e meio com o app aberto, ele traz o que outro aparelho salvou (se você não estiver no meio de uma edição).
- **Ao entrar** numa conta que já tem dados neste aparelho, os dois conjuntos são combinados em vez de escolher um.
- **Se a conta estiver fora do ar**, o que você faz fica salvo no aparelho e é combinado e enviado quando ela voltar.

Limites: dois aparelhos que editam o **mesmo** registro ao mesmo tempo ficam com uma só versão (a mais avançada ou, no empate, a de quem grava); um aparelho que passe mais de 90 dias offline pode trazer de volta algo que foi apagado nesse intervalo; a sessão de foco aguardando destino e o lembrete de backup ficam só no aparelho. O app usa o `updated_at` da tabela `study_profiles` (já existe no `supabase-schema.sql`, com o gatilho que o atualiza); não é preciso alterar o banco.

### Mesclar assuntos e matérias duplicados

Criar assuntos na hora facilita erros de digitação ("Habeas-corpus" e "Habeas corpus"). Na aba **Matérias**, cada matéria e cada assunto tem o botão **Mesclar**:

- escolha o destino (o app sugere o mais parecido) e veja a **prévia** do que será movido: registros de estudo, lançamentos de questões, flashcards, anotações, erros do caderno, revisões, leis, julgados e planos de lei seca;
- tudo passa a apontar para o destino e o item de origem deixa de existir. Ao mesclar **matérias**, assuntos de mesmo nome são unidos e os demais passam para a matéria de destino; o peso do plano semanal não se perde;
- revisões automáticas duplicadas (mesmo assunto e dia) ficam só com a que mais avançou;
- uma barra no topo permite **Desfazer**: ela devolve só o que a mesclagem mudou, e o que você fez depois continua. Isso vale também entre aparelhos (o item restaurado não é apagado por outro aparelho).

### Relatórios de retenção e constância

Em **Relatórios**, o painel "O método está funcionando?" mostra:

- **Constância:** sequência atual e melhor sequência (hoje sem estudo ainda não quebra a sequência), dias estudados nos últimos 30, média por dia estudado e um **mapa das últimas 12 semanas** (um quadrado por dia; mais escuro, mais tempo). A tela Hoje mostra a sequência.
- **Aderência ao plano semanal:** estudado x meta (as horas semanais da aba Edital) nas últimas 8 semanas.
- **Retenção das revisões:** % de revisões avaliadas "Bom" ou "Fácil" nos últimos 60 dias, por semana e por matéria (a mais fraca vem primeiro, destacada abaixo de 70%).
- **Carga dos próximos 14 dias:** revisões e erros que vencem por dia (o que já está atrasado entra em hoje), para saber quando frear conteúdo novo.
- **Erros por motivo** (90 dias), quantos já foram dominados e quantos por semana.

### Acessibilidade das janelas

As janelas "O que você estudou?" e "Mesclar" prendem o foco: o Tab e o Shift+Tab circulam só pelos controles da janela, o resto da página fica inerte (não recebe foco nem é lido pelo leitor de tela), **Esc** fecha sem alterar nada e, ao fechar, o foco volta para onde estava.

## Testes

```bash
npm test                      # = node tests/smoke-tests.js: estrutura do app e, de quebra, todos os testes de lógica abaixo
node tests/ciclo-tests.js     # revisão espaçada, lembretes, agenda .ics com etapas previstas e lei seca
node tests/hoje-tests.js      # plano semanal, reforço por desempenho, insights e backup
node tests/push-tests.js      # push: lógica de horários e fusos, resumo diário, cliente e a própria função send-reminders
node tests/sessao-tests.js    # janela "O que você estudou?": criação de matéria/assunto na hora e fila de sessões
node tests/merge-tests.js     # junção de estados entre aparelhos: coleções, exclusões (lápides), convergência
node tests/mesclar-tests.js   # mesclar assuntos e matérias, com desfazer
node tests/retencao-tests.js  # sequência, mapa de dias, aderência, retenção, carga e erros
node tests/versionar-tests.js  # versão única (?v=) dos arquivos do index.html
node tests/caderno-tests.js    # menu por matéria/assunto, filtros, agrupamento, anotações, ids de prints e redução de imagens
npm install && npx playwright install chromium    # uma vez, para os testes no navegador
npm run test:e2e              # roteiros no Chromium: ciclo, caderno de erros (colar print, menu, persistência), prints na nuvem (outro aparelho, exclusão, fila offline, backup), lembretes, Hoje, janela de sessão (e foco preso), sincronização
                              # entre dois aparelhos contra um Supabase falso, mesclagem e relatórios
```

Os testes de `push-tests.js` executam o `index.ts` da função de verdade (com Supabase e web-push simulados), e os de navegador sobem um servidor estático próprio. Não precisam de rede nem de conta.

### Versão dos arquivos (cache do navegador)

Cada script e estilo do `index.html` termina em `?v=...`; o navegador só baixa de novo um arquivo quando esse valor muda. Para não esquecer nenhum, o projeto usa **uma versão única** para todos:

```
npm run versao                       # nova versão com data e hora, ex.: 20261207-1530
npm run versao -- excluir-revisao    # data de hoje + um rótulo, ex.: 20261207-excluir-revisao
npm run versao:verificar             # só confere (os testes também conferem)
```

Rode `npm run versao` sempre que alterar qualquer `.js` ou o `styles.css`, antes de publicar. Se alguém esquecer e deixar versões diferentes, `npm test` falha apontando o problema.

### Testes automáticos no GitHub

O arquivo `.github/workflows/tests.yml` roda tudo a cada envio (push) e em pull requests: primeiro os testes de código, depois os do navegador (com as capturas de tela guardadas como artefato por 7 dias). O resultado aparece na aba **Actions** do repositório e como ✓ ou ✗ ao lado de cada commit.

Para **impedir que uma versão quebrada seja publicada**, o GitHub só consegue bloquear se houver uma regra: em *Settings > Branches > Add branch protection rule* (na branch publicada), marque *Require status checks to pass before merging* e escolha **Testes de código** e **Testes no navegador**. Isso vale para mudanças que entram por pull request. Se você prefere enviar direto para a branch publicada, o CI avisa depois do envio, mas não desfaz a publicação.

Se o site também for publicado pelo Netlify, o `package.json` (só com o Playwright de teste) faz o Netlify rodar `npm install` no deploy; isso não afeta o funcionamento do site.
