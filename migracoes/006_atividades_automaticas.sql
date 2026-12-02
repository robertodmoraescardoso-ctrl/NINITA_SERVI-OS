-- =====================================================================
-- VILLA NINITA - VINCULO AUTOMATICO E ESQUEMA VERTICAL (migracao 006)
-- Cole este arquivo inteiro no SQL Editor do Supabase e execute (Run).
-- Depende das migracoes 004 e 005. Pode rodar mais de uma vez.
--
-- O que esta migracao faz:
--   1. cada lancamento passa a nascer ligado a uma atividade;
--   2. o dia lancado aparece na aba Semana mesmo sem programacao previa;
--   3. os locais ganham nivel (andar) para o esquema vertical da obra;
--   4. views novas: lancamentos por atividade e resumo de cada atividade.
-- Nada e apagado: os lancamentos antigos sao religados no passo 9.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. LOCAIS: nivel do andar (ordena o esquema vertical)
-- ---------------------------------------------------------------------
alter table public.prod_locais add column if not exists nivel smallint;

comment on column public.prod_locais.nivel is
  'Altura do local na obra: 0 terreo, 1 primeiro pavimento, -1 subsolo. '
  'Ordena o esquema vertical. Nulo = fora da pilha (periferia, canteiro).';

-- preenche o nivel a partir do texto do pavimento, sem mexer no que ja tem valor
update public.prod_locais set nivel = case
    when pavimento is null                                   then null
    when lower(pavimento) like 'subsolo%'                    then -1
    when lower(pavimento) like 'terreo%'
      or lower(pavimento) like 'térreo%'                     then 0
    when lower(pavimento) like 'cobert%'                     then 90
    when pavimento ~ '^\s*-?\d+'
      then (regexp_match(pavimento, '^\s*(-?\d+)'))[1]::smallint
    else null end
where nivel is null;

-- ---------------------------------------------------------------------
-- 2. ATIVIDADES: de onde vieram (cadastro manual ou lancamento)
-- ---------------------------------------------------------------------
alter table public.prod_atividades add column if not exists origem text not null default 'manual';
alter table public.prod_atividades drop constraint if exists ck_prod_ativ_origem;
alter table public.prod_atividades add constraint ck_prod_ativ_origem
  check (origem in ('manual','lancamento'));

comment on column public.prod_atividades.origem is
  'manual = cadastrada na aba Atividades; lancamento = aberta sozinha pelo primeiro apontamento.';

-- no maximo uma atividade automatica por servico + local
create unique index if not exists ux_prod_ativ_auto
  on public.prod_atividades (servico_id, coalesce(local_id, 0))
  where origem = 'lancamento';

-- ---------------------------------------------------------------------
-- 3. APONTAMENTOS: a qual atividade o lancamento pertence
-- ---------------------------------------------------------------------
alter table public.prod_apontamentos add column if not exists atividade_id bigint
  references public.prod_atividades(id) on delete set null;
create index if not exists prod_ix_ap_ativ on public.prod_apontamentos(atividade_id);

-- ---------------------------------------------------------------------
-- 4. PROGRAMACAO: linha criada pelo lancamento x programada pela engenharia
-- ---------------------------------------------------------------------
alter table public.prod_programacao add column if not exists origem text not null default 'manual';
alter table public.prod_programacao drop constraint if exists ck_prod_prog_origem;
alter table public.prod_programacao add constraint ck_prod_prog_origem
  check (origem in ('manual','lancamento'));

comment on column public.prod_programacao.origem is
  'manual = programado pela engenharia; lancamento = o dia apareceu na Semana por causa do apontamento.';

-- ---------------------------------------------------------------------
-- 5. ACHA (OU ABRE) A ATIVIDADE DE UM LANCAMENTO
-- Regras, nesta ordem:
--   a) atividade do mesmo servico e local que ainda nao esta concluida,
--      preferindo a cadastrada a mao;
--   b) senao, a atividade automatica desse servico e local, mesmo concluida;
--   c) senao, abre uma atividade automatica comecando na data do lancamento.
-- Uma atividade concluida NAO volta para "Em andamento" sozinha: o lancamento
-- entra nela e quem decide reabrir e a engenharia.
-- ---------------------------------------------------------------------
create or replace function public.prod_fn_atividade_do_lancamento(
  p_servico bigint, p_local bigint, p_data date)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_titulo text;
begin
  if p_servico is null then return null; end if;

  select id into v_id
    from public.prod_atividades
   where servico_id = p_servico
     and coalesce(local_id, 0) = coalesce(p_local, 0)
     and status <> 'Concluída'
   order by (origem = 'manual') desc, id
   limit 1;

  if v_id is null then
    select id into v_id
      from public.prod_atividades
     where servico_id = p_servico
       and coalesce(local_id, 0) = coalesce(p_local, 0)
       and origem = 'lancamento'
     limit 1;
  end if;

  if v_id is null then
    select s.nome || coalesce(' - ' || l.nome, '')
      into v_titulo
      from public.prod_servicos s
      left join public.prod_locais l on l.id = p_local
     where s.id = p_servico;

    insert into public.prod_atividades
      (titulo, servico_id, local_id, data_inicio, status, origem, observacao)
    values (coalesce(v_titulo, 'Atividade'), p_servico, p_local, p_data,
            'Em andamento', 'lancamento',
            'Atividade aberta pelo primeiro lançamento de produção.')
    returning id into v_id;
  else
    update public.prod_atividades
       set data_inicio = least(coalesce(data_inicio, p_data), p_data),
           status = case when status = 'Não iniciada' then 'Em andamento' else status end
     where id = v_id;
  end if;

  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 6. GATILHOS DO LANCAMENTO
-- ---------------------------------------------------------------------
-- 6.1 antes de gravar: amarra o lancamento na atividade
create or replace function public.prod_fn_ap_vincula()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.atividade_id is null then
    new.atividade_id := public.prod_fn_atividade_do_lancamento(
      new.servico_id, new.local_id, new.data);
  end if;
  return new;
end $$;

drop trigger if exists trg_prod_ap_vincula on public.prod_apontamentos;
create trigger trg_prod_ap_vincula
  before insert on public.prod_apontamentos
  for each row execute function public.prod_fn_ap_vincula();

-- 6.2 depois de gravar: garante o dia na aba Semana
create or replace function public.prod_fn_ap_programa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.prod_programacao p
                  where p.data = new.data
                    and p.servico_id = new.servico_id
                    and coalesce(p.local_id, 0) = coalesce(new.local_id, 0)) then
    begin
      insert into public.prod_programacao
        (data, servico_id, local_id, colaborador_ids, horas_previstas, origem, observacao)
      values (new.data, new.servico_id, new.local_id, '{}', 8, 'lancamento',
              'Dia lançado sem programação prévia.');
    exception when unique_violation then
      null;                                  -- outro lancamento do mesmo dia chegou primeiro
    end;
  end if;
  return new;
end $$;

drop trigger if exists trg_prod_ap_programa on public.prod_apontamentos;
create trigger trg_prod_ap_programa
  after insert on public.prod_apontamentos
  for each row execute function public.prod_fn_ap_programa();

-- 6.3 a equipe que lancou alimenta a equipe da linha automatica da Semana
create or replace function public.prod_fn_item_equipe()
returns trigger language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select a.data, a.servico_id, a.local_id into v
    from public.prod_apontamentos a where a.id = new.apontamento_id;
  if v.data is null then return new; end if;

  update public.prod_programacao p
     set colaborador_ids = coalesce((
           select array_agg(distinct i.colaborador_id)
             from public.prod_apontamento_itens i
             join public.prod_apontamentos a on a.id = i.apontamento_id
            where a.data = v.data
              and a.servico_id = v.servico_id
              and coalesce(a.local_id, 0) = coalesce(v.local_id, 0)), '{}')
   where p.origem = 'lancamento'
     and p.data = v.data
     and p.servico_id = v.servico_id
     and coalesce(p.local_id, 0) = coalesce(v.local_id, 0);
  return new;
end $$;

drop trigger if exists trg_prod_item_equipe on public.prod_apontamento_itens;
create trigger trg_prod_item_equipe
  after insert on public.prod_apontamento_itens
  for each row execute function public.prod_fn_item_equipe();

-- ---------------------------------------------------------------------
-- 7. VIEWS
-- ---------------------------------------------------------------------
-- vw_prod_valores sai primeiro porque depende de vw_prod_producao
drop view if exists public.vw_prod_valores;

create or replace view public.vw_prod_producao
with (security_invoker = on) as
select
  i.id                as item_id,
  a.id                as apontamento_id,
  a.data,
  to_char(a.data,'YYYY-MM') as mes,
  s.id                as servico_id,
  s.codigo            as servico_codigo,
  s.nome              as servico,
  s.material,
  s.unidade,
  s.meta_dia,
  l.nome              as local,
  a.modo,
  a.observacao,
  c.id                as colaborador_id,
  c.matricula,
  c.nome              as colaborador,
  c.categoria,
  c.funcao,
  c.equipe,
  i.quantidade,
  i.horas,
  case when i.horas > 0 then round(i.quantidade / i.horas, 4) end as produtividade,
  a.atividade_id,
  a.local_id,
  l.torre,
  l.pavimento,
  l.nivel
from public.prod_apontamento_itens i
join public.prod_apontamentos  a on a.id = i.apontamento_id
join public.prod_servicos      s on s.id = a.servico_id
join public.prod_colaboradores c on c.id = i.colaborador_id
left join public.prod_locais   l on l.id = a.local_id;

create or replace view public.vw_prod_valores
with (security_invoker = on) as
select
  p.*,
  pr.valor                               as preco_unitario,
  round(p.quantidade * pr.valor, 2)      as valor
from public.vw_prod_producao p
left join public.prod_precos pr
       on pr.servico_id = p.servico_id
      and pr.categoria  = p.categoria;

-- programado x realizado, agora com a origem e a atividade do dia
create or replace view public.vw_prod_programado
with (security_invoker = on) as
select
  p.id                as programacao_id,
  p.data,
  to_char(p.data,'YYYY-MM')        as mes,
  s.id                as servico_id,
  s.codigo            as servico_codigo,
  s.nome              as servico,
  s.unidade,
  l.nome              as local,
  p.meta_quantidade,
  p.horas_previstas,
  coalesce(array_length(p.colaborador_ids,1),0) as efetivo_previsto,
  p.colaborador_ids,
  p.observacao,
  r.realizado,
  r.hh_realizado,
  r.efetivo_real,
  case when coalesce(p.meta_quantidade,0) > 0 and r.realizado is not null
       then round(r.realizado / p.meta_quantidade, 4) end as atingimento,
  p.origem,
  p.local_id,
  r.lancamentos,
  at.id               as atividade_id,
  at.titulo           as atividade,
  at.status           as atividade_status
from public.prod_programacao p
join public.prod_servicos s on s.id = p.servico_id
left join public.prod_locais l on l.id = p.local_id
left join lateral (
  select sum(i.quantidade) as realizado,
         sum(i.horas)      as hh_realizado,
         count(distinct i.colaborador_id) as efetivo_real,
         count(distinct a.id)             as lancamentos
  from public.prod_apontamento_itens i
  join public.prod_apontamentos a on a.id = i.apontamento_id
  where a.data = p.data
    and a.servico_id = p.servico_id
    and (p.local_id is null or a.local_id = p.local_id)
) r on true
left join lateral (
  select t.id, t.titulo, t.status
    from public.prod_atividades t
   where t.servico_id = p.servico_id
     and coalesce(t.local_id, 0) = coalesce(p.local_id, 0)
   order by (t.status <> 'Concluída') desc, (t.origem = 'manual') desc, t.id
   limit 1
) at on true;

-- resumo de cada atividade: inicio e fim pelos lancamentos, avanco e RUP
create or replace view public.vw_prod_atividades
with (security_invoker = on) as
select
  a.id,
  a.titulo,
  a.servico_id,
  a.local_id,
  a.responsavel,
  a.data_inicio,
  a.data_fim_prevista,
  a.data_fim_real,
  a.status,
  a.quantidade_prevista,
  a.observacao,
  a.origem,
  a.criado_em,
  s.codigo   as servico_codigo,
  s.nome     as servico,
  s.unidade,
  s.meta_dia,
  l.nome     as local,
  l.torre,
  l.pavimento,
  l.nivel,
  l.ordem    as local_ordem,
  r.lancamentos,
  r.dias_lancados,
  r.primeiro_lancamento,
  r.ultimo_lancamento,
  r.qtd_realizada,
  r.hh_realizado,
  r.pessoas,
  case when coalesce(a.quantidade_prevista,0) > 0 and r.qtd_realizada is not null
       then round(r.qtd_realizada / a.quantidade_prevista, 4) end as avanco,
  case when coalesce(r.qtd_realizada,0) > 0
       then round(r.hh_realizado / r.qtd_realizada, 4) end as rup
from public.prod_atividades a
left join public.prod_servicos s on s.id = a.servico_id
left join public.prod_locais   l on l.id = a.local_id
left join lateral (
  select count(distinct ap.id)             as lancamentos,
         count(distinct ap.data)           as dias_lancados,
         min(ap.data)                      as primeiro_lancamento,
         max(ap.data)                      as ultimo_lancamento,
         sum(i.quantidade)                 as qtd_realizada,
         sum(i.horas)                      as hh_realizado,
         count(distinct i.colaborador_id)  as pessoas
    from public.prod_apontamentos ap
    join public.prod_apontamento_itens i on i.apontamento_id = ap.id
   where ap.atividade_id = a.id
) r on true;

-- ---------------------------------------------------------------------
-- 8. PRIVILEGIOS
-- ---------------------------------------------------------------------
grant select on public.vw_prod_producao, public.vw_prod_valores,
                public.vw_prod_programado, public.vw_prod_atividades
  to authenticated;
grant execute on function public.prod_fn_atividade_do_lancamento(bigint, bigint, date),
                 public.prod_fn_ap_vincula(), public.prod_fn_ap_programa(),
                 public.prod_fn_item_equipe()
  to authenticated;

-- ---------------------------------------------------------------------
-- 9. LANCAMENTOS QUE JA EXISTIAM
-- ---------------------------------------------------------------------
-- 9.1 cada servico + local que ja foi lancado ganha a sua atividade
do $$
declare r record; v_id bigint;
begin
  for r in select servico_id, local_id, min(data) as d
             from public.prod_apontamentos
            where atividade_id is null
            group by servico_id, local_id
  loop
    v_id := public.prod_fn_atividade_do_lancamento(r.servico_id, r.local_id, r.d);
    update public.prod_apontamentos
       set atividade_id = v_id
     where atividade_id is null
       and servico_id = r.servico_id
       and coalesce(local_id, 0) = coalesce(r.local_id, 0);
  end loop;
end $$;

-- 9.2 dias lancados no passado aparecem na Semana, com a equipe que lancou
insert into public.prod_programacao
  (data, servico_id, local_id, colaborador_ids, horas_previstas, origem, observacao)
select a.data, a.servico_id, a.local_id,
       coalesce(array_agg(distinct i.colaborador_id), '{}'),
       8, 'lancamento', 'Dia lançado sem programação prévia.'
  from public.prod_apontamentos a
  join public.prod_apontamento_itens i on i.apontamento_id = a.id
 where not exists (select 1 from public.prod_programacao p
                    where p.data = a.data
                      and p.servico_id = a.servico_id
                      and coalesce(p.local_id, 0) = coalesce(a.local_id, 0))
 group by a.data, a.servico_id, a.local_id;

-- =====================================================================
-- Conferencia rapida (opcional):
--   select titulo, status, primeiro_lancamento, ultimo_lancamento,
--          qtd_realizada, unidade, rup
--     from public.vw_prod_atividades order by ultimo_lancamento desc nulls last;
-- =====================================================================
