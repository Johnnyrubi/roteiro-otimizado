import { lerPedidoDeLista } from '../../../src/google/area.js';
import { fotoValida } from '../../../src/google/cliente.js';

// Limites por visitante e do app inteiro. Os mensais ficam abaixo da cota gratuita do
// Google: 10.000 buscas, 1.000 listas, 1.000 detalhes, 1.000 completos, 1.000 fotos, 10.000 rotas e 10.000 mapas.
export const LIMITES = {
  buscas: { pessoa: 60, dia: 600, mes: 9000 },
  listas: { pessoa: 40, dia: 100, mes: 900 },
  detalhes: { pessoa: 60, dia: 150, mes: 900 },
  completos: { pessoa: 40, dia: 100, mes: 900 },
  fotos: { pessoa: 60, dia: 150, mes: 900 },
  rotas: { pessoa: 40, dia: 400, mes: 9000 },
  mapas: { pessoa: 30, dia: 400, mes: 9000 },
};
export const ORIGENS = ['https://johnnyrubi.github.io', 'http://localhost:3000'];
const MAX_PONTOS = 12;

function lerPontos(texto) {
  const pontos = (texto ?? '').split(';').map((p) => {
    const partes = p.split(',');
    const [lat, lng] = partes.map(Number);
    const valido = partes.length === 2 && partes.every((x) => x.trim())
      && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    return valido ? { lat, lng } : null;
  });
  return pontos.length >= 2 && pontos.length <= MAX_PONTOS && pontos.every(Boolean) ? pontos : null;
}

/**
 * Atende os pedidos do site.
 * `usuarioDe(token)` devolve o id da pessoa ou null; `consumir(usuario, tipo, limite)`
 * devolve 'ok', 'pessoa', 'dia' ou 'mes'.
 */
export function criarServico({ google, chaveDoMapa, usuarioDe, consumir, registrar = console.error }) {
  return async (req) => {
    const origem = req.headers.get('origin');
    const cabecalhos = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
      ...(ORIGENS.includes(origem) && {
        'Access-Control-Allow-Origin': origem,
        'Access-Control-Allow-Headers': 'authorization, apikey',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
      }),
    };
    const json = (status, dados) => new Response(JSON.stringify(dados), { status, headers: cabecalhos });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cabecalhos });
    if (req.method !== 'GET') return json(405, { erro: 'Método não permitido.' });

    try {
      const token = /^Bearer (\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
      const usuario = token && await usuarioDe(token);
      if (!usuario) return json(401, { erro: 'Ative o Google Maps para usar esta busca.' });

      const url = new URL(req.url);
      const acao = url.pathname.split('/').filter(Boolean).at(-1);
      if (!google || !chaveDoMapa) return json(503, { erro: 'O Google Maps ainda não foi configurado.' });

      let tipo;
      let consultar;
      if (acao === 'estado') { // cada abertura da página carrega um mapa
        tipo = 'mapas';
        consultar = () => ({ google: true, chaveDoMapa });
      } else if (acao === 'buscar') {
        const texto = (url.searchParams.get('q') ?? '').trim().slice(0, 120);
        if (!texto) return json(200, []);
        tipo = 'buscas';
        consultar = () => google.buscarLugares(texto);
      } else if (acao === 'listar') {
        const pedido = lerPedidoDeLista(url.searchParams);
        if (!pedido) return json(400, { erro: 'Busca inválida.' });
        tipo = 'listas';
        // Sem `paginas`, responde só a lista, como espera a versão anterior do site.
        consultar = async () => {
          const r = await google.listar(pedido.texto, pedido);
          return url.searchParams.get('paginas') === '1' ? r : r.lugares;
        };
      } else if (acao === 'detalhes' || acao === 'completo') {
        const id = url.searchParams.get('id') ?? '';
        if (!/^[\w-]{10,400}$/.test(id)) return json(400, { erro: 'Lugar inválido.' });
        tipo = acao === 'completo' ? 'completos' : 'detalhes';
        consultar = () => google[acao](id);
      } else if (acao === 'foto') {
        const nome = url.searchParams.get('nome');
        if (!fotoValida(nome)) return json(400, { erro: 'Foto inválida.' });
        tipo = 'fotos';
        consultar = () => google.foto(nome);
      } else if (acao === 'tracado') {
        const pontos = lerPontos(url.searchParams.get('pontos'));
        if (!pontos) return json(400, { erro: 'Pontos inválidos.' });
        tipo = 'rotas';
        consultar = () => google.tracado(pontos);
      } else {
        return json(404, { erro: 'Não encontrado.' });
      }

      const reserva = await consumir(usuario, tipo, LIMITES[tipo]);
      if (reserva === 'pessoa') return json(429, { erro: 'Você chegou ao limite de hoje do Google Maps. Tente amanhã.' });
      if (reserva === 'dia') return json(429, { erro: 'O app chegou ao limite de hoje no Google. Tente amanhã.' });
      if (reserva === 'mes') return json(429, { erro: 'O app chegou ao limite do mês no Google.' });
      if (reserva !== 'ok') throw new Error('Reserva de consulta inválida.');
      return json(200, await consultar());
    } catch (erro) {
      registrar(erro.message);
      return json(502, { erro: 'Não foi possível consultar os dados agora.' });
    }
  };
}
