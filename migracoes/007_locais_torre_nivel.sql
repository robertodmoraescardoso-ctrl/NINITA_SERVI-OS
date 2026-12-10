-- =====================================================================
-- VILLA NINITA - TORRE E NIVEL DOS LOCAIS (migracao 007)
-- Cole no SQL Editor do Supabase e execute. Pode rodar mais de uma vez.
-- Depende da 006 (coluna nivel).
--
-- Por que existe: varios locais tem a torre escrita no nome
-- ("2º pavimento - Torre BC") mas a coluna torre vazia. O esquema
-- vertical agrupa pela coluna, entao esses locais caiam todos em
-- "Outros locais". Isto preenche torre, pavimento e nivel a partir do
-- proprio nome. So mexe em campo vazio: o que voce ja preencheu fica.
-- =====================================================================

-- 1. torre: "... - Torre BC" -> BC
update public.prod_locais
   set torre = upper(trim((regexp_match(nome, 'orre\s+([A-Za-zÀ-ÿ0-9]+)\s*$'))[1]))
 where torre is null
   and nome ~* 'torre\s+[A-Za-zÀ-ÿ0-9]+\s*$';

-- 2. pavimento: o nome sem o sufixo da torre -> "2º pavimento"
update public.prod_locais
   set pavimento = nullif(trim(regexp_replace(nome, '\s*[-–]\s*[Tt]orre\s+.*$', '')), '')
 where pavimento is null
   and nome ~* '(pav|t[ée]rreo|subsolo|cobert)';

-- 3. nivel: ordena a pilha de andares
update public.prod_locais set nivel = case
    when nome ~* 'subsolo'        then -1
    when nome ~* 't[ée]rreo'      then  0
    when nome ~* 'cobert'         then 90
    when nome ~  '(\d+)\s*[ºo°]?\s*[Pp]av'
      then (regexp_match(nome, '(\d+)\s*[ºo°]?\s*[Pp]av'))[1]::smallint
    else null end
where nivel is null
  and nome ~* '(pav|t[ée]rreo|subsolo|cobert)';

-- =====================================================================
-- Confira o resultado. O que ficar com torre vazia (periferia, guarita,
-- canteiro, anexos) e proposital: nao entra na pilha de nenhuma torre.
--
--   select nome, torre, pavimento, nivel, ordem
--     from public.prod_locais
--    where ativo
--    order by torre nulls last, nivel desc nulls last, ordem;
--
-- Faltou alguma torre? Preencha a mao em Cadastros > Locais, ou:
--   update public.prod_locais set torre = 'A' where nome = 'NOME EXATO';
-- =====================================================================
