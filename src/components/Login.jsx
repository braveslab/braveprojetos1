import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { AlertCircle } from 'lucide-react';

const THEME = {
  bg: '#F6F5F3', ink: '#0D0D0D', inkSoft: '#6E6E6C',
  primary: '#3D3D3C', accent: '#F27405', danger: '#731810', border: '#E3E1DE',
};

export default function Login() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  const entrar = async (e) => {
    e.preventDefault();
    setErro('');
    setCarregando(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
    setCarregando(false);
    if (error) {
      setErro(
        error.message.includes('Invalid login')
          ? 'E-mail ou senha incorretos.'
          : error.message
      );
    }
  };

  return (
    <div className="font-body min-h-screen flex items-center justify-center p-4" style={{ background: THEME.bg, color: THEME.ink }}>
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-6">
          <img src="/logo-brave.png" alt="Brave" className="w-14 h-14 mb-3" />
          <h1 className="font-display text-xl font-extrabold" style={{ color: THEME.primary }}>
            Brave<span style={{ color: THEME.accent }}> Projetos</span>
          </h1>
          <p className="text-xs mt-1" style={{ color: THEME.inkSoft }}>Gestão de Projetos · PMBOK</p>
        </div>

        <form onSubmit={entrar} className="bg-white rounded-lg border p-5" style={{ borderColor: THEME.border }}>
          <label className="block mb-3">
            <span className="text-xs font-medium font-display uppercase tracking-wide" style={{ color: THEME.inkSoft }}>E-mail</span>
            <input
              type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-md border px-3 py-2 text-sm mt-1 outline-none"
              style={{ borderColor: THEME.border }} placeholder="voce@empresa.com.br"
            />
          </label>
          <label className="block mb-4">
            <span className="text-xs font-medium font-display uppercase tracking-wide" style={{ color: THEME.inkSoft }}>Senha</span>
            <input
              type="password" required value={senha} onChange={(e) => setSenha(e.target.value)}
              className="w-full rounded-md border px-3 py-2 text-sm mt-1 outline-none"
              style={{ borderColor: THEME.border }} placeholder="••••••••"
            />
          </label>

          {erro && (
            <p className="text-sm mb-3 flex items-center gap-1.5" style={{ color: THEME.danger }}>
              <AlertCircle size={14} />{erro}
            </p>
          )}

          <button
            type="submit" disabled={carregando}
            className="w-full px-4 py-2.5 rounded-md text-sm font-medium text-white disabled:opacity-60"
            style={{ background: THEME.primary }}
          >
            {carregando ? 'Entrando...' : 'Entrar'}
          </button>
        </form>

        <p className="text-xs text-center mt-4" style={{ color: THEME.inkSoft }}>
          Ainda não tem acesso? Peça para o administrador te convidar.
        </p>
      </div>
    </div>
  );
}
