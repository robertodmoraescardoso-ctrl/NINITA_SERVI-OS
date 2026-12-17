# Villa Ninita — Controle de Produção

Apontamento diário de produção por colaborador, com rateio por equipe,
produtividade contra meta e valor a pagar por produção.
Obra Villa Ninita (Poço da Panela, Recife/PE — Rio Ave).

## Como usar

1. **Banco:** Supabase > SQL Editor > rode, nesta ordem,
   `migracoes/004_producao_valores.sql`, `migracoes/005_programacao_rup.sql`,
   `migracoes/006_atividades_automaticas.sql` e `migracoes/007_locais_torre_nivel.sql`.
   A `008_unidades.sql` é opcional — veja *Pavimento e apartamento*.
   Pode rodar de novo quando quiser: não duplicam dados. Sem a 006 o app continua
   funcionando, mas avisa na tela que o vínculo automático está desligado.
2. **Seu login:** crie o usuário em Authentication > Users e rode, trocando o e-mail:

   ```sql
   update public.prod_perfis set papel = 'engenharia', nome = 'Roberto'
   where id = (select id from auth.users where email = 'SEU_EMAIL');
   ```

   Todo login novo entra como `encarregado`: lança produção e não vê preços nem valores.
3. **Site:** já publicado pelo GitHub Pages. No celular, use "Adicionar à tela inicial".

## Abas

| Aba | O que faz |
|---|---|
| Lançar | Data (domingo bloqueado), local, serviço e quem executou. Modo **equipe** divide a quantidade total igualmente entre os selecionados; modo **individual** aceita a quantidade de cada um. "Equipe programada" traz quem foi programado para aquele dia |
| Semana | Programação de segunda a sábado: serviço, local, equipe e meta por dia, com o realizado e a RUP do dia lado a lado |
| Produção | Fechamento mensal: dias, horas, produção por colaborador e por serviço, RUP, valor a pagar, exportação em CSV e impressão |
| Atividades | Duas visões. **Cartões**: cadastro e acompanhamento, com início, fim previsto, fim real, status, duração, realizado, avanço, RUP e os lançamentos daquela atividade. **Linha do tempo**: as mesmas atividades em barras de dias, com o fechamento por colaborador do período |
| Obra | Esquema vertical: cada torre como uma pilha de andares. Toque no andar para ver as atividades dali, com avanço, datas e lançamentos |
| Cadastros | Colaboradores, serviços com preço por categoria, e locais (com o nível que ordena o esquema vertical) |

## O lançamento se amarra sozinho

Ao salvar um lançamento, o banco faz três coisas sem ninguém pedir:

1. **Acha a atividade** daquele serviço naquele local e amarra o lançamento nela.
   Se não existir nenhuma, abre uma atividade automática (marcada como `automática` na tela),
   com início no dia do lançamento e status *Em andamento*. Uma atividade que a engenharia
   cadastrou a mão tem preferência; uma já concluída não volta sozinha para *Em andamento*.
2. **Põe o dia na Semana**, mesmo que ninguém tenha programado aquele serviço. A linha
   aparece com o selo *lançado sem programação* e com a equipe que lançou. Quando a
   engenharia edita essa linha e salva, ela deixa de ser automática.
3. **Alimenta o acompanhamento**: início e fim de cada atividade passam a sair dos próprios
   lançamentos (primeiro e último dia apontado), ao lado das datas planejadas.

Quem lança offline não perde nada: o vínculo é feito no banco, quando a fila sobe.

## Linha do tempo (quando começou e quando terminou)

Na aba **Atividades**, o botão **Linha do tempo** desenha cada atividade como uma barra
na mesma escala de dias:

- a **barra clara hachurada** é o previsto, do início ao fim previsto do cadastro;
- a **barra cheia** é o realizado, do primeiro ao último dia lançado, pintada pelo status;
- cada **risco branco** dentro dela é um dia com apontamento, e a linha tracejada é hoje;
- ao lado vêm início, último lançamento, fim real (ou *em aberto*), duração em dias,
  dias lançados, quanto foi feito e a RUP. Quando o fim previsto já passou e a atividade
  continua aberta, aparece o aviso **fim previsto era dd/mm/aaaa**.

Tocando no nome da atividade, abre **quem trabalhou nela**: o primeiro e o último dia de
cada colaborador naquela atividade, dias, HH, quantidade, un/HH e valor.

Embaixo vem o **fechamento por colaborador** do período escolhido: primeiro e último dia,
dias com apontamento, presença (dias apontados sobre os dias úteis entre o primeiro e o
último dia da pessoa, sem domingo), em quantas atividades esteve, HH, produção por serviço
e valor. Os botões **CSV das atividades** e **CSV por colaborador** exportam as duas
tabelas; **Imprimir** gera a folha para cobrar em obra.

O período (De / Até) só limita os lançamentos que entram no fechamento e nos riscos de
cada dia; as datas de cadastro da atividade continuam aparecendo como estão.

Nada disso mexeu no banco: o início e o fim já vinham da view `vw_prod_atividades`
(datas do cadastro mais o primeiro e o último dia apontado) e o detalhe por pessoa vem
de `vw_prod_valores`, dia a dia.

## Status da atividade

Cada atividade tem um status: **Não iniciada**, **Em andamento**, **Paralisada** e
**Concluída**. Ele fica num seletor no próprio cartão da atividade, nas abas
**Atividades** e **Obra** — não precisa abrir o formulário de edição.

Ao marcar **Concluída**, o app grava o **fim real** como o último dia lançado (é o fim de
verdade em obra); só usa a data de hoje se a atividade não tiver lançamento nenhum.
Reabrindo para **Em andamento**, o fim real sai, porque a atividade não terminou mais.
Marcar **Em andamento** numa atividade sem início preenche o início com o primeiro
lançamento, ou com hoje.

O status muda sozinho em dois momentos: a atividade nasce **Em andamento** quando o
primeiro lançamento a abre, e uma **Não iniciada** passa a **Em andamento** no primeiro
lançamento. Nunca sai sozinha de **Concluída** — reabrir é decisão sua.

Depois de concluir uma atividade cadastrada à mão, um lançamento novo naquele serviço e
local **não a reabre**: o banco abre uma atividade automática ao lado. É de propósito,
para o fechamento não ser desfeito por um apontamento atrasado.

Só a engenharia grava atividade (política `ativ_escrita`), então o seletor só aparece
para ela. Para o encarregado também poder mudar o status, troque a política no SQL
Editor — mas aí ele passa a poder editar e excluir atividade também.

## Esquema vertical da obra

A aba **Obra** monta cada torre como uma pilha de andares, de cima para baixo. Cada faixa
mostra o andar, quantas atividades existem ali, a barra de avanço e a cor do status
(laranja em andamento, vermelho paralisada, verde concluída, hachurado sem atividade).
Tocando na faixa, abrem-se as atividades daquele andar com início, último lançamento,
fim previsto, fim real, realizado, avanço, RUP, os lançamentos e um atalho para lançar ali.

A aba tem duas visões: **Esquema por torre** (a pilha, para olhar rápido) e
**Tabela por local** (início, 1º e último lançamento, fim previsto, realizado e avanço
de todas as atividades, agrupadas por andar — é a visão que imprime bem para reunião).

### Pavimento e apartamento

O local tem três tipos (coluna `tipo` em `prod_locais`):

| tipo | exemplo | para que serve |
|---|---|---|
| `pavimento` | `2º pavimento - Torre BC` | apontamento macro, do andar inteiro |
| `unidade` | `201 B`, `202 C` | apontamento de um apartamento; aponta para o seu pavimento em `pai_id` |
| `area` | Periferia, Guarita, Canteiro | fica fora da pilha de andares |

Os dois jeitos convivem: o mesmo serviço pode ser lançado no pavimento inteiro num dia
e apartamento por apartamento no outro. **O pavimento soma os dois.** Na lista de
locais do lançamento as unidades aparecem indentadas sob o seu pavimento, agrupadas
por torre, então escolher `201 B` ou `2º pavimento inteiro` é o mesmo gesto.

Torre B e Torre C dividem o mesmo pavimento (`... - Torre BC`), que é como a obra está
cadastrada; cada unidade guarda a sua torre real (A, B ou C) na coluna `torre`.

No esquema, o andar aberto mostra três blocos: o **resumo por serviço** (o andar somado),
o que foi **apontado no pavimento inteiro** e a lista **por unidade**, cada apartamento
abrindo com início e fim das suas atividades. Na tabela, a coluna **Onde** diz se aquela
linha veio do pavimento inteiro ou de um apartamento.

**Não precisa de SQL.** O vínculo sai do próprio nome: `201 B` é o apto 01 do 2º
pavimento da Torre B, `001 A` é o 01 do térreo da Torre A. Cadastrar um apartamento é um
INSERT comum, nas colunas que já existem.

Em **Cadastros > Locais** o botão **Gerar apartamentos** cria a planta inteira de uma vez:
os 16 pavimentos (térreo ao 7º, Torre A e Torre BC) e os 46 apartamentos — Torre A com 2
por andar do térreo ao 7º; Torres B e C com 2 por andar até o 6º e 1 no 7º. Ele mostra
antes o que vai criar, pula o que já existe e pode ser clicado de novo sem duplicar nada.
Unidade a mais ou a menos depois disso: na mesma tela.

A migração `008_unidades.sql` faz o mesmo pelo SQL Editor e ainda grava o vínculo nas
colunas `tipo` e `pai_id`, o que torna o "Pertence a" editável em Cadastros. É opcional:
sem ela o app funciona igual, lendo o nome.

### Como o avanço do andar é calculado

O lançamento **acumula por local e serviço**: cada apontamento soma no total daquela
atividade, que é a dupla serviço + local. O avanço de uma atividade é
`realizado ÷ quantidade prevista`.

Antes de medir o andar, o app **soma por serviço** tudo que pertence àquele pavimento —
o apontado nele mesmo mais o apontado nas suas unidades — e compara com a soma dos
previstos. Sem isso um serviço lançado em quatro apartamentos contaria quatro vezes na
média e um lançado só no macro contaria uma. O avanço do andar segue esta ordem:

1. se algum serviço do andar tem quantidade prevista, o andar mostra a **média**
   desses serviços — quem não tem previsto fica de fora da conta;
2. sem nenhum previsto, mas com atividade concluída, usa `concluídas ÷ total`;
3. sem base nenhuma, mostra **"-"**, não 0%. Zero por cento diria que nada andou,
   e não é verdade: só não há contra o que comparar.

Por isso a porcentagem muda de duas formas ao longo do tempo: sobe quando entra
lançamento (o numerador cresce) e **muda de patamar quando você cadastra ou corrige a
quantidade prevista** (o denominador muda).

Hoje a média entre serviços é simples: chapisco pesa igual a alvenaria. Quando a EAP trouxer
o quantitativo por pavimento, o certo é trocar por **média ponderada** — o peso natural
em obra é o homem-hora previsto de cada serviço (quantidade prevista × RUP de
referência), que é o que aproxima o avanço físico do avanço de prazo.

A ordem da pilha vem da coluna **nível** de cada local (Cadastros > Locais):
`0` térreo, `1` primeiro pavimento, `-1` subsolo, `90` cobertura. Local sem nível
(periferia, canteiro) fica fora da pilha, no grupo *Outros locais*.

A torre e o nível valem pela coluna do cadastro; se ela estiver vazia, o app lê do nome
do local ("2º pavimento - Torre BC"). A migração 007 preenche as colunas a partir do nome
de uma vez, para o cadastro ficar coerente com a tela.

## Funciona sem internet

O encarregado lança na frente de serviço mesmo sem sinal: o lançamento fica guardado
no aparelho, aparece na lista do dia como "Aguardando envio" e sobe sozinho quando a
conexão volta. Cada lançamento carrega um identificador próprio (`uid_local`) com índice
único no banco, então um reenvio nunca cria registro duplicado.

## Produtividade (RUP)

RUP = homem-hora dividido pela quantidade produzida (Ubiraci E. L. de Souza).
Quanto menor, melhor. A aba Produção mostra, por serviço:

- **RUP cumulativa:** total de Hh dividido pelo total produzido no período.
- **RUP potencial:** mediana dos dias cuja RUP ficou igual ou melhor que a cumulativa.
  É o desempenho que a equipe repete quando o serviço flui sem interferência.
- **Ganho possível:** quanto a cumulativa cairia se todos os dias rendessem como os melhores.

## Acesso

Os preços ficam na tabela `prod_precos`, com política de acesso exclusiva da engenharia.
O encarregado não lê essa tabela, e por isso as colunas de preço e valor chegam vazias
para ele, inclusive na consulta de produção.

## Banco

Todas as tabelas deste módulo usam o prefixo `prod_`:
`prod_perfis`, `prod_colaboradores`, `prod_servicos`, `prod_precos`, `prod_locais`,
`prod_apontamentos`, `prod_apontamento_itens`, `prod_atividades`, `prod_programacao`,
mais as views `vw_prod_producao` (sem valores), `vw_prod_valores` (com valores),
`vw_prod_programado` (programado x realizado) e `vw_prod_atividades` (resumo de cada
atividade: datas pelos lançamentos, realizado, avanço e RUP).

O prefixo existe para conviver com as tabelas da versão anterior desta ferramenta
(`colaboradores`, `servicos`, `programacao`, `localizacoes`, `fotos`, `config`),
que **não são alteradas nem apagadas** por este módulo. Se quiser retomar aquela
versão, ela está no histórico do repositório, no commit anterior a este.

## Testes

A interface é exercitada num navegador de verdade contra um Supabase falso
(`testes/mock-supabase.js`), que imita as tabelas, as views e os gatilhos da
migração 006. Nenhum teste toca no banco real.

```
npm install -D playwright
npx playwright install chromium
node testes/rodar.js
```

O GitHub Actions roda isso em todo pull request e guarda as telas geradas.
Mudou alguma tela? Rode antes de abrir o PR.

## Arquivos

```
index.html      telas
styles.css      estilos
config.js       URL e chave publicável do Supabase (único arquivo a mudar de projeto)
app.js          regras, fila offline e acesso ao banco
sw.js           abre o app sem internet
manifest.json   instalação na tela inicial do celular
migracoes/      004 a 008 são deste módulo; 002 e 003 são da versão anterior
testes/         teste da interface e o Supabase falso que ele usa
OPERACAO.md     o que fazer quando algo quebra, como desfazer e como fazer backup
```
