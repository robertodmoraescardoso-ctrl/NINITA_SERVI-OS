# Villa Ninita — Controle de Produção

Apontamento diário de produção por colaborador, com rateio por equipe,
produtividade contra meta e valor a pagar por produção.
Obra Villa Ninita (Poço da Panela, Recife/PE — Rio Ave).

## Como usar

1. **Banco:** Supabase > SQL Editor > rode, nesta ordem,
   `migracoes/004_producao_valores.sql` e `migracoes/005_programacao_rup.sql`.
   Pode rodar de novo quando quiser: não duplicam dados.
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
| Atividades | Cadastro e acompanhamento: datas de início, fim previsto, fim real, status e duração |
| Cadastros | Colaboradores, serviços com preço por categoria, e locais |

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
mais as views `vw_prod_producao` (sem valores), `vw_prod_valores` (com valores) e
`vw_prod_programado` (programado x realizado).

O prefixo existe para conviver com as tabelas da versão anterior desta ferramenta
(`colaboradores`, `servicos`, `programacao`, `localizacoes`, `fotos`, `config`),
que **não são alteradas nem apagadas** por este módulo. Se quiser retomar aquela
versão, ela está no histórico do repositório, no commit anterior a este.

## Arquivos

```
index.html      telas
styles.css      estilos
config.js       URL e chave publicável do Supabase (único arquivo a mudar de projeto)
app.js          regras, fila offline e acesso ao banco
sw.js           abre o app sem internet
manifest.json   instalação na tela inicial do celular
migracoes/      004 e 005 são deste módulo; 002 e 003 são da versão anterior
```
