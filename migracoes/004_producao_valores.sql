-- =====================================================================
-- VILLA NINITA - CONTROLE DE PRODUCAO
-- Cole este arquivo inteiro no SQL Editor do Supabase e execute (Run).
-- Projeto: mouphzazqsikbeibgqyh
-- Pode ser executado mais de uma vez sem duplicar dados.
--
-- Todas as tabelas deste modulo usam o prefixo prod_ para conviver
-- com as tabelas da ferramenta anterior (colaboradores, servicos,
-- programacao, localizacoes, fotos, config), que NAO sao tocadas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. PERFIS DE ACESSO
-- ---------------------------------------------------------------------
create table if not exists public.prod_perfis (
  id          uuid primary key references auth.users(id) on delete cascade,
  nome        text not null default '',
  papel       text not null default 'encarregado'
              check (papel in ('engenharia','encarregado')),
  equipe      text,
  criado_em   timestamptz not null default now()
);

-- cria o perfil automaticamente quando um usuario se cadastra
create or replace function public.prod_fn_novo_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.prod_perfis (id, nome)
  values (new.id, coalesce(new.raw_user_meta_data->>'nome', new.email))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists trg_prod_novo_perfil on auth.users;
create trigger trg_prod_novo_perfil
  after insert on auth.users
  for each row execute function public.prod_fn_novo_perfil();

-- papel do usuario logado (usada nas policies)
create or replace function public.prod_fn_papel()
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select papel from public.prod_perfis where id = auth.uid()), 'encarregado')
$$;

create or replace function public.prod_fn_eh_engenharia()
returns boolean language sql stable security definer set search_path = public as $$
  select public.prod_fn_papel() = 'engenharia'
$$;

-- ---------------------------------------------------------------------
-- 2. CADASTROS
-- ---------------------------------------------------------------------
create table if not exists public.prod_colaboradores (
  id          bigserial primary key,
  matricula   text not null unique,
  nome        text not null,
  categoria   text not null check (categoria in ('Profissional','Servente')),
  funcao      text,
  equipe      text,
  encarregado text,
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now()
);

create table if not exists public.prod_servicos (
  id        bigserial primary key,
  codigo    text not null unique,
  nome      text not null,
  material  text,
  unidade   text not null,
  meta_dia  numeric(12,2),
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);

-- precos ficam em tabela separada: o encarregado nao tem acesso a ela
create table if not exists public.prod_precos (
  servico_id bigint not null references public.prod_servicos(id) on delete cascade,
  categoria  text not null check (categoria in ('Profissional','Servente')),
  valor      numeric(12,4) not null default 0,
  primary key (servico_id, categoria)
);

create table if not exists public.prod_locais (
  id         bigserial primary key,
  nome       text not null unique,
  torre      text,
  pavimento  text,
  ordem      int not null default 0,
  ativo      boolean not null default true
);

-- ---------------------------------------------------------------------
-- 3. APONTAMENTO DE PRODUCAO
-- ---------------------------------------------------------------------
create table if not exists public.prod_apontamentos (
  id               bigserial primary key,
  data             date not null,
  servico_id       bigint not null references public.prod_servicos(id),
  local_id         bigint references public.prod_locais(id),
  modo             text not null default 'equipe' check (modo in ('equipe','individual')),
  quantidade_total numeric(12,3) not null default 0,
  observacao       text,
  criado_por       uuid default auth.uid() references auth.users(id),
  criado_em        timestamptz not null default now(),
  -- a obra nao trabalha aos domingos
  constraint ck_sem_domingo check (extract(dow from data) <> 0)
);

create table if not exists public.prod_apontamento_itens (
  id              bigserial primary key,
  apontamento_id  bigint not null references public.prod_apontamentos(id) on delete cascade,
  colaborador_id  bigint not null references public.prod_colaboradores(id),
  quantidade      numeric(12,3) not null default 0,
  horas           numeric(6,2) not null default 8,
  unique (apontamento_id, colaborador_id)
);

-- chave do lancamento feito offline: impede duplicidade quando a fila reenvia
alter table public.prod_apontamentos add column if not exists uid_local text;
create unique index if not exists prod_ux_ap_uid_local on public.prod_apontamentos(uid_local)
  where uid_local is not null;

create index if not exists prod_ix_ap_data   on public.prod_apontamentos(data);
create index if not exists prod_ix_ap_serv   on public.prod_apontamentos(servico_id);
create index if not exists prod_ix_item_ap   on public.prod_apontamento_itens(apontamento_id);
create index if not exists prod_ix_item_colab on public.prod_apontamento_itens(colaborador_id);

-- ---------------------------------------------------------------------
-- 4. ATIVIDADES (cadastro e acompanhamento)
-- ---------------------------------------------------------------------
create table if not exists public.prod_atividades (
  id                bigserial primary key,
  titulo            text not null,
  servico_id        bigint references public.prod_servicos(id),
  local_id          bigint references public.prod_locais(id),
  responsavel       text,
  data_inicio       date,
  data_fim_prevista date,
  data_fim_real     date,
  status            text not null default 'Não iniciada'
                    check (status in ('Não iniciada','Em andamento','Paralisada','Concluída')),
  quantidade_prevista numeric(12,3),
  observacao        text,
  criado_por        uuid default auth.uid() references auth.users(id),
  criado_em         timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 5. VIEWS
-- ---------------------------------------------------------------------
-- producao sem valores: visivel para todos os logins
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
  case when i.horas > 0 then round(i.quantidade / i.horas, 4) end as produtividade
from public.prod_apontamento_itens i
join public.prod_apontamentos  a on a.id = i.apontamento_id
join public.prod_servicos      s on s.id = a.servico_id
join public.prod_colaboradores c on c.id = i.colaborador_id
left join public.prod_locais   l on l.id = a.local_id;

-- producao com valores: o join em precos e barrado pela RLS para o encarregado,
-- que recebe preco_unitario e valor nulos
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

-- ---------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------
alter table public.prod_perfis            enable row level security;
alter table public.prod_colaboradores     enable row level security;
alter table public.prod_servicos          enable row level security;
alter table public.prod_precos            enable row level security;
alter table public.prod_locais            enable row level security;
alter table public.prod_apontamentos      enable row level security;
alter table public.prod_apontamento_itens enable row level security;
alter table public.prod_atividades        enable row level security;

do $$
declare p record;
begin
  for p in select schemaname, tablename, policyname from pg_policies
            where schemaname = 'public' and tablename like 'prod\_%'
  loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

-- perfis
create policy perfis_leitura on public.prod_perfis for select to authenticated
  using (id = auth.uid() or public.prod_fn_eh_engenharia());
create policy perfis_escrita on public.prod_perfis for all to authenticated
  using (public.prod_fn_eh_engenharia()) with check (public.prod_fn_eh_engenharia());

-- cadastros: todos leem, engenharia mantem
create policy colab_leitura on public.prod_colaboradores for select to authenticated using (true);
create policy colab_escrita on public.prod_colaboradores for all to authenticated
  using (public.prod_fn_eh_engenharia()) with check (public.prod_fn_eh_engenharia());

create policy serv_leitura on public.prod_servicos for select to authenticated using (true);
create policy serv_escrita on public.prod_servicos for all to authenticated
  using (public.prod_fn_eh_engenharia()) with check (public.prod_fn_eh_engenharia());

create policy loc_leitura on public.prod_locais for select to authenticated using (true);
create policy loc_escrita on public.prod_locais for all to authenticated
  using (public.prod_fn_eh_engenharia()) with check (public.prod_fn_eh_engenharia());

-- precos: exclusivo da engenharia
create policy precos_engenharia on public.prod_precos for all to authenticated
  using (public.prod_fn_eh_engenharia()) with check (public.prod_fn_eh_engenharia());

-- apontamentos: todos leem e lancam; corrigir ou excluir e do autor no mesmo dia, ou da engenharia
create policy ap_leitura on public.prod_apontamentos for select to authenticated using (true);
create policy ap_insere  on public.prod_apontamentos for insert to authenticated with check (true);
create policy ap_altera  on public.prod_apontamentos for update to authenticated
  using (public.prod_fn_eh_engenharia() or (criado_por = auth.uid() and criado_em::date = current_date))
  with check (public.prod_fn_eh_engenharia() or criado_por = auth.uid());
create policy ap_exclui  on public.prod_apontamentos for delete to authenticated
  using (public.prod_fn_eh_engenharia() or (criado_por = auth.uid() and criado_em::date = current_date));

create policy item_leitura on public.prod_apontamento_itens for select to authenticated using (true);
create policy item_escrita on public.prod_apontamento_itens for all to authenticated
  using (exists (select 1 from public.prod_apontamentos a
                 where a.id = apontamento_id
                   and (public.prod_fn_eh_engenharia()
                        or (a.criado_por = auth.uid() and a.criado_em::date = current_date))))
  with check (exists (select 1 from public.prod_apontamentos a
                 where a.id = apontamento_id
                   and (public.prod_fn_eh_engenharia() or a.criado_por = auth.uid())));

-- atividades: todos leem, engenharia mantem
create policy ativ_leitura on public.prod_atividades for select to authenticated using (true);
create policy ativ_escrita on public.prod_atividades for all to authenticated
  using (public.prod_fn_eh_engenharia()) with check (public.prod_fn_eh_engenharia());

-- privilegios de tabela (a RLS acima e que define o que cada papel pode ver)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.prod_perfis, public.prod_colaboradores, public.prod_servicos, public.prod_precos,
  public.prod_locais, public.prod_apontamentos, public.prod_apontamento_itens, public.prod_atividades
  to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select on public.vw_prod_producao, public.vw_prod_valores to authenticated;
grant execute on function public.prod_fn_papel(), public.prod_fn_eh_engenharia() to authenticated;

-- ---------------------------------------------------------------------
-- 7. SERVICOS, PRECOS E LOCAIS
-- ---------------------------------------------------------------------
insert into public.prod_servicos (codigo, nome, material, unidade, meta_dia) values
 ('ALV-01','Marcação de alvenaria','Bloco 1ª fiada + argamassa de assentamento','m',40),
 ('ALV-02','Elevação de alvenaria','Bloco + argamassa de assentamento','m²',12),
 ('REV-01','Chapisco','Argamassa industrializada','m²',50),
 ('EST-01','Concreto - lançamento e adensamento','Concreto usinado + vibrador de imersão','m³',8),
 ('REV-02','Contrapiso','Argamassa de regularização','m²',20),
 ('SER-01','Apoio à concretagem','Transporte, vibrador e acabamento','h',8),
 ('SER-02','Abastecimento de frentes','Transporte de material','h',8),
 ('SER-03','Limpeza de pavimento',null,'m²',100)
on conflict (codigo) do nothing;

-- precos zerados: preencher na aba Cadastros
insert into public.prod_precos (servico_id, categoria, valor)
select s.id, c.cat, 0
from public.prod_servicos s
cross join (values ('Profissional'),('Servente')) as c(cat)
on conflict do nothing;

insert into public.prod_locais (nome, torre, pavimento, ordem) values
 ('Térreo - Torre A','A','Térreo',10),
 ('Térreo - Torre BC','BC','Térreo',11),
 ('1º pavimento - Torre A','A','1º',20),
 ('1º pavimento - Torre BC','BC','1º',21),
 ('2º pavimento - Torre A','A','2º',30),
 ('2º pavimento - Torre BC','BC','2º',31),
 ('Periferia',null,null,80),
 ('Anexos',null,null,81),
 ('Guarita',null,null,82),
 ('Canteiro / área externa',null,null,90)
on conflict (nome) do nothing;

-- ---------------------------------------------------------------------
-- 8. COLABORADORES (26) - preencher Equipe e Encarregado na aba Cadastros
-- ---------------------------------------------------------------------
insert into public.prod_colaboradores (matricula, nome, categoria, funcao) values
 ('1001','EVANDRO SENA DOS SANTOS','Profissional','Pedreiro'),
 ('1002','JOABEL BARBOSA DE LIMA','Profissional','Pedreiro'),
 ('1003','JOSÉ MATIAS GONCALVES PEREIRA','Profissional','Pedreiro'),
 ('1004','JOSE VALTER CABRAL LOPES','Profissional','Pedreiro'),
 ('1005','RINALDO MONTEIRO DA SILVA','Profissional','Pedreiro'),
 ('1006','SEBASTIÃO RAMOS DA SILVA','Profissional','Pedreiro'),
 ('1007','VALMIR ALVES','Profissional','Pedreiro'),
 ('1008','WELLINGTON DO NASCIMENTO','Profissional','Pedreiro'),
 ('2001','EDMAR DAS NEVES SANTOS','Servente','Servente de Obras'),
 ('2002','FABIO HENRIQUE ALVES DE SANTANA','Servente','Servente de Obras'),
 ('2003','JOAQUIM GOMES DE MELO NETO','Servente','Servente de Obras'),
 ('2004','ADELMO SALES DA SILVA','Servente','Servente Geral'),
 ('2005','ALECSANDRO FRANCISCO ALVES','Servente','Servente Geral'),
 ('2006','ALEXANDRE BARBOSA DE MELO','Servente','Servente Geral'),
 ('2007','ALLISON JOAO DE OLIVEIRA TEIXEIRA','Servente','Servente Geral'),
 ('2008','JARDSON FRANCISCO DE MELO','Servente','Servente Geral'),
 ('2009','JEFFERSON DE LIMA','Servente','Servente Geral'),
 ('2010','JOSE DOMINGOS DA CONCEIÇÃO','Servente','Servente Geral'),
 ('2011','JOSÉ VICENTE DA SILVA','Servente','Servente Geral'),
 ('2012','LUIZ MARCOS MONTEIRO DA SILVA','Servente','Servente Geral'),
 ('2013','RAFAEL GOMES DOS SANTOS','Servente','Servente Geral'),
 ('2014','REGINALDO LUIS DE LIMA','Servente','Servente Geral'),
 ('2015','STENIO TEODOZIO DA SILVA','Servente','Servente Geral'),
 ('2016','VALDEVAM VIRGINIO DA SILVA','Servente','Servente Geral'),
 ('2017','VERONILDO FRANCISCO DO NASCIMENTO','Servente','Servente Geral'),
 ('2018','WELLINGTON DE JESUS SILVA','Servente','Servente Geral')
on conflict (matricula) do nothing;

-- =====================================================================
-- 9. ULTIMO PASSO (obrigatorio)
-- Crie o seu usuario em Authentication > Users e depois rode a linha
-- abaixo trocando o e-mail, para que o seu login seja da engenharia:
--
--   update public.prod_perfis set papel = 'engenharia', nome = 'Roberto'
--   where id = (select id from auth.users where email = 'SEU_EMAIL_AQUI');
--
-- Todo login novo entra como 'encarregado' (lanca producao, nao ve valores).
-- =====================================================================
