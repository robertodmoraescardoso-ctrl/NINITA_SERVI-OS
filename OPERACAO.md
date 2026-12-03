# Operação — o que fazer quando

Guia curto para manter a ferramenta de pé. Quem opera hoje: Roberto.
Se outra pessoa assumir, isto aqui é o que ela precisa saber.

## Onde as coisas moram

| Peça | Onde | Quem pode mexer |
|---|---|---|
| Site (as telas) | GitHub Pages, publicado da branch `main` | quem tem acesso ao repositório |
| Banco e login | Supabase, projeto `mouphzazqsikbeibgqyh` | quem tem acesso ao painel |
| Preços e valores | tabela `prod_precos`, só engenharia lê | papel `engenharia` no `prod_perfis` |

Publicar é dar merge na `main`: o GitHub Pages republica sozinho em 1 a 2 minutos.
Não existe ambiente de homologação — ver *Riscos conhecidos*.

## Antes de publicar qualquer mudança

1. `node testes/rodar.js` passa (o CI roda isso sozinho em todo pull request).
2. Se a mudança mexe no banco, a migração nova tem que poder rodar **duas vezes**
   sem estragar nada, e tem que ser segura com a versão antiga do site no ar.
3. Migração primeiro, merge depois. O app detecta banco desatualizado e avisa na tela,
   mas a ordem certa evita susto.

## Desfazer uma publicação ruim

O site inteiro são arquivos estáticos; voltar é reverter o commit:

```bash
git revert -m 1 <commit-do-merge>
git push origin main
```

Em 1 a 2 minutos o Pages volta à versão anterior. No celular, fechar e reabrir o app
duas vezes (o service worker troca na segunda abertura).

**Migração de banco não se desfaz com revert.** As migrações `00x` só acrescentam
colunas, gatilhos e views — reverter o site não as apaga, e nem precisa: a versão
antiga do app simplesmente não as enxerga.

## Cópia de segurança do banco

O plano gratuito do Supabase guarda backup automático de poucos dias. Uma vez por mês,
exporte o que não dá para refazer:

- Painel > Table Editor > cada tabela `prod_*` > Export > CSV; ou
- Painel > Database > Backups, se o plano já tiver backup sob demanda.

O que doeria perder: `prod_apontamentos`, `prod_apontamento_itens` e `prod_precos`.
Cadastros (colaboradores, serviços, locais) estão nas migrações e se refazem.

## O app parou de funcionar

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Tela branca ou aba vazia | versão antiga presa no celular | fechar o app e abrir duas vezes; no navegador, Ctrl+Shift+R |
| Aviso vermelho da migração 006 | banco sem a migração | rodar `migracoes/006_atividades_automaticas.sql` |
| "Sem conexão" o tempo todo | internet da obra | o lançamento fica guardado no aparelho e sobe sozinho; não desinstale o app com fila pendente |
| Preços e valores vazios | login é `encarregado`, não `engenharia` | é o comportamento correto; mudar o papel só se a pessoa tiver que ver valores |
| Erro ao salvar lançamento | domingo, ou serviço/local apagado | a obra não lança domingo; conferir se o cadastro ainda existe |

## Papéis de acesso

Todo login novo entra como `encarregado`: lança produção, não vê preço nem valor.
Para promover alguém:

```sql
update public.prod_perfis set papel = 'engenharia', nome = 'Nome da pessoa'
where id = (select id from auth.users where email = 'email@exemplo.com');
```

Para tirar o acesso de quem saiu da obra: apague o usuário em Authentication > Users.
Os lançamentos dele continuam no banco.

## Riscos conhecidos (ainda não resolvidos)

- **Sem homologação:** toda mudança vai direto para quem está na obra. Mitigação de hoje:
  o CI roda a interface inteira num navegador antes do merge.
- **Migração na mão:** quem roda o SQL é uma pessoa, no painel. Não há registro de qual
  migração já rodou além do histórico do repositório.
- **Fila offline mora num aparelho só:** se o celular for formatado com lançamentos
  pendentes, aqueles lançamentos somem. Oriente a equipe a abrir o app assim que pegar
  sinal.
- **Uma pessoa só sabe operar.** Antes de férias ou afastamento, passe este arquivo e os
  dois acessos (GitHub e Supabase) para alguém.
