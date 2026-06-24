import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!supabaseConfigured) {
  // Isso só deve acontecer se as variáveis de ambiente não foram configuradas
  // (no Cloudflare Pages: Settings > Environment variables). Não derrubamos o
  // app inteiro aqui — App.jsx mostra uma tela explicando o que falta.
  console.error(
    'Variáveis VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY não configuradas.'
  );
}

// Usa valores "placeholder" quando não configurado, só para o createClient
// não quebrar a aplicação inteira na inicialização.
export const supabase = createClient(
  supabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co',
  supabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key'
);
