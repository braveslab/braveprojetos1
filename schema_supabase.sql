-- ============================================================================
-- BRAVE PROJETOS — Schema do banco de dados (Supabase / PostgreSQL)
-- ============================================================================
-- Como usar: cole este arquivo inteiro no SQL Editor do Supabase e execute.
-- Ele cria as tabelas, os relacionamentos, as views de cálculo (espelhando as
-- mesmas regras que já estão no protótipo em React) e as políticas de Row
-- Level Security (RLS) que implementam as permissões por perfil.
--
-- Regra de visão geral (definida na conversa com o time):
--   - Admin e Stakeholder  -> veem TODOS os projetos.
--   - Líder e Membro       -> veem só os projetos onde são líder e/ou
--                              participante da equipe.
-- ============================================================================


-- ============================================================================
-- 1) EQUIPE
-- ============================================================================
-- equipe.id é o MESMO id do usuário em auth.users (padrão "profiles" do
-- Supabase Auth). Fluxo real de cadastro de um novo membro:
--   1. Admin convida a pessoa por e-mail (Supabase Auth -> Invite user).
--   2. O trigger handle_new_user() (lá embaixo) cria automaticamente a linha
--      em "equipe" com perfil = 'membro'.
--   3. Admin ajusta nome / cargo / perfil na tela de Equipes do sistema.
create table if not exists public.equipe (
  id          uuid primary key references auth.users(id) on delete cascade,
  nome        text not null,
  cargo       text not null default '',
  email       text not null unique,
  perfil      text not null default 'membro'
              check (perfil in ('admin', 'lider', 'membro', 'stakeholder')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.equipe is 'Cadastro de pessoas (equipe) e seu perfil de acesso ao sistema.';


-- ============================================================================
-- 2) PROJETOS
-- ============================================================================
create table if not exists public.projetos (
  id                  uuid primary key default gen_random_uuid(),
  nome                text not null,
  descricao           text default '',
  unidade             text default '',
  lider_id            uuid references public.equipe(id),
  data_inicio         date not null,
  data_previsao_fim   date not null,
  data_fim_real       date,
  orcamento_previsto  numeric(14,2) not null default 0 check (orcamento_previsto >= 0),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint chk_datas_projeto check (data_previsao_fim >= data_inicio)
);
create index if not exists idx_projetos_lider on public.projetos(lider_id);

-- Equipe do projeto (quem executa as tarefas)
create table if not exists public.equipe_projeto (
  projeto_id  uuid references public.projetos(id) on delete cascade,
  membro_id   uuid references public.equipe(id) on delete cascade,
  primary key (projeto_id, membro_id)
);

-- Stakeholders do projeto: hoje é só METADADO/relatório (quem são os
-- interessados diretos deste projeto). NÃO controla mais visibilidade —
-- todo usuário com perfil 'stakeholder' já vê todos os projetos (ver RLS).
create table if not exists public.stakeholders_projeto (
  projeto_id  uuid references public.projetos(id) on delete cascade,
  membro_id   uuid references public.equipe(id) on delete cascade,
  primary key (projeto_id, membro_id)
);


-- ============================================================================
-- 3) ETAPAS
-- ============================================================================
create table if not exists public.etapas (
  id          uuid primary key default gen_random_uuid(),
  projeto_id  uuid not null references public.projetos(id) on delete cascade,
  nome        text not null,
  data_inicio date not null,
  data_fim    date not null,
  status      text not null default 'nao_iniciada'
              check (status in ('nao_iniciada', 'em_andamento', 'concluida')),
  ordem       integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint chk_datas_etapa check (data_fim >= data_inicio)
);
create index if not exists idx_etapas_projeto on public.etapas(projeto_id);


-- ============================================================================
-- 4) TAREFAS
-- ============================================================================
create table if not exists public.tarefas (
  id              uuid primary key default gen_random_uuid(),
  etapa_id        uuid not null references public.etapas(id) on delete cascade,
  nome            text not null,
  responsavel_id  uuid references public.equipe(id),
  data_inicio     date not null,
  data_fim        date not null,
  status          text not null default 'nao_iniciada'
                  check (status in ('nao_iniciada', 'em_andamento', 'concluida')),
  progresso       integer not null default 0 check (progresso between 0 and 100),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint chk_datas_tarefa check (data_fim >= data_inicio)
);
create index if not exists idx_tarefas_etapa on public.tarefas(etapa_id);
create index if not exists idx_tarefas_responsavel on public.tarefas(responsavel_id);

-- Dependências entre tarefas: "tarefa_id" só deveria avançar depois que
-- "depende_de_id" estiver concluída (igual ao recurso de dependências do protótipo).
create table if not exists public.tarefas_dependencias (
  tarefa_id      uuid not null references public.tarefas(id) on delete cascade,
  depende_de_id  uuid not null references public.tarefas(id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (tarefa_id, depende_de_id),
  constraint chk_dependencia_nao_e_de_si_mesma check (tarefa_id <> depende_de_id)
);
create index if not exists idx_dep_tarefa on public.tarefas_dependencias(tarefa_id);
create index if not exists idx_dep_predecessora on public.tarefas_dependencias(depende_de_id);


-- ============================================================================
-- 5) LANÇAMENTOS DE CUSTO (orçamento realizado)
-- ============================================================================
create table if not exists public.lancamentos (
  id          uuid primary key default gen_random_uuid(),
  projeto_id  uuid not null references public.projetos(id) on delete cascade,
  data        date not null,
  descricao   text not null,
  valor       numeric(14,2) not null check (valor >= 0),
  created_at  timestamptz not null default now()
);
create index if not exists idx_lancamentos_projeto on public.lancamentos(projeto_id);


-- ============================================================================
-- 6) GATILHOS (TRIGGERS) DE APOIO
-- ============================================================================

-- 6.1) Mantém "updated_at" sempre atualizado
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_equipe_updated   before update on public.equipe   for each row execute function public.set_updated_at();
create trigger trg_projetos_updated before update on public.projetos for each row execute function public.set_updated_at();
create trigger trg_etapas_updated   before update on public.etapas   for each row execute function public.set_updated_at();
create trigger trg_tarefas_updated  before update on public.tarefas  for each row execute function public.set_updated_at();

-- 6.2) Cria automaticamente a linha em "equipe" quando alguém é convidado/criado
--      no Supabase Auth (perfil inicial = 'membro'; admin ajusta depois).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.equipe (id, nome, email, perfil)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
    new.email,
    'membro'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger trg_on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 6.3) (Opcional, mas recomendado) impede que duas tarefas fiquem dependendo
--      uma da outra em ciclo (A depende de B que depende de A).
create or replace function public.check_dependencia_sem_ciclo()
returns trigger language plpgsql as $$
declare
  ciclo boolean;
begin
  with recursive predecessoras_de_p as (
    select depende_de_id as id from public.tarefas_dependencias where tarefa_id = new.depende_de_id
    union
    select td.depende_de_id from public.tarefas_dependencias td
    join predecessoras_de_p pp on td.tarefa_id = pp.id
  )
  select exists(select 1 from predecessoras_de_p where id = new.tarefa_id) into ciclo;

  if ciclo then
    raise exception 'Dependência circular: a tarefa % já depende (direta ou indiretamente) da tarefa %', new.depende_de_id, new.tarefa_id;
  end if;
  return new;
end;
$$;

create trigger trg_check_ciclo_dependencia
  before insert or update on public.tarefas_dependencias
  for each row execute function public.check_dependencia_sem_ciclo();


-- ============================================================================
-- 7) VIEWS DE CÁLCULO
-- ============================================================================
-- Espelham exatamente as funções já usadas no protótipo (getEtapaProgress,
-- getProjectProgress, getProjectStatus, getRealizado). "security_invoker"
-- garante que cada usuário só veja, através da view, o que o RLS já permitiria
-- ver diretamente nas tabelas — sem isso, uma view pode "vazar" linhas que o
-- RLS bloquearia.

create or replace view public.v_etapa_progresso
with (security_invoker = true) as
select
  e.id as etapa_id,
  e.projeto_id,
  coalesce(
    round(avg(t.progresso)),
    case e.status when 'concluida' then 100 when 'em_andamento' then 50 else 0 end
  )::int as progresso
from public.etapas e
left join public.tarefas t on t.etapa_id = e.id
group by e.id, e.projeto_id, e.status;

create or replace view public.v_projeto_progresso
with (security_invoker = true) as
select projeto_id, coalesce(round(avg(progresso)), 0)::int as progresso
from public.v_etapa_progresso
group by projeto_id;

create or replace view public.v_projeto_status
with (security_invoker = true) as
select
  p.id as projeto_id,
  case
    when not exists (select 1 from public.etapas e where e.projeto_id = p.id) then 'nao_iniciado'
    when not exists (select 1 from public.etapas e where e.projeto_id = p.id and e.status <> 'concluida') then 'concluido'
    when exists (select 1 from public.etapas e where e.projeto_id = p.id and e.status <> 'concluida' and e.data_fim < current_date) then 'atrasado'
    when exists (select 1 from public.etapas e where e.projeto_id = p.id and e.status in ('em_andamento', 'concluida')) then 'em_andamento'
    else 'nao_iniciado'
  end as status
from public.projetos p;

create or replace view public.v_projeto_orcamento
with (security_invoker = true) as
select
  p.id as projeto_id,
  p.orcamento_previsto,
  coalesce(sum(l.valor), 0)::numeric(14,2) as orcamento_realizado,
  case when p.orcamento_previsto > 0
    then round(((coalesce(sum(l.valor), 0) - p.orcamento_previsto) / p.orcamento_previsto) * 100, 1)
    else 0
  end as desvio_pct
from public.projetos p
left join public.lancamentos l on l.projeto_id = p.id
group by p.id, p.orcamento_previsto;


-- ============================================================================
-- 8) FUNÇÕES DE PERMISSÃO (usadas nas políticas de RLS abaixo)
-- ============================================================================
-- "security definer" é necessário para que a própria checagem de permissão
-- consiga ler a tabela "equipe"/"projetos" sem entrar num loop de RLS.

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select perfil = 'admin' from public.equipe where id = auth.uid()), false)
$$;

create or replace function public.is_stakeholder()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select perfil = 'stakeholder' from public.equipe where id = auth.uid()), false)
$$;

create or replace function public.is_lider_do_projeto(p_projeto_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.projetos where id = p_projeto_id and lider_id = auth.uid())
$$;

create or replace function public.is_membro_do_projeto(p_projeto_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.equipe_projeto where projeto_id = p_projeto_id and membro_id = auth.uid())
$$;

-- Visão geral: admin e stakeholder veem tudo; líder/membro só onde atuam.
create or replace function public.pode_ver_projeto(p_projeto_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.is_stakeholder()
      or public.is_lider_do_projeto(p_projeto_id)
      or public.is_membro_do_projeto(p_projeto_id)
$$;

-- Edição de estrutura (etapas, tarefas, dependências, orçamento): admin ou líder do projeto.
create or replace function public.pode_editar_projeto(p_projeto_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.is_lider_do_projeto(p_projeto_id)
$$;


-- ============================================================================
-- 9) ROW LEVEL SECURITY
-- ============================================================================
alter table public.equipe                enable row level security;
alter table public.projetos              enable row level security;
alter table public.equipe_projeto        enable row level security;
alter table public.stakeholders_projeto  enable row level security;
alter table public.etapas                enable row level security;
alter table public.tarefas               enable row level security;
alter table public.tarefas_dependencias  enable row level security;
alter table public.lancamentos           enable row level security;

-- EQUIPE: todo autenticado lê o diretório; só admin cria/edita/remove.
create policy "equipe_select_all"   on public.equipe for select using (auth.role() = 'authenticated');
create policy "equipe_insert_admin" on public.equipe for insert with check (public.is_admin());
create policy "equipe_update_admin" on public.equipe for update using (public.is_admin());
create policy "equipe_delete_admin" on public.equipe for delete using (public.is_admin());

-- PROJETOS
create policy "projetos_select"       on public.projetos for select using (public.pode_ver_projeto(id));
create policy "projetos_insert_admin" on public.projetos for insert with check (public.is_admin());
create policy "projetos_update"       on public.projetos for update using (public.pode_editar_projeto(id));
create policy "projetos_delete_admin" on public.projetos for delete using (public.is_admin());

-- EQUIPE_PROJETO / STAKEHOLDERS_PROJETO
create policy "equipe_projeto_select" on public.equipe_projeto for select using (public.pode_ver_projeto(projeto_id));
create policy "equipe_projeto_write"  on public.equipe_projeto for all
  using (public.pode_editar_projeto(projeto_id)) with check (public.pode_editar_projeto(projeto_id));

create policy "stakeholders_projeto_select" on public.stakeholders_projeto for select using (public.pode_ver_projeto(projeto_id));
create policy "stakeholders_projeto_write"  on public.stakeholders_projeto for all
  using (public.pode_editar_projeto(projeto_id)) with check (public.pode_editar_projeto(projeto_id));

-- ETAPAS
create policy "etapas_select" on public.etapas for select using (public.pode_ver_projeto(projeto_id));
create policy "etapas_write"  on public.etapas for all
  using (public.pode_editar_projeto(projeto_id)) with check (public.pode_editar_projeto(projeto_id));

-- TAREFAS: select para quem vê o projeto da etapa; insert/update/delete completos = admin/líder.
-- (Membro atualiza status/progresso da própria tarefa pela função abaixo, não por UPDATE direto.)
create policy "tarefas_select" on public.tarefas for select using (
  public.pode_ver_projeto((select e.projeto_id from public.etapas e where e.id = etapa_id))
);
create policy "tarefas_write_admin_lider" on public.tarefas for all using (
  public.pode_editar_projeto((select e.projeto_id from public.etapas e where e.id = etapa_id))
) with check (
  public.pode_editar_projeto((select e.projeto_id from public.etapas e where e.id = etapa_id))
);

-- TAREFAS_DEPENDENCIAS
create policy "tarefas_dep_select" on public.tarefas_dependencias for select using (
  public.pode_ver_projeto((select e.projeto_id from public.tarefas t join public.etapas e on e.id = t.etapa_id where t.id = tarefa_id))
);
create policy "tarefas_dep_write" on public.tarefas_dependencias for all using (
  public.pode_editar_projeto((select e.projeto_id from public.tarefas t join public.etapas e on e.id = t.etapa_id where t.id = tarefa_id))
) with check (
  public.pode_editar_projeto((select e.projeto_id from public.tarefas t join public.etapas e on e.id = t.etapa_id where t.id = tarefa_id))
);

-- LANÇAMENTOS
create policy "lancamentos_select" on public.lancamentos for select using (public.pode_ver_projeto(projeto_id));
create policy "lancamentos_write"  on public.lancamentos for all
  using (public.pode_editar_projeto(projeto_id)) with check (public.pode_editar_projeto(projeto_id));


-- ============================================================================
-- 10) FUNÇÃO PARA O MEMBRO DE EQUIPE ATUALIZAR SÓ STATUS/PROGRESSO DA TAREFA
-- ============================================================================
-- A política de UPDATE em "tarefas" só libera admin/líder. Um membro de
-- equipe atualiza sua própria tarefa chamando esta função (RPC), que só
-- altera "status" e "progresso" — nunca nome, datas ou responsável.
create or replace function public.atualizar_progresso_tarefa(
  p_tarefa_id uuid, p_status text, p_progresso int
) returns public.tarefas
language plpgsql security definer set search_path = public as $$
declare
  v_responsavel uuid;
  v_projeto_id  uuid;
  v_resultado   public.tarefas;
begin
  select t.responsavel_id, e.projeto_id into v_responsavel, v_projeto_id
  from public.tarefas t join public.etapas e on e.id = t.etapa_id
  where t.id = p_tarefa_id;

  if v_projeto_id is null then
    raise exception 'Tarefa não encontrada';
  end if;

  if not (public.pode_editar_projeto(v_projeto_id) or v_responsavel = auth.uid()) then
    raise exception 'Sem permissão para atualizar esta tarefa';
  end if;

  if p_status not in ('nao_iniciada', 'em_andamento', 'concluida') then
    raise exception 'Status inválido: %', p_status;
  end if;
  if p_progresso < 0 or p_progresso > 100 then
    raise exception 'Progresso deve estar entre 0 e 100';
  end if;

  update public.tarefas set status = p_status, progresso = p_progresso
    where id = p_tarefa_id
    returning * into v_resultado;

  return v_resultado;
end;
$$;

grant execute on function public.atualizar_progresso_tarefa(uuid, text, int) to authenticated;


-- ============================================================================
-- 11) GRANTS DE TABELA (a RLS acima é quem decide o que cada linha libera)
-- ============================================================================
grant select, insert, update, delete on
  public.equipe, public.projetos, public.equipe_projeto, public.stakeholders_projeto,
  public.etapas, public.tarefas, public.tarefas_dependencias, public.lancamentos
to authenticated;

grant select on
  public.v_etapa_progresso, public.v_projeto_progresso, public.v_projeto_status, public.v_projeto_orcamento
to authenticated;

-- ============================================================================
-- FIM DO SCRIPT
-- ============================================================================
