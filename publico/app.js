import {
  avaliarOrdem, classificar, faixaDePreco, horariosNoDia, lerLugares, linkDeNavegacao, montarViagem, precoDaCorrida, proximosDias, situacao, trajetoAPe, trajetosPorCoordenadas,
} from './src/index.js';
import { buscarNoOsm, lerLinkDoMaps, nomeDoPonto, resultadoDoLink } from './busca.js';
import { clienteDeExemplo, roteirosDeExemplo } from './exemplo.js';
import { decodificarLinha, mapaGoogle, mapaLivre, medirRuas, tracarLivre } from './mapa.js';
import { criarConta } from './conta.js';
import { SUPABASE } from './config.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const reais = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const tempo = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`);

const PRIORIDADES = [
  { nome: 'Mais barata', valorDaHora: 0 },
  { nome: 'Equilibrada', valorDaHora: 30 },
  { nome: 'Mais rápida', valorDaHora: 120 },
];
const MINUTOS_A_PE = 10; // até aqui, o recomendado é ir andando
/**
 * Moto e bicicleta usam a rota do carro. Fatores escolhidos à mão: a moto sente
 * metade do trânsito e custa 60% do carro; a bicicleta anda a 13 km/h, sem custo.
 */
const MODOS = {
  carro: { nome: 'Carro', de: 'De carro', maps: 'driving' },
  moto: { nome: 'Moto', de: 'De moto', maps: 'two-wheeler', transito: 0.5, preco: 0.6 },
  bici: { nome: 'Bicicleta', de: 'De bicicleta', maps: 'bicycling', kmH: 13 },
  pe: { nome: 'A pé', de: 'A pé', maps: 'walking' },
};
const TRACOS = {
  carro: '<path d="M3 16v-4l3-5h11l4 5v4zM4 12h16"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/>',
  moto: '<circle cx="5" cy="16.5" r="3"/><circle cx="19" cy="16.5" r="3"/><path d="M5 16.5h8l3-6 3 6M5 11h5l2 2h3M14 7h2l1 3.5"/>',
  bici: '<circle cx="5.5" cy="16" r="3.5"/><circle cx="18.5" cy="16" r="3.5"/><path d="M5.5 16 9 10h6l-3 6H5.5M15 10l3.5 6M9 10 8 8M7 8h2.5M15 10l-1-3h2.5"/>',
  pe: '<circle cx="13" cy="4.5" r="1.8"/><path d="m9 21 2.5-6-1.5-2.5 1-4.5h2l1.5 3 2.5 1M7.5 12l1-3 2.5-1M11.5 15l2.5 2 .5 4"/>',
};
const icone = (modo) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${TRACOS[modo]}</svg>`;
const TRANSITO_NORMAL = 1.4; // a estimativa em linha reta já supõe este trânsito
const CHAVE = 'roteiros';
const CHAVE_ANTIGA = 'roteiro-exemplo';
const MAX_NA_VIAGEM = 30;
const MAX_DIAS = 7;
const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const TODOS_OS_DIAS = [0, 1, 2, 3, 4, 5, 6];
const CATEGORIAS = [ // [nome, busca no Google, ícone]
  ['Cafeterias', 'cafeterias', '☕'], ['Padarias', 'padarias', '🥖'], ['Farmácias', 'farmácias', '💊'], ['Museus', 'museus', '🏛️'],
  ['Restaurantes', 'restaurantes', '🍽️'], ['Centros culturais', 'centros culturais', '🎭'], ['Parques', 'parques', '🌳'],
  ['Bares', 'bares', '🍺'], ['Pontos turísticos', 'pontos turísticos', '📷'],
];
const PRECOS = { PRICE_LEVEL_INEXPENSIVE: 'R$', PRICE_LEVEL_MODERATE: 'R$$', PRICE_LEVEL_EXPENSIVE: 'R$$$', PRICE_LEVEL_VERY_EXPENSIVE: 'R$$$$' };
const SEMPRE_ABERTO = { semana: [0, 1, 2, 3, 4, 5, 6], periodos: [{ abre: '00:00', fecha: '00:00' }] };
const CORES_DOS_DIAS = ['#0a56a3', '#a8321a', '#12702f', '#6b2fa0', '#8a5300', '#0b6b73', '#a01c5c'];
const RESERVAS = { hospedagem: ['Hospedagem', '🛏️'], voo: ['Voo', '✈️'], onibus: ['Trem ou ônibus', '🚆'], carro: ['Aluguel de carro', '🚗'], restaurante: ['Restaurante', '🍽️'], ingresso: ['Ingresso', '🎟️'], outro: ['Outra', '📎'] };
const GASTOS = { transporte: 'Transporte', hospedagem: 'Hospedagem', comida: 'Comida', passeio: 'Passeios', compras: 'Compras', outro: 'Outros' };
const GASTO_DA_RESERVA = { hospedagem: 'hospedagem', voo: 'transporte', onibus: 'transporte', carro: 'transporte', restaurante: 'comida', ingresso: 'passeio', outro: 'outro' };
const MODELOS = {
  Mala: ['Documento com foto', 'Carregador do celular', 'Remédios de uso diário', 'Roupas', 'Protetor solar', 'Escova e pasta de dentes', 'Garrafa de água'],
  'Antes de viajar': ['Confirmar reservas', 'Separar ingressos', 'Avisar o banco', 'Conferir a previsão do tempo', 'Deixar a casa em ordem'],
};
const HORARIO_SUPOSTO = { semana: [0, 1, 2, 3, 4, 5, 6], periodos: [{ abre: '09:00', fecha: '18:00' }] };

const novoRoteiro = (dados) => ({
  id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, nome: 'Novo roteiro',
  partida: null, chegada: null, escolhidos: [], dias: [{ data: proximoPasseio(), saida: '09:00', volta: '22:00' }], dia: 0,
  maxPorDia: 4, transporte: 'auto', transito: 1.4, prioridade: 1, plano: null, modos: {}, passo: 0,
  reservas: [], gastos: [], orcamento: null, pessoas: 1, listas: [], ...dados,
});
/** Converte roteiros guardados pela versão de um dia só. */
function atualizarFormato({ data, saida, volta, ordem, andar, ...antigo }) {
  if (andar === false) antigo.transporte = 'carro';
  if (antigo.dias) return novoRoteiro(antigo);
  return novoRoteiro({
    ...antigo,
    dias: [{ data: data ?? proximoPasseio(), saida: saida ?? '09:00', volta: volta ?? '22:00' }],
    plano: ordem ? [ordem] : null,
    escolhidos: antigo.escolhidos.map(({ horarios, ...l }) => (horarios ? { ...l, horario: { semana: TODOS_OS_DIAS, periodos: horarios } } : l)),
  });
}

let roteiros = [];
let estado = novoRoteiro(); // o roteiro aberto; sempre um item de roteiros
const PAINEIS = ['roteiros', 'rotas', 'reservas', 'gastos', 'listas', 'lugares'];
let aba = 'rotas';
let todosOsDias = true; // o mapa mostra os outros dias ao fundo
let diaDestino = null; // data que recebe os próximos lugares adicionados
let futuro = []; // o que foi desfeito e pode ser refeito
const fechados = new Set(); // dias recolhidos no itinerário
const expandidos = new Set(); // detalhes abertos no itinerário
let criacao = null; // { nome, saida, pontos: [{ placeId, nome, dados, lat, lng, solto }] } enquanto se marca um roteiro novo no mapa
let google = null; // cliente do Google, pelo servidor
let exemplo = true; // sem Google: exemplos, OpenStreetMap e links
const abertos = new Set(); // lugares com o horário aberto para edição
let resultados = [];
let filtro = { ordem: 'estrelas', minimo: 0, soAbertos: false, preco: null };
let ativas = []; // índices das categorias ligadas
/** Consultas feitas: { cat, texto, area, dentro, itens, proxima }. cat é null na busca por texto. */
let consultas = [];
const AUTO_POR_DIA = 25; // buscas ao mover o mapa; o servidor aceita 40 listas por pessoa por dia
let autoParou = false; // uma falha desliga a busca automática até a pessoa pedir de novo
let buscando = false;
let eu = null; // { lat, lng } da pessoa, só se ela permitir; não é guardado
let ficha = null; // { id, item?, dados?, completo?, erro?, aviso?, foto, urls } do lugar aberto na tela de informações
let telaAntes = 'info'; // de onde a ficha foi aberta, no celular
const semanasAbertas = new Set();
let historico = [];
let lidos = null; // lugares com posição e horário na data
let rotas = []; // rotas distintas, uma por prioridade ou agrupadas
let atual = null; // rota em exibição
let versao = 0;
let ruas = null; // mapa com ruas; sem ele, vale o desenho esquemático
const tracados = new Map(); // caminhos pelas ruas já buscados, por trecho
const medidos = new Map(); // distância e tempo pelas ruas, por par de pontos
let medicao = 'pendente'; // pendente, medindo, pronta ou falhou
let tentarDepoisDe = 0;

/** Amanhã, ou terça se amanhã for segunda, quando muitos museus fecham. */
function proximoPasseio() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  if (d.getDay() === 1) d.setDate(d.getDate() + 1);
  return dataLocal(d);
}
const diaDaSemana = (data) => new Date(`${data}T00:00:00Z`).getUTCDay();
const rotulo = (data) => `${SEMANA[diaDaSemana(data)]} ${data.slice(8)}/${data.slice(5, 7)}`;
function somarDias(data, n) {
  return new Date(Date.parse(`${data}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
function dataLocal(d) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

async function pedir(caminho) {
  const r = await fetch(caminho);
  const dados = await r.json();
  if (!r.ok) throw new Error(dados.erro ?? 'Falha ao consultar os dados.');
  return dados;
}

const conta = criarConta(SUPABASE);
const pedirLocal = (acao, parametros) => pedir(`./api/${acao}?${new URLSearchParams(parametros)}`);
/** O mesmo cliente serve ao servidor local e ao da internet. */
const clienteDoServidor = (pedirA) => ({
  buscarLugares: (texto) => pedirA('buscar', { q: texto }),
  detalhes: (id) => pedirA('detalhes', { id }),
  completo: (id) => pedirA('completo', { id }),
  foto: (nome) => pedirA('foto', { nome }),
  async listar(texto, { sul, oeste, norte, leste }, dentro, pagina) {
    const r = await pedirA('listar', {
      q: texto, area: [sul, oeste, norte, leste].map((x) => x.toFixed(5)).join(','), dentro: dentro ? 1 : 0, paginas: 1, ...(pagina && { pagina }),
    });
    return Array.isArray(r) ? { lugares: r, proxima: null } : r; // servidor ainda na versão anterior
  },
  tracado: (pontos) => pedirA('tracado', { pontos: pontos.map(pontoDe).join(';') }),
});

const ehDoGoogle = (id) => !clienteDeExemplo.tem(id) && !/^(osm|link)-/.test(id);
const lidosDoGoogle = new Map();
/** Junta as fontes. Cada lugar do Google é lido uma vez por visita à página. */
const cliente = {
  detalhes(id) {
    if (clienteDeExemplo.tem(id)) return clienteDeExemplo.detalhes(id);
    const guardado = roteiros.flatMap((r) => [r.partida, r.chegada, ...r.escolhidos]).find((l) => l?.placeId === id)?.dados;
    if (guardado) return Promise.resolve(guardado);
    if (!google) return Promise.reject(new Error('Este roteiro tem lugares do Google. Ative a busca do Google Maps para abri-lo.'));
    if (!lidosDoGoogle.has(id)) {
      const p = google.detalhes(id);
      p.catch(() => lidosDoGoogle.delete(id));
      lidosDoGoogle.set(id, p);
    }
    return lidosDoGoogle.get(id);
  },
  async buscarLugares(texto) {
    const link = lerLinkDoMaps(texto);
    if (link?.curto) throw new Error('Esse link é curto e não traz o lugar. Abra-o e copie o endereço completo da barra do navegador.');
    if (link?.incompleto) throw new Error('Esse link não mostra um lugar. No Google Maps, clique no lugar e copie o endereço da barra do navegador.');
    if (link) return [resultadoDoLink(link)];
    if (google) return texto.trim() ? buscarTextoNoGoogle(texto) : [];
    const locais = await clienteDeExemplo.buscarLugares(texto);
    if (texto.trim().length < 3) return locais;
    try {
      return [...locais, ...await buscarNoOsm(texto, eu ?? lidos?.partida)];
    } catch (erro) {
      if (locais.length) return locais;
      throw new Error('Não consegui buscar nesta rede. Tente outra conexão ou cole o link do lugar no Google Maps.', { cause: erro });
    }
  },
};

/** Área do mapa na tela; sem mapa, os arredores da pessoa ou do ponto de saída. Nunca menor que uns 3 km. */
function areaDeBusca() {
  const { lat = -8.063, lng = -34.871 } = eu ?? lidos?.partida ?? {};
  const a = ruas?.area() ?? { sul: lat, norte: lat, oeste: lng, leste: lng };
  const folga = (de, ate) => Math.max(0, 0.03 - (ate - de)) / 2;
  const [v, h] = [folga(a.sul, a.norte), folga(a.oeste, a.leste)];
  return { sul: a.sul - v, norte: a.norte + v, oeste: a.oeste - h, leste: a.leste + h };
}

const itemDoGoogle = (l) => {
  lidosDoGoogle.set(l.id, Promise.resolve(l)); // adicionar um destes não gasta outra leitura
  return { placeId: l.id, nome: l.displayName?.text ?? 'Lugar sem nome', endereco: l.formattedAddress ?? '', doGoogle: l, semHorario: !l.regularOpeningHours };
};
/** Faz uma consulta, ou pede a página seguinte de uma já feita. Cada chamada gasta uma lista. */
async function consultar(c) {
  const { lugares, proxima } = await google.listar(c.texto, c.area, c.dentro, c.proxima);
  const novos = lugares.filter((l) => l.businessStatus !== 'CLOSED_PERMANENTLY').map(itemDoGoogle);
  return { ...c, itens: [...(c.itens ?? []), ...novos], proxima };
}
let textoAtual = null; // a consulta por texto que está na tela
/** Lista com nota e horário. Se o limite de listas acabar, busca só pelo nome. */
async function buscarTextoNoGoogle(texto) {
  textoAtual = null;
  try {
    textoAtual = await consultar({ cat: null, texto, area: areaDeBusca(), dentro: false });
  } catch (erro) {
    const nomes = await google.buscarLugares(texto).catch(() => { throw erro; });
    $('contagem').textContent = 'A lista com notas não está disponível agora. Estes resultados são só pelo nome.';
    return nomes;
  }
  consultas = [textoAtual];
  return textoAtual.itens;
}

// ---------- cálculo ----------
const chaveDoTrecho = (de, para) => `${de.id}>${para.id}`;
const deCarro = trajetosPorCoordenadas();

/** Minutos, preço e, se medidos pelas ruas, quilômetros de um trecho em um modo. */
function calcularTrecho(modo, de, para) {
  const aPe = trajetoAPe(de, para);
  if (modo === 'pe') return { minutos: aPe.minutos, preco: 0, modo };
  const { transito = 1, preco = 1, kmH } = MODOS[modo];
  const medido = medidos.get(chaveDoTracado(de, para));
  const base = medido ?? { minutos: deCarro(de, para).minutos / TRANSITO_NORMAL, km: aPe.km };
  const minutos = Math.ceil(kmH ? (base.km / kmH) * 60 : base.minutos * (1 + (estado.transito - 1) * transito));
  return {
    minutos, modo, ...(medido && { km: medido.km }),
    preco: kmH ? 0 : Math.round(precoDaCorrida(base.km, minutos) * preco * 100) / 100,
  };
}
const recomendado = (de, para) => (trajetoAPe(de, para).minutos <= MINUTOS_A_PE ? 'pe' : 'carro');
function trajeto(de, para) {
  const modo = estado.modos[chaveDoTrecho(de, para)] ?? (estado.transporte === 'auto' ? recomendado(de, para) : estado.transporte);
  return calcularTrecho(modo, de, para);
}

/** Mede pelas ruas os pares que faltam. Devolve true se há números novos. */
async function medir() {
  // Posições do Google não vão para outros serviços de mapa.
  if (!lidos?.lugares.length) return false;
  const pontos = [...new Map([lidos.partida, lidos.fim, ...lidos.lugares]
    .filter((p) => !ehDoGoogle(p.id)).map((p) => [pontoDe(p), p])).values()];
  const falta = pontos.some((a) => pontos.some((b) => a !== b && !medidos.has(chaveDoTracado(a, b))));
  if (!falta) { medicao = 'pronta'; return false; }
  if (Date.now() < tentarDepoisDe) { medicao = 'falhou'; return false; }
  medicao = 'medindo';
  desenhar();
  const tabela = await medirRuas(pontos);
  if (!tabela) { // sem resposta: espera um pouco antes de insistir
    tentarDepoisDe = Date.now() + 60_000;
    medicao = 'falhou';
    return true;
  }
  pontos.forEach((a, i) => pontos.forEach((b, j) => {
    if (i !== j) medidos.set(chaveDoTracado(a, b), tabela[i][j]);
  }));
  medicao = 'pronta';
  return true;
}

/** Lê os lugares e refaz as rotas. Só o último pedido vale. */
async function atualizar() {
  const minha = ++versao;
  mostrarErro('');
  rotas = [];
  atual = null;
  lidos = null;
  try {
    if (estado.partida && estado.escolhidos.length) {
      const leitura = await ler(estado);
      if (minha !== versao) return;
      lidos = leitura;
      calcular();
    }
  } catch (erro) {
    if (minha !== versao) return;
    mostrarErro(erro.message);
  }
  desenhar();
  remedir(minha); // sem esperar: a tela já mostra a estimativa
}
async function remedir(minha) {
  if (await medir() && minha === versao) {
    calcular();
    desenhar();
  }
}

/** Lê os lugares em cada dia da viagem. */
async function ler({ dias, partida, chegada, escolhidos }) {
  const leituras = await Promise.all(dias.map(({ data }) => lerLugares({
    cliente, data, hotel: partida,
    lugares: escolhidos.map((l) => ({
      placeId: l.placeId, duracao: l.duracao, prioridade: l.prioridade,
      ...(l.horario && { horarios: l.horario.semana.includes(diaDaSemana(data)) ? l.horario.periodos : [] }),
    })),
  })));
  const fim = chegada ? (await lerLugares({ cliente, data: dias[0].data, hotel: chegada, lugares: [] })).hotel : leituras[0].hotel;
  const lugares = [];
  const fora = [];
  for (const l of escolhidos) {
    const porDia = leituras.map((x) => x.candidatos.find((c) => c.id === l.placeId));
    const base = porDia.find(Boolean);
    const semana = await horarioDaSemana(l.placeId);
    const dados = comHorario(await cliente.detalhes(l.placeId), l.horario);
    if (base) {
      const dia = dias.some((d) => d.data === l.dia) ? l.dia : undefined;
      lugares.push({ ...base, dia, semana, dados, horariosPorDia: porDia.map((c) => c?.horarios ?? []) });
    } else {
      const f = leituras[0].foraDoRoteiro.find((x) => x.id === l.placeId);
      const fechado = f.motivo === 'fechado nesse dia' && dias.length > 1;
      fora.push({ ...f, semana, dados, motivo: fechado ? 'fechado em todos os dias da viagem' : f.motivo });
    }
  }
  return { partida: leituras[0].hotel, fim, lugares, fora, avisos: leituras.some((x) => x.avisos.length) };
}

/** Os dados do lugar com o horário digitado pela pessoa, se houver. */
function comHorario(dados, horario) {
  if (!horario) return dados;
  const ponto = (day, hora) => ({ day, hour: Number(hora.slice(0, 2)), minute: Number(hora.slice(3)) });
  const periods = horario.semana.flatMap((d) => horario.periodos.map(({ abre, fecha }) => ({
    open: ponto(d, abre), close: ponto(fecha <= abre ? (d + 1) % 7 : d, fecha),
  })));
  return { ...dados, currentOpeningHours: undefined, regularOpeningHours: { periods } };
}

/** Grade normal do lugar, de domingo a sábado, para preencher a edição de horário. */
async function horarioDaSemana(id) {
  const { regularOpeningHours } = await cliente.detalhes(id);
  if (!regularOpeningHours) return null;
  return TODOS_OS_DIAS.map((d) => horariosNoDia({ regularOpeningHours }, `2030-09-0${d + 1}`).horarios); // 01/09/2030 é domingo
}

function calcular() {
  const { partida, fim, lugares } = lidos;
  if (!lugares.length) return;
  const varios = estado.dias.length > 1;
  const dias = estado.dias.map((d) => ({ data: d.data, hotel: partida, destino: fim, saida: d.saida, voltaAte: d.volta }));
  rotas = [];
  for (const [i, { valorDaHora }] of PRIORIDADES.entries()) {
    const v = resumir(montarViagem({ dias, lugares, trajetos: trajeto, valorDaHora, ...(varios && { maxPorDia: estado.maxPorDia }) }));
    const ordem = JSON.stringify(v.dias.map((r) => r?.etapas.map((e) => e.id)));
    const igual = rotas.find((x) => x.ordem === ordem);
    if (igual) igual.prioridades.push(i);
    else rotas.push({ ...v, ordem, prioridades: [i] });
  }
  atual = rotas.find((x) => x.prioridades.includes(estado.prioridade));
  if (estado.plano) atual = avaliarPlano(dias);
  estado.dia = Math.min(estado.dia, estado.dias.length - 1);
  estado.passo = Math.min(estado.passo, (atual.dias[estado.dia]?.etapas.length ?? -1) + 1);
}

/** Calcula a divisão e a ordem escolhidas pelo usuário. */
function avaliarPlano(dias) {
  const porId = new Map(lidos.lugares.map((l) => [l.id, l]));
  const plano = estado.plano.map((ids) => ids.filter((id) => porId.has(id)));
  // Lugar novo entra no dia aberto com menos paradas.
  for (const l of lidos.lugares) {
    if (plano.flat().includes(l.id)) continue;
    const abertos = plano.map((ids, d) => [ids.length, d]).filter(([, d]) => l.horariosPorDia[d].length && (!l.dia || l.dia === dias[d].data));
    plano[abertos.sort((a, b) => a[0] - b[0])[0]?.[1] ?? 0].push(l.id);
  }
  estado.plano = plano;
  const roteiros = dias.map((dia, d) => plano[d].length ? avaliarOrdem({
    ...dia, trajetos: trajeto, valorDaHora: PRIORIDADES[estado.prioridade].valorDaHora,
    lugares: plano[d].map((id) => ({ ...porId.get(id), horarios: porId.get(id).horariosPorDia[d] })),
  }) : null);
  return resumir({ dias: roteiros.map((r) => (r?.etapas.length ? r : null)), naoCouberam: roteiros.flatMap((r) => r?.naoCouberam ?? []), exato: true });
}

function resumir(viagem) {
  const soma = (f) => viagem.dias.reduce((t, r) => t + (r ? f(r) : 0), 0);
  return {
    ...viagem, precoTotal: soma((r) => r.precoTotal), parado: soma((r) => r.deslocamentoMinutos + r.esperaMinutos),
    lugares: soma((r) => r.etapas.length),
  };
}
const roteiroDoDia = () => atual?.dias[estado.dia] ?? null;

/** Aplica uma mudança que pode ser desfeita. */
function mudar(mudanca) {
  guardarHistorico();
  Object.assign(estado, mudanca);
  atualizar();
}
const retrato = () => JSON.stringify({ roteiros, ativo: estado.id });
function guardarHistorico() {
  futuro = [];
  historico.push(retrato());
  if (historico.length > 30) historico.shift();
}
/** Mudança que não mexe na rota: reservas, gastos e listas. */
function anotar(mudanca) {
  guardarHistorico();
  Object.assign(estado, mudanca);
  desenhar();
}
/** Desfaz ou refaz, trocando o estado atual com o topo da outra pilha. */
function voltarPara(de, para) {
  if (!de.length) return;
  para.push(retrato());
  const antes = JSON.parse(de.pop());
  roteiros = antes.roteiros;
  abrirRoteiro(antes.ativo);
}
/** Troca o roteiro aberto. */
function abrirRoteiro(id) {
  estado = roteiros.find((r) => r.id === id) ?? roteiros[0];
  diaDestino = null;
  ficha = null;
  atualizar();
}
/** Mexer em uma parada ou trecho congela os dias e a ordem que estão na tela. */
const planoAtual = () => (estado.plano ?? atual.dias.map((r) => r?.etapas.map((e) => e.id) ?? [])).map((ids) => [...ids]);

// ---------- desenho ----------
function mostrarErro(texto) {
  $('erro').innerHTML = texto && `<span>${esc(texto)}</span><button type="button" data-a="fecharerro-0">Fechar</button>`;
  $('erro').hidden = !texto;
}

/** No celular aparece uma tela por vez; na tela larga as duas ficam lado a lado. */
function mostrarTela(nome) {
  document.body.dataset.tela = nome;
  $('ir-mapa').setAttribute('aria-current', nome === 'mapa');
  $('ir-info').setAttribute('aria-current', nome === 'info');
}

function desenhar() {
  const ativo = document.activeElement;
  const foco = ativo?.dataset?.a;
  const campo = ativo?.id && ativo.closest('.painel') && ativo.matches('textarea, input') ? { id: ativo.id, valor: ativo.value, cursor: ativo.type === 'text' || ativo.tagName === 'TEXTAREA' ? ativo.selectionStart : null } : null;
  for (const nome of PAINEIS) {
    $(nome).hidden = Boolean(criacao || ficha) || aba !== nome;
    if (nome !== 'roteiros') $(`aba-${nome}`).setAttribute('aria-selected', aba === nome);
  }
  $('percurso').hidden = $('rotas').hidden || !roteiroDoDia();
  $('viagem').hidden = Boolean(criacao || ficha) || aba === 'roteiros';
  desenharViagem();
  desenharReservas();
  desenharGastos();
  desenharListas();
  if (ativo !== $('nome')) $('nome').value = estado.nome;
  $('maximo').value = estado.maxPorDia;
  $('campo-maximo').hidden = estado.dias.length < 2;
  $('mais-dia').disabled = estado.dias.length >= MAX_DIAS;
  $('transporte').value = estado.transporte;
  $('transito').value = estado.transito;
  desenharCriacao();
  desenharRoteiros();
  desenharLugares();
  desenharRotas();
  desenharMapa();
  desenharFicha();
  if (foco) document.querySelector(`[data-a="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true });
  else if (campo && document.activeElement?.id !== campo.id && $(campo.id)) { // a tela se refez enquanto a pessoa digitava
    const novo = $(campo.id);
    novo.value = campo.valor;
    novo.focus({ preventScroll: true });
    if (campo.cursor !== null) novo.setSelectionRange(campo.cursor, campo.cursor);
  }
  salvar();
}

/** Guarda no navegador. Do Google, só o identificador: nome e horário são lidos de novo. */
function salvar() {
  const limpar = (l) => (l && ehDoGoogle(l.placeId) ? { ...l, nome: undefined } : l);
  const paraGuardar = roteiros.map((r) => ({ ...r, partida: limpar(r.partida), chegada: limpar(r.chegada), escolhidos: r.escolhidos.map(limpar) }));
  try { localStorage.setItem(CHAVE, JSON.stringify({ roteiros: paraGuardar, ativo: estado.id })); } catch { /* sem armazenamento */ }
}

const escolherDia = (l, i) => (estado.dias.length < 2 ? '' : `<select data-dia="${i}" aria-label="Dia de ${esc(nomeDe(l))}">
  <option value="">Melhor dia</option>${estado.dias.map((d) => `<option value="${d.data}" ${l.dia === d.data ? 'selected' : ''}>${rotulo(d.data)}</option>`).join('')}</select>`);
const nomeDe = (l) => l.nome ?? [...(lidos?.lugares ?? []), ...(lidos?.fora ?? [])].find((x) => x.id === l.placeId)?.nome ?? 'Lugar do Google';
const textoDoHorario = (hs) => (!hs.length ? 'fechado' : hs.map((h) => (h.abre === h.fecha ? '24 horas' : `${h.abre} às ${h.fecha}`)).join(' e '));

const nota1 = (n) => n.toFixed(1).replace('.', ',');
const avaliacao = (d) => (d.rating ? `<span class="nota">★ ${nota1(d.rating)}</span> (${(d.userRatingCount ?? 0).toLocaleString('pt-BR')})` : '');
/** "Aberto agora, fecha às 20:00", com a cor da situação. */
function textoDaSituacao(d) {
  const s = situacao(d);
  if (!s) return 'Horário não informado';
  if (s.aberto) return `<span class="aberto">Aberto agora</span>${s.muda ? `, fecha às ${s.muda}` : ', 24 horas'}`;
  return `<span class="fechado">Fechado agora</span>${s.muda ? `, abre às ${s.muda}` : ', não abre mais hoje'}`;
}
const semanaToda = (d) => `<ul class="semana-toda">${proximosDias(d).map((x, i) => `<li ${i ? '' : 'class="hoje"'}><span>${i ? rotulo(x.data) : 'Hoje'}</span><span>${x.horarios ? textoDoHorario(x.horarios) : 'não informado'}${x.especial ? ' (horário especial)' : ''}</span></li>`).join('')}</ul>`;
const hojeEm = (d) => {
  const { horarios } = proximosDias(d)[0];
  return horarios ? `Hoje: ${textoDoHorario(horarios)}. ${textoDaSituacao(d)}` : 'Horário não informado';
};
const posicaoDe = (d) => ({ id: d.id, lat: d.location?.latitude, lng: d.location?.longitude });
const kmDaSaida = (d) => (lidos?.partida ? trajetoAPe(lidos.partida, posicaoDe(d)).km : 0);
const kmDeMim = (d) => trajetoAPe(eu, posicaoDe(d)).km;
const emKm = (km) => `${km.toFixed(1).replace('.', ',')} km`;
function textoDoPreco(d) {
  const faixa = faixaDePreco(d);
  if (!faixa) return PRECOS[d.priceLevel];
  return faixa.ate === null ? `a partir de R$ ${faixa.de}` : `R$ ${faixa.de} a ${faixa.ate}`;
}

/** Resultados na ordem e com os filtros escolhidos: [resultado, posição original]. */
function resultadosVisiveis() {
  if (!resultados.some((r) => r.doGoogle)) return resultados.map((r, i) => [r, i]);
  return classificar(resultados.map((r) => r.doGoogle), { ...filtro, ...(filtro.ordem === 'mim' ? { ordem: 'perto', distancia: kmDeMim } : { distancia: kmDaSaida }) }).map((i) => [resultados[i], i]);
}

const TEXTO_DA_ORDEM = {
  estrelas: 'Da maior nota para a menor. ', menos: 'Da menor nota para a maior. ', nota: 'A classificação pesa a nota e o número de avaliações. ',
};

function linhaDoResultado([x, i], posicao, ids, cheio) {
  const d = x.doGoogle;
  const linhas = d ? [
    [avaliacao(d) || 'Sem nota', esc(d.primaryTypeDisplayName?.text ?? ''), textoDoPreco(d)],
    [textoDaSituacao(d), eu ? `${emKm(kmDeMim(d))} de você` : lidos?.partida && `${emKm(kmDaSaida(d))} da saída`],
  ] : [[esc(x.endereco), x.semHorario && 'sem horário']];
  const marcado = criacao?.pontos.some((p) => p.placeId === x.placeId);
  const botao = criacao ? `<button type="button" data-a="por-${i}" aria-pressed="${marcado}">${marcado ? 'Desmarcar' : 'Marcar'}</button>`
    : x.hotel ? `<button type="button" data-a="sair-${i}">Partir daqui</button>`
      : ids.has(x.placeId) ? '<span class="s">No roteiro</span>'
        : `<button type="button" data-a="por-${i}" aria-label="Adicionar ${esc(x.nome)}" ${cheio ? 'disabled' : ''}>Adicionar</button>`;
  return `<li class="${ficha?.id === x.placeId ? 'ativo' : ''}"><button type="button" class="lugar" data-a="ver-${i}"><span class="pos">${d ? `${posicao}º` : '•'}</span>
    <b>${esc(x.nome)}</b><span class="s">${linhas.map((l) => l.filter(Boolean).join(' · ')).join('<br>')}</span></button>${botao}</li>`;
}

// ---------- tela do lugar ----------
// Só em memória: o Google não permite guardar estes dados.
const completos = new Map();
const fotos = new Map();
const umaVez = (guardados, chave, pedirDados) => {
  if (!guardados.has(chave)) {
    const p = pedirDados();
    p.catch(() => guardados.delete(chave));
    guardados.set(chave, p);
  }
  return guardados.get(chave);
};

/** Abre o lugar na tela de informações. Do Google, traz também fotos e comentários. */
async function abrirFicha(id, { mover = false } = {}) {
  const esta = { id, foto: 0, urls: {}, item: resultados.find((r) => r.placeId === id) };
  if (!ficha) telaAntes = document.body.dataset.tela;
  ficha = esta;
  const doGoogle = google && ehDoGoogle(id);
  esta.carregando = doGoogle;
  const horario = estado.escolhidos.find((l) => l.placeId === id)?.horario;
  const usar = (dados) => { esta.dados = comHorario(dados, horario); };
  const mostrar = () => { if (ficha === esta) desenhar(); };
  mostrarTela('info');
  desenhar();
  document.querySelector('.painel').scrollTop = 0;
  scrollTo(0, 0);
  try {
    if (!doGoogle) usar(esta.item?.dados ?? await cliente.detalhes(id));
    else {
      if (lidosDoGoogle.has(id)) { usar(await lidosDoGoogle.get(id)); mostrar(); }
      try {
        const tudo = await umaVez(completos, id, () => google.completo(id));
        if (!lidosDoGoogle.has(id)) lidosDoGoogle.set(id, Promise.resolve(tudo));
        usar(tudo);
        esta.completo = true;
      } catch (erro) { // servidor antigo ou limite do dia: mostra o básico
        esta.aviso = /limite/.test(erro.message) ? erro.message : 'Fotos e comentários não estão disponíveis agora.';
        if (!esta.dados) usar(await cliente.detalhes(id));
      }
    }
  } catch (erro) { esta.erro = erro.message; }
  esta.carregando = false;
  if (ficha !== esta) return; // já abriu outra ou fechou
  desenhar();
  if (esta.dados && mover) ruas?.ir(posicaoDe(esta.dados));
  $('ficha').querySelector('h2')?.focus({ preventScroll: true });
  if (esta.completo && esta.dados.photos?.length) verFoto(0);
}
function fecharFicha() {
  ficha = null;
  mostrarTela(telaAntes);
  desenhar();
}
/** Mostra uma foto. Cada uma só é pedida quando a pessoa chega nela, porque cada pedido conta no limite. */
async function verFoto(i) {
  const esta = ficha;
  esta.foto = i;
  desenharFicha();
  if (esta.urls[i]) return;
  try {
    const { name } = esta.dados.photos[i];
    const { url } = await umaVez(fotos, name, () => google.foto(name));
    esta.urls[i] = /^https:\/\//.test(url) ? { url } : { erro: 'Foto indisponível.' };
  } catch (erro) { esta.urls[i] = { erro: /limite/.test(erro.message) ? erro.message : 'Não foi possível carregar a foto.' }; }
  if (ficha === esta) desenharFicha();
}

const linkSeguro = (url) => (/^https?:\/\//.test(url ?? '') ? esc(url) : null);
const externo = (url, texto) => (linkSeguro(url) ? `<a href="${linkSeguro(url)}" target="_blank" rel="noopener">${texto}</a>` : texto);

function galeria(d) {
  const total = d.photos?.length;
  if (!total) return '';
  const i = ficha.foto;
  const { url, erro } = ficha.urls[i] ?? {};
  const autores = (d.photos[i].authorAttributions ?? []).map((a) => externo(a.uri?.replace(/^\/\//, 'https://'), esc(a.displayName ?? ''))).join(', ');
  return `<div class="fotos"><div class="quadro">${url ? `<img src="${esc(url)}" alt="Foto ${i + 1} de ${esc(d.displayName?.text ?? 'lugar')}" referrerpolicy="no-referrer">` : esc(erro ?? 'Carregando foto…')}</div>
    <div class="troca"><span>${i + 1} de ${total}${autores ? `. Foto: ${autores}` : ''}</span>
    <button type="button" data-a="foto-${i - 1}" aria-label="Foto anterior" ${i ? '' : 'disabled'}>Anterior</button><button type="button" data-a="foto-${i + 1}" aria-label="Próxima foto" ${i < total - 1 ? '' : 'disabled'}>Próxima</button></div></div>`;
}

/** O que o lugar oferece. O que o Google não informa não aparece. */
function comodidades(d) {
  const { parkingOptions: e = {}, paymentOptions: p = {}, accessibilityOptions: a = {} } = d;
  const itens = [
    [d.dineIn, 'Consumo no local'], [d.takeout, 'Para viagem'], [d.delivery, 'Entrega'], [d.reservable, 'Aceita reserva'],
    [d.servesBreakfast, 'Café da manhã'], [d.servesLunch, 'Almoço'], [d.servesDinner, 'Jantar'], [d.servesVegetarianFood, 'Opções vegetarianas'],
    [d.outdoorSeating, 'Mesas ao ar livre'], [d.liveMusic, 'Música ao vivo'], [d.goodForChildren, 'Bom para crianças'], [d.goodForGroups, 'Bom para grupos'],
    [d.allowsDogs, 'Aceita cachorros'], [d.restroom, 'Banheiro'], [e.freeParkingLot || e.freeStreetParking || e.freeGarageParking, 'Estacionamento grátis'],
    [e.paidParkingLot || e.paidStreetParking || e.paidGarageParking, 'Estacionamento pago'], [e.valetParking, 'Manobrista'],
    [p.acceptsCreditCards, 'Aceita cartão de crédito'], [p.acceptsCashOnly, 'Só dinheiro'], [a.wheelchairAccessibleEntrance, 'Entrada acessível para cadeira de rodas'],
  ].filter(([tem]) => tem);
  return itens.length ? `<h3>O que oferece</h3><ul class="tem">${itens.map(([, nome]) => `<li>${nome}</li>`).join('')}</ul>` : '';
}

function comentarios(d) {
  if (!d.reviews?.length) return '';
  const lista = d.reviews.map((r) => {
    const autor = r.authorAttribution ?? {};
    const retrato = /^https:\/\//.test(autor.photoUri ?? '') ? `<img src="${esc(autor.photoUri)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : '';
    const n = Math.min(5, Math.max(0, Math.round(r.rating ?? 0)));
    return `<li class="comentario"><header>${retrato}<div>${externo(autor.uri, `<b>${esc(autor.displayName ?? 'Pessoa no Google')}</b>`)}<br>
      <span class="nota" role="img" aria-label="${n} de 5 estrelas">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span> <span class="s">${esc(r.relativePublishTimeDescription ?? '')}</span></div></header>
      ${r.text?.text ? `<p>${esc(r.text.text)}</p>` : '<p class="s">Só deu a nota, sem comentário.</p>'}</li>`;
  }).join('');
  return `<h3>Comentários</h3><p class="s">Até 5 comentários, na ordem de relevância do Google Maps.</p><ul style="margin-top:12px">${lista}</ul>
    ${linkSeguro(d.googleMapsUri) ? `<p>${externo(d.googleMapsUri, 'Ver todos no Google Maps')}</p>` : ''}`;
}

function desenharFicha() {
  const alvo = $('ficha');
  alvo.hidden = !ficha;
  const html = ficha ? conteudoDaFicha() : '';
  if (alvo.conteudo === html) return; // não recarrega fotos à toa
  alvo.conteudo = html;
  alvo.innerHTML = html;
}
function conteudoDaFicha() {
  const voltar = '<div class="barra"><button type="button" data-a="fechar-0">← Voltar</button></div>';
  const d = ficha.dados;
  if (!d) return `${voltar}<p>${esc(ficha.erro ?? 'Carregando…')}</p>`;
  const naLista = (criacao?.pontos ?? estado.escolhidos).some((l) => l.placeId === d.id);
  const linha = [avaliacao(d), esc(d.primaryTypeDisplayName?.text ?? ''), textoDoPreco(d)].filter(Boolean).join(' · ');
  const contato = [
    d.nationalPhoneNumber && `<a href="tel:${esc(d.nationalPhoneNumber.replace(/[^\d+]/g, ''))}">${esc(d.nationalPhoneNumber)}</a>`,
    linkSeguro(d.websiteUri) && externo(d.websiteUri, 'Site'),
    linkSeguro(d.googleMapsUri) && externo(d.googleMapsUri, 'Ver no Google Maps'),
  ].filter(Boolean).join(' · ');
  const aviso = ficha.carregando ? 'Carregando fotos e comentários…' : ficha.aviso
    ?? (google ? '' : 'Fotos, estrelas e comentários vêm do Google Maps e aparecem quando ele está ativado.');
  return `${voltar}${ficha.completo ? galeria(d) : ''}<h2 tabindex="-1">${esc(d.displayName?.text ?? 'Lugar')}</h2>
    ${linha ? `<p>${linha}</p>` : ''}<p>${textoDaSituacao(d)}</p>${d.editorialSummary?.text ? `<p>${esc(d.editorialSummary.text)}</p>` : ''}
    <div class="acoes">${naLista ? `<button type="button" data-a="fichatirar-0">${criacao ? 'Desmarcar' : 'Remover do roteiro'}</button>`
      : `<button type="button" class="p" data-a="fichapor-0" ${!criacao && estado.escolhidos.length >= MAX_NA_VIAGEM ? 'disabled' : ''}>${criacao ? 'Marcar para o roteiro' : 'Adicionar ao roteiro'}</button>`}
      ${criacao ? '' : '<button type="button" data-a="fichasair-0">Partir daqui</button><button type="button" data-a="fichaterminar-0">Terminar aqui</button>'}</div>
    ${aviso ? `<p class="s" role="status" style="margin-top:12px">${esc(aviso)}</p>` : ''}
    <h3>Endereço e contato</h3><p>${esc(d.formattedAddress ?? 'Endereço não informado')}</p>${contato ? `<p>${contato}</p>` : ''}
    ${d.regularOpeningHours || d.currentOpeningHours ? `<h3>Horários</h3>${semanaToda(d)}` : ''}
    ${comodidades(d)}${comentarios(d)}${ehDoGoogle(d.id) ? '<p class="s" style="margin-top:20px">Dados: Google Maps</p>' : ''}`;
}
/** O lugar da ficha no formato de um resultado de busca. Dados do Google não são guardados. */
const itemDaFicha = () => ({
  placeId: ficha.id, nome: ficha.dados.displayName?.text, dados: ficha.item?.dados, semHorario: !ficha.dados.regularOpeningHours,
});
const marcarDaFicha = () => marcar({ ...itemDaFicha(), ...posicaoDe(ficha.dados), placeId: ficha.id });

function desenharLugares() {
  $('partida').textContent = estado.partida ? `Saindo de ${estado.partida.nome ?? lidos?.partida.nome ?? 'lugar do Google'}` : 'Escolha de onde você vai sair';
  $('chegada').innerHTML = estado.chegada
    ? `<span>Voltando para ${esc(estado.chegada.nome ?? lidos?.fim.nome ?? 'lugar do Google')}</span><button type="button" data-a="mesma-0">Voltar ao ponto de saída</button>`
    : '<span class="s">Volta para o mesmo lugar no fim do dia. Para terminar em outro, abra o lugar e use Terminar aqui.</span>';
  $('dias').innerHTML = estado.dias.map((d, i) => `<li class="linha"><div class="campos" style="flex:1 1 300px;margin:0">
    <label>${rotulo(d.data).slice(0, 3)}<input id="data-${i}" data-campo="data" data-i="${i}" type="date" value="${d.data}"></label>
    <label>Sair às<input id="saida-${i}" data-campo="saida" data-i="${i}" type="time" value="${d.saida}"></label>
    <label>Voltar até<input id="volta-${i}" data-campo="volta" data-i="${i}" type="time" value="${d.volta}"></label></div>
    ${estado.dias.length > 1 ? `<button type="button" data-a="tirardia-${i}" aria-label="Remover ${rotulo(d.data)}">Remover</button>` : ''}</li>`).join('');
  const ids = new Set(estado.escolhidos.map((l) => l.placeId));
  const cheio = ids.size >= MAX_NA_VIAGEM;
  $('escolhidos').innerHTML = estado.escolhidos.map((l, i) => {
    const lido = lidos?.lugares.find((c) => c.id === l.placeId);
    const fora = lidos?.fora.find((f) => f.id === l.placeId);
    const info = fora ? `Fora: ${fora.motivo}`
      : lido ? estado.dias.map((d, k) => `${rotulo(d.data)}: ${textoDoHorario(lido.horariosPorDia[k])}`).join(' · ') : '';
    const nome = nomeDe(l);
    const semana = (lido ?? fora)?.semana;
    const periodos = l.horario?.periodos ?? semana?.find((h) => h.length) ?? [];
    const marcados = l.horario?.semana ?? TODOS_OS_DIAS.filter((d) => !semana || semana[d].length);
    const hora = (campo, k, texto) => `<label>${texto}<input type="time" data-h="${campo}${k}" value="${esc(periodos[k]?.[campo] ?? '')}"></label>`;
    const { dados } = lido ?? fora ?? {};
    return `<li class="linha"><div><h3><button type="button" class="nome-lugar" data-a="escolhido-${i}">${esc(nome)}</button></h3>
      ${dados?.rating ? `<span class="s">${avaliacao(dados)}</span><br>` : ''}<span class="s">${esc(info)}${l.suposto ? '. Horário não informado: confirme abaixo' : ''}</span>
      ${dados && !l.suposto ? `<br><span class="s">${hojeEm(dados)}</span>` : ''}</div>
      ${escolherDia(l, i)}
      <button type="button" data-a="fixo-${i}" aria-pressed="${l.prioridade > 1}">${l.prioridade > 1 ? 'Imperdível' : 'Marcar imperdível'}</button>
      <button type="button" data-a="tirar-${i}" aria-label="Remover ${esc(nome)}">Remover</button>
      ${dados ? `<details class="semanal" data-id="${esc(l.placeId)}" ${semanasAbertas.has(l.placeId) ? 'open' : ''}><summary>Horários da semana</summary>${semanaToda(dados)}</details>` : ''}
      <details class="horas" data-id="${esc(l.placeId)}" data-i="${i}" ${abertos.has(l.placeId) ? 'open' : ''}><summary>Mudar dias e horários</summary>
        <fieldset class="semana"><legend>Abre em</legend>${SEMANA.map((d, k) => `<label><input type="checkbox" data-s="${k}" ${marcados.includes(k) ? 'checked' : ''}>${d}</label>`).join('')}</fieldset>
        <div class="campos">${hora('abre', 0, 'Abre')}${hora('fecha', 0, 'Fecha')}${hora('abre', 1, 'Reabre (se fechar no meio)')}${hora('fecha', 1, 'Fecha de novo')}</div>
        ${l.horario && !l.suposto ? `<button type="button" data-a="original-${i}">Voltar ao original</button>` : ''}</details></li>`;
  }).join('') || '<li class="linha s">Nenhum lugar ainda. Adicione da lista ao lado do mapa.</li>';
  $('dica').textContent = google ? 'Ligue uma ou mais categorias. Ao mover o mapa, a nova área é buscada. Ou procure por nome, como "padaria em Olinda". Toque em um lugar para ver fotos e comentários.'
    : 'Busca nos exemplos e no OpenStreetMap. Não achou? Encontre o lugar no Google Maps e cole aqui o endereço da página.';
  $('categorias').hidden = !google;
  $('categorias').innerHTML = google ? CATEGORIAS.map(([nome, , icone], i) => `<button type="button" data-a="categoria-${i}" aria-pressed="${ativas.includes(i)}"><span aria-hidden="true">${icone}</span> ${nome}</button>`).join('') : '';
  const comNotas = resultados.some((r) => r.doGoogle);
  $('dica').hidden = comNotas;
  $('filtros').hidden = !comNotas;
  $('ordem').value = filtro.ordem;
  $('minimo').value = filtro.minimo;
  $('so-abertos').checked = filtro.soAbertos;
  const visiveis = resultadosVisiveis();
  $('mostrar-mais').hidden = !paraMostrarMais().length;
  const semPreco = filtro.preco ? resultados.filter((r) => r.doGoogle && !faixaDePreco(r.doGoogle)).length : 0;
  if (comNotas) $('contagem').textContent = `${visiveis.length} de ${resultados.length} lugares. ${semPreco ? `${semPreco} sem preço no Google ficaram de fora. ` : ''}${TEXTO_DA_ORDEM[filtro.ordem] ?? ''}Dados: Google Maps.`;
  else if (!google) $('contagem').textContent = 'Para classificar por estrelas, ative o Google Maps: o mapa gratuito não tem notas.';
  $('resultados').innerHTML = visiveis.map((x, n) => linhaDoResultado(x, n + 1, ids, cheio)).join('');
  $('ver').textContent = ids.size ? `Ver itinerário com ${ids.size} ${ids.size === 1 ? 'lugar' : 'lugares'}` : 'Ver itinerário';
  $('ver').disabled = !ids.size || !estado.partida;
}

const minutosDe = (hora) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));

/** O dia aberto, na mesma ordem, feito inteiro em cada transporte. */
function compararTransportes() {
  const dia = estado.dias[estado.dia];
  const porId = new Map(lidos.lugares.map((l) => [l.id, l]));
  const lugares = roteiroDoDia().etapas.map((e) => ({ ...porId.get(e.id), horarios: porId.get(e.id).horariosPorDia[estado.dia] }));
  const limite = minutosDe(dia.volta) + (dia.volta <= dia.saida ? 1440 : 0);
  return Object.keys(MODOS).map((modo) => {
    // voltaAte igual à saída dá 24 horas: aqui interessa saber quando terminaria.
    const v = avaliarOrdem({
      hotel: lidos.partida, destino: lidos.fim, lugares, saida: dia.saida, voltaAte: dia.saida,
      trajetos: (de, para) => calcularTrecho(modo, de, para),
    });
    const fim = v.voltaAoHotel && minutosDe(v.voltaAoHotel) + (v.voltaAoHotel <= dia.saida ? 1440 : 0);
    return { modo, fim: v.voltaAoHotel, passa: fim ? Math.max(0, fim - limite) : 0, preco: v.precoTotal, perde: v.naoCouberam.length };
  });
}

/** Troca o conteúdo só se mudou, para não fechar menus nem perder o cursor. */
function por(id, html) {
  const alvo = $(id);
  if (alvo.conteudo === html) return;
  alvo.conteudo = html;
  alvo.innerHTML = html;
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const corDoDia = (d) => CORES_DOS_DIAS[d % CORES_DOS_DIAS.length];
/** Faz a conta ou o desenho como se o dia d fosse o aberto. */
function noDia(d, fazer) {
  const [dia, passo] = [estado.dia, estado.passo];
  if (d !== dia) [estado.dia, estado.passo] = [d, -1];
  try { return fazer(); } finally { [estado.dia, estado.passo] = [dia, passo]; }
}

function desenharViagem() {
  const n = estado.escolhidos.length;
  const { dias } = estado;
  $('desfazer').disabled = !historico.length;
  $('refazer').disabled = !futuro.length;
  por('resumo-viagem', `${dias.length > 1 ? `${rotulo(dias[0].data)} a ${rotulo(dias.at(-1).data)}, ${dias.length} dias` : rotulo(dias[0].data)} · ${n ? plural(n, 'lugar', 'lugares') : 'nenhum lugar ainda'} · ${reais(somarGastos().total)} previstos`);
}

function htmlDaReserva(r, apagar) {
  const [tipo, icone_] = RESERVAS[r.tipo] ?? RESERVAS.outro;
  const linha = [r.data && rotulo(r.data), r.hora, r.codigo && `código ${esc(r.codigo)}`, r.valor && reais(r.valor)].filter(Boolean).join(' · ');
  return `<li class="reserva"><span aria-hidden="true">${icone_}</span><div><h3>${esc(r.nome)}</h3><span class="s">${tipo}${linha ? ` · ${linha}` : ''}</span></div>
    ${apagar === undefined ? '' : `<button type="button" data-a="tirarreserva-${apagar}" aria-label="Remover ${esc(r.nome)}">Remover</button>`}</li>`;
}
const emOrdem = (reservas) => reservas.map((r, i) => [r, i]).sort(([a], [b]) => `${a.data || '9'}${a.hora || ''}`.localeCompare(`${b.data || '9'}${b.hora || ''}`));

/** Todas as paradas de um dia no Google Maps, que aceita até 9 no meio do caminho por link. */
function linkDoDia(pontos) {
  if (pontos.length > 11) return null;
  return `https://www.google.com/maps/dir/?${new URLSearchParams({
    api: '1', travelmode: 'driving', origin: pontoDe(pontos[0]), destination: pontoDe(pontos.at(-1)), waypoints: pontos.slice(1, -1).map(pontoDe).join('|'),
  })}`;
}

function htmlDoTrecho(i, corrida, pontos) {
  const para = pontos[i + 1];
  const pe = corrida.modo === 'pe';
  const botao = (modo) => {
    const c = calcularTrecho(modo, pontos[i], para);
    return `<button type="button" class="modo ${modo}" data-a="modo-${modo}-${i}" aria-pressed="${corrida.modo === modo}" aria-label="${MODOS[modo].nome}, ${tempo(c.minutos)}${c.preco ? `, ${reais(c.preco)}` : ''}">
      ${icone(modo)}<span>${tempo(c.minutos)}</span><small>${c.preco ? reais(c.preco) : 'Grátis'}</small></button>`;
  };
  const k = `t-${estado.id}-${estado.dia}-${i}`;
  return `<li class="trecho ${pe ? 'pe' : ''}"><details data-k="${k}" ${expandidos.has(k) ? 'open' : ''}><summary>${icone(corrida.modo)}${tempo(corrida.minutos)}${corrida.km ? `, ${emKm(corrida.km)}` : ''}${corrida.preco ? `, ${reais(corrida.preco)}` : ''}</summary>
    <div class="modos">${Object.keys(MODOS).map(botao).join('')}</div>
    <a href="${esc(linkMaps(para, corrida.modo))}" target="_blank" rel="noopener">Abrir no Google Maps</a>${['pe', 'bici'].includes(corrida.modo) ? '' : `<a href="${esc(linkUber(para))}" target="_blank" rel="noopener">Pedir Uber</a>`}</details></li>`;
}

const ALCA = '<svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="4" r="1.8"/><circle cx="11" cy="4" r="1.8"/><circle cx="5" cy="10" r="1.8"/><circle cx="11" cy="10" r="1.8"/><circle cx="5" cy="16" r="1.8"/><circle cx="11" cy="16" r="1.8"/></svg>';
function htmlDaParada(e, i, lugar, ultimo) {
  const indice = estado.escolhidos.findIndex((l) => l.placeId === lugar.id);
  const l = estado.escolhidos[indice];
  const k = `p-${estado.id}-${lugar.id}`;
  return `<li class="parada ${estado.passo === i + 1 ? 'atual' : ''}" data-id="${esc(lugar.id)}">
    <div class="linha-nome"><button type="button" class="nome" data-a="parada-${i}"><span class="num">${i + 1}</span><span><h3>${esc(lugar.nome)}</h3><span class="s">${e.entrada} às ${e.saida}${e.esperaMinutos ? `, espera ${tempo(e.esperaMinutos)} para abrir` : ''}${lugar.dados?.rating ? ` · ${avaliacao(lugar.dados)}` : ''}</span></span></button>
    <span class="alca" data-arrastar="${esc(lugar.id)}" title="Arraste para mudar a ordem ou o dia">${ALCA}</span></div>
    <textarea id="nota-${indice}" data-nota="${esc(lugar.id)}" rows="1" maxlength="1000" aria-label="Notas sobre ${esc(lugar.nome)}" placeholder="Adicionar notas">${esc(l.nota ?? '')}</textarea>
    <details class="mais" data-k="${esc(k)}" ${expandidos.has(k) ? 'open' : ''}><summary>Ordem, duração e dia</summary><div class="acoes"><button type="button" data-a="sobe-${i}" ${i === 0 ? 'disabled' : ''}>Antes</button><button type="button" data-a="desce-${i}" ${i === ultimo ? 'disabled' : ''}>Depois</button>
    <button type="button" data-a="menos-${i}" aria-label="Diminuir 15 minutos em ${esc(lugar.nome)}" ${lugar.duracao <= 15 ? 'disabled' : ''}>−</button><span>${tempo(lugar.duracao)}</span><button type="button" data-a="mais-${i}" aria-label="Aumentar 15 minutos em ${esc(lugar.nome)}">+</button>
    ${escolherDia(l, indice)}<button type="button" data-a="fora-${i}" aria-label="Remover ${esc(lugar.nome)}">Remover</button></div></details></li>`;
}

/** Um dia do itinerário: reservas, notas, paradas e o caminho entre elas. */
function htmlDoDia(d) {
  const doDia = roteiroDoDia();
  const { data, nota } = estado.dias[d];
  const reservas = emOrdem(estado.reservas).filter(([r]) => r.data === data);
  let corpo = '<p class="s" style="padding:12px 0">Dia livre. Adicione um lugar ou arraste um de outro dia.</p>';
  let resumo = 'Livre';
  let noMaps = null;
  if (doDia) {
    const pontos = pontosDaRota();
    const ultimo = doDia.etapas.length - 1;
    const ponta = (passo, hora, texto) => `<li class="parada ${estado.passo === passo ? 'atual' : ''}"><button type="button" class="nome" data-a="ir-${passo}"><span class="num" style="background:var(--sun);color:#0d2038">${passo ? 'F' : 'I'}</span><span><h3>${esc(texto)}</h3><span class="s">${hora}</span></span></button></li>`;
    corpo = `<ol>${ponta(0, `Saída às ${doDia.saidaDoHotel}`, lidos.partida.nome)}${doDia.etapas.map((e, i) => htmlDoTrecho(i, e.corrida, pontos) + htmlDaParada(e, i, pontos[i + 1], ultimo)).join('')}
      ${htmlDoTrecho(ultimo + 1, doDia.corridaDeVolta, pontos)}${ponta(ultimo + 2, `Chegada às ${doDia.voltaAoHotel}`, lidos.fim.nome)}</ol>`;
    resumo = `${plural(doDia.etapas.length, 'lugar', 'lugares')}<br>${tempo(doDia.deslocamentoMinutos)} em trajeto, ${reais(doDia.precoTotal)}`;
    noMaps = linkDoDia(pontos);
  }
  return `<details class="dia" data-d="${d}" style="--d:${corDoDia(d)}" ${fechados.has(`${estado.id}-${data}`) ? '' : 'open'}><summary><h2>${rotulo(data)}</h2><span class="s">${resumo}</span></summary>
    <textarea id="nota-dia-${d}" data-nota-dia="${d}" rows="1" maxlength="1000" aria-label="Notas de ${rotulo(data)}" placeholder="Notas do dia" style="margin-top:8px">${esc(nota ?? '')}</textarea>
    ${reservas.length ? `<ul>${reservas.map(([r]) => htmlDaReserva(r)).join('')}</ul>` : ''}${corpo}
    <div class="acoes"><button type="button" data-a="adicionarem-${d}">Adicionar lugar</button>${noMaps ? `<a href="${esc(noMaps)}" target="_blank" rel="noopener" style="padding:10px">Dia inteiro no Google Maps</a>` : ''}</div></details>`;
}

function desenharRotas() {
  const varios = estado.dias.length > 1;
  const fora = [
    ...(lidos?.fora ?? []),
    ...(atual?.naoCouberam ?? []).map((id) => {
      const l = lidos.lugares.find((c) => c.id === id);
      const fixo = l.dia && !l.horariosPorDia[estado.dias.findIndex((d) => d.data === l.dia)].length;
      return {
        nome: l.nome,
        motivo: fixo ? `fechado em ${rotulo(l.dia)}, o dia que você escolheu`
          : estado.plano ? 'fechado na chegada ou passa do horário de volta nesta ordem'
            : varios ? 'não coube; aumente os lugares por dia, o horário ou os dias' : 'não coube no dia',
      };
    }),
  ];
  const listaFora = fora.length ? `<h2>Ficou de fora</h2><ul>${fora.map((f) => `<li class="linha"><div><h3>${esc(f.nome ?? 'Lugar')}</h3><span class="s">${esc(f.motivo)}</span></div></li>`).join('')}</ul>` : '';
  if (!atual?.lugares) {
    por('rotas', `<h2 style="margin-top:0">${estado.escolhidos.length ? 'Nenhum lugar coube no itinerário' : 'Comece pelo primeiro lugar'}</h2>
      <p>${!estado.escolhidos.length ? 'Escolha lugares na lista ao lado do mapa. O itinerário se monta sozinho.' : estado.partida ? 'Tente outra data, saia mais cedo ou volte mais tarde, em Ajustes.' : 'Escolha de onde você vai sair: abra um lugar e use Partir daqui.'}</p>
      <div class="acoes"><button type="button" class="p" data-a="adicionarem-0">Adicionar lugar</button></div>${listaFora}`);
    return;
  }
  const resumo = (v) => `<b>${reais(v.precoTotal)}</b><span class="s">${varios ? plural(v.dias.filter(Boolean).length, 'dia', 'dias') : `Volta às ${v.dias[0].voltaAoHotel}`}, ${tempo(v.parado)} em trajeto e espera</span>`;
  const opcoes = rotas.map((v) => `<button type="button" data-a="rota-${v.prioridades[0]}" aria-pressed="${!estado.plano && v === atual}">
    <span>${esc(v.prioridades.length === 3 ? 'Melhor em tudo' : v.prioridades.map((i) => PRIORIDADES[i].nome).join(' e '))}</span>${resumo(v)}</button>`).join('');
  const minha = estado.plano ? `<button type="button" aria-pressed="true"><span>Minha ordem</span>${resumo(atual)}</button>` : '';
  const temGoogle = [lidos.partida, lidos.fim, ...lidos.lugares].some((p) => ehDoGoogle(p.id));
  const origem = temGoogle ? 'As distâncias de lugares vindos do Google são estimadas em linha reta, sem considerar o sentido das ruas.' : {
    pendente: '', medindo: 'Medindo as distâncias pelas ruas…',
    pronta: 'De carro, distâncias pelas ruas, respeitando mão e contramão. A pé, linha reta com 30% a mais, a 4,5 km/h. Moto e bicicleta são estimadas a partir do carro. Rotas: OSRM, dados © colaboradores do OpenStreetMap.',
    falhou: 'Distâncias estimadas em linha reta: o serviço de rotas não respondeu nesta rede.',
  }[medicao];
  const comparacao = roteiroDoDia() ? `<h2>${rotulo(estado.dias[estado.dia].data)} inteiro no mesmo transporte</h2><div class="modos">${compararTransportes().map((c) => `<button type="button" class="modo ${c.modo}" data-a="tudo-${c.modo}-0" aria-pressed="${estado.transporte === c.modo}">
    ${icone(c.modo)}<b>${MODOS[c.modo].nome}</b><span>${c.fim ? `Termina ${c.fim}` : 'Não dá tempo'}</span><small>${c.perde ? `Perde ${plural(c.perde, 'lugar', 'lugares')}` : c.passa ? `Passa ${tempo(c.passa)}` : 'Dentro do horário'}</small><small>${c.preco ? reais(c.preco) : 'Grátis'}</small></button>`).join('')}</div>
    <p class="s" style="margin-top:8px">A escolha vale para todos os dias. ${estado.transporte === 'auto' ? '' : '<button type="button" data-a="tudo-auto-0">Voltar ao recomendado</button>'}</p>` : '';
  por('rotas', `<div class="op">${opcoes}${minha}</div>${estado.plano ? '<div class="acoes"><button type="button" data-a="otimizar">Otimizar a ordem de novo</button></div>' : ''}
    ${estado.dias.map((_, d) => noDia(d, () => htmlDoDia(d))).join('')}
    <div class="acoes" style="margin-top:24px"><button type="button" data-a="maisdia-0" ${estado.dias.length >= MAX_DIAS ? 'disabled' : ''}>Adicionar dia</button></div>
    ${listaFora}${comparacao}<p class="s" id="origem-distancia" style="margin-top:16px">${origem}</p>${atual.exato ? '' : '<p class="s" style="margin-top:16px">Com mais de 12 lugares, a divisão em dias é aproximada e pode não ser a melhor possível.</p>'}${lidos.avisos && !exemplo ? '<p class="s" style="margin-top:16px">Há lugares com o horário da semana normal. Confirme se a data for feriado.</p>' : ''}`);
}

// ---------- reservas, gastos e listas ----------
function desenharReservas() {
  por('lista-reservas', emOrdem(estado.reservas).map(([r, i]) => htmlDaReserva(r, i)).join('')
    || '<li class="s">Nenhuma reserva. As que têm data aparecem também no dia certo do itinerário.</li>');
}

/** Corridas estimadas, reservas com valor e gastos lançados, por categoria. */
function somarGastos() {
  const por_ = Object.fromEntries(Object.keys(GASTOS).map((c) => [c, 0]));
  por_.transporte += atual?.precoTotal ?? 0;
  for (const r of estado.reservas) por_[GASTO_DA_RESERVA[r.tipo] ?? 'outro'] += r.valor ?? 0;
  for (const g of estado.gastos) por_[g.tipo in por_ ? g.tipo : 'outro'] += g.valor;
  return { categorias: por_, total: Object.values(por_).reduce((a, b) => a + b, 0) };
}
function desenharGastos() {
  const { categorias, total } = somarGastos();
  const { orcamento, pessoas } = estado;
  const sobra = orcamento ? orcamento - total : null;
  const maior = Math.max(...Object.values(categorias)) || 1;
  por('resumo-gastos', `<p class="s">Total previsto</p><p class="total">${reais(total)}</p>
    ${orcamento ? `<div class="medidor ${sobra < 0 ? 'passou' : ''}"><i style="width:${Math.min(100, (total / orcamento) * 100)}%"></i></div><p>${sobra < 0 ? `Passou ${reais(-sobra)} do orçamento` : `Restam ${reais(sobra)} de ${reais(orcamento)}`}</p>` : ''}
    ${pessoas > 1 ? `<p>${reais(total / pessoas)} por pessoa, entre ${pessoas}</p>` : ''}
    <ul class="fatias">${Object.entries(categorias).filter(([, v]) => v).map(([c, v]) => `<li><span>${GASTOS[c]}</span><b>${reais(v)}</b><i style="width:${(v / maior) * 100}%"></i></li>`).join('')}</ul>`);
  for (const [id, v] of [['orcamento', orcamento ?? ''], ['pessoas', pessoas]]) if (document.activeElement !== $(id)) $(id).value = v;
  const linha = (nome, tipo, valor, botao = '') => `<li class="linha"><div><h3>${esc(nome)}</h3><span class="s">${tipo}</span></div><b>${reais(valor)}</b>${botao}</li>`;
  por('lista-gastos', [
    atual?.precoTotal ? linha('Corridas do itinerário', 'Estimativa automática', atual.precoTotal) : '',
    ...estado.reservas.filter((r) => r.valor).map((r) => linha(r.nome, 'Reserva', r.valor)),
    ...estado.gastos.map((g, i) => linha(g.nome, GASTOS[g.tipo] ?? 'Outros', g.valor, `<button type="button" data-a="tirargasto-${i}" aria-label="Remover ${esc(g.nome)}">Remover</button>`)),
  ].join('') || '<li class="s">Nenhum lançamento ainda.</li>');
}

function desenharListas() {
  por('todas-listas', estado.listas.map((l, i) => `<section><div class="topo"><h2>${esc(l.nome)}</h2><span class="s">${l.itens.filter((x) => x.feito).length} de ${l.itens.length}</span><button type="button" data-a="tirarlista-${i}" aria-label="Apagar a lista ${esc(l.nome)}">Apagar</button></div>
    <ul>${l.itens.map((x, j) => `<li class="item"><label class="marca"><input type="checkbox" data-item="${i}-${j}" ${x.feito ? 'checked' : ''}><span class="${x.feito ? 'feito' : ''}">${esc(x.texto)}</span></label><button type="button" data-a="tiraritem-${i}-${j}" aria-label="Remover ${esc(x.texto)}">Remover</button></li>`).join('')}</ul>
    <form class="busca" data-lista="${i}" style="margin-top:12px"><input id="item-novo-${i}" type="text" maxlength="120" required aria-label="Novo item em ${esc(l.nome)}" placeholder="Novo item"><button type="submit">Adicionar</button></form></section>`).join('')
    || '<p class="s">Nenhuma lista. Use um modelo ou crie a sua.</p>');
  const faltam = Object.keys(MODELOS).filter((m) => !estado.listas.some((l) => l.nome === m));
  por('modelos', faltam.map((m) => `<button type="button" data-a="modelo-${Object.keys(MODELOS).indexOf(m)}">Usar modelo: ${m}</button>`).join(''));
}

function pontosDaRota() {
  const porId = new Map(lidos.lugares.map((c) => [c.id, c]));
  return [lidos.partida, ...roteiroDoDia().etapas.map((e) => porId.get(e.id)), lidos.fim];
}
/** Pontos distintos para o mapa: a volta ao mesmo lugar não vira outro pino. */
const semVoltaRepetida = (pontos) => (lidos.fim.id === lidos.partida.id ? pontos.slice(0, -1)
  : [...pontos.slice(0, -1), { ...pontos.at(-1), rotulo: 'F' }]);

function linkMaps(para, modo) {
  const url = new URL(linkDeNavegacao(para));
  if (!ehDoGoogle(para.id)) {
    url.searchParams.delete('destination_place_id');
    url.searchParams.set('destination', `${para.lat},${para.lng}`);
  }
  url.searchParams.set('travelmode', MODOS[modo].maps);
  return url.href;
}
function linkUber(para) {
  return `https://m.uber.com/ul/?${new URLSearchParams({
    action: 'setPickup', pickup: 'my_location',
    'dropoff[latitude]': para.lat, 'dropoff[longitude]': para.lng, 'dropoff[nickname]': para.nome,
  })}`;
}

/** Posições na tela. Com dados do Google usa só a sequência, sem geografia. */
function posicionar(pontos, w, h) {
  const m = 44;
  let pos;
  if (exemplo) {
    const xs = pontos.map((p) => p.lng);
    const ys = pontos.map((p) => -p.lat);
    const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
    const dx = Math.max(...xs) - x0 || 1;
    const dy = Math.max(...ys) - y0 || 1;
    pos = pontos.map((_, i) => ({ x: m + ((xs[i] - x0) / dx) * (w - 2 * m), y: m + ((ys[i] - y0) / dy) * (h - 2 * m) }));
  } else {
    pos = pontos.map((_, i) => ({
      x: m + (pontos.length > 1 ? i / (pontos.length - 1) : 0.5) * (w - 2 * m), y: h / 2 + (i % 2 ? -1 : 1) * h * 0.18,
    }));
  }
  // Afasta paradas vizinhas para que todas possam ser tocadas.
  for (let volta = 0; volta < 120; volta++) {
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        const a = pos[i];
        const b = pos[j];
        const vx = b.x - a.x || 0.1 * (j - i);
        const vy = b.y - a.y || 0.1;
        const d = Math.hypot(vx, vy);
        if (d >= 50) continue;
        const f = (50 - d) / d / 2;
        a.x -= vx * f; a.y -= vy * f; b.x += vx * f; b.y += vy * f;
      }
    }
    for (const p of pos) {
      p.x = Math.min(w - m, Math.max(m, p.x));
      p.y = Math.min(h - m, Math.max(m, p.y));
    }
  }
  return pos;
}

// ---------- criar roteiro no mapa ----------
/** Lugares que podem ser tocados: os marcados e os que estão na lista de resultados. */
function candidatos() {
  const itens = new Map();
  const marcados = new Map(criacao.pontos.map((p) => [p.placeId, p]));
  for (const [r] of resultadosVisiveis()) {
    const dados = r.doGoogle ?? r.dados ?? clienteDeExemplo.dados(r.placeId);
    if (dados && !itens.has(r.placeId)) itens.set(r.placeId, marcados.get(r.placeId) ?? { ...r, ...posicaoDe(dados) });
  }
  for (const [id, p] of marcados) itens.set(id, p); // os que saíram da lista vão para o fim, sem mexer nos outros
  return [...itens.values()];
}
const ordemDoMarcado = (id) => criacao.pontos.findIndex((p) => p.placeId === id) + 1;

async function comecarCriacao() {
  criacao = { nome: `Roteiro ${roteiros.length + 1}`, saida: 'primeiro', pontos: [] };
  ficha = null;
  mostrarErro('');
  if (exemplo && !resultados.length) resultados = await clienteDeExemplo.buscarLugares('');
  desenhar();
  const pontos = candidatos();
  if (exemplo && pontos.length) ruas?.enquadrar(pontos);
  mostrarTela('mapa');
  document.querySelector('.mapa').scrollIntoView({ block: 'start' });
}
function sairDaCriacao() {
  criacao = null;
  ficha = null;
  desenhar();
}

/** Marca o lugar, ou desmarca se já estava marcado. */
function marcar(item) {
  if (ordemDoMarcado(item.placeId)) criacao.pontos = criacao.pontos.filter((p) => p.placeId !== item.placeId);
  else if (criacao.pontos.length >= MAX_NA_VIAGEM) { mostrarErro(`Um roteiro aceita até ${MAX_NA_VIAGEM} pontos.`); return; } else criacao.pontos.push(item);
  mostrarErro('');
  desenhar();
}
/** Toque em um lugar do próprio mapa do Google. */
async function marcarDoMapa(id) {
  const esta = criacao;
  const conhecido = candidatos().find((c) => c.placeId === id);
  if (conhecido) { marcar(conhecido); return; }
  try {
    const d = await cliente.detalhes(id);
    if (criacao === esta) marcar({ placeId: id, nome: d.displayName?.text, semHorario: !d.regularOpeningHours, ...posicaoDe(d) });
  } catch (erro) { mostrarErro(erro.message); }
}
/** Toque em uma rua ou área sem lugar: vira um ponto do roteiro, aberto o dia todo. */
async function marcarVazio({ lat, lng }) {
  if (!criacao) return;
  const [a, b] = [Number(lat.toFixed(6)), Number(lng.toFixed(6))];
  criacao.soltos = (criacao.soltos ?? 0) + 1;
  const { placeId, nome, dados } = resultadoDoLink({ nome: `Ponto ${criacao.soltos}`, endereco: 'Marcado no mapa', lat: a, lng: b });
  const ponto = { placeId, nome, dados, solto: true, lat: a, lng: b };
  marcar(ponto);
  if (!exemplo) return; // com o mapa do Google, a posição não vai para outro serviço
  const rua = await nomeDoPonto(ponto);
  if (!rua || !criacao?.pontos.includes(ponto)) return;
  ponto.nome = rua;
  ponto.dados = { ...dados, displayName: { text: rua } };
  desenhar();
}

function salvarCriacao() {
  const { pontos, saida } = criacao;
  const limpo = ({ placeId, nome, dados }) => ({ placeId, nome, dados });
  const partida = saida === 'atual' ? estado.partida : limpo(pontos[0]);
  const escolhidos = pontos.filter((p) => p.placeId !== partida.placeId).map((p) => ({
    ...limpo(p), ...(p.solto ? { horario: SEMPRE_ABERTO } : p.semHorario && { horario: HORARIO_SUPOSTO, suposto: true }),
  }));
  const roteiro = novoRoteiro({ nome: $('nome-novo').value.trim() || criacao.nome, partida, escolhidos });
  criacao = null;
  incluir(roteiro, 'rotas');
  mostrarTela('info');
}

function desenharCriacao() {
  document.querySelector('.mapa').classList.toggle('criando', Boolean(criacao));
  $('destino').hidden = !diaDestino || Boolean(criacao);
  if (diaDestino) $('destino').innerHTML = `Adicionando em ${rotulo(diaDestino)}<button type="button" data-a="semdestino-0">Cancelar</button>`;
  $('criacao').hidden = !criacao || Boolean(ficha);
  document.querySelector('.abas').hidden = Boolean(criacao || ficha) || aba === 'roteiros';
  $('ir-info').textContent = criacao ? `Salvar roteiro (${criacao.pontos.length})` : ficha ? 'Sobre o lugar' : 'Informações';
  for (const id of ['criar', 'tudo', 'tracar']) $(id).hidden = Boolean(criacao);
  $('aviso-mapa').hidden = !criacao;
  if (!criacao) return;
  const n = criacao.pontos.length;
  $('aviso-mapa').textContent = n ? `${n} ${n === 1 ? 'ponto marcado' : 'pontos marcados'}` : 'Toque no mapa para marcar';
  $('como-marcar').textContent = ruas ? 'Toque nos lugares ou em qualquer ponto do mapa. Toque de novo em um lugar marcado para tirar.'
    : 'Toque nos lugares do mapa para marcar. Toque de novo para tirar.';
  $('marcados').innerHTML = criacao.pontos.map((p, i) => `<li class="linha"><span class="num">${i + 1}</span><div style="flex:1 1 120px"><h3>${esc(p.nome ?? 'Lugar')}</h3></div>
    <button type="button" data-a="desmarcar-${i}" aria-label="Tirar ${esc(p.nome ?? 'lugar')}">Tirar</button></li>`).join('');
  if (document.activeElement !== $('nome-novo')) $('nome-novo').value = criacao.nome;
  const atualNome = estado.partida && (estado.partida.nome ?? lidos?.partida.nome ?? 'saída do roteiro aberto');
  $('saida-nova').innerHTML = `<option value="primeiro">${esc(n ? `${criacao.pontos[0].nome ?? 'Lugar'} (primeiro ponto)` : 'Primeiro ponto marcado')}</option>${atualNome ? `<option value="atual">${esc(atualNome)}</option>` : ''}`;
  $('saida-nova').value = criacao.saida;
  const paradas = criacao.saida === 'atual' ? criacao.pontos.filter((p) => p.placeId !== estado.partida.placeId).length : n - 1;
  $('salvar-novo').disabled = paradas < 1;
  $('salvar-novo').textContent = paradas < 1 ? `Marque ${criacao.saida === 'atual' ? 'um ponto' : 'dois pontos'} para salvar` : 'Salvar roteiro';
}

/** Lista dos roteiros salvos. */
function desenharRoteiros() {
  const linhas = roteiros.map((r, i) => {
    const n = r.escolhidos.length;
    const datas = r.dias.length > 1 ? `${rotulo(r.dias[0].data)} a ${rotulo(r.dias.at(-1).data)}` : rotulo(r.dias[0].data);
    return `<li class="linha ${r === estado ? 'em-uso' : ''}"><div style="flex-basis:220px"><h3>${esc(r.nome)}</h3><span class="s">${n ? `${n} ${n === 1 ? 'lugar' : 'lugares'}` : 'Sem lugares'} · ${datas}${r.partida?.nome ? `<br>Saindo de ${esc(r.partida.nome)}` : ''}</span></div>
      <button type="button" data-a="abrirroteiro-${i}" aria-label="Abrir ${esc(r.nome)}">Abrir</button>
      <button type="button" data-a="duplicar-${i}" aria-label="Duplicar ${esc(r.nome)}">Duplicar</button>
      <button type="button" data-a="apagar-${i}" aria-label="Apagar ${esc(r.nome)}" ${roteiros.length < 2 ? 'disabled' : ''}>Apagar</button></li>`;
  }).join('');
  $('roteiros').innerHTML = `<button type="button" class="p ir" style="margin-top:0" data-a="criar-0">Criar roteiro no mapa</button>
    <div class="topo"><h2>Roteiros salvos</h2>${historico.length ? '<button type="button" data-a="desfazer">Desfazer</button>' : ''}<button type="button" data-a="voltar-0">Voltar ao roteiro</button></div>
    <ul>${linhas}</ul><p class="s" style="margin-top:12px">Os roteiros ficam salvos neste navegador.</p>`;
}

/** Sem o mapa de ruas: os lugares no desenho esquemático, com nome onde couber. */
function desenharEsquemaDaCriacao(svg, w, h) {
  const itens = candidatos();
  if (!itens.length) { svg.innerHTML = ''; return; }
  const pos = posicionar(itens, w, h);
  const caixas = pos.map((p) => [p.x - 20, p.y - 20, p.x + 20, p.y + 20]);
  const livre = (c) => c[0] > 2 && c[2] < w - 2 && c[1] > 2 && c[3] < h - 2 && !caixas.some((o) => c[0] < o[2] && c[2] > o[0] && c[1] < o[3] && c[3] > o[1]);
  svg.innerHTML = itens.map((c, i) => {
    const { x, y } = pos[i];
    const nome = c.nome ?? 'Lugar';
    const meia = nome.length * 3.7;
    const lado = [[x, y + 29], [x, y - 29], [x + 25 + meia, y], [x - 25 - meia, y]].find(([a, b]) => livre([a - meia, b - 8, a + meia, b + 8]));
    if (lado) caixas.push([lado[0] - meia, lado[1] - 8, lado[0] + meia, lado[1] + 8]);
    const n = ordemDoMarcado(c.placeId);
    return `<g class="no" data-a="marcar-${i}" role="button" tabindex="0" aria-pressed="${n > 0}" aria-label="${esc(nome)}"><title>${esc(nome)}</title>
      <circle cx="${x}" cy="${y}" r="22" fill="transparent"/><circle cx="${x}" cy="${y}" r="${n ? 18 : 11}" fill="${n ? '#d63c1c' : '#fff'}" stroke="#fff" stroke-width="3"/>
      ${n ? `<text x="${x}" y="${y}" fill="#fff">${n}</text>` : ''}${lado ? `<text class="rotulo" x="${lado[0]}" y="${lado[1]}">${esc(nome)}</text>` : ''}</g>`;
  }).join('');
}

function desenharMapa() {
  desenharDiasNoMapa();
  desenharEsquema();
  desenharRuas();
}

const pontoDe = ({ lat, lng }) => `${lat},${lng}`;
const chaveDoTracado = (de, para) => `${pontoDe(de)}>${pontoDe(para)}`;

const explorando = () => resultados.some((r) => r.doGoogle);
/** Resultados da busca sobre o mapa, com a nota. Os que já estão no roteiro têm o alfinete da parada. */
function desenharAchados() {
  $('na-area').hidden = !faltamNaArea().length;
  const ids = new Set(estado.escolhidos.map((l) => l.placeId));
  const lugares = explorando() ? resultadosVisiveis().filter(([r]) => !ids.has(r.placeId)).map(([{ doGoogle: d, icone }]) => ({
    icone,
    ...posicaoDe(d), nome: d.displayName?.text ?? '', nota: d.rating && nota1(d.rating), ativo: d.id === ficha?.id,
  })) : [];
  ruas.achados({ lugares, aoTocar: (id) => abrirFicha(id) });
}

const tentadas = new Set(); // rotas que o app já tentou traçar sozinho
let esperaDoTracado;

/** Os demais dias, para o fundo do mapa. Tocar em uma parada abre o dia dela. */
function outrosDias() {
  const outros = { trechos: [], pontos: [] };
  if (!todosOsDias) return outros;
  estado.dias.forEach((_, d) => {
    if (d === estado.dia || !atual.dias[d]) return;
    noDia(d, () => {
      const pontos = pontosDaRota();
      const doDia = roteiroDoDia();
      [...doDia.etapas.map((e) => e.corrida), doDia.corridaDeVolta].forEach((c, i) => {
        const pe = c.modo === 'pe';
        outros.trechos.push({ pe, cor: corDoDia(d), caminho: (!pe && tracados.get(chaveDoTracado(pontos[i], pontos[i + 1]))) || [pontos[i], pontos[i + 1]] });
      });
      pontos.slice(1, -1).forEach((p, i) => outros.pontos.push({
        lat: p.lat, lng: p.lng, nome: p.nome, rotulo: i + 1, cor: corDoDia(d), aoTocar: () => { estado.dia = d; irPara(i + 1); abrirFicha(p.id); },
      }));
    });
  });
  return outros;
}
function desenharDiasNoMapa() {
  $('dias-mapa').hidden = estado.dias.length < 2 || Boolean(criacao) || !atual?.lugares;
  por('dias-mapa', `${ruas ? `<button type="button" data-a="todososdias-0" aria-pressed="${todosOsDias}">Todos</button>` : ''}${estado.dias.map((d, i) => `<button type="button" data-a="dia-${i}" style="--d:${corDoDia(i)}" aria-pressed="${i === estado.dia && !(ruas && todosOsDias)}">${rotulo(d.data)}</button>`).join('')}`);
}

function desenharRuas() {
  clearTimeout(esperaDoTracado);
  if (!ruas) return;
  if (criacao) {
    ruas.limpar();
    $('na-area').hidden = !faltamNaArea().length;
    const lugares = candidatos().map((c) => ({
      id: c.placeId, lat: c.lat, lng: c.lng, nome: c.nome ?? 'Lugar', icone: c.icone, nota: c.doGoogle?.rating && nota1(c.doGoogle.rating), ordem: ordemDoMarcado(c.placeId),
    }));
    ruas.achados({ lugares, aoTocar: marcarDoMapa });
    return;
  }
  desenharAchados();
  const doDia = roteiroDoDia();
  $('tudo').disabled = !doDia;
  if (!doDia) {
    $('tracar').disabled = true;
    ruas.limpar();
    return;
  }
  const pontos = pontosDaRota();
  const corridas = [...doDia.etapas.map((e) => e.corrida), doDia.corridaDeVolta];
  const trechos = corridas.map((c, i) => {
    const pe = c.modo === 'pe';
    const linha = pe ? null : tracados.get(chaveDoTracado(pontos[i], pontos[i + 1]));
    return { cor: corDoDia(estado.dia), caminho: linha ?? [pontos[i], pontos[i + 1]], pe, falta: !pe && !linha, feito: i < estado.passo, atual: i === estado.passo - 1 };
  });
  $('tracar').disabled = !trechos.some((t) => t.falta);
  ruas.mostrar({ outros: outrosDias(), pontos: semVoltaRepetida(pontos).map((p) => ({ ...p, cor: corDoDia(estado.dia) })), trechos, passo: estado.passo, explorando: explorando(), aoTocar: (i) => { irPara(i); abrirFicha(pontos[i].id); } });
  const rota = pontos.map(pontoDe).join(';');
  if (!exemplo && !$('tracar').disabled && !tentadas.has(rota)) { // espera a pessoa parar de mexer
    esperaDoTracado = setTimeout(() => { tentadas.add(rota); tracar({ avisar: false }); }, 900);
  }
}

/** Busca o caminho pelas ruas. Com o Google é automático, uma vez por rota. */
async function tracar({ avisar = true } = {}) {
  const pontos = pontosDaRota();
  $('tracar').disabled = true;
  if (avisar) mostrarErro('');
  try {
    let linhas;
    if (exemplo) linhas = await tracarLivre(pontos);
    else linhas = (await google.tracado(pontos)).map(decodificarLinha);
    linhas.forEach((l, i) => { if (l.length > 1) tracados.set(chaveDoTracado(pontos[i], pontos[i + 1]), l); });
  } catch (erro) {
    if (avisar) mostrarErro(erro.message);
  }
  desenharRuas();
}

/** Troca o esquema pelo mapa com ruas. Se falhar, o esquema continua. */
async function abrirRuas(chaveDoMapa) {
  // Dados do Google só podem aparecer em um mapa do Google.
  if (!exemplo && !chaveDoMapa) return;
  const esconder = () => {
    ruas = null;
    document.querySelector('.mapa').classList.remove('com-ruas');
  };
  addEventListener('mapa-recusado', () => { esconder(); mostrarErro('O Google recusou a chave do mapa. Confira se a Maps JavaScript API está ativa e se a chave aceita este endereço.'); });
  try {
    ruas = await (exemplo ? mapaLivre($('ruas')) : mapaGoogle($('ruas'), chaveDoMapa, (id) => (criacao ? marcarDoMapa(id) : abrirFicha(id))));
    document.querySelector('.mapa').classList.add('com-ruas');
    ruas.aoTocarVazio(marcarVazio);
    if (eu) ruas.eu(eu);
    ruas.aoMover(aoMoverMapa);
    if (exemplo) $('fonte').textContent = $('fonte').textContent.replace(' O mapa é esquemático.', '');
    desenharCriacao();
    desenharMapa();
  } catch (erro) {
    esconder();
    if (exemplo) $('fonte').textContent += ' O mapa com ruas não carregou nesta rede. Recarregue a página ou tente em outra conexão.';
    else mostrarErro(erro.message);
  }
}

function desenharEsquema() {
  const svg = $('mapa');
  const [w, h] = [svg.clientWidth, svg.clientHeight];
  if (!w || !h) return;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  if (criacao) { desenharEsquemaDaCriacao(svg, w, h); return; }
  const doDia = roteiroDoDia();
  const n = doDia?.etapas.length ?? 0;
  $('antes').disabled = !n || estado.passo === 0;
  $('depois').disabled = !n || estado.passo === n + 1;
  $('janela').hidden = !n;
  if (!n) {
    svg.innerHTML = '';
    $('legenda').textContent = atual?.lugares ? 'Dia livre' : 'Escolha lugares para ver o percurso.';
    return;
  }
  const pontos = pontosDaRota();
  const unicos = semVoltaRepetida(pontos);
  const pos = posicionar(unicos, w, h);
  if (unicos.length < pontos.length) pos.push(pos[0]);
  const corridas = [...doDia.etapas.map((e) => e.corrida), doDia.corridaDeVolta];
  const linhas = corridas.map((c, i) => `<line x1="${pos[i].x}" y1="${pos[i].y}" x2="${pos[i + 1].x}" y2="${pos[i + 1].y}" stroke="${c.modo === 'pe' ? '#6fe39a' : '#9fd4ff'}" stroke-linecap="round" stroke-width="${i === estado.passo - 1 ? 9 : 5}" opacity="${i < estado.passo ? 1 : 0.55}" ${c.modo === 'pe' ? 'stroke-dasharray="1 14"' : ''}/>`).join('');
  const nos = pos.slice(0, unicos.length).map((p, i) => `<g class="no" data-a="ir-${i}" role="button" tabindex="0" aria-label="${esc(pontos[i].nome)}">
    <circle cx="${p.x}" cy="${p.y}" r="19" fill="${i ? '#fff' : 'var(--sun)'}"/>${i
      ? `<text x="${p.x}" y="${p.y}" fill="#0d2038">${i > n ? 'F' : i}</text>`
      : `<path d="M${p.x - 9} ${p.y}l9-8 9 8M${p.x - 6} ${p.y - 1}v8h12v-8" fill="none" stroke="#0d2038" stroke-width="2.5" stroke-linejoin="round"/>`}</g>`).join('');
  const antes = $('aqui')?.style.transform;
  const destino = `translate(${pos[estado.passo].x}px,${pos[estado.passo].y}px)`;
  svg.innerHTML = `${linhas}${nos}<g id="aqui" style="transform:${antes || destino}" pointer-events="none"><circle r="25" fill="none" stroke="#ff7a59" stroke-width="6"/></g>`;
  $('aqui').getBoundingClientRect(); // aplica a posição anterior para a transição partir dela
  $('aqui').style.transform = destino;

  const i = estado.passo;
  const [nome, texto] = i === 0 ? [pontos[0].nome, `Saída às ${doDia.saidaDoHotel}`]
    : i === n + 1 ? [pontos[n + 1].nome, `Chegada às ${doDia.voltaAoHotel}`]
      : [pontos[i].nome, `Parada ${i} de ${n}, ${doDia.etapas[i - 1].entrada} às ${doDia.etapas[i - 1].saida}`];
  $('legenda').innerHTML = `<b>${esc(nome)}</b>${esc(texto)}`;
  const dia = estado.dias[estado.dia];
  const sobra = minutosDe(dia.volta) + (dia.volta <= dia.saida ? 1440 : 0) - minutosDe(doDia.voltaAoHotel) - (doDia.voltaAoHotel < doDia.saidaDoHotel ? 1440 : 0);
  $('janela').innerHTML = `<span>Início <b>${doDia.saidaDoHotel}</b></span><span>Fim <b>${doDia.voltaAoHotel}</b></span><span>${sobra > 0 ? `Sobram ${tempo(sobra)} até ${dia.volta}` : 'Sem folga'}</span>`;
}

// ---------- ações ----------
function irPara(passo) {
  estado.passo = passo;
  desenhar();
  if (aba === 'rotas') document.querySelector('.parada.atual')?.scrollIntoView({ block: 'nearest' });
}

function trocar(lista, i, j) {
  const nova = [...lista];
  [nova[i], nova[j]] = [nova[j], nova[i]];
  return nova;
}

/** Troca a posição de duas paradas do dia aberto; as puladas continuam no fim. */
function moverParada(i, j) {
  const plano = planoAtual();
  const visiveis = trocar(roteiroDoDia().etapas.map((e) => e.id), i, j);
  plano[estado.dia] = [...visiveis, ...plano[estado.dia].filter((id) => !visiveis.includes(id))];
  return plano;
}

const editar = (id, dados) => estado.escolhidos.map((l) => (l.placeId === id ? { ...l, ...dados } : l));
const mudarDuracao = (i, delta) => {
  const { id } = roteiroDoDia().etapas[i];
  const duracao = Math.max(15, lidos.lugares.find((c) => c.id === id).duracao + delta);
  mudar({ escolhidos: editar(id, { duracao }) });
};

/** Inclui um lugar. Se a pessoa escolheu o dia, fixa a data e abre vaga nele. */
function comLugar(lugar) {
  if (!diaDestino) return { escolhidos: [...estado.escolhidos, lugar] };
  const d = estado.dias.findIndex((x) => x.data === diaDestino);
  const vagas = Math.min(12, (atual?.dias[d]?.etapas.length ?? 0) + 1);
  return { escolhidos: [...estado.escolhidos, { ...lugar, dia: diaDestino }], maxPorDia: Math.max(estado.maxPorDia, vagas) };
}

const acoes = {
  fixo: (i) => { const l = estado.escolhidos[i]; mudar({ escolhidos: editar(l.placeId, { prioridade: l.prioridade > 1 ? 1 : 10 }) }); },
  tirar: (i) => mudar({ escolhidos: estado.escolhidos.filter((_, j) => j !== i) }),
  criar: comecarCriacao,
  marcar: (i) => marcar(candidatos()[i]),
  desmarcar: (i) => marcar(criacao.pontos[i]),
  abrirroteiro: (i) => { aba = 'rotas'; abrirRoteiro(roteiros[i].id); },
  duplicar: (i) => incluir(novoRoteiro({ ...JSON.parse(JSON.stringify(roteiros[i])), id: novoRoteiro().id, nome: `${roteiros[i].nome} (cópia)` }), 'roteiros'),
  apagar: (i) => {
    guardarHistorico();
    const saiu = roteiros[i];
    roteiros = roteiros.filter((r) => r !== saiu);
    if (saiu === estado) abrirRoteiro(roteiros[0].id); else desenhar();
  },
  por: (i) => {
    if (criacao) { marcarDoMapa(resultados[i].placeId); return; }
    const { placeId, nome, dados, semHorario } = resultados[i];
    mudar(comLugar({ placeId, nome, dados, ...(semHorario && { horario: HORARIO_SUPOSTO, suposto: true }) }));
  },
  ver: (i) => abrirFicha(resultados[i].placeId, { mover: true }),
  escolhido: (i) => abrirFicha(estado.escolhidos[i].placeId, { mover: true }),
  fechar: fecharFicha,
  fichapor: () => { if (criacao) { marcarDaFicha(); return; } const { semHorario, ...l } = itemDaFicha(); mudar(comLugar({ ...l, ...(semHorario && { horario: HORARIO_SUPOSTO, suposto: true }) })); },
  fichatirar: () => (criacao ? marcarDaFicha() : mudar({ escolhidos: estado.escolhidos.filter((l) => l.placeId !== ficha.id) })),
  fichasair: () => { const { placeId, nome, dados } = itemDaFicha(); mudar({ partida: { placeId, nome, dados }, plano: null, modos: {} }); },
  fichaterminar: () => { const { placeId, nome, dados } = itemDaFicha(); mudar({ chegada: { placeId, nome, dados }, plano: null }); },
  foto: (i) => verFoto(i),
  fecharerro: () => mostrarErro(''),
  categoria: (i) => mudarCategorias(ativas.includes(i) ? ativas.filter((x) => x !== i) : [...ativas, i]),
  sair: (i) => { const { placeId, nome, dados } = resultados[i]; mudar({ partida: { placeId, nome, dados }, plano: null, modos: {} }); },
  terminar: (i) => { const { placeId, nome, dados } = resultados[i]; mudar({ chegada: { placeId, nome, dados }, plano: null }); },
  mesma: () => mudar({ chegada: null, plano: null }),
  tirardia: (i) => mudar({ dias: estado.dias.filter((_, j) => j !== i), dia: 0, plano: null, passo: 0 }),
  dia: (i) => { todosOsDias = false; estado.dia = i; estado.passo = 0; desenhar(); ruas?.verTudo(); document.querySelector(`.dia[data-d="${i}"]`)?.scrollIntoView({ block: 'start' }); },
  todososdias: () => { todosOsDias = true; estado.passo = 0; desenhar(); ruas?.verTudo(); },
  parada: (i) => { const { id } = roteiroDoDia().etapas[i]; irPara(i + 1); abrirFicha(id, { mover: true }); },
  adicionarem: (i) => {
    diaDestino = estado.dias.length > 1 ? estado.dias[i].data : null;
    mostrarTela('mapa');
    desenhar();
    $('texto').focus();
  },
  semdestino: () => { diaDestino = null; desenhar(); },
  maisdia: () => $('mais-dia').click(),
  voltar: () => abrir('rotas'),
  tirarreserva: (i) => anotar({ reservas: estado.reservas.filter((_, j) => j !== i) }),
  tirargasto: (i) => anotar({ gastos: estado.gastos.filter((_, j) => j !== i) }),
  tirarlista: (i) => anotar({ listas: estado.listas.filter((_, j) => j !== i) }),
  tiraritem: (j, i) => mudarLista(Number(i), (itens) => itens.filter((_, k) => k !== j)),
  modelo: (i) => { const [nome, itens] = Object.entries(MODELOS)[i]; anotar({ listas: [...estado.listas, { nome, itens: itens.map((texto) => ({ texto, feito: false })) }] }); },
  original: (i) => {
    const l = estado.escolhidos[i];
    const semHorario = l.dados && !l.dados.regularOpeningHours;
    mudar({ escolhidos: editar(l.placeId, semHorario ? { horario: HORARIO_SUPOSTO, suposto: true } : { horario: undefined }) });
  },
  rota: (i) => mudar({ prioridade: i, plano: null, passo: 0 }),
  ir: irPara,
  sobe: (i) => mudar({ plano: moverParada(i, i - 1), passo: i }),
  desce: (i) => mudar({ plano: moverParada(i, i + 1), passo: i + 2 }),
  menos: (i) => mudarDuracao(i, -15),
  mais: (i) => mudarDuracao(i, 15),
  fora: (i) => { const { id } = roteiroDoDia().etapas[i]; mudar({ escolhidos: estado.escolhidos.filter((l) => l.placeId !== id) }); },
  otimizar: () => mudar({ plano: null, modos: {} }),
  desfazer: () => voltarPara(historico, futuro),
  tudo: (_, transporte) => mudar({ transporte, modos: {}, plano: null }),
  modo: (i, modo) => {
    const pontos = pontosDaRota();
    mudar({ plano: planoAtual(), modos: { ...estado.modos, [chaveDoTrecho(pontos[i], pontos[i + 1])]: modo }, passo: i + 1 });
  },
};

function acionar(evento) {
  const alvo = evento.target.closest('[data-a]');
  if (!alvo || alvo.disabled) return;
  const [acao, ...resto] = alvo.dataset.a.split('-');
  const dia = alvo.closest('.dia');
  if (dia && Number(dia.dataset.d) !== estado.dia) [estado.dia, estado.passo] = [Number(dia.dataset.d), 0]; // o botão é de outro dia
  acoes[acao](Number(resto.at(-1)), resto[0]);
}
document.addEventListener('click', acionar);
$('mapa').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); acionar(e); }
});
$('ir-google').onclick = async () => {
  if (window.claude || !conta.ativa) {
    ficha = null;
    abrir('lugares');
    mostrarTela('info');
    $('config').open = true;
    $('config').scrollIntoView({ block: 'start' });
    return;
  }
  const botao = $('ir-google');
  botao.disabled = true;
  botao.textContent = 'Conectando…';
  mostrarErro('');
  try {
    await conta.entrar();
    location.reload();
  } catch (erro) {
    mostrarErro(erro.message);
    botao.disabled = false;
    botao.textContent = 'Ativar Google Maps';
  }
};
$('ir-mapa').onclick = () => mostrarTela('mapa');
$('ir-info').onclick = () => mostrarTela('info');
$('tudo').onclick = () => ruas.verTudo();
$('tracar').onclick = () => tracar();
$('antes').onclick = () => irPara(estado.passo - 1);
$('depois').onclick = () => irPara(estado.passo + 1);
const abrir = (nome) => { aba = nome; desenhar(); };
$('aba-roteiros').onclick = () => abrir('roteiros');
for (const nome of PAINEIS.slice(1)) $(`aba-${nome}`).onclick = () => abrir(nome);
$('ver').onclick = () => { abrir('rotas'); $('aba-rotas').scrollIntoView({ block: 'nearest' }); };
$('dias').addEventListener('change', (e) => {
  const { campo, i } = e.target.dataset;
  const { value } = e.target;
  const antes = estado.dias[i].data;
  if (!value) return desenhar();
  if (campo === 'data' && estado.dias.some((d, j) => d.data === value && j !== Number(i))) {
    mostrarErro('Esse dia já está na viagem.');
    return desenhar();
  }
  const dias = estado.dias.map((d, j) => (j === Number(i) ? { ...d, [campo]: value } : d));
  if (campo !== 'data') return mudar({ dias });
  dias.sort((a, b) => a.data.localeCompare(b.data));
  return mudar({ dias, plano: null, dia: 0, escolhidos: estado.escolhidos.map((l) => (l.dia === antes ? { ...l, dia: value } : l)) });
});
$('mais-dia').onclick = () => {
  const ultimo = estado.dias.at(-1);
  mudar({ dias: [...estado.dias, { ...ultimo, nota: undefined, data: somarDias(ultimo.data, 1) }], plano: null });
};
$('maximo').onchange = (e) => mudar({ maxPorDia: Math.min(12, Math.max(1, Math.round(Number(e.target.value)) || 4)), plano: null });
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-dia]')) return;
  const { placeId } = estado.escolhidos[e.target.dataset.dia];
  const dia = e.target.value || undefined;
  let { plano } = estado;
  if (plano && dia) {
    plano = plano.map((ids) => ids.filter((id) => id !== placeId));
    plano[estado.dias.findIndex((d) => d.data === dia)].push(placeId);
  }
  mudar({ escolhidos: editar(placeId, { dia }), plano });
});
$('nome').onchange = (e) => anotar({ nome: e.target.value.trim() || 'Sem nome' });
$('desfazer').onclick = () => voltarPara(historico, futuro);
$('refazer').onclick = () => voltarPara(futuro, historico);

const opcoesDe = (tipos) => Object.entries(tipos).map(([id, nome]) => `<option value="${id}">${[nome].flat()[0]}</option>`).join('');
$('reserva-tipo').innerHTML = opcoesDe(RESERVAS);
$('gasto-tipo').innerHTML = opcoesDe(GASTOS);
const valorDe = (id) => Math.round(Number($(id).value) * 100) / 100 || 0;
$('nova-reserva').onsubmit = (e) => {
  e.preventDefault();
  const [tipo, nome, data, hora, codigo] = ['tipo', 'nome', 'data', 'hora', 'codigo'].map((x) => $(`reserva-${x}`).value.trim());
  if (!nome) return;
  const reserva = { tipo, nome, data, hora, codigo, valor: valorDe('reserva-valor') };
  e.target.reset();
  anotar({ reservas: [...estado.reservas, reserva] });
};
$('novo-gasto').onsubmit = (e) => {
  e.preventDefault();
  const gasto = { nome: $('gasto-nome').value.trim(), valor: valorDe('gasto-valor'), tipo: $('gasto-tipo').value };
  if (!gasto.nome || !gasto.valor) return;
  e.target.reset();
  anotar({ gastos: [...estado.gastos, gasto] });
  $('gasto-nome').focus();
};
for (const [id, ler] of [['orcamento', (v) => v || null], ['pessoas', (v) => Math.min(50, Math.max(1, Math.round(v) || 1))]]) {
  $(id).oninput = () => { estado[id] = ler(valorDe(id)); desenharGastos(); salvar(); };
}
function mudarLista(i, mudarItens) {
  anotar({ listas: estado.listas.map((l, k) => (k === i ? { ...l, itens: mudarItens(l.itens) } : l)) });
}
$('nova-lista').onsubmit = (e) => {
  e.preventDefault();
  const nome = $('lista-nome').value.trim();
  if (!nome) return;
  e.target.reset();
  anotar({ listas: [...estado.listas, { nome, itens: [] }] });
  $(`item-novo-${estado.listas.length - 1}`).focus();
};
$('todas-listas').addEventListener('submit', (e) => {
  e.preventDefault();
  const i = Number(e.target.dataset.lista);
  const campo = $(`item-novo-${i}`);
  const texto = campo.value.trim();
  if (!texto) return;
  campo.value = '';
  mudarLista(i, (itens) => [...itens, { texto, feito: false }]);
  $(`item-novo-${i}`).focus();
});
$('todas-listas').addEventListener('change', (e) => {
  if (!e.target.dataset.item) return;
  const [i, j] = e.target.dataset.item.split('-').map(Number);
  mudarLista(i, (itens) => itens.map((x, k) => (k === j ? { ...x, feito: e.target.checked } : x)));
});
// Notas: guardadas a cada letra, sem refazer a tela.
$('rotas').addEventListener('input', (e) => {
  const { nota, notaDia } = e.target.dataset;
  if (nota) estado.escolhidos = editar(nota, { nota: e.target.value });
  else if (notaDia) estado.dias = estado.dias.map((d, i) => (i === Number(notaDia) ? { ...d, nota: e.target.value } : d));
  else return;
  salvar();
});
$('rotas').addEventListener('toggle', (e) => {
  const { k, d } = e.target.dataset;
  if (k) { if (e.target.open) expandidos.add(k); else expandidos.delete(k); }
  if (d) { const chave = `${estado.id}-${estado.dias[d]?.data}`; if (e.target.open) fechados.delete(chave); else fechados.add(chave); }
}, true);

// ---------- arrastar paradas ----------
/** Põe a parada antes de outra, ou no fim do dia. */
function soltarParada(id, dia, antesDe) {
  if (id === antesDe) return;
  const plano = planoAtual().map((ids) => ids.filter((x) => x !== id));
  const i = antesDe ? plano[dia].indexOf(antesDe) : -1;
  plano[dia].splice(i < 0 ? plano[dia].length : i, 0, id);
  const fixo = estado.escolhidos.find((l) => l.placeId === id).dia;
  mudar({ plano, dia, passo: 0, ...(fixo && { escolhidos: editar(id, { dia: estado.dias[dia].data }) }) });
}
$('rotas').addEventListener('pointerdown', (e) => {
  const alca = e.target.closest('[data-arrastar]');
  if (!alca || e.button) return;
  e.preventDefault();
  const id = alca.dataset.arrastar;
  const painel = document.querySelector('.painel');
  const rolagem = painel.scrollHeight > painel.clientHeight + 1 ? painel : document.scrollingElement;
  alca.closest('.parada').classList.add('arrastando');
  let destino = null;
  const limpar = () => { for (const x of $('rotas').querySelectorAll('.solta,.solta-fim')) x.classList.remove('solta', 'solta-fim'); };
  const mover = ({ clientX, clientY }) => {
    if (clientY < 90) rolagem.scrollBy(0, -14); else if (clientY > innerHeight - 90) rolagem.scrollBy(0, 14);
    limpar();
    const dia = document.elementFromPoint(clientX, clientY)?.closest('.dia');
    destino = null;
    if (!dia) return;
    const seguinte = [...dia.querySelectorAll('.parada[data-id]')].find((p) => { const c = p.getBoundingClientRect(); return clientY < c.top + c.height / 2; });
    destino = { dia: Number(dia.dataset.d), antesDe: seguinte?.dataset.id };
    if (seguinte) seguinte.classList.add('solta'); else dia.classList.add('solta-fim');
  };
  const fim = (ev) => {
    removeEventListener('pointermove', mover);
    removeEventListener('pointerup', fim);
    removeEventListener('pointercancel', fim);
    limpar();
    document.querySelector('.arrastando')?.classList.remove('arrastando');
    if (ev.type === 'pointerup' && destino) soltarParada(id, destino.dia, destino.antesDe);
  };
  addEventListener('pointermove', mover);
  addEventListener('pointerup', fim);
  addEventListener('pointercancel', fim);
});
const incluir = (roteiro, destino) => { guardarHistorico(); roteiros.push(roteiro); aba = destino; abrirRoteiro(roteiro.id); };
$('criar').onclick = comecarCriacao;
$('cancelar-novo').onclick = sairDaCriacao;
$('criacao').onsubmit = (e) => { e.preventDefault(); if (!$('salvar-novo').disabled) salvarCriacao(); };
$('nome-novo').oninput = (e) => { criacao.nome = e.target.value; };
$('saida-nova').onchange = (e) => { criacao.saida = e.target.value; desenhar(); };
$('escolhidos').addEventListener('toggle', (e) => {
  const quais = e.target.matches('.semanal') ? semanasAbertas : abertos;
  if (e.target.open) quais.add(e.target.dataset.id); else quais.delete(e.target.dataset.id);
}, true);
$('escolhidos').addEventListener('change', (e) => {
  const editor = e.target.closest('.horas');
  if (!editor) return;
  const periodos = [0, 1].map((k) => Object.fromEntries(['abre', 'fecha'].map((c) => [c, editor.querySelector(`[data-h=${c}${k}]`).value])));
  const meio = periodos.filter((p) => Boolean(p.abre) !== Boolean(p.fecha));
  if (meio.length || !periodos[0].abre) return; // espera preencher o par
  const semana = [...editor.querySelectorAll('[data-s]:checked')].map((x) => Number(x.dataset.s));
  const { placeId } = estado.escolhidos[editor.dataset.i];
  mudar({ escolhidos: editar(placeId, { horario: { semana, periodos: periodos.filter((p) => p.abre) }, suposto: false }) });
});
$('desativar').onclick = () => { conta.sair(); location.reload(); };
$('transito').onchange = (e) => mudar({ transito: Number(e.target.value) });
$('transporte').onchange = (e) => acoes.tudo(0, e.target.value);
const tamanho = (a) => (a.norte - a.sul) * (a.leste - a.oeste);
/**
 * A consulta já mostra o que há na área: cobre a maior parte dela e, se veio cheia,
 * não é de uma região muito maior (ao aproximar, há mais lugares para trazer).
 */
function cobre(c, area) {
  const lado = (de1, ate1, de2, ate2) => Math.max(0, Math.min(ate1, ate2) - Math.max(de1, de2));
  const comum = lado(c.area.sul, c.area.norte, area.sul, area.norte) * lado(c.area.oeste, c.area.leste, area.oeste, area.leste);
  return comum >= 0.6 * tamanho(area) && (!c.proxima || tamanho(c.area) <= 4 * tamanho(area));
}
const daCategoria = (i) => consultas.filter((c) => c.cat === i);
/** Categorias ligadas que ainda não foram buscadas na área da tela. */
function faltamNaArea(quais = ativas) {
  if (!quais.length) return [];
  const area = areaDeBusca();
  return quais.filter((i) => !daCategoria(i).some((c) => cobre(c, area)));
}
/** Consultas da área da tela que têm mais uma página. */
function paraMostrarMais() {
  if (!ativas.length) return consultas.filter((c) => c.cat === null && c.proxima);
  const area = areaDeBusca();
  return ativas.map((i) => daCategoria(i).findLast((c) => c.proxima && cobre(c, area))).filter(Boolean);
}
/** Junta tudo o que está ligado. Um lugar que está em duas categorias aparece uma vez, com o ícone da primeira. */
function juntarResultados() {
  const porId = new Map();
  for (const c of ativas.length ? ativas.flatMap(daCategoria) : consultas.filter((x) => x.cat === null)) {
    for (const item of c.itens) if (!porId.has(item.placeId)) porId.set(item.placeId, { ...item, icone: CATEGORIAS[c.cat]?.[2] });
  }
  return [...porId.values()];
}
/** Faz as consultas pedidas e redesenha. As que falham não apagam o que já está na tela. */
async function buscarListas(pedidos) {
  buscando = true;
  mostrarErro('');
  for (const b of [...$('categorias').children, $('na-area'), $('mostrar-mais')]) b.disabled = true;
  if (pedidos.length) $('contagem').textContent = 'Buscando…';
  const respostas = await Promise.allSettled(pedidos.map(consultar));
  buscando = false;
  for (const b of [$('na-area'), $('mostrar-mais')]) b.disabled = false;
  respostas.forEach((r, n) => {
    if (r.status === 'fulfilled') consultas = [...consultas.filter((c) => c !== pedidos[n]), r.value];
  });
  const falha = respostas.find((r) => r.status === 'rejected');
  autoParou = Boolean(falha);
  ativas = ativas.filter((i) => daCategoria(i).length); // desliga a que falhou sem ter nada para mostrar
  resultados = juntarResultados();
  $('contagem').textContent = ativas.length && !resultados.length ? 'Nada nessa área. Afaste ou mova o mapa.' : '';
  desenhar();
  if (falha) mostrarErro(falha.reason.message);
}
const naArea = (quais) => {
  const area = areaDeBusca();
  return buscarListas(quais.map((i) => ({ cat: i, texto: CATEGORIAS[i][1], area, dentro: true })));
};
/** Liga e desliga categorias. Só consulta o Google para o que falta na área. */
function mudarCategorias(novas) {
  if (buscando) return;
  consultas = consultas.filter((c) => c.cat !== null);
  const ligadas = novas.filter((i) => !ativas.includes(i));
  ativas = novas;
  naArea(faltamNaArea(ligadas));
}
$('na-area').onclick = () => naArea(faltamNaArea());
$('mostrar-mais').onclick = () => buscarListas(paraMostrarMais());

/** Conta as buscas automáticas do dia. Devolve false se elas passariam do limite. */
function gastarAutomatica(n) {
  const hoje = dataLocal(new Date());
  const antes = lerGuardado('buscas-automaticas');
  const total = (antes?.dia === hoje ? antes.total : 0) + n;
  if (total > AUTO_POR_DIA) return false;
  try { localStorage.setItem('buscas-automaticas', JSON.stringify({ dia: hoje, total })); } catch { return false; }
  return true;
}
let esperaDoMapa;
/** Quando o mapa para, busca as categorias ligadas se a área for nova. No limite, sobra o botão. */
function aoMoverMapa() {
  clearTimeout(esperaDoMapa);
  if (!ativas.length) return;
  esperaDoMapa = setTimeout(() => {
    if (buscando) { aoMoverMapa(); return; }
    const faltam = faltamNaArea();
    // Percorrendo a rota, o mapa se move sozinho: aí a busca só acontece pelo botão.
    if (faltam.length && !autoParou && (aba !== 'rotas' || criacao || ficha) && gastarAutomatica(faltam.length)) naArea(faltam);
    else { // só atualiza os botões: a lista e o mapa não mudaram
      $('na-area').hidden = !faltam.length;
      $('mostrar-mais').hidden = !paraMostrarMais().length;
    }
  }, 900);
}

// ---------- localização ----------
/** Pede a posição ao navegador, que pergunta à pessoa. */
function localizar() {
  return new Promise((ok, falha) => {
    if (!navigator.geolocation) { falha(new Error('Este navegador não informa a localização.')); return; }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      eu = { lat: Number(coords.latitude.toFixed(5)), lng: Number(coords.longitude.toFixed(5)) };
      ruas?.eu(eu);
      ok(eu);
    }, (e) => falha(new Error(e.code === 1
      ? 'A localização está bloqueada. Libere o acesso nas permissões do site no navegador e tente de novo.'
      : 'Não consegui obter sua localização agora. Tente de novo.')), { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 });
  });
}
async function comLocalizacao(botao, fazer) {
  mostrarErro('');
  botao.disabled = true;
  try { await localizar(); fazer(); } catch (erro) { mostrarErro(erro.message); }
  botao.disabled = false;
}
/** Leva o mapa para cerca de 1,5 km em volta da pessoa. */
function irAteMim() {
  ruas?.enquadrar([{ lat: eu.lat - 0.012, lng: eu.lng - 0.012 }, { lat: eu.lat + 0.012, lng: eu.lng + 0.012 }]);
}
$('perto-de-mim').onclick = (e) => comLocalizacao(e.target, () => {
  mostrarTela('mapa');
  filtro = { ...filtro, ordem: 'mim' };
  irAteMim();
  desenhar();
});
$('partir-daqui').onclick = (e) => comLocalizacao(e.target, () => {
  const { placeId, nome, dados } = resultadoDoLink({ nome: 'Minha localização', endereco: 'Onde você estava ao tocar no botão', ...eu });
  mudar({ partida: { placeId, nome, dados }, plano: null, modos: {} });
});
$('ordem').onchange = (e) => {
  const ordem = e.target.value;
  const aplicar = () => { filtro = { ...filtro, ordem }; desenhar(); };
  if (ordem === 'mim' && !eu) { $('ordem').value = filtro.ordem; comLocalizacao(e.target, aplicar); } else aplicar();
};
for (const id of ['preco-de', 'preco-ate']) {
  $(id).onchange = () => {
    const [de, ate] = ['preco-de', 'preco-ate'].map((x) => ($(x).value === '' ? undefined : Math.max(0, Number($(x).value))));
    filtro = { ...filtro, preco: de === undefined && ate === undefined ? null : { de, ate } };
    desenhar();
  };
}
for (const [id, campo, ler] of [['minimo', 'minimo', (x) => Number(x.value)], ['so-abertos', 'soAbertos', (x) => x.checked]]) {
  $(id).onchange = (e) => { filtro = { ...filtro, [campo]: ler(e.target) }; desenhar(); };
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ficha) fecharFicha(); });
$('busca').onsubmit = async (e) => {
  e.preventDefault();
  mostrarErro('');
  const botao = e.target.querySelector('button');
  botao.disabled = true;
  setTimeout(() => { botao.disabled = false; }, 1100); // no máximo uma busca por segundo
  try {
    $('contagem').textContent = '';
    resultados = await cliente.buscarLugares($('texto').value);
    ativas = [];
    consultas = consultas.filter((c) => c === textoAtual);
    desenhar();
    const pontos = resultadosVisiveis().filter(([r]) => r.doGoogle).map(([r]) => posicaoDe(r.doGoogle));
    if (pontos.length) ruas?.enquadrar(pontos);
    if (!resultados.length) mostrarErro('Nenhum lugar encontrado. Tente outro nome.');
  } catch (erro) {
    mostrarErro(erro.message);
  }
};

// ---------- início ----------
function lerGuardado(chave) {
  try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; }
}

async function iniciar(salvo) {
  let chaveDoMapa = null;
  try {
    const r = await fetch('./api/estado');
    const servidor = r.ok ? await r.json() : {};
    if (servidor.google) {
      google = clienteDoServidor(pedirLocal);
      chaveDoMapa = servidor.chaveDoMapa;
      $('config').hidden = true;
    }
  } catch { /* página sem servidor */ }
  let avisoDaConta = '';
  if (!google && conta.ativa && conta.entrou() && !window.claude) {
    try {
      ({ chaveDoMapa } = await conta.pedir('estado'));
      google = clienteDoServidor(conta.pedir);
    } catch (erro) { avisoDaConta = `${erro.message} Por enquanto, o app usa o mapa gratuito.`; }
    $('com-google').hidden = false;
  }
  try { // chaves digitadas em versões antigas não são mais usadas
    for (const onde of [localStorage, sessionStorage]) onde.removeItem('chave-google');
  } catch { /* sem armazenamento */ }
  exemplo = !google;
  $('ir-google').hidden = Boolean(google);
  $('no-claude').hidden = !window.claude;
  $('config').hidden = !window.claude && $('com-google').hidden;
  $('fonte').textContent = google
    ? 'Lugares que você busca: dados do Google Maps. Exemplos do Recife: horários aproximados. Preços e tempos são estimativas.'
    : 'Exemplos do Recife com horários aproximados. Demais lugares: © colaboradores do OpenStreetMap. Preços e tempos são estimativas. O mapa é esquemático.';

  salvo ??= lerGuardado(CHAVE);
  const hoje = dataLocal(new Date());
  const doExemplo = roteirosDeExemplo.map(({ fimDeSemana, ...r }) => {
    if (!fimDeSemana) return novoRoteiro(r);
    const sabado = somarDias(hoje, (6 - diaDaSemana(hoje)) || 7);
    return novoRoteiro({ ...r, dias: [0, 1].map((n) => ({ data: somarDias(sabado, n), saida: '09:00', volta: '20:00' })) });
  });
  if (salvo?.roteiros?.length) {
    roteiros = salvo.roteiros.map(atualizarFormato);
    // Quem já usava a versão de um dia recebe o exemplo de viagem.
    if (salvo.roteiros.every((r) => !r.dias)) roteiros.push(doExemplo.find((r) => r.dias.length > 1));
  } else {
    roteiros = doExemplo;
    const antigo = lerGuardado(CHAVE_ANTIGA); // versão com um roteiro só
    if (antigo?.escolhidos) roteiros[0] = atualizarFormato({ ...antigo, nome: roteiros[0].nome });
    aba = 'rotas';
  }
  // Datas que já passaram andam em semanas inteiras, para manter os dias da semana.
  for (const x of roteiros) {
    if (x.dias.length === 1 && x.dias[0].data < hoje) x.dias[0].data = proximoPasseio();
    while (x.dias[0].data < hoje) {
      x.dias = x.dias.map((d) => ({ ...d, data: somarDias(d.data, 7) }));
      x.escolhidos = x.escolhidos.map((l) => (l.dia ? { ...l, dia: somarDias(l.dia, 7) } : l));
    }
  }
  mostrarTela('mapa');
  estado = roteiros.find((x) => x.id === salvo?.ativo) ?? roteiros[0];
  aba = salvo?.aba ?? aba;
  if (exemplo) resultados = await clienteDeExemplo.buscarLugares('');
  new ResizeObserver(desenharEsquema).observe($('mapa'));
  await atualizar();
  if (avisoDaConta) mostrarErro(avisoDaConta);
  await abrirRuas(chaveDoMapa);
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ roteiros, ativo: estado.id, aba }));
if (hot?.ready) hot.ready((d) => iniciar(d?.roteiros ? d : null));
else iniciar(hot?.data?.roteiros ? hot.data : null);
