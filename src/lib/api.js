import { supabase } from './supabase';

/* ============================================================
   MAPEADORES — convertem entre snake_case (banco) e o formato
   camelCase que o resto do app já usa.
============================================================ */
const mapEquipe = (row) => ({
  id: row.id,
  nome: row.nome,
  cargo: row.cargo,
  email: row.email,
  perfil: row.perfil,
});

const mapEmpresa = (row) => ({ id: row.id, nome: row.nome });
const mapSetor = (row) => ({ id: row.id, nome: row.nome });
const mapTipoAtividade = (row) => ({ id: row.id, nome: row.nome });

const mapProjetoBase = (row) => ({
  id: row.id,
  nome: row.nome,
  descricao: row.descricao || '',
  empresaId: row.empresa_id,
  setorId: row.setor_id,
  emoji: row.emoji || '📁',
  liderId: row.lider_id,
  dataInicio: row.data_inicio,
  dataPrevisaoFim: row.data_previsao_fim,
  dataFimReal: row.data_fim_real,
  orcamentoPrevisto: Number(row.orcamento_previsto) || 0,
});

const mapEtapaBase = (row) => ({
  id: row.id,
  nome: row.nome,
  dataInicio: row.data_inicio,
  dataFim: row.data_fim,
  status: row.status,
});

const mapTarefaBase = (row) => ({
  id: row.id,
  nome: row.nome,
  descricao: row.descricao || '',
  responsavelId: row.responsavel_id,
  dataInicio: row.data_inicio,
  dataFim: row.data_fim,
  status: row.status,
  progresso: row.progresso,
  ehMarco: row.eh_marco,
  definidaEmReuniao: row.definida_em_reuniao,
  tipoAtividadeId: row.tipo_atividade_id,
  linkArquivo: row.link_arquivo || '',
});

const mapLancamento = (row) => ({
  id: row.id,
  data: row.data,
  descricao: row.descricao,
  valor: Number(row.valor) || 0,
});

function falhaSe(error, contexto) {
  if (error) {
    console.error(`[Supabase] ${contexto}:`, error);
    throw new Error(error.message || `Erro ao ${contexto}`);
  }
}

/* ============================================================
   LEITURA — busca tudo e monta a mesma estrutura aninhada que
   o restante do app já espera (projects[].etapas[].tarefas[]).
============================================================ */
export async function fetchAll() {
  const [
    equipeRes, projetosRes, equipeProjetoRes, stakeholdersRes, etapasRes, tarefasRes, depsRes, lancRes,
    empresasRes, setoresRes, tiposRes, envolvidosRes,
  ] = await Promise.all([
    supabase.from('equipe').select('*').order('nome'),
    supabase.from('projetos').select('*').order('created_at'),
    supabase.from('equipe_projeto').select('*'),
    supabase.from('stakeholders_projeto').select('*'),
    supabase.from('etapas').select('*').order('data_inicio'),
    supabase.from('tarefas').select('*').order('data_inicio'),
    supabase.from('tarefas_dependencias').select('*'),
    supabase.from('lancamentos').select('*').order('data'),
    supabase.from('empresas').select('*').order('nome'),
    supabase.from('setores').select('*').order('nome'),
    supabase.from('tipos_atividade').select('*').order('nome'),
    supabase.from('tarefas_envolvidos').select('*'),
  ]);

  falhaSe(equipeRes.error, 'carregar equipe');
  falhaSe(projetosRes.error, 'carregar projetos');
  falhaSe(equipeProjetoRes.error, 'carregar equipe dos projetos');
  falhaSe(stakeholdersRes.error, 'carregar stakeholders dos projetos');
  falhaSe(etapasRes.error, 'carregar etapas');
  falhaSe(tarefasRes.error, 'carregar tarefas');
  falhaSe(depsRes.error, 'carregar dependências de tarefas');
  falhaSe(lancRes.error, 'carregar lançamentos');
  falhaSe(empresasRes.error, 'carregar empresas');
  falhaSe(setoresRes.error, 'carregar setores');
  falhaSe(tiposRes.error, 'carregar tipos de atividade');
  falhaSe(envolvidosRes.error, 'carregar envolvidos das tarefas');

  const teamMembers = equipeRes.data.map(mapEquipe);
  const empresas = empresasRes.data.map(mapEmpresa);
  const setores = setoresRes.data.map(mapSetor);
  const tiposAtividade = tiposRes.data.map(mapTipoAtividade);

  // Agrupamentos auxiliares
  const equipeIdsPorProjeto = {};
  equipeProjetoRes.data.forEach((r) => {
    (equipeIdsPorProjeto[r.projeto_id] ||= []).push(r.membro_id);
  });
  const stakeholderIdsPorProjeto = {};
  stakeholdersRes.data.forEach((r) => {
    (stakeholderIdsPorProjeto[r.projeto_id] ||= []).push(r.membro_id);
  });
  const depsPorTarefa = {};
  depsRes.data.forEach((r) => {
    (depsPorTarefa[r.tarefa_id] ||= []).push(r.depende_de_id);
  });
  const envolvidosPorTarefa = {};
  envolvidosRes.data.forEach((r) => {
    (envolvidosPorTarefa[r.tarefa_id] ||= []).push(r.membro_id);
  });
  const tarefasPorEtapa = {};
  tarefasRes.data.forEach((r) => {
    (tarefasPorEtapa[r.etapa_id] ||= []).push({
      ...mapTarefaBase(r),
      dependeDeIds: depsPorTarefa[r.id] || [],
      envolvidosIds: envolvidosPorTarefa[r.id] || [],
    });
  });
  const etapasPorProjeto = {};
  etapasRes.data.forEach((r) => {
    (etapasPorProjeto[r.projeto_id] ||= []).push({
      ...mapEtapaBase(r),
      tarefas: tarefasPorEtapa[r.id] || [],
    });
  });
  const lancamentosPorProjeto = {};
  lancRes.data.forEach((r) => {
    (lancamentosPorProjeto[r.projeto_id] ||= []).push(mapLancamento(r));
  });

  const projects = projetosRes.data.map((r) => ({
    ...mapProjetoBase(r),
    equipeIds: equipeIdsPorProjeto[r.id] || [],
    stakeholderIds: stakeholderIdsPorProjeto[r.id] || [],
    etapas: etapasPorProjeto[r.id] || [],
    lancamentos: lancamentosPorProjeto[r.id] || [],
  }));

  return { teamMembers, projects, empresas, setores, tiposAtividade };
}

// Busca o registro de equipe correspondente ao usuário logado agora
export async function fetchMeuPerfil() {
  const { data: authData } = await supabase.auth.getUser();
  const user = authData?.user;
  if (!user) return null;
  const { data, error } = await supabase.from('equipe').select('*').eq('auth_user_id', user.id).maybeSingle();
  falhaSe(error, 'carregar seu perfil');
  return data ? mapEquipe(data) : null;
}

/* ============================================================
   EQUIPE
============================================================ */
export async function criarMembroEquipe({ nome, cargo, email, perfil }) {
  const { error } = await supabase.from('equipe').insert({ nome, cargo, email, perfil });
  falhaSe(error, 'criar membro da equipe');
}

export async function atualizarMembroEquipe(id, { nome, cargo, email, perfil }) {
  const { error } = await supabase.from('equipe').update({ nome, cargo, email, perfil }).eq('id', id);
  falhaSe(error, 'atualizar membro da equipe');
}

export async function removerMembroEquipe(id) {
  const { error } = await supabase.from('equipe').delete().eq('id', id);
  falhaSe(error, 'remover membro da equipe');
}

/* ============================================================
   PROJETOS
============================================================ */
async function reconciliarListaProjeto(tabela, coluna, projetoId, novosIds) {
  const { error: delErr } = await supabase.from(tabela).delete().eq('projeto_id', projetoId);
  falhaSe(delErr, `atualizar ${tabela}`);
  if (novosIds.length === 0) return;
  const linhas = novosIds.map((membroId) => ({ projeto_id: projetoId, [coluna]: membroId }));
  const { error: insErr } = await supabase.from(tabela).insert(linhas);
  falhaSe(insErr, `atualizar ${tabela}`);
}

export async function criarProjeto({
  nome, descricao, empresaId, setorId, emoji, liderId, dataInicio, dataPrevisaoFim, orcamentoPrevisto,
  equipeIds = [], stakeholderIds = [], etapasIniciais = [],
}) {
  const { data, error } = await supabase
    .from('projetos')
    .insert({
      nome, descricao, empresa_id: empresaId, setor_id: setorId, emoji, lider_id: liderId,
      data_inicio: dataInicio, data_previsao_fim: dataPrevisaoFim,
      orcamento_previsto: orcamentoPrevisto,
    })
    .select()
    .single();
  falhaSe(error, 'criar projeto');

  await reconciliarListaProjeto('equipe_projeto', 'membro_id', data.id, equipeIds);
  await reconciliarListaProjeto('stakeholders_projeto', 'membro_id', data.id, stakeholderIds);

  if (etapasIniciais.length > 0) {
    const linhas = etapasIniciais.map((e) => ({
      projeto_id: data.id, nome: e.nome, data_inicio: e.dataInicio, data_fim: e.dataFim, status: e.status,
    }));
    const { error: etapaErr } = await supabase.from('etapas').insert(linhas);
    falhaSe(etapaErr, 'criar etapas iniciais');
  }
  return data.id;
}

export async function atualizarProjeto(id, {
  nome, descricao, empresaId, setorId, emoji, liderId, dataInicio, dataPrevisaoFim, orcamentoPrevisto, equipeIds, stakeholderIds,
}) {
  const { error } = await supabase
    .from('projetos')
    .update({
      nome, descricao, empresa_id: empresaId, setor_id: setorId, emoji, lider_id: liderId,
      data_inicio: dataInicio, data_previsao_fim: dataPrevisaoFim,
      orcamento_previsto: orcamentoPrevisto,
    })
    .eq('id', id);
  falhaSe(error, 'atualizar projeto');

  if (equipeIds) await reconciliarListaProjeto('equipe_projeto', 'membro_id', id, equipeIds);
  if (stakeholderIds) await reconciliarListaProjeto('stakeholders_projeto', 'membro_id', id, stakeholderIds);
}

export async function removerProjeto(id) {
  const { error } = await supabase.from('projetos').delete().eq('id', id);
  falhaSe(error, 'remover projeto');
}

/* ============================================================
   ETAPAS
============================================================ */
function exigirDatas(dataInicio, dataFim) {
  if (!dataInicio || !dataFim) {
    throw new Error('Preencha as duas datas (início e fim) antes de salvar.');
  }
}

export async function criarEtapa(projetoId, { nome, dataInicio, dataFim, status }) {
  exigirDatas(dataInicio, dataFim);
  const { error } = await supabase.from('etapas').insert({
    projeto_id: projetoId, nome, data_inicio: dataInicio, data_fim: dataFim, status,
  });
  falhaSe(error, 'criar etapa');
}

export async function atualizarEtapa(id, { nome, dataInicio, dataFim, status }) {
  exigirDatas(dataInicio, dataFim);
  const { error } = await supabase.from('etapas').update({
    nome, data_inicio: dataInicio, data_fim: dataFim, status,
  }).eq('id', id);
  falhaSe(error, 'atualizar etapa');
}

export async function removerEtapa(id) {
  const { error } = await supabase.from('etapas').delete().eq('id', id);
  falhaSe(error, 'remover etapa');
}

/* ============================================================
   TAREFAS (+ dependências + envolvidos)
============================================================ */
async function reconciliarDependencias(tarefaId, dependeDeIds) {
  const { error: delErr } = await supabase.from('tarefas_dependencias').delete().eq('tarefa_id', tarefaId);
  falhaSe(delErr, 'atualizar dependências da tarefa');
  if (!dependeDeIds || dependeDeIds.length === 0) return;
  const linhas = dependeDeIds.map((depId) => ({ tarefa_id: tarefaId, depende_de_id: depId }));
  const { error: insErr } = await supabase.from('tarefas_dependencias').insert(linhas);
  falhaSe(insErr, 'atualizar dependências da tarefa (verifique se não há dependência circular)');
}

async function reconciliarEnvolvidos(tarefaId, envolvidosIds) {
  const { error: delErr } = await supabase.from('tarefas_envolvidos').delete().eq('tarefa_id', tarefaId);
  falhaSe(delErr, 'atualizar envolvidos da tarefa');
  if (!envolvidosIds || envolvidosIds.length === 0) return;
  const linhas = envolvidosIds.map((membroId) => ({ tarefa_id: tarefaId, membro_id: membroId }));
  const { error: insErr } = await supabase.from('tarefas_envolvidos').insert(linhas);
  falhaSe(insErr, 'atualizar envolvidos da tarefa');
}

export async function criarTarefa(etapaId, {
  nome, descricao, responsavelId, dataInicio, dataFim, status, progresso, dependeDeIds, envolvidosIds,
  ehMarco, definidaEmReuniao, tipoAtividadeId, linkArquivo,
}) {
  exigirDatas(dataInicio, dataFim);
  const { data, error } = await supabase
    .from('tarefas')
    .insert({
      etapa_id: etapaId, nome, descricao, responsavel_id: responsavelId,
      data_inicio: dataInicio, data_fim: dataFim, status, progresso,
      eh_marco: !!ehMarco, definida_em_reuniao: !!definidaEmReuniao, tipo_atividade_id: tipoAtividadeId || null,
      link_arquivo: linkArquivo || '',
    })
    .select()
    .single();
  falhaSe(error, 'criar tarefa');
  await reconciliarDependencias(data.id, dependeDeIds);
  await reconciliarEnvolvidos(data.id, envolvidosIds);
}

export async function atualizarTarefa(id, {
  nome, descricao, responsavelId, dataInicio, dataFim, status, progresso, dependeDeIds, envolvidosIds,
  ehMarco, definidaEmReuniao, tipoAtividadeId, linkArquivo,
}) {
  exigirDatas(dataInicio, dataFim);
  const { error } = await supabase.from('tarefas').update({
    nome, descricao, responsavel_id: responsavelId, data_inicio: dataInicio, data_fim: dataFim, status, progresso,
    eh_marco: !!ehMarco, definida_em_reuniao: !!definidaEmReuniao, tipo_atividade_id: tipoAtividadeId || null,
    link_arquivo: linkArquivo || '',
  }).eq('id', id);
  falhaSe(error, 'atualizar tarefa');
  await reconciliarDependencias(id, dependeDeIds);
  await reconciliarEnvolvidos(id, envolvidosIds);
}

export async function removerTarefa(id) {
  const { error } = await supabase.from('tarefas').delete().eq('id', id);
  falhaSe(error, 'remover tarefa');
}

// Atualização rápida de status/progresso (usada também pelo Membro de equipe,
// via a função RPC que só libera a própria tarefa).
export async function atualizarProgressoTarefa(tarefaId, status, progresso) {
  const { error } = await supabase.rpc('atualizar_progresso_tarefa', {
    p_tarefa_id: tarefaId, p_status: status, p_progresso: progresso,
  });
  falhaSe(error, 'atualizar status/progresso da tarefa');
}

/* ============================================================
   LANÇAMENTOS DE CUSTO
============================================================ */
export async function criarLancamento(projetoId, { data, descricao, valor }) {
  const { error } = await supabase.from('lancamentos').insert({
    projeto_id: projetoId, data, descricao, valor,
  });
  falhaSe(error, 'criar lançamento de custo');
}

export async function removerLancamento(id) {
  const { error } = await supabase.from('lancamentos').delete().eq('id', id);
  falhaSe(error, 'remover lançamento de custo');
}

/* ============================================================
   CONFIGURAÇÕES — Empresas / Setores / Tipos de Atividade
   (cadastro simples, só admin cria/edita/remove — ver RLS)
============================================================ */
export async function criarEmpresa(nome) {
  const { error } = await supabase.from('empresas').insert({ nome });
  falhaSe(error, 'criar empresa');
}
export async function removerEmpresa(id) {
  const { error } = await supabase.from('empresas').delete().eq('id', id);
  falhaSe(error, 'remover empresa');
}

export async function criarSetor(nome) {
  const { error } = await supabase.from('setores').insert({ nome });
  falhaSe(error, 'criar setor');
}
export async function removerSetor(id) {
  const { error } = await supabase.from('setores').delete().eq('id', id);
  falhaSe(error, 'remover setor');
}

export async function criarTipoAtividade(nome) {
  const { error } = await supabase.from('tipos_atividade').insert({ nome });
  falhaSe(error, 'criar tipo de atividade');
}
export async function removerTipoAtividade(id) {
  const { error } = await supabase.from('tipos_atividade').delete().eq('id', id);
  falhaSe(error, 'remover tipo de atividade');
}
