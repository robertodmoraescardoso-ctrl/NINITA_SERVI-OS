-- =====================================================================
-- VILLA NINITA - UNIDADES (APARTAMENTOS) POR PAVIMENTO (migracao 008)
--
-- ESTA MIGRACAO E OPCIONAL. O caminho mais simples e o botao
-- "Gerar apartamentos" em Cadastros > Locais: ele cadastra os mesmos 46
-- apartamentos pelo proprio app, sem SQL. O app liga o apartamento ao
-- pavimento pelo nome ("201 B" = apto 01 do 2º pavimento da Torre B),
-- entao as colunas pai_id e tipo abaixo sao so para deixar o vinculo
-- gravado no banco e editavel em Cadastros.
--
-- Cole no SQL Editor do Supabase e execute. Pode rodar mais de uma vez:
-- nada e duplicado e nada que voce ja cadastrou e sobrescrito.
-- Depende da 004. Ja inclui o que a 006 e a 007 fazem nos locais, entao
-- pode rodar mesmo que aquelas ainda nao tenham rodado.
--
-- O QUE FAZ
--   prod_locais passa a ter tres tipos:
--     'pavimento'  2º pavimento - Torre A        (apontamento macro)
--     'unidade'    201 B, 202 B, 201 C ...       (apontamento por apto)
--     'area'       Periferia, Guarita, Canteiro  (fora da pilha de andares)
--   Cada unidade aponta para o seu pavimento em pai_id. O pavimento soma
--   o que foi lancado nele mesmo mais o que foi lancado nas suas unidades.
--
--   Torre B e Torre C dividem o mesmo pavimento ("... - Torre BC"), que e
--   como a obra ja estava cadastrada. As unidades guardam a torre real
--   (A, B ou C) na coluna torre.
--
-- O PREDIO (conforme a tabela de unidades da obra)
--   Torre A   8 pavimentos (terreo ao 7º), 2 unidades cada  = 16
--   Torre B   terreo ao 6º com 2 unidades + 701 B           = 15
--   Torre C   terreo ao 6º com 2 unidades + 701 C           = 15
--                                                      total = 46
--   O pavimento "001" e o terreo (nivel 0); 101 e o 1º, e assim por diante.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. COLUNAS
-- ---------------------------------------------------------------------
alter table public.prod_locais add column if not exists nivel  smallint;
alter table public.prod_locais add column if not exists pai_id bigint references public.prod_locais(id);
alter table public.prod_locais add column if not exists tipo   text;

comment on column public.prod_locais.pai_id is
  'Unidade: o pavimento a que ela pertence. Pavimento e area: nulo.';
comment on column public.prod_locais.tipo is
  'pavimento | unidade | area. Define como o local entra no esquema da obra.';

create index if not exists ix_prod_locais_pai on public.prod_locais (pai_id);

-- ---------------------------------------------------------------------
-- 2. TORRE, PAVIMENTO E NIVEL A PARTIR DO NOME (so onde esta vazio)
-- ---------------------------------------------------------------------
update public.prod_locais
   set torre = upper(trim((regexp_match(nome, 'orre\s+([A-Za-zÀ-ÿ0-9]+)\s*$'))[1]))
 where torre is null
   and nome ~* 'torre\s+[A-Za-zÀ-ÿ0-9]+\s*$';

update public.prod_locais
   set pavimento = nullif(trim(regexp_replace(nome, '\s*[-–]\s*[Tt]orre\s+.*$', '')), '')
 where pavimento is null
   and nome ~* '(pav|t[ée]rreo|subsolo|cobert)';

update public.prod_locais set nivel = case
    when nome ~* 'subsolo'   then -1
    when nome ~* 't[ée]rreo' then  0
    when nome ~* 'cobert'    then 90
    when nome ~  '(\d+)\s*[ºo°]?\s*[Pp]av'
      then (regexp_match(nome, '(\d+)\s*[ºo°]?\s*[Pp]av'))[1]::smallint
    else null end
where nivel is null
  and nome ~* '(pav|t[ée]rreo|subsolo|cobert)';

-- ---------------------------------------------------------------------
-- 3. TIPO DOS LOCAIS QUE JA EXISTEM
-- ---------------------------------------------------------------------
update public.prod_locais set tipo = case
    when pai_id is not null then 'unidade'
    when nivel  is not null then 'pavimento'
    else 'area' end
 where tipo is null;

alter table public.prod_locais alter column tipo set default 'pavimento';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'prod_locais_tipo_ck') then
    alter table public.prod_locais
      add constraint prod_locais_tipo_ck check (tipo in ('pavimento','unidade','area'));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4. PAVIMENTOS QUE AINDA NAO EXISTEM (terreo ao 7º, Torre A e Torre BC)
--    So cria o que falta: o que voce ja cadastrou fica como esta.
-- ---------------------------------------------------------------------
insert into public.prod_locais (nome, torre, pavimento, nivel, ordem, tipo, ativo)
select v.nome, v.torre, v.pav, v.nivel, v.ordem, 'pavimento', true
  from (
    select case when n = 0 then 'Térreo - Torre ' || t
                else n || 'º pavimento - Torre ' || t end        as nome,
           t                                                      as torre,
           case when n = 0 then 'Térreo' else n || 'º' end        as pav,
           n::smallint                                            as nivel,
           (n + 1) * 10 + case t when 'A' then 0 else 1 end       as ordem
      from generate_series(0, 7) n
      cross join (values ('A'), ('BC')) tt(t)
  ) v
 where not exists (
   select 1 from public.prod_locais l
    where coalesce(l.tipo, 'pavimento') <> 'unidade'
      and upper(coalesce(l.torre, '')) = v.torre
      and l.nivel = v.nivel
 )
on conflict (nome) do nothing;

-- ---------------------------------------------------------------------
-- 5. AS 46 UNIDADES, CADA UMA LIGADA AO SEU PAVIMENTO
-- ---------------------------------------------------------------------
insert into public.prod_locais (nome, torre, pavimento, nivel, ordem, tipo, pai_id, ativo)
select u.nome, u.torre, u.pav, u.nivel, u.ordem, 'unidade', p.id, true
  from (
    select to_char(n, 'FM0') || lpad(uu::text, 2, '0') || ' ' || t      as nome,
           t                                                            as torre,
           case when n = 0 then 'Térreo' else n || 'º' end              as pav,
           n::smallint                                                  as nivel,
           1000 + n * 10
                + case t when 'A' then 0 when 'B' then 2 else 4 end
                + uu                                                    as ordem,
           case when t = 'A' then 'A' else 'BC' end                     as torre_pav
      from generate_series(0, 7) n
      cross join (values ('A'), ('B'), ('C')) tt(t)
      cross join generate_series(1, 2) uu
     -- no 7º pavimento, Torre B e Torre C tem uma unidade so
     where not (n = 7 and t in ('B', 'C') and uu = 2)
  ) u
  join lateral (
    select l.id from public.prod_locais l
     where coalesce(l.tipo, 'pavimento') <> 'unidade'
       and upper(coalesce(l.torre, '')) = u.torre_pav
       and l.nivel = u.nivel
     order by l.ordem, l.id
     limit 1
  ) p on true
on conflict (nome) do nothing;

-- ---------------------------------------------------------------------
-- 6. CONFIRA
-- ---------------------------------------------------------------------
-- Deve mostrar 46 unidades e 16 pavimentos:
--   select tipo, count(*) from public.prod_locais where ativo group by tipo;
--
-- O predio montado, de cima para baixo:
--   select p.nome as pavimento, u.torre, string_agg(u.nome, ', ' order by u.nome)
--     from public.prod_locais p
--     join public.prod_locais u on u.pai_id = p.id
--    where p.ativo and u.ativo
--    group by p.nome, p.nivel, u.torre
--    order by p.nivel desc, u.torre;
--
-- Faltou ou sobrou unidade? Cadastre ou desative em Cadastros > Locais,
-- ou a mao:
--   update public.prod_locais set ativo = false where nome = '702 B';
-- =====================================================================
