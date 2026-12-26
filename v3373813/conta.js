const GUARDADO = 'conta';

/** Entrada de visitante, sem cadastro, e pedidos ao servidor do app. */
export function criarConta({ url, chavePublica }, {
  fetch: buscar = (...a) => globalThis.fetch(...a),
  guarda = globalThis.localStorage,
  agora = Date.now,
} = {}) {
  let entrando = null;
  const ler = () => { try { return JSON.parse(guarda.getItem(GUARDADO)); } catch { return null; } };
  const sair = () => { try { guarda.removeItem(GUARDADO); } catch { /* sem armazenamento */ } };

  async function auth(caminho, corpo) {
    const r = await buscar(`${url}/auth/v1/${caminho}`, {
      method: 'POST',
      headers: { apikey: chavePublica, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
    });
    const s = await r.json().catch(() => ({}));
    if (!r.ok || !s.access_token) throw Object.assign(new Error('entrada'), { status: r.status });
    guarda.setItem(GUARDADO, JSON.stringify({
      acesso: s.access_token, renovacao: s.refresh_token, vence: agora() + Number(s.expires_in) * 1000,
    }));
    return s.access_token;
  }

  async function novoAcesso(guardado) {
    try {
      if (guardado) {
        try {
          return await auth('token?grant_type=refresh_token', { refresh_token: guardado.renovacao });
        } catch (e) {
          if (![400, 401, 403].includes(e.status)) throw e;
        }
      }
      return await auth('signup', {});
    } catch (e) {
      throw new Error(e.status === 429
        ? 'Muitas ativações nesta rede. Tente de novo mais tarde.'
        : 'Não foi possível ativar o Google Maps agora.', { cause: e });
    }
  }

  /** Usa a entrada guardada, renova ou cria outra. Pedidos simultâneos esperam a mesma. */
  function acesso() {
    const s = ler();
    if (s && s.vence - agora() > 60_000) return Promise.resolve(s.acesso);
    entrando ??= novoAcesso(s).finally(() => { entrando = null; });
    return entrando;
  }

  return {
    ativa: Boolean(url && chavePublica),
    entrou: () => Boolean(ler()),
    entrar: acesso,
    sair,
    async pedir(acao, parametros = {}) {
      const r = await buscar(`${url}/functions/v1/google/${acao}?${new URLSearchParams(parametros)}`, {
        headers: { apikey: chavePublica, Authorization: `Bearer ${await acesso()}` },
      });
      const dados = await r.json().catch(() => ({}));
      if (r.status === 401) sair();
      if (!r.ok) throw new Error(dados.erro ?? 'Falha ao consultar os dados.');
      return dados;
    },
  };
}
