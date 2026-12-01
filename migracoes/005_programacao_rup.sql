-- =====================================================================
-- VILLA NINITA - PROGRAMACAO SEMANAL (migracao 005)
-- Cole no SQL Editor do Supabase e execute. Pode rodar mais de uma vez.
-- Depende da migracao 004 (modulo prod_).
-- =====================================================================

create table if not exists public.prod_programacao (
  id               bigserial primary key,
  data             date not null,
  servico_id       bigint not null references public.prod_servicos(id) on delete cascade,
  local_id         bigint references public.prod_locais(id),
  colaborador_ids  bigint[] not null default '{}',
  meta_quantidade  numeric(12,3) check (meta_quantidade is null or meta_quantidade >= 0),
  horas_previstas  numeric(6,2) not null default 8,
  observacao       text,
  criado_por       uuid default auth.uid() references auth.users(id),
  criado_em        timestamptz not null default now(),
  -- a obra nao trabalha aos domingos
  constraint ck_prog_sem_domingo check (extract(dow from data) <> 0)
);

-- um registro por servico, por local, por dia
create unique index if not exists ux_prod_prog_dia
  on public.prod_programacao (data, servico_id, coalesce(local_id, 0));
create index if not exists ix_prod_prog_data on public.prod_programacao(data);

alter table public.prod_programacao enable row level security;

drop policy if exists prog_leitura on public.prod_programacao;
drop policy if exists prog_escrita on public.prod_programacao;

-- todos os logados leem a programacao; so a engenharia programa
create policy prog_leitura on public.prod_programacao
  for select to authenticated using (true);
create policy prog_escrita on public.prod_programacao
  for all to authenticated
  using (public.prod_fn_eh_engenharia()) with check (public.prod_fn_eh_engenharia());

grant select, insert, update, delete on public.prod_programacao to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- programado x realizado, por dia e servico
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
       then round(r.realizado / p.meta_quantidade, 4) end as atingimento
from public.prod_programacao p
join public.prod_servicos s on s.id = p.servico_id
left join public.prod_locais l on l.id = p.local_id
left join lateral (
  select sum(i.quantidade) as realizado,
         sum(i.horas)      as hh_realizado,
         count(distinct i.colaborador_id) as efetivo_real
  from public.prod_apontamento_itens i
  join public.prod_apontamentos a on a.id = i.apontamento_id
  where a.data = p.data
    and a.servico_id = p.servico_id
    and (p.local_id is null or a.local_id = p.local_id)
) r on true;

grant select on public.vw_prod_programado to authenticated;
