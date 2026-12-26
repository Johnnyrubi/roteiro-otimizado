import { criarClienteGoogle } from '../../../src/google/cliente.js';
import { criarServico } from './servico.js';

const env = (nome) => Deno.env.get(nome);
const nova = (nome) => { try { return JSON.parse(env(nome) ?? '{}').default; } catch { return undefined; } };
const base = env('SUPABASE_URL');
const publica = nova('SUPABASE_PUBLISHABLE_KEYS') ?? env('SUPABASE_ANON_KEY');
const secreta = nova('SUPABASE_SECRET_KEYS') ?? env('SUPABASE_SERVICE_ROLE_KEY');
const tempo = () => AbortSignal.timeout(8000);

async function usuarioDe(token) {
  const r = await fetch(`${base}/auth/v1/user`, {
    headers: { apikey: publica, Authorization: `Bearer ${token}` }, signal: tempo(),
  });
  if (r.status === 401 || r.status === 403) return null;
  if (!r.ok) throw new Error(`Login respondeu ${r.status}.`);
  return (await r.json()).id ?? null;
}

async function consumir(usuario, tipo, limite) {
  const r = await fetch(`${base}/rest/v1/rpc/consumir`, {
    method: 'POST',
    headers: {
      apikey: secreta,
      'Content-Type': 'application/json',
      ...(secreta.startsWith('eyJ') && { Authorization: `Bearer ${secreta}` }), // formato antigo
    },
    body: JSON.stringify({ p_usuario: usuario, p_tipo: tipo, p_max_pessoa: limite.pessoa, p_max_dia: limite.dia, p_max_mes: limite.mes }),
    signal: tempo(),
  });
  if (!r.ok) throw new Error(`Controle de uso respondeu ${r.status}.`);
  return r.json();
}

const chave = env('GOOGLE_API_KEY');
Deno.serve(criarServico({
  google: chave ? criarClienteGoogle({ chave }) : null,
  chaveDoMapa: env('MAPS_KEY'),
  usuarioDe,
  consumir,
}));
