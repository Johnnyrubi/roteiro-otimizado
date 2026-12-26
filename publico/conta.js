const GUARDADO = 'conta';

/** Login por link no e-mail e pedidos ao servidor do app. */
export function criarConta({ url, chavePublica }, {
  fetch: buscar = (...a) => globalThis.fetch(...a),
  guarda = globalThis.localStorage,
  agora = Date.now,
} = {}) {
  let renovando = null;
  const ler = () => { try { return JSON.parse(guarda.getItem(GUARDADO)); } catch { return null; } };
  const sair = () => { try { guarda.removeItem(GUARDADO); } catch { /* sem armazenamento */ } };
  const guardar = (s) => guarda.setItem(GUARDADO, JSON.stringify({
    acesso: s.access_token, renovacao: s.refresh_token, vence: agora() + Number(s.expires_in) * 1000,
  }));

  async function auth(caminho, corpo) {
    const r = await buscar(`${url}/auth/v1/${caminho}`, {
      method: 'POST',
      headers: { apikey: chavePublica, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
    });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error('login'), { status: r.status, codigo: dados.error_code });
    return dados;
  }

  async function acesso() {
    const s = ler();
    if (!s) return null;
    if (s.vence - agora() > 60_000) return s.acesso;
    renovando ??= auth('token?grant_type=refresh_token', { refresh_token: s.renovacao })
      .then((n) => { guardar(n); return n.access_token; })
      .catch((e) => { if (e.status >= 400 && e.status < 500 && e.status !== 429) sair(); throw new Error('Sua entrada venceu. Entre de novo.'); })
      .finally(() => { renovando = null; });
    return renovando;
  }

  return {
    ativa: Boolean(url && chavePublica),
    entrou: () => Boolean(ler()),
    sair,

    async pedirLink(email, volta) {
      try {
        await auth(`otp?${new URLSearchParams({ redirect_to: volta })}`, { email, create_user: true });
      } catch (e) {
        if (e.codigo === 'email_address_not_authorized') throw new Error('Este e-mail ainda não foi liberado para testes.');
        if (e.status === 429) throw new Error('Muitos pedidos de e-mail. Tente de novo mais tarde.');
        throw new Error('Não foi possível enviar o e-mail agora.');
      }
    },

    /** Lê a volta do link do e-mail. Devolve null quando a página abriu normalmente. */
    receber(hash) {
      const p = new URLSearchParams(hash.replace(/^#/, ''));
      if (p.has('access_token') && p.has('refresh_token')) {
        guardar(Object.fromEntries(p));
        return { ok: true };
      }
      return p.has('error_code') ? { ok: false } : null;
    },

    async pedir(acao, parametros = {}) {
      const token = await acesso();
      if (!token) throw new Error('Entre na sua conta para usar o Google Maps.');
      const r = await buscar(`${url}/functions/v1/google/${acao}?${new URLSearchParams(parametros)}`, {
        headers: { apikey: chavePublica, Authorization: `Bearer ${token}` },
      });
      const dados = await r.json().catch(() => ({}));
      if (r.status === 401) sair();
      if (!r.ok) throw new Error(dados.erro ?? 'Falha ao consultar os dados.');
      return dados;
    },
  };
}
