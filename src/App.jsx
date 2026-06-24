import React, { useState, useEffect, useMemo } from 'react';
import {
  Users, LayoutDashboard, FolderKanban, Calendar, DollarSign, CheckCircle2, Circle,
  AlertTriangle, Clock, ChevronDown, ChevronRight, ChevronLeft, Plus, X, Pencil, Trash2,
  TrendingUp, TrendingDown, ListChecks, Search, Mail, Briefcase, Shield, Eye, ArrowRight,
  Wallet, Building2, Filter, Save, AlertCircle, BadgeCheck, RefreshCw, Link2, LogOut
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend
} from 'recharts';
import { supabase, supabaseConfigured } from './lib/supabase';
import * as api from './lib/api';
import Login from './components/Login';

/* ============================================================
   TEMA / DESIGN TOKENS
   Inspirado no universo de vistoria veicular e auditoria 5S:
   selos de aprovação, fichas de inspeção, crachás de equipe.
============================================================ */
const THEME = {
  // Paleta oficial da marca Brave (ver AdobeColor-My_Color_Theme)
  bg: '#F6F5F3', surface: '#FFFFFF', ink: '#0D0D0D', inkSoft: '#6E6E6C',
  primary: '#3D3D3C', primaryLight: '#5C5C59', accent: '#F27405',
  success: '#2E8B57', successBg: '#E7F3EC', danger: '#731810', dangerBg: '#F4E2DD',
  warning: '#E74D1D', warningBg: '#FCE7DD', border: '#E3E1DE'
};

/* ============================================================
   HELPERS
============================================================ */
const todayStr = () => new Date().toISOString().slice(0, 10);
const toDate = (s) => new Date(`${s}T00:00:00`);
const diffDays = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
const fmtDateBR = (s) => (s ? toDate(s).toLocaleDateString('pt-BR') : '—');
const fmtMonthBR = (d) => d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
const fmtMoney = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

const STATUS_LABEL = { nao_iniciada: 'Não iniciada', em_andamento: 'Em andamento', concluida: 'Concluída' };
const STATUS_COLOR = { nao_iniciada: THEME.inkSoft, em_andamento: THEME.accent, concluida: THEME.success };
const PERFIL_LABEL = { admin: 'Administrador', lider: 'Líder de Projeto', membro: 'Membro de Equipe', stakeholder: 'Stakeholder' };
const PERFIL_ICON = { admin: Shield, lider: Briefcase, membro: Users, stakeholder: Eye };

const isAtrasada = (item) => item.status !== 'concluida' && toDate(item.dataFim) < toDate(todayStr());

function getEtapaProgress(e) {
  if (e.tarefas && e.tarefas.length) {
    return Math.round(e.tarefas.reduce((s, t) => s + Number(t.progresso || 0), 0) / e.tarefas.length);
  }
  return e.status === 'concluida' ? 100 : e.status === 'em_andamento' ? 50 : 0;
}
function getProjectProgress(p) {
  if (!p.etapas.length) return 0;
  return Math.round(p.etapas.reduce((s, e) => s + getEtapaProgress(e), 0) / p.etapas.length);
}
function getProjectStatus(p) {
  if (!p.etapas.length) return 'nao_iniciado';
  if (p.etapas.every((e) => e.status === 'concluida')) return 'concluido';
  if (p.etapas.some((e) => isAtrasada(e))) return 'atrasado';
  if (p.etapas.some((e) => e.status === 'em_andamento' || e.status === 'concluida')) return 'em_andamento';
  return 'nao_iniciado';
}
const PROJECT_STATUS_LABEL = { nao_iniciado: 'Não iniciado', em_andamento: 'Em andamento', concluido: 'Concluído', atrasado: 'Atrasado' };
const PROJECT_STATUS_COLOR = { nao_iniciado: THEME.inkSoft, em_andamento: THEME.accent, concluido: THEME.success, atrasado: THEME.danger };
// Cor da barra de progresso por faixa de percentual: vermelho (risco) -> laranja (em curso) -> verde (avançado)
function progressColor(value) {
  if (value < 40) return THEME.danger;
  if (value < 75) return THEME.accent;
  return THEME.success;
}
const getRealizado = (p) => (p.lancamentos || []).reduce((s, l) => s + Number(l.valor || 0), 0);

// --- Dependências entre tarefas ("tarefa X depende de tarefa Y") ---
function getAllTarefas(project) {
  const list = [];
  project.etapas.forEach((e) => e.tarefas.forEach((t) => list.push({ etapaId: e.id, etapaNome: e.nome, tarefa: t })));
  return list;
}
function getTarefaById(project, id) {
  for (const e of project.etapas) { const t = e.tarefas.find((x) => x.id === id); if (t) return t; }
  return null;
}
function dependenciasPendentes(tarefa, project) {
  const deps = tarefa.dependeDeIds || [];
  return deps.map((id) => getTarefaById(project, id)).filter((t) => t && t.status !== 'concluida');
}

function isAdmin(u) { return u && u.perfil === 'admin'; }
function isLiderOf(p, u) { return !!u && p.liderId === u.id; }
function isMembroOf(p, u) { return !!u && p.equipeIds.includes(u.id); }
function isStakeholderOf(p, u) { return !!u && p.stakeholderIds.includes(u.id); }
function canViewProject(p, u) {
  if (!u) return false;
  if (isAdmin(u) || u.perfil === 'stakeholder') return true; // visão geral completa
  return isLiderOf(p, u) || isMembroOf(p, u); // líder/membro só veem onde atuam
}
function canEditStructure(p, u) { return isAdmin(u) || isLiderOf(p, u); }
function canEditTask(t, p, u) { return isAdmin(u) || isLiderOf(p, u) || (isMembroOf(p, u) && t.responsavelId === u.id); }
function canCreateProject(u) { return isAdmin(u); }
function canManageTeamRegistry(u) { return isAdmin(u); }

/* ============================================================
   UNIDADES (cidades) — usado como sugestão no formulário de projeto
============================================================ */
const UNIDADES = ['São Luís', 'Caxias', 'Balsas', 'Timon'];

/* ============================================================
   ÁTOMOS DE UI
============================================================ */
function Selo({ color, children, icon: Icon }) {
  return (
    <span className="selo" style={{ color, background: `${color}14` }}>
      {Icon && <Icon size={11} strokeWidth={2.5} />}
      {children}
    </span>
  );
}

function ProjectStatusSelo({ project }) {
  const st = getProjectStatus(project);
  return <Selo color={PROJECT_STATUS_COLOR[st]}>{PROJECT_STATUS_LABEL[st]}</Selo>;
}
function EtapaStatusSelo({ etapa }) {
  const atrasada = isAtrasada(etapa);
  const color = atrasada ? THEME.danger : STATUS_COLOR[etapa.status];
  const label = atrasada ? 'Atrasada' : STATUS_LABEL[etapa.status];
  return <Selo color={color}>{label}</Selo>;
}

function ProgressBar({ value, color }) {
  return (
    <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
      <div className="h-2 rounded-full transition-all" style={{ width: `${clamp(value, 0, 100)}%`, background: color || THEME.primary }} />
    </div>
  );
}

function Field({ label, children, required, hint }) {
  return (
    <label className="block mb-3">
      <span className="text-xs font-medium font-display uppercase tracking-wide" style={{ color: THEME.inkSoft }}>
        {label}{required && <span style={{ color: THEME.danger }}> *</span>}
      </span>
      <div className="mt-1">{children}</div>
      {hint && <span className="text-xs mt-1 block" style={{ color: THEME.inkSoft }}>{hint}</span>}
    </label>
  );
}
const inputCls = "w-full rounded-md border px-3 py-2 text-sm font-body outline-none focus:ring-2 transition-shadow";
const inputStyle = { borderColor: THEME.border, color: THEME.ink };

function Modal({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(28,37,48,0.45)' }}>
      <div className={`bg-white rounded-lg shadow-xl w-full ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-full overflow-y-auto scrollbar-thin`}>
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: THEME.border }}>
          <h3 className="font-display font-semibold text-base uppercase tracking-wide" style={{ color: THEME.primary }}>{title}</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100"><X size={18} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function EmptyState({ icon: Icon, text }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <Icon size={32} style={{ color: THEME.border }} />
      <p className="mt-3 text-sm" style={{ color: THEME.inkSoft }}>{text}</p>
    </div>
  );
}

/* ============================================================
   CADASTRO DE EQUIPES
============================================================ */
function TeamMemberForm({ initial, onSave, onClose }) {
  const [form, setForm] = useState(initial || { nome: '', cargo: '', email: '', perfil: 'membro' });
  const [error, setError] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const submit = () => {
    if (!form.nome.trim() || !form.cargo.trim() || !form.email.trim()) { setError('Preencha nome, cargo e e-mail.'); return; }
    if (!/^\S+@\S+\.\S+$/.test(form.email)) { setError('Informe um e-mail válido.'); return; }
    onSave({ ...form });
  };
  return (
    <Modal title={initial ? 'Editar membro' : 'Novo membro da equipe'} onClose={onClose}>
      <Field label="Nome" required><input className={inputCls} style={inputStyle} value={form.nome} onChange={(e) => set('nome', e.target.value)} placeholder="Nome completo" /></Field>
      <Field label="Cargo" required><input className={inputCls} style={inputStyle} value={form.cargo} onChange={(e) => set('cargo', e.target.value)} placeholder="Ex: Técnico de Vistoria" /></Field>
      <Field label="E-mail" required><input type="email" className={inputCls} style={inputStyle} value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="nome@empresa.com.br" /></Field>
      <Field label="Perfil de acesso" required hint="Define o que esta pessoa pode ver e editar no sistema.">
        <select className={inputCls} style={inputStyle} value={form.perfil} onChange={(e) => set('perfil', e.target.value)}>
          {Object.entries(PERFIL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      {error && <p className="text-sm mb-3 flex items-center gap-1" style={{ color: THEME.danger }}><AlertCircle size={14} />{error}</p>}
      <div className="flex justify-end gap-2 mt-2">
        <button onClick={onClose} className="px-4 py-2 text-sm rounded-md font-medium" style={{ color: THEME.inkSoft }}>Cancelar</button>
        <button onClick={submit} className="px-4 py-2 text-sm rounded-md font-medium text-white flex items-center gap-1.5" style={{ background: THEME.primary }}><Save size={14} />Salvar</button>
      </div>
    </Modal>
  );
}

function TeamsPage({ teamMembers, onChanged, currentUser }) {
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const canManage = canManageTeamRegistry(currentUser);

  const filtered = teamMembers.filter((m) =>
    `${m.nome} ${m.cargo} ${PERFIL_LABEL[m.perfil]}`.toLowerCase().includes(search.toLowerCase())
  );

  const save = async (member) => {
    setSalvando(true);
    try {
      if (member.id) {
        await api.atualizarMembroEquipe(member.id, member);
      } else {
        await api.criarMembroEquipe(member);
      }
      await onChanged();
      setFormOpen(false); setEditing(null);
    } catch (err) {
      alert(err.message);
    } finally {
      setSalvando(false);
    }
  };
  const remove = async (id) => {
    try {
      await api.removerMembroEquipe(id);
      await onChanged();
    } catch (err) {
      alert(err.message);
    } finally {
      setConfirmDelete(null);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold" style={{ color: THEME.primary }}>Equipes</h2>
          <p className="text-sm" style={{ color: THEME.inkSoft }}>Cadastro de pessoas, cargos e perfis de acesso ao sistema.</p>
        </div>
        {canManage && (
          <button onClick={() => { setEditing(null); setFormOpen(true); }} className="px-4 py-2 rounded-md text-sm font-medium text-white flex items-center gap-1.5" style={{ background: THEME.accent }}>
            <Plus size={16} />Novo membro
          </button>
        )}
      </div>

      <div className="relative mb-4 max-w-sm">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: THEME.inkSoft }} />
        <input className={inputCls} style={{ ...inputStyle, paddingLeft: 32 }} placeholder="Buscar por nome, cargo ou perfil..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div className="bg-white rounded-lg border overflow-hidden" style={{ borderColor: THEME.border }}>
        {filtered.length === 0 ? <EmptyState icon={Users} text="Nenhum membro encontrado." /> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left" style={{ background: '#FAF9F7' }}>
              {['Nome', 'Cargo', 'Perfil de acesso', 'E-mail', ''].map((h) => (
                <th key={h} className="px-4 py-3 font-display font-medium text-xs uppercase tracking-wide" style={{ color: THEME.inkSoft }}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {filtered.map((m) => {
                const Icon = PERFIL_ICON[m.perfil];
                return (
                  <tr key={m.id} className="border-t" style={{ borderColor: THEME.border }}>
                    <td className="px-4 py-3 font-medium">{m.nome}</td>
                    <td className="px-4 py-3" style={{ color: THEME.inkSoft }}>{m.cargo}</td>
                    <td className="px-4 py-3"><Selo color={THEME.primary} icon={Icon}>{PERFIL_LABEL[m.perfil]}</Selo></td>
                    <td className="px-4 py-3 font-mono text-xs" style={{ color: THEME.inkSoft }}>{m.email}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {canManage && (
                        <>
                          <button onClick={() => { setEditing(m); setFormOpen(true); }} className="p-1.5 rounded hover:bg-gray-100 mr-1"><Pencil size={14} style={{ color: THEME.inkSoft }} /></button>
                          <button onClick={() => setConfirmDelete(m)} className="p-1.5 rounded hover:bg-gray-100"><Trash2 size={14} style={{ color: THEME.danger }} /></button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {formOpen && <TeamMemberForm initial={editing} onSave={save} onClose={() => { setFormOpen(false); setEditing(null); }} />}
      {confirmDelete && (
        <Modal title="Remover membro" onClose={() => setConfirmDelete(null)}>
          <p className="text-sm mb-4">Remover <strong>{confirmDelete.nome}</strong> do cadastro de equipes? Isso não remove referências já existentes em projetos.</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfirmDelete(null)} className="px-4 py-2 text-sm rounded-md" style={{ color: THEME.inkSoft }}>Cancelar</button>
            <button onClick={() => remove(confirmDelete.id)} className="px-4 py-2 text-sm rounded-md text-white" style={{ background: THEME.danger }}>Remover</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ============================================================
   DASHBOARD — VISÃO GERAL
============================================================ */
function KpiCard({ label, value, sub, color, icon: Icon }) {
  return (
    <div className="bg-white rounded-lg border p-4" style={{ borderColor: THEME.border }}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-display uppercase tracking-wide" style={{ color: THEME.inkSoft }}>{label}</span>
        <Icon size={16} style={{ color }} />
      </div>
      <div className="font-numeric text-2xl font-bold" style={{ color: THEME.ink }}>{value}</div>
      {sub && <div className="text-xs mt-1" style={{ color }}>{sub}</div>}
    </div>
  );
}

function DashboardPage({ projects, teamMembers, currentUser, goToProject }) {
  const visible = useMemo(() => projects.filter((p) => canViewProject(p, currentUser)), [projects, currentUser]);
  const statusCounts = useMemo(() => {
    const c = { nao_iniciado: 0, em_andamento: 0, concluido: 0, atrasado: 0 };
    visible.forEach((p) => { c[getProjectStatus(p)]++; });
    return c;
  }, [visible]);
  const orcPrevisto = visible.reduce((s, p) => s + Number(p.orcamentoPrevisto || 0), 0);
  const orcRealizado = visible.reduce((s, p) => s + getRealizado(p), 0);
  const desvio = orcPrevisto ? ((orcRealizado - orcPrevisto) / orcPrevisto) * 100 : 0;
  const progressoMedio = visible.length ? Math.round(visible.reduce((s, p) => s + getProjectProgress(p), 0) / visible.length) : 0;

  const tarefasAtrasadas = useMemo(() => {
    let n = 0;
    visible.forEach((p) => p.etapas.forEach((e) => e.tarefas.forEach((t) => { if (isAtrasada(t)) n++; })));
    return n;
  }, [visible]);

  const proximosPrazos = useMemo(() => {
    const items = [];
    const limite = diffDays(todayStr(), '2099-01-01') ? null : null;
    visible.forEach((p) => p.etapas.forEach((e) => {
      const d = diffDays(todayStr(), e.dataFim);
      if (e.status !== 'concluida' && d >= -9999 && d <= 14) items.push({ tipo: 'Etapa', nome: e.nome, projeto: p.nome, projetoId: p.id, data: e.dataFim, atrasada: isAtrasada(e) });
    }));
    return items.sort((a, b) => a.data.localeCompare(b.data)).slice(0, 6);
  }, [visible]);

  const orcamentoChart = visible.slice(0, 6).map((p) => ({ nome: p.nome.length > 18 ? p.nome.slice(0, 18) + '…' : p.nome, Previsto: p.orcamentoPrevisto, Realizado: getRealizado(p) }));
  const statusChart = [
    { name: 'Não iniciado', value: statusCounts.nao_iniciado, color: PROJECT_STATUS_COLOR.nao_iniciado },
    { name: 'Em andamento', value: statusCounts.em_andamento, color: PROJECT_STATUS_COLOR.em_andamento },
    { name: 'Concluído', value: statusCounts.concluido, color: PROJECT_STATUS_COLOR.concluido },
    { name: 'Atrasado', value: statusCounts.atrasado, color: PROJECT_STATUS_COLOR.atrasado },
  ].filter((s) => s.value > 0);

  return (
    <div>
      <div className="mb-5">
        <h2 className="font-display text-2xl font-semibold" style={{ color: THEME.primary }}>Visão Geral</h2>
        <p className="text-sm" style={{ color: THEME.inkSoft }}>Indicadores consolidados dos projetos visíveis para o seu perfil.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <KpiCard label="Projetos" value={visible.length} sub={`${statusCounts.atrasado} atrasado(s)`} color={statusCounts.atrasado ? THEME.danger : THEME.success} icon={FolderKanban} />
        <KpiCard label="Progresso médio" value={`${progressoMedio}%`} color={THEME.primary} icon={TrendingUp} />
        <KpiCard label="Orçamento previsto" value={fmtMoney(orcPrevisto)} color={THEME.inkSoft} icon={Wallet} />
        <KpiCard label="Orçamento realizado" value={fmtMoney(orcRealizado)} sub={`${desvio >= 0 ? '+' : ''}${desvio.toFixed(1)}% vs. previsto`} color={desvio > 0 ? THEME.danger : THEME.success} icon={DollarSign} />
      </div>

      <div className="grid md:grid-cols-3 gap-4 mb-6">
        <div className="md:col-span-2 bg-white rounded-lg border p-4" style={{ borderColor: THEME.border }}>
          <h3 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: THEME.inkSoft }}>Orçamento previsto x realizado</h3>
          {orcamentoChart.length === 0 ? <EmptyState icon={DollarSign} text="Sem projetos para exibir." /> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={orcamentoChart} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ECEAE7" vertical={false} />
                <XAxis dataKey="nome" tick={{ fontSize: 11, fill: THEME.inkSoft }} />
                <YAxis tick={{ fontSize: 11, fill: THEME.inkSoft }} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
                <Tooltip formatter={(v) => fmtMoney(v)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Previsto" fill={THEME.inkSoft} radius={[3, 3, 0, 0]} />
                <Bar dataKey="Realizado" fill={THEME.accent} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="bg-white rounded-lg border p-4" style={{ borderColor: THEME.border }}>
          <h3 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: THEME.inkSoft }}>Projetos por status</h3>
          {statusChart.length === 0 ? <EmptyState icon={FolderKanban} text="Sem projetos." /> : (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={statusChart} dataKey="value" nameKey="name" innerRadius={42} outerRadius={70} paddingAngle={2}>
                  {statusChart.map((s, i) => <Cell key={i} fill={s.color} />)}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white rounded-lg border p-4" style={{ borderColor: THEME.border }}>
          <h3 className="font-display text-sm uppercase tracking-wide mb-3 flex items-center gap-1.5" style={{ color: THEME.inkSoft }}><Clock size={14} />Próximos prazos (14 dias)</h3>
          {proximosPrazos.length === 0 ? <EmptyState icon={Calendar} text="Nenhum prazo próximo." /> : (
            <ul className="space-y-2">
              {proximosPrazos.map((it, i) => (
                <li key={i} onClick={() => goToProject(it.projetoId)} className="flex items-center justify-between p-2 rounded cursor-pointer hover:bg-gray-50">
                  <div>
                    <p className="text-sm font-medium">{it.nome}</p>
                    <p className="text-xs" style={{ color: THEME.inkSoft }}>{it.projeto}</p>
                  </div>
                  <Selo color={it.atrasada ? THEME.danger : THEME.warning}>{fmtDateBR(it.data)}</Selo>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="bg-white rounded-lg border p-4" style={{ borderColor: THEME.border }}>
          <h3 className="font-display text-sm uppercase tracking-wide mb-3 flex items-center gap-1.5" style={{ color: THEME.inkSoft }}><AlertTriangle size={14} />Tarefas atrasadas</h3>
          <div className="flex items-center gap-3">
            <span className="font-numeric text-4xl font-bold" style={{ color: tarefasAtrasadas ? THEME.danger : THEME.success }}>{tarefasAtrasadas}</span>
            <p className="text-sm" style={{ color: THEME.inkSoft }}>{tarefasAtrasadas ? 'tarefa(s) com prazo vencido, ainda não concluídas.' : 'Nenhuma tarefa atrasada. Tudo em dia!'}</p>
          </div>
          <div className="ticket-divider my-4" />
          <h4 className="font-display text-xs uppercase tracking-wide mb-2" style={{ color: THEME.inkSoft }}>Resumo de projetos</h4>
          <ul className="space-y-2 max-h-40 overflow-y-auto scrollbar-thin">
            {visible.map((p) => (
              <li key={p.id} onClick={() => goToProject(p.id)} className="cursor-pointer hover:bg-gray-50 p-1.5 rounded">
                <div className="flex justify-between text-sm mb-1"><span className="font-medium">{p.nome}</span><span className="font-mono text-xs" style={{ color: THEME.inkSoft }}>{getProjectProgress(p)}%</span></div>
                <ProgressBar value={getProjectProgress(p)} color={progressColor(getProjectProgress(p))} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   LISTA DE PROJETOS
============================================================ */
function ProjectsListPage({ projects, currentUser, teamMembers, openProject, openNewProject }) {
  const [filterStatus, setFilterStatus] = useState('todos');
  const visible = projects.filter((p) => canViewProject(p, currentUser));
  const filtered = filterStatus === 'todos' ? visible : visible.filter((p) => getProjectStatus(p) === filterStatus);
  const liderNome = (id) => teamMembers.find((m) => m.id === id)?.nome || '—';

  return (
    <div>
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold" style={{ color: THEME.primary }}>Projetos</h2>
          <p className="text-sm" style={{ color: THEME.inkSoft }}>Cadastro e acompanhamento dos projetos das unidades.</p>
        </div>
        {canCreateProject(currentUser) && (
          <button onClick={openNewProject} className="px-4 py-2 rounded-md text-sm font-medium text-white flex items-center gap-1.5" style={{ background: THEME.accent }}>
            <Plus size={16} />Novo projeto
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <Filter size={14} style={{ color: THEME.inkSoft }} />
        {['todos', 'nao_iniciado', 'em_andamento', 'concluido', 'atrasado'].map((s) => (
          <button key={s} onClick={() => setFilterStatus(s)}
            className="px-3 py-1 rounded-full text-xs font-medium font-display uppercase tracking-wide"
            style={{ background: filterStatus === s ? THEME.primary : '#fff', color: filterStatus === s ? '#fff' : THEME.inkSoft, border: `1px solid ${THEME.border}` }}>
            {s === 'todos' ? 'Todos' : PROJECT_STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? <EmptyState icon={FolderKanban} text="Nenhum projeto encontrado para este filtro." /> : (
        <div className="grid md:grid-cols-2 gap-4">
          {filtered.map((p) => (
            <div key={p.id} onClick={() => openProject(p.id)} className="bg-white rounded-lg border p-4 cursor-pointer hover:shadow-md transition-shadow" style={{ borderColor: THEME.border }}>
              <div className="flex justify-between items-start mb-2">
                <h3 className="font-display font-semibold text-base pr-2" style={{ color: THEME.primary }}>{p.nome}</h3>
                <ProjectStatusSelo project={p} />
              </div>
              <p className="text-sm mb-3" style={{ color: THEME.inkSoft }}>{p.descricao}</p>
              <div className="flex items-center gap-3 text-xs mb-3" style={{ color: THEME.inkSoft }}>
                <span className="flex items-center gap-1"><Building2 size={12} />{p.unidade}</span>
                <span className="flex items-center gap-1"><Briefcase size={12} />{liderNome(p.liderId)}</span>
                <span className="flex items-center gap-1 font-numeric"><Calendar size={12} />{fmtDateBR(p.dataInicio)} → {fmtDateBR(p.dataPrevisaoFim)}</span>
              </div>
              <ProgressBar value={getProjectProgress(p)} color={progressColor(getProjectProgress(p))} />
              <div className="flex justify-between mt-2 text-xs font-mono" style={{ color: THEME.inkSoft }}>
                <span>{getProjectProgress(p)}% concluído</span>
                <span>{fmtMoney(getRealizado(p))} / {fmtMoney(p.orcamentoPrevisto)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   FORMULÁRIO DE PROJETO (criar / editar)
============================================================ */
const PMBOK_TEMPLATE = ['Iniciação', 'Planejamento', 'Execução', 'Monitoramento e Controle', 'Encerramento'];

function ProjectForm({ initial, teamMembers, onSave, onClose }) {
  const lideres = teamMembers.filter((m) => m.perfil === 'lider' || m.perfil === 'admin');
  const [form, setForm] = useState(initial || {
    nome: '', descricao: '', unidade: '', liderId: lideres[0]?.id || '',
    equipeIds: [], stakeholderIds: [], dataInicio: todayStr(), dataPrevisaoFim: '', orcamentoPrevisto: '',
    usarTemplate: true,
  });
  const [error, setError] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleIn = (k, id) => setForm((f) => ({ ...f, [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id] }));

  const submit = () => {
    if (!form.nome.trim() || !form.dataInicio || !form.dataPrevisaoFim || !form.liderId) { setError('Preencha nome, líder e datas do projeto.'); return; }
    if (toDate(form.dataPrevisaoFim) < toDate(form.dataInicio)) { setError('A data prevista de finalização não pode ser anterior ao início.'); return; }
    if (initial) {
      onSave({ ...initial, ...form, orcamentoPrevisto: Number(form.orcamentoPrevisto) || 0 });
      return;
    }
    let etapasIniciais = [];
    if (form.usarTemplate) {
      const total = diffDays(form.dataInicio, form.dataPrevisaoFim) || 5;
      const passo = Math.max(1, Math.floor(total / 5));
      let cursor = form.dataInicio;
      etapasIniciais = PMBOK_TEMPLATE.map((nome, i) => {
        const inicio = cursor;
        const fimDate = new Date(toDate(inicio).getTime() + passo * 86400000);
        const fim = i === 4 ? form.dataPrevisaoFim : fimDate.toISOString().slice(0, 10);
        cursor = fim;
        return { nome, dataInicio: inicio, dataFim: fim, status: 'nao_iniciada' };
      });
    }
    onSave({
      nome: form.nome, descricao: form.descricao, unidade: form.unidade,
      liderId: form.liderId, equipeIds: form.equipeIds, stakeholderIds: form.stakeholderIds,
      dataInicio: form.dataInicio, dataPrevisaoFim: form.dataPrevisaoFim,
      orcamentoPrevisto: Number(form.orcamentoPrevisto) || 0, etapasIniciais,
    });
  };

  return (
    <Modal title={initial ? 'Editar projeto' : 'Novo projeto'} onClose={onClose} wide>
      <div className="grid md:grid-cols-2 gap-x-4">
        <Field label="Nome do projeto" required><input className={inputCls} style={inputStyle} value={form.nome} onChange={(e) => set('nome', e.target.value)} /></Field>
        <Field label="Unidade / Cidade">
          <input className={inputCls} style={inputStyle} list="unidades-list" value={form.unidade} onChange={(e) => set('unidade', e.target.value)} placeholder="Ex: Caxias" />
          <datalist id="unidades-list">{UNIDADES.map((u) => <option key={u} value={u} />)}</datalist>
        </Field>
      </div>
      <Field label="Descrição"><textarea className={inputCls} style={inputStyle} rows={2} value={form.descricao} onChange={(e) => set('descricao', e.target.value)} /></Field>

      <div className="grid md:grid-cols-3 gap-x-4">
        <Field label="Data de início" required><input type="date" className={inputCls} style={inputStyle} value={form.dataInicio} onChange={(e) => set('dataInicio', e.target.value)} /></Field>
        <Field label="Previsão de finalização" required><input type="date" className={inputCls} style={inputStyle} value={form.dataPrevisaoFim} onChange={(e) => set('dataPrevisaoFim', e.target.value)} /></Field>
        <Field label="Orçamento previsto (R$)" required><input type="number" min="0" step="0.01" className={inputCls} style={inputStyle} value={form.orcamentoPrevisto} onChange={(e) => set('orcamentoPrevisto', e.target.value)} /></Field>
      </div>

      <Field label="Líder do projeto" required>
        <select className={inputCls} style={inputStyle} value={form.liderId} onChange={(e) => set('liderId', e.target.value)}>
          <option value="">Selecione...</option>
          {lideres.map((m) => <option key={m.id} value={m.id}>{m.nome} ({PERFIL_LABEL[m.perfil]})</option>)}
        </select>
      </Field>

      <div className="grid md:grid-cols-2 gap-x-4">
        <Field label="Equipe do projeto" hint="Quem vai executar as tarefas.">
          <div className="border rounded-md max-h-32 overflow-y-auto scrollbar-thin p-2" style={{ borderColor: THEME.border }}>
            {teamMembers.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm py-0.5">
                <input type="checkbox" checked={form.equipeIds.includes(m.id)} onChange={() => toggleIn('equipeIds', m.id)} />{m.nome}
              </label>
            ))}
          </div>
        </Field>
        <Field label="Stakeholders" hint="Stakeholders já visualizam todos os projetos; aqui você só destaca quem são os interessados diretos deste projeto.">
          <div className="border rounded-md max-h-32 overflow-y-auto scrollbar-thin p-2" style={{ borderColor: THEME.border }}>
            {teamMembers.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm py-0.5">
                <input type="checkbox" checked={form.stakeholderIds.includes(m.id)} onChange={() => toggleIn('stakeholderIds', m.id)} />{m.nome}
              </label>
            ))}
          </div>
        </Field>
      </div>

      {!initial && (
        <label className="flex items-center gap-2 text-sm mt-1 mb-2">
          <input type="checkbox" checked={form.usarTemplate} onChange={(e) => set('usarTemplate', e.target.checked)} />
          Criar automaticamente as 5 etapas padrão do PMBOK (Iniciação, Planejamento, Execução, Monitoramento e Controle, Encerramento)
        </label>
      )}

      {error && <p className="text-sm mb-3 flex items-center gap-1" style={{ color: THEME.danger }}><AlertCircle size={14} />{error}</p>}
      <div className="flex justify-end gap-2 mt-2">
        <button onClick={onClose} className="px-4 py-2 text-sm rounded-md font-medium" style={{ color: THEME.inkSoft }}>Cancelar</button>
        <button onClick={submit} className="px-4 py-2 text-sm rounded-md font-medium text-white flex items-center gap-1.5" style={{ background: THEME.primary }}><Save size={14} />Salvar projeto</button>
      </div>
    </Modal>
  );
}

/* ============================================================
   ETAPAS & TAREFAS
============================================================ */
function EtapaForm({ initial, onSave, onClose }) {
  const [form, setForm] = useState(initial || { nome: '', dataInicio: todayStr(), dataFim: todayStr(), status: 'nao_iniciada' });
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <Modal title={initial ? 'Editar etapa' : 'Nova etapa'} onClose={onClose}>
      <Field label="Nome da etapa" required><input className={inputCls} style={inputStyle} value={form.nome} onChange={(e) => set('nome', e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Início" required><input type="date" className={inputCls} style={inputStyle} value={form.dataInicio} onChange={(e) => set('dataInicio', e.target.value)} /></Field>
        <Field label="Fim previsto" required><input type="date" className={inputCls} style={inputStyle} value={form.dataFim} onChange={(e) => set('dataFim', e.target.value)} /></Field>
      </div>
      <Field label="Status">
        <select className={inputCls} style={inputStyle} value={form.status} onChange={(e) => set('status', e.target.value)}>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <div className="flex justify-end gap-2 mt-2">
        <button onClick={onClose} className="px-4 py-2 text-sm rounded-md font-medium" style={{ color: THEME.inkSoft }}>Cancelar</button>
        <button onClick={() => form.nome.trim() && onSave({ ...form })} className="px-4 py-2 text-sm rounded-md font-medium text-white" style={{ background: THEME.primary }}>Salvar</button>
      </div>
    </Modal>
  );
}

function TarefaForm({ initial, equipe, allTarefas, onSave, onClose }) {
  const [form, setForm] = useState(
    initial ? { ...initial, dependeDeIds: initial.dependeDeIds || [] }
            : { nome: '', responsavelId: equipe[0]?.id || '', dataInicio: todayStr(), dataFim: todayStr(), status: 'nao_iniciada', progresso: 0, dependeDeIds: [] }
  );
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleDep = (id) => setForm((f) => ({ ...f, dependeDeIds: f.dependeDeIds.includes(id) ? f.dependeDeIds.filter((x) => x !== id) : [...f.dependeDeIds, id] }));
  return (
    <Modal title={initial ? 'Editar tarefa' : 'Nova tarefa'} onClose={onClose}>
      <Field label="Descrição da tarefa" required><input className={inputCls} style={inputStyle} value={form.nome} onChange={(e) => set('nome', e.target.value)} /></Field>
      <Field label="Responsável" required>
        <select className={inputCls} style={inputStyle} value={form.responsavelId} onChange={(e) => set('responsavelId', e.target.value)}>
          {equipe.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Início" required><input type="date" className={inputCls} style={inputStyle} value={form.dataInicio} onChange={(e) => set('dataInicio', e.target.value)} /></Field>
        <Field label="Fim previsto" required><input type="date" className={inputCls} style={inputStyle} value={form.dataFim} onChange={(e) => set('dataFim', e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Status">
          <select className={inputCls} style={inputStyle} value={form.status} onChange={(e) => set('status', e.target.value)}>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Progresso (%)"><input type="number" min="0" max="100" className={inputCls} style={inputStyle} value={form.progresso} onChange={(e) => set('progresso', clamp(Number(e.target.value), 0, 100))} /></Field>
      </div>
      <Field label="Depende de (predecessoras)" hint="Esta tarefa fica sinalizada se avançar antes que as marcadas abaixo sejam concluídas.">
        <div className="border rounded-md max-h-32 overflow-y-auto scrollbar-thin p-2" style={{ borderColor: THEME.border }}>
          {(!allTarefas || allTarefas.length === 0) ? (
            <p className="text-xs" style={{ color: THEME.inkSoft }}>Nenhuma outra tarefa disponível ainda.</p>
          ) : allTarefas.map(({ etapaNome, tarefa: t2 }) => (
            <label key={t2.id} className="flex items-center gap-2 text-sm py-0.5">
              <input type="checkbox" checked={form.dependeDeIds.includes(t2.id)} onChange={() => toggleDep(t2.id)} />
              <span className="truncate">{t2.nome} <span className="text-xs" style={{ color: THEME.inkSoft }}>· {etapaNome}</span></span>
            </label>
          ))}
        </div>
      </Field>
      <div className="flex justify-end gap-2 mt-2">
        <button onClick={onClose} className="px-4 py-2 text-sm rounded-md font-medium" style={{ color: THEME.inkSoft }}>Cancelar</button>
        <button onClick={() => form.nome.trim() && onSave({ ...form })} className="px-4 py-2 text-sm rounded-md font-medium text-white" style={{ background: THEME.primary }}>Salvar</button>
      </div>
    </Modal>
  );
}

function StagesTasksTab({ project, onChanged, currentUser, teamMembers }) {
  const podeEditarEstrutura = canEditStructure(project, currentUser);
  const [etapaForm, setEtapaForm] = useState(null);
  const [tarefaCtx, setTarefaCtx] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const equipeDoProjeto = teamMembers.filter((m) => project.equipeIds.includes(m.id) || m.id === project.liderId);

  const saveEtapa = async (etapa) => {
    try {
      if (etapa.id) await api.atualizarEtapa(etapa.id, etapa);
      else await api.criarEtapa(project.id, etapa);
      await onChanged();
    } catch (err) { alert(err.message); }
    finally { setEtapaForm(null); }
  };
  const deleteEtapa = async (id) => {
    try { await api.removerEtapa(id); await onChanged(); }
    catch (err) { alert(err.message); }
    finally { setConfirmDel(null); }
  };
  const saveTarefa = async (etapaId, tarefa) => {
    try {
      if (tarefa.id) await api.atualizarTarefa(tarefa.id, tarefa);
      else await api.criarTarefa(etapaId, tarefa);
      await onChanged();
    } catch (err) { alert(err.message); }
    finally { setTarefaCtx(null); }
  };
  const deleteTarefa = async (etapaId, tarefaId) => {
    try { await api.removerTarefa(tarefaId); await onChanged(); }
    catch (err) { alert(err.message); }
    finally { setConfirmDel(null); }
  };
  const quickUpdate = async (etapaId, tarefa, patch) => {
    try {
      await api.atualizarProgressoTarefa(tarefa.id, patch.status ?? tarefa.status, patch.progresso ?? tarefa.progresso);
      await onChanged();
    } catch (err) { alert(err.message); }
  };

  return (
    <div>
      {podeEditarEstrutura && (
        <button onClick={() => setEtapaForm({ mode: 'new' })} className="mb-4 px-3 py-2 rounded-md text-sm font-medium text-white flex items-center gap-1.5" style={{ background: THEME.accent }}>
          <Plus size={15} />Nova etapa
        </button>
      )}
      {project.etapas.length === 0 ? <EmptyState icon={ListChecks} text="Nenhuma etapa cadastrada ainda." /> : (
        <div className="space-y-4">
          {project.etapas.map((etapa) => (
            <div key={etapa.id} className="bg-white rounded-lg border" style={{ borderColor: THEME.border }}>
              <div className="flex items-center justify-between p-3 border-b" style={{ borderColor: THEME.border }}>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="font-display font-semibold text-sm" style={{ color: THEME.primary }}>{etapa.nome}</h4>
                  <EtapaStatusSelo etapa={etapa} />
                  <span className="text-xs font-numeric" style={{ color: THEME.inkSoft }}>{fmtDateBR(etapa.dataInicio)} → {fmtDateBR(etapa.dataFim)}</span>
                </div>
                {podeEditarEstrutura && (
                  <div className="flex items-center gap-1">
                    <button onClick={() => setEtapaForm({ mode: 'edit', etapa })} className="p-1.5 rounded hover:bg-gray-100"><Pencil size={13} style={{ color: THEME.inkSoft }} /></button>
                    <button onClick={() => setConfirmDel({ type: 'etapa', etapa })} className="p-1.5 rounded hover:bg-gray-100"><Trash2 size={13} style={{ color: THEME.danger }} /></button>
                  </div>
                )}
              </div>
              <div className="px-3 pt-2"><ProgressBar value={getEtapaProgress(etapa)} color={progressColor(getEtapaProgress(etapa))} /></div>
              <div className="p-3">
                {etapa.tarefas.length === 0 ? (
                  <p className="text-xs py-2" style={{ color: THEME.inkSoft }}>Sem tarefas nesta etapa.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead><tr className="text-left">{['Tarefa', 'Responsável', 'Prazo', 'Status', 'Progresso', ''].map((h) => <th key={h} className="py-1 font-display text-xs uppercase tracking-wide" style={{ color: THEME.inkSoft }}>{h}</th>)}</tr></thead>
                    <tbody>
                      {etapa.tarefas.map((t) => {
                        const podeFull = isAdmin(currentUser) || isLiderOf(project, currentUser);
                        const podeRapido = canEditTask(t, project, currentUser);
                        const resp = teamMembers.find((m) => m.id === t.responsavelId);
                        return (
                          <tr key={t.id} className="border-t" style={{ borderColor: THEME.border }}>
                            <td className="py-2 pr-2">
                              <div className="flex items-center gap-1.5">
                                <span>{t.nome}</span>
                                {(t.dependeDeIds && t.dependeDeIds.length > 0) && (
                                  <span title={`Depende de: ${t.dependeDeIds.map((id) => getTarefaById(project, id)?.nome).filter(Boolean).join(', ')}`}>
                                    <Link2 size={12} style={{ color: THEME.inkSoft }} />
                                  </span>
                                )}
                                {dependenciasPendentes(t, project).length > 0 && t.status !== 'nao_iniciada' && (
                                  <span title={`Aguardando conclusão de: ${dependenciasPendentes(t, project).map((d) => d.nome).join(', ')}`}>
                                    <AlertTriangle size={12} style={{ color: THEME.warning }} />
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 pr-2" style={{ color: THEME.inkSoft }}>{resp?.nome || '—'}</td>
                            <td className="py-2 pr-2 font-numeric text-xs" style={{ color: isAtrasada(t) ? THEME.danger : THEME.inkSoft }}>{fmtDateBR(t.dataFim)}</td>
                            <td className="py-2 pr-2">
                              {podeFull ? (
                                <select className="text-xs rounded border px-1 py-0.5" style={{ borderColor: THEME.border }} value={t.status} onChange={(e) => quickUpdate(etapa.id, t, { status: e.target.value })}>
                                  {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                </select>
                              ) : podeRapido ? (
                                <select className="text-xs rounded border px-1 py-0.5" style={{ borderColor: THEME.border }} value={t.status} onChange={(e) => quickUpdate(etapa.id, t, { status: e.target.value })}>
                                  {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                </select>
                              ) : <Selo color={isAtrasada(t) ? THEME.danger : STATUS_COLOR[t.status]}>{isAtrasada(t) ? 'Atrasada' : STATUS_LABEL[t.status]}</Selo>}
                            </td>
                            <td className="py-2 pr-2 w-28">
                              {podeRapido ? (
                                <input type="number" min="0" max="100" value={t.progresso} onChange={(e) => quickUpdate(etapa.id, t, { progresso: clamp(Number(e.target.value), 0, 100) })} className="w-16 text-xs rounded border px-1 py-0.5 font-mono" style={{ borderColor: THEME.border }} />
                              ) : <span className="font-mono text-xs">{t.progresso}%</span>}
                            </td>
                            <td className="py-2 text-right whitespace-nowrap">
                              {podeFull && (
                                <>
                                  <button onClick={() => setTarefaCtx({ mode: 'edit', etapaId: etapa.id, tarefa: t })} className="p-1 rounded hover:bg-gray-100 mr-1"><Pencil size={12} style={{ color: THEME.inkSoft }} /></button>
                                  <button onClick={() => setConfirmDel({ type: 'tarefa', etapaId: etapa.id, tarefa: t })} className="p-1 rounded hover:bg-gray-100"><Trash2 size={12} style={{ color: THEME.danger }} /></button>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {podeEditarEstrutura && (
                  <button onClick={() => setTarefaCtx({ mode: 'new', etapaId: etapa.id })} className="mt-2 text-xs font-medium flex items-center gap-1" style={{ color: THEME.primary }}>
                    <Plus size={12} />Adicionar tarefa
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {etapaForm && <EtapaForm initial={etapaForm.mode === 'edit' ? etapaForm.etapa : null} onSave={saveEtapa} onClose={() => setEtapaForm(null)} />}
      {tarefaCtx && (
        <TarefaForm
          initial={tarefaCtx.mode === 'edit' ? tarefaCtx.tarefa : null}
          equipe={equipeDoProjeto.length ? equipeDoProjeto : teamMembers}
          allTarefas={getAllTarefas(project).filter(({ tarefa: t2 }) =>
            t2.id !== tarefaCtx.tarefa?.id && !(tarefaCtx.tarefa && (t2.dependeDeIds || []).includes(tarefaCtx.tarefa.id))
          )}
          onSave={(t) => saveTarefa(tarefaCtx.etapaId, t)}
          onClose={() => setTarefaCtx(null)}
        />
      )}
      {confirmDel && (
        <Modal title="Confirmar exclusão" onClose={() => setConfirmDel(null)}>
          <p className="text-sm mb-4">Tem certeza que deseja excluir {confirmDel.type === 'etapa' ? `a etapa "${confirmDel.etapa.nome}" e todas as suas tarefas` : `a tarefa "${confirmDel.tarefa.nome}"`}?</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfirmDel(null)} className="px-4 py-2 text-sm rounded-md" style={{ color: THEME.inkSoft }}>Cancelar</button>
            <button onClick={() => confirmDel.type === 'etapa' ? deleteEtapa(confirmDel.etapa.id) : deleteTarefa(confirmDel.etapaId, confirmDel.tarefa.id)} className="px-4 py-2 text-sm rounded-md text-white" style={{ background: THEME.danger }}>Excluir</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ============================================================
   ORÇAMENTO
============================================================ */
function LancamentoForm({ onSave, onClose }) {
  const [form, setForm] = useState({ data: todayStr(), descricao: '', valor: '' });
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <Modal title="Novo lançamento de custo" onClose={onClose}>
      <Field label="Descrição" required><input className={inputCls} style={inputStyle} value={form.descricao} onChange={(e) => set('descricao', e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Data" required><input type="date" className={inputCls} style={inputStyle} value={form.data} onChange={(e) => set('data', e.target.value)} /></Field>
        <Field label="Valor (R$)" required><input type="number" min="0" step="0.01" className={inputCls} style={inputStyle} value={form.valor} onChange={(e) => set('valor', e.target.value)} /></Field>
      </div>
      <div className="flex justify-end gap-2 mt-2">
        <button onClick={onClose} className="px-4 py-2 text-sm rounded-md font-medium" style={{ color: THEME.inkSoft }}>Cancelar</button>
        <button onClick={() => form.descricao.trim() && form.valor && onSave({ ...form, valor: Number(form.valor) })} className="px-4 py-2 text-sm rounded-md font-medium text-white" style={{ background: THEME.primary }}>Salvar</button>
      </div>
    </Modal>
  );
}

function BudgetTab({ project, onChanged, currentUser }) {
  const podeEditar = canEditStructure(project, currentUser);
  const [formOpen, setFormOpen] = useState(false);
  const realizado = getRealizado(project);
  const previsto = project.orcamentoPrevisto;
  const desvio = previsto ? ((realizado - previsto) / previsto) * 100 : 0;
  const pct = previsto ? clamp((realizado / previsto) * 100, 0, 999) : 0;

  const addLancamento = async (l) => {
    try { await api.criarLancamento(project.id, l); await onChanged(); }
    catch (err) { alert(err.message); }
    finally { setFormOpen(false); }
  };
  const removeLancamento = async (id) => {
    try { await api.removerLancamento(id); await onChanged(); }
    catch (err) { alert(err.message); }
  };

  return (
    <div>
      <div className="grid md:grid-cols-3 gap-4 mb-5">
        <KpiCard label="Previsto" value={fmtMoney(previsto)} color={THEME.inkSoft} icon={Wallet} />
        <KpiCard label="Realizado" value={fmtMoney(realizado)} sub={`${pct.toFixed(0)}% do previsto`} color={desvio > 0 ? THEME.danger : THEME.success} icon={DollarSign} />
        <KpiCard label="Desvio" value={`${desvio >= 0 ? '+' : ''}${desvio.toFixed(1)}%`} color={desvio > 0 ? THEME.danger : THEME.success} icon={desvio > 0 ? TrendingUp : TrendingDown} />
      </div>
      <div className="mb-5"><ProgressBar value={pct} color={pct > 100 ? THEME.danger : THEME.primary} /></div>

      <div className="flex items-center justify-between mb-3">
        <h3 className="font-display text-sm uppercase tracking-wide" style={{ color: THEME.inkSoft }}>Lançamentos de custo</h3>
        {podeEditar && <button onClick={() => setFormOpen(true)} className="px-3 py-1.5 rounded-md text-xs font-medium text-white flex items-center gap-1" style={{ background: THEME.accent }}><Plus size={13} />Novo lançamento</button>}
      </div>
      {project.lancamentos.length === 0 ? <EmptyState icon={DollarSign} text="Nenhum lançamento registrado." /> : (
        <div className="bg-white rounded-lg border overflow-hidden" style={{ borderColor: THEME.border }}>
          <table className="w-full text-sm">
            <thead><tr style={{ background: '#FAF9F7' }}>{['Data', 'Descrição', 'Valor', ''].map((h) => <th key={h} className="text-left px-3 py-2 font-display text-xs uppercase tracking-wide" style={{ color: THEME.inkSoft }}>{h}</th>)}</tr></thead>
            <tbody>
              {project.lancamentos.map((l) => (
                <tr key={l.id} className="border-t" style={{ borderColor: THEME.border }}>
                  <td className="px-3 py-2 font-numeric text-xs">{fmtDateBR(l.data)}</td>
                  <td className="px-3 py-2">{l.descricao}</td>
                  <td className="px-3 py-2 font-mono">{fmtMoney(l.valor)}</td>
                  <td className="px-3 py-2 text-right">{podeEditar && <button onClick={() => removeLancamento(l.id)}><Trash2 size={13} style={{ color: THEME.danger }} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {formOpen && <LancamentoForm onSave={addLancamento} onClose={() => setFormOpen(false)} />}
    </div>
  );
}

/* ============================================================
   GANTT
============================================================ */
function GanttChart({ project }) {
  const allDates = [];
  project.etapas.forEach((e) => { allDates.push(e.dataInicio, e.dataFim); e.tarefas.forEach((t) => allDates.push(t.dataInicio, t.dataFim)); });
  if (allDates.length === 0) return <EmptyState icon={Calendar} text="Cadastre etapas com datas para visualizar o Gantt." />;
  const minDate = allDates.reduce((a, b) => (a < b ? a : b));
  const maxDate = allDates.reduce((a, b) => (a > b ? a : b));
  const totalDays = Math.max(diffDays(minDate, maxDate), 1) + 4;
  const pxPerDay = clamp(900 / totalDays, 4, 22);
  const totalWidth = totalDays * pxPerDay;
  const offset = (d) => diffDays(minDate, d) * pxPerDay;
  const today = todayStr();
  const todayOffset = (today >= minDate && today <= maxDate) ? offset(today) : null;
  const HEADER_H = 28;
  const ROW_H = 36;

  const months = [];
  let cursor = new Date(toDate(minDate).getFullYear(), toDate(minDate).getMonth(), 1);
  const end = toDate(maxDate);
  while (cursor <= end) { months.push(new Date(cursor)); cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1); }

  // Posição (índice de linha) de cada tarefa, para desenhar as linhas de dependência entre elas
  const taskRowIndex = {};
  let rowCounter = -1;
  project.etapas.forEach((e) => { rowCounter++; e.tarefas.forEach((t) => { rowCounter++; taskRowIndex[t.id] = rowCounter; }); });
  const totalRows = rowCounter + 1;
  const rowCenterY = (idx) => idx * ROW_H + ROW_H / 2;

  const links = [];
  project.etapas.forEach((e) => e.tarefas.forEach((t) => {
    (t.dependeDeIds || []).forEach((depId) => {
      const pred = getTarefaById(project, depId);
      if (!pred || taskRowIndex[depId] === undefined) return;
      links.push({ pred, succ: t, predRow: taskRowIndex[depId], succRow: taskRowIndex[t.id] });
    });
  }));

  const Row = ({ label, left, width, color, fill, sub, indent }) => (
    <div className="flex items-stretch border-t" style={{ borderColor: '#ECEAE7' }}>
      <div className="sticky left-0 bg-white z-10 px-2 py-2 text-xs flex items-center" style={{ width: 200, paddingLeft: indent ? 26 : 10, color: indent ? THEME.inkSoft : THEME.ink, fontWeight: indent ? 400 : 600, borderRight: `1px solid ${THEME.border}` }}>
        <span className="truncate">{label}</span>
      </div>
      <div className="relative py-2" style={{ width: totalWidth, minWidth: totalWidth, height: ROW_H }}>
        <div className="absolute rounded h-4 top-1/2 -translate-y-1/2" style={{ left, width: Math.max(width, 6), background: `${color}30`, border: `1.5px solid ${color}` }}>
          {fill !== undefined && <div className="h-full rounded-l" style={{ width: `${fill}%`, background: color }} />}
        </div>
        {sub !== undefined && <span className="absolute text-xs font-mono top-1/2 -translate-y-1/2" style={{ left: left + Math.max(width, 6) + 6, color: THEME.inkSoft }}>{sub}%</span>}
      </div>
    </div>
  );

  return (
    <div>
      <div className="bg-white rounded-lg border overflow-x-auto scrollbar-thin" style={{ borderColor: THEME.border }}>
        <div className="relative" style={{ width: 200 + totalWidth }}>
          <div className="flex items-stretch sticky top-0 bg-white z-20" style={{ borderBottom: `1px solid ${THEME.border}` }}>
            <div className="sticky left-0 bg-white z-30 px-2 py-2 text-xs font-display uppercase tracking-wide" style={{ width: 200, color: THEME.inkSoft, borderRight: `1px solid ${THEME.border}` }}>Etapa / Tarefa</div>
            <div className="relative" style={{ width: totalWidth, minWidth: totalWidth, height: HEADER_H }}>
              {months.map((m, i) => (
                <span key={i} className="absolute text-xs font-numeric top-1/2 -translate-y-1/2" style={{ left: offset(m.toISOString().slice(0, 10)) + 4, color: THEME.inkSoft }}>{fmtMonthBR(m)}</span>
              ))}
              {todayOffset !== null && <div className="absolute top-0 bottom-0 w-px" style={{ left: todayOffset, background: THEME.accent }} />}
            </div>
          </div>
          {project.etapas.map((e) => (
            <React.Fragment key={e.id}>
              <Row label={e.nome} left={offset(e.dataInicio)} width={offset(e.dataFim) - offset(e.dataInicio)} color={isAtrasada(e) ? THEME.danger : STATUS_COLOR[e.status]} fill={getEtapaProgress(e)} sub={getEtapaProgress(e)} />
              {e.tarefas.map((t) => (
                <Row key={t.id} indent label={t.nome} left={offset(t.dataInicio)} width={offset(t.dataFim) - offset(t.dataInicio)} color={isAtrasada(t) ? THEME.danger : STATUS_COLOR[t.status]} fill={t.progresso} />
              ))}
            </React.Fragment>
          ))}
          {links.length > 0 && (
            <svg className="absolute pointer-events-none" style={{ left: 200, top: HEADER_H, width: totalWidth, height: totalRows * ROW_H }}>
              {links.map((link, i) => {
                const x1 = offset(link.pred.dataFim);
                const x2 = offset(link.succ.dataInicio);
                const y1 = rowCenterY(link.predRow);
                const y2 = rowCenterY(link.succRow);
                const midX = x1 + 14;
                const violado = link.pred.status !== 'concluida';
                const lineColor = violado ? THEME.warning : '#B9B6B2';
                return (
                  <g key={i}>
                    <path d={`M ${x1} ${y1} H ${midX} V ${y2} H ${x2 - 6}`} fill="none" stroke={lineColor} strokeWidth={violado ? 1.6 : 1.2} strokeDasharray={violado ? '4 3' : undefined} />
                    <path d={`M ${x2 - 7} ${y2 - 4} L ${x2} ${y2} L ${x2 - 7} ${y2 + 4} Z`} fill={lineColor} />
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </div>
      {links.length > 0 && (
        <div className="flex items-center gap-4 mt-2 text-xs" style={{ color: THEME.inkSoft }}>
          <span className="flex items-center gap-1.5"><span style={{ display: 'inline-block', width: 16, borderTop: '1.5px solid #B9B6B2' }} />Dependência cumprida</span>
          <span className="flex items-center gap-1.5"><span style={{ display: 'inline-block', width: 16, borderTop: `1.5px dashed ${THEME.warning}` }} />Aguardando predecessora</span>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   TIMELINE
============================================================ */
function TimelineTab({ project, teamMembers }) {
  if (project.etapas.length === 0) return <EmptyState icon={Calendar} text="Cadastre etapas para ver a timeline." />;
  const ordenadas = [...project.etapas].sort((a, b) => a.dataInicio.localeCompare(b.dataInicio));
  return (
    <div className="relative pl-8">
      <div className="absolute left-3 top-2 bottom-2 w-0.5" style={{ background: THEME.border }} />
      <div className="space-y-6">
        {ordenadas.map((e) => {
          const atrasada = isAtrasada(e);
          const color = atrasada ? THEME.danger : STATUS_COLOR[e.status];
          const Icon = e.status === 'concluida' ? CheckCircle2 : e.status === 'em_andamento' ? Clock : Circle;
          return (
            <div key={e.id} className="relative">
              <div className="absolute -left-8 top-0 w-6 h-6 rounded-full flex items-center justify-center bg-white border-2" style={{ borderColor: color }}>
                <Icon size={13} style={{ color }} className={e.status === 'em_andamento' ? 'pulse-dot' : ''} />
              </div>
              <div className="bg-white rounded-lg border p-3" style={{ borderColor: THEME.border }}>
                <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
                  <h4 className="font-display font-semibold text-sm" style={{ color: THEME.primary }}>{e.nome}</h4>
                  <EtapaStatusSelo etapa={e} />
                </div>
                <p className="text-xs font-numeric mb-2" style={{ color: THEME.inkSoft }}>{fmtDateBR(e.dataInicio)} → {fmtDateBR(e.dataFim)} · {getEtapaProgress(e)}% concluído</p>
                <ProgressBar value={getEtapaProgress(e)} color={progressColor(getEtapaProgress(e))} />
                {e.tarefas.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {e.tarefas.map((t) => {
                      const resp = teamMembers.find((m) => m.id === t.responsavelId);
                      const tColor = isAtrasada(t) ? THEME.danger : STATUS_COLOR[t.status];
                      return (
                        <li key={t.id} className="flex items-center gap-2 text-xs" style={{ color: THEME.inkSoft }}>
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: tColor }} />
                          <span className="flex-1 truncate">{t.nome}</span>
                          {(t.dependeDeIds && t.dependeDeIds.length > 0) && (
                            <span title={`Depende de: ${t.dependeDeIds.map((id) => getTarefaById(project, id)?.nome).filter(Boolean).join(', ')}`}>
                              <Link2 size={11} />
                            </span>
                          )}
                          {dependenciasPendentes(t, project).length > 0 && t.status !== 'nao_iniciada' && (
                            <span title="Predecessora ainda não concluída">
                              <AlertTriangle size={11} style={{ color: THEME.warning }} />
                            </span>
                          )}
                          <span>{resp?.nome?.split(' ')[0]}</span>
                          <span className="font-mono">{t.progresso}%</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================
   DETALHE DO PROJETO
============================================================ */
function ProjectDetail({ project, onChanged, teamMembers, currentUser, onBack, onEdit, onDelete }) {
  const [tab, setTab] = useState('visao');
  const lider = teamMembers.find((m) => m.id === project.liderId);
  const equipe = teamMembers.filter((m) => project.equipeIds.includes(m.id));
  const stakeholders = teamMembers.filter((m) => project.stakeholderIds.includes(m.id));
  const podeEditar = canEditStructure(project, currentUser);

  const TABS = [
    { id: 'visao', label: 'Visão Geral' },
    { id: 'etapas', label: 'Etapas & Tarefas' },
    { id: 'orcamento', label: 'Orçamento' },
    { id: 'gantt', label: 'Gantt' },
    { id: 'timeline', label: 'Timeline' },
  ];

  return (
    <div>
      <button onClick={onBack} className="flex items-center gap-1 text-sm mb-3 font-medium" style={{ color: THEME.inkSoft }}><ChevronLeft size={15} />Voltar para projetos</button>
      <div className="flex items-start justify-between flex-wrap gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-display text-2xl font-semibold" style={{ color: THEME.primary }}>{project.nome}</h2>
            <ProjectStatusSelo project={project} />
          </div>
          <p className="text-sm mt-1" style={{ color: THEME.inkSoft }}>{project.descricao}</p>
        </div>
        {isAdmin(currentUser) && (
          <div className="flex gap-2">
            <button onClick={onEdit} className="px-3 py-2 rounded-md text-sm font-medium flex items-center gap-1.5 border" style={{ borderColor: THEME.border, color: THEME.ink }}><Pencil size={14} />Editar</button>
            <button onClick={onDelete} className="px-3 py-2 rounded-md text-sm font-medium flex items-center gap-1.5 border" style={{ borderColor: THEME.border, color: THEME.danger }}><Trash2 size={14} />Excluir</button>
          </div>
        )}
      </div>

      <div className="flex gap-1 mb-4 border-b overflow-x-auto scrollbar-thin" style={{ borderColor: THEME.border }}>
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className="px-4 py-2 text-sm font-medium font-display whitespace-nowrap"
            style={{ color: tab === t.id ? THEME.primary : THEME.inkSoft, borderBottom: tab === t.id ? `2px solid ${THEME.accent}` : '2px solid transparent' }}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'visao' && (
        <div className="grid md:grid-cols-3 gap-4">
          <div className="md:col-span-2 space-y-4">
            <div className="bg-white rounded-lg border p-4" style={{ borderColor: THEME.border }}>
              <h3 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: THEME.inkSoft }}>Progresso geral</h3>
              <div className="flex items-center gap-4">
                <span className="font-numeric text-3xl font-bold">{getProjectProgress(project)}%</span>
                <div className="flex-1"><ProgressBar value={getProjectProgress(project)} color={progressColor(getProjectProgress(project))} /></div>
              </div>
              <div className="grid grid-cols-3 gap-3 mt-4 text-sm">
                <div><p className="text-xs font-display uppercase" style={{ color: THEME.inkSoft }}>Início</p><p className="font-numeric">{fmtDateBR(project.dataInicio)}</p></div>
                <div><p className="text-xs font-display uppercase" style={{ color: THEME.inkSoft }}>Previsão fim</p><p className="font-numeric">{fmtDateBR(project.dataPrevisaoFim)}</p></div>
                <div><p className="text-xs font-display uppercase" style={{ color: THEME.inkSoft }}>Unidade</p><p>{project.unidade || '—'}</p></div>
              </div>
            </div>
            <div className="bg-white rounded-lg border p-4" style={{ borderColor: THEME.border }}>
              <h3 className="font-display text-sm uppercase tracking-wide mb-3" style={{ color: THEME.inkSoft }}>Orçamento</h3>
              <div className="flex justify-between text-sm font-mono mb-1"><span>{fmtMoney(getRealizado(project))} realizado</span><span style={{ color: THEME.inkSoft }}>{fmtMoney(project.orcamentoPrevisto)} previsto</span></div>
              <ProgressBar value={project.orcamentoPrevisto ? (getRealizado(project) / project.orcamentoPrevisto) * 100 : 0} color={getRealizado(project) > project.orcamentoPrevisto ? THEME.danger : THEME.primary} />
            </div>
          </div>
          <div className="bg-white rounded-lg border p-4 space-y-4" style={{ borderColor: THEME.border }}>
            <div>
              <h3 className="font-display text-xs uppercase tracking-wide mb-2" style={{ color: THEME.inkSoft }}>Líder do projeto</h3>
              <p className="text-sm font-medium">{lider?.nome || '—'}</p>
              <p className="text-xs" style={{ color: THEME.inkSoft }}>{lider?.cargo}</p>
            </div>
            <div className="ticket-divider" />
            <div>
              <h3 className="font-display text-xs uppercase tracking-wide mb-2" style={{ color: THEME.inkSoft }}>Equipe ({equipe.length})</h3>
              {equipe.length === 0 ? <p className="text-xs" style={{ color: THEME.inkSoft }}>Nenhum membro alocado.</p> : equipe.map((m) => <p key={m.id} className="text-sm">{m.nome}</p>)}
            </div>
            <div className="ticket-divider" />
            <div>
              <h3 className="font-display text-xs uppercase tracking-wide mb-2" style={{ color: THEME.inkSoft }}>Stakeholders ({stakeholders.length})</h3>
              {stakeholders.length === 0 ? <p className="text-xs" style={{ color: THEME.inkSoft }}>Nenhum stakeholder.</p> : stakeholders.map((m) => <p key={m.id} className="text-sm">{m.nome}</p>)}
            </div>
          </div>
        </div>
      )}
      {tab === 'etapas' && <StagesTasksTab project={project} onChanged={onChanged} currentUser={currentUser} teamMembers={teamMembers} />}
      {tab === 'orcamento' && <BudgetTab project={project} onChanged={onChanged} currentUser={currentUser} />}
      {tab === 'gantt' && <GanttChart project={project} />}
      {tab === 'timeline' && <TimelineTab project={project} teamMembers={teamMembers} />}
    </div>
  );
}

/* ============================================================
   APP PRINCIPAL
============================================================ */
export default function App() {
  const [session, setSession] = useState(undefined); // undefined = ainda não sabemos
  const [currentUser, setCurrentUser] = useState(null); // linha de "equipe" da pessoa logada
  const [teamMembers, setTeamMembers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [carregandoDados, setCarregandoDados] = useState(false);
  const [erroCarregamento, setErroCarregamento] = useState('');

  const [page, setPage] = useState('dashboard');
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [projectFormOpen, setProjectFormOpen] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState(null);

  // Sessão do Supabase Auth
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const refreshAll = async () => {
    setErroCarregamento('');
    try {
      const [perfil, dados] = await Promise.all([api.fetchMeuPerfil(), api.fetchAll()]);
      setCurrentUser(perfil);
      setTeamMembers(dados.teamMembers);
      setProjects(dados.projects);
    } catch (err) {
      setErroCarregamento(err.message);
    }
  };

  // Quando o login muda, recarrega tudo
  useEffect(() => {
    if (!session) return;
    setCarregandoDados(true);
    refreshAll().finally(() => setCarregandoDados(false));
  }, [session]);

  const selectedProject = projects.find((p) => p.id === selectedProjectId);

  const goToProject = (id) => { setSelectedProjectId(id); setPage('projectDetail'); };

  const saveProject = async (proj) => {
    try {
      if (proj.id) await api.atualizarProjeto(proj.id, proj);
      else await api.criarProjeto(proj);
      await refreshAll();
      setProjectFormOpen(false); setEditingProject(null);
    } catch (err) { alert(err.message); }
  };
  const deleteProject = async (id) => {
    try {
      await api.removerProjeto(id);
      await refreshAll();
    } catch (err) { alert(err.message); }
    finally {
      setConfirmDeleteProject(null);
      if (selectedProjectId === id) { setSelectedProjectId(null); setPage('projects'); }
    }
  };
  const sair = () => supabase.auth.signOut();

  const NAV = [
    { id: 'dashboard', label: 'Visão Geral', icon: LayoutDashboard },
    { id: 'projects', label: 'Projetos', icon: FolderKanban },
    { id: 'teams', label: 'Equipes', icon: Users },
  ];

  // --- Telas de carregamento / login ---
  if (!supabaseConfigured) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center" style={{ background: THEME.bg, color: THEME.ink }}>
        <div>
          <p className="font-display text-lg font-bold mb-2" style={{ color: THEME.danger }}>Configuração ausente</p>
          <p className="text-sm" style={{ color: THEME.inkSoft }}>
            As variáveis <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> não foram definidas.
            Configure-as nas variáveis de ambiente do Cloudflare Pages e publique novamente.
          </p>
        </div>
      </div>
    );
  }
  if (session === undefined) {
    return <div className="min-h-screen flex items-center justify-center" style={{ background: THEME.bg, color: THEME.inkSoft }}>Carregando...</div>;
  }
  if (!session) {
    return <Login />;
  }
  if (carregandoDados || !currentUser) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3" style={{ background: THEME.bg, color: THEME.inkSoft }}>
        <img src="/logo-brave.png" alt="Brave" className="w-10 h-10" />
        <p className="text-sm">{erroCarregamento ? erroCarregamento : 'Carregando seus dados...'}</p>
      </div>
    );
  }

  const RoleIcon = PERFIL_ICON[currentUser.perfil] || Shield;

  return (
    <div className="font-body flex min-h-screen" style={{ background: THEME.bg, color: THEME.ink }}>
      <aside className="hidden md:flex flex-col w-56 shrink-0 border-r" style={{ borderColor: THEME.border, background: THEME.surface }}>
        <div className="px-5 py-5 border-b flex items-center gap-3" style={{ borderColor: THEME.border }}>
          <img src="/logo-brave.png" alt="Brave" className="w-9 h-9 shrink-0" />
          <div>
            <p className="font-display text-lg font-extrabold leading-tight" style={{ color: THEME.primary }}>Brave<span style={{ color: THEME.accent }}> Projetos</span></p>
            <p className="text-xs" style={{ color: THEME.inkSoft }}>Gestão de Projetos · PMBOK</p>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {NAV.map((n) => (
            <button key={n.id} onClick={() => { setPage(n.id); setSelectedProjectId(null); }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm font-medium text-left"
              style={{ background: page === n.id ? `${THEME.primary}10` : 'transparent', color: page === n.id ? THEME.primary : THEME.inkSoft }}>
              <n.icon size={16} />{n.label}
            </button>
          ))}
        </nav>
        <button onClick={sair} className="m-3 flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium" style={{ color: THEME.inkSoft }}>
          <LogOut size={13} />Sair
        </button>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="flex items-center justify-between px-4 md:px-6 py-3 border-b" style={{ borderColor: THEME.border, background: THEME.surface }}>
          <div className="md:hidden flex items-center gap-2">
            <img src="/logo-brave.png" alt="Brave" className="w-6 h-6" />
            <p className="font-display font-extrabold text-sm leading-none" style={{ color: THEME.primary }}>Brave<span style={{ color: THEME.accent }}> Projetos</span></p>
          </div>
          <div className="flex md:hidden gap-1">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => { setPage(n.id); setSelectedProjectId(null); }} className="p-2 rounded" style={{ background: page === n.id ? `${THEME.primary}10` : 'transparent', color: page === n.id ? THEME.primary : THEME.inkSoft }}>
                <n.icon size={16} />
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <div className="crachá flex items-center gap-2 rounded-md pl-2 pr-3 py-1" style={{ background: '#FAF9F7' }}>
              <RoleIcon size={14} style={{ color: THEME.primary }} />
              <span className="text-xs font-medium" style={{ color: THEME.ink }}>{currentUser.nome} — {PERFIL_LABEL[currentUser.perfil]}</span>
            </div>
            <button onClick={sair} className="md:hidden p-2 rounded" style={{ color: THEME.inkSoft }}><LogOut size={16} /></button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 overflow-y-auto">
          {page === 'dashboard' && <DashboardPage projects={projects} teamMembers={teamMembers} currentUser={currentUser} goToProject={goToProject} />}
          {page === 'teams' && <TeamsPage teamMembers={teamMembers} onChanged={refreshAll} currentUser={currentUser} />}
          {page === 'projects' && (
            <ProjectsListPage projects={projects} currentUser={currentUser} teamMembers={teamMembers}
              openProject={goToProject} openNewProject={() => { setEditingProject(null); setProjectFormOpen(true); }} />
          )}
          {page === 'projectDetail' && selectedProject && (
            <ProjectDetail
              project={selectedProject} onChanged={refreshAll} teamMembers={teamMembers} currentUser={currentUser}
              onBack={() => { setPage('projects'); setSelectedProjectId(null); }}
              onEdit={() => { setEditingProject(selectedProject); setProjectFormOpen(true); }}
              onDelete={() => setConfirmDeleteProject(selectedProject)}
            />
          )}
        </main>
      </div>

      {projectFormOpen && (
        <ProjectForm initial={editingProject} teamMembers={teamMembers} onSave={saveProject} onClose={() => { setProjectFormOpen(false); setEditingProject(null); }} />
      )}
      {confirmDeleteProject && (
        <Modal title="Excluir projeto" onClose={() => setConfirmDeleteProject(null)}>
          <p className="text-sm mb-4">Excluir definitivamente o projeto <strong>{confirmDeleteProject.nome}</strong>? Esta ação não pode ser desfeita.</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfirmDeleteProject(null)} className="px-4 py-2 text-sm rounded-md" style={{ color: THEME.inkSoft }}>Cancelar</button>
            <button onClick={() => deleteProject(confirmDeleteProject.id)} className="px-4 py-2 text-sm rounded-md text-white" style={{ background: THEME.danger }}>Excluir</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
