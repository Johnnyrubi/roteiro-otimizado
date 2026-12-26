import {
  avaliarOrdem, criarClienteGoogle, horariosNoDia, lerLugares, linkDeNavegacao, montarViagem, precoDaCorrida, trajetoAPe, trajetosPorCoordenadas,
} from './src/index.js';
import { buscarNoOsm, lerLinkDoMaps, resultadoDoLink } from './busca.js';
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
const CHAVE_GOOGLE = 'chave-google';
const HORARIO_SUPOSTO = { semana: [0, 1, 2, 3, 4, 5, 6], periodos: [{ abre: '09:00', fecha: '18:00' }] };

const novoRoteiro = (dados) => ({
  id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, nome: 'Novo roteiro',
  partida: null, chegada: null, escolhidos: [], dias: [{ data: proximoPasseio(), saida: '09:00', volta: '22:00' }], dia: 0,
  maxPorDia: 4, transporte: 'auto', transito: 1.4, prioridade: 1, plano: null, modos: {}, passo: 0, ...dados,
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
let aba = 'lugares';
let google = null; // cliente do Google, pelo servidor ou pela chave do navegador
let exemplo = true; // sem Google: exemplos, OpenStreetMap e links
const abertos = new Set(); // lugares com o horário aberto para edição
let resultados = [];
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
    if (google) return texto.trim() ? google.buscarLugares(texto) : [];
    const locais = await clienteDeExemplo.buscarLugares(texto);
    if (texto.trim().length < 3) return locais;
    try {
      return [...locais, ...await buscarNoOsm(texto, lidos?.partida)];
    } catch (erro) {
      if (locais.length) return locais;
      throw new Error('Não consegui buscar nesta rede. Tente outra conexão ou cole o link do lugar no Google Maps.', { cause: erro });
    }
  },
};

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
  if (!exemplo || !lidos?.lugares.length) return false;
  const pontos = [...new Map([lidos.partida, lidos.fim, ...lidos.lugares].map((p) => [pontoDe(p), p])).values()];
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
    if (base) {
      const dia = dias.some((d) => d.data === l.dia) ? l.dia : undefined;
      lugares.push({ ...base, dia, semana, horariosPorDia: porDia.map((c) => c?.horarios ?? []) });
    } else {
      const f = leituras[0].foraDoRoteiro.find((x) => x.id === l.placeId);
      const fechado = f.motivo === 'fechado nesse dia' && dias.length > 1;
      fora.push({ ...f, semana, motivo: fechado ? 'fechado em todos os dias da viagem' : f.motivo });
    }
  }
  return { partida: leituras[0].hotel, fim, lugares, fora, avisos: leituras.some((x) => x.avisos.length) };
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
function guardarHistorico() {
  historico.push(JSON.stringify({ roteiros, ativo: estado.id }));
  if (historico.length > 30) historico.shift();
}
/** Troca o roteiro aberto. */
function abrirRoteiro(id) {
  estado = roteiros.find((r) => r.id === id) ?? roteiros[0];
  resultados = [];
  atualizar();
}
/** Mexer em uma parada ou trecho congela os dias e a ordem que estão na tela. */
const planoAtual = () => (estado.plano ?? atual.dias.map((r) => r?.etapas.map((e) => e.id) ?? [])).map((ids) => [...ids]);

// ---------- desenho ----------
function mostrarErro(texto) {
  $('erro').textContent = texto;
  $('erro').hidden = !texto;
}

function desenhar() {
  const foco = document.activeElement?.dataset?.a;
  for (const nome of ['lugares', 'rotas']) {
    $(nome).hidden = aba !== nome;
    $(`aba-${nome}`).setAttribute('aria-selected', aba === nome);
  }
  $('roteiro').innerHTML = roteiros.map((r) => `<option value="${esc(r.id)}" ${r === estado ? 'selected' : ''}>${esc(r.nome)}</option>`).join('');
  $('apagar').disabled = roteiros.length < 2;
  $('nome').value = estado.nome;
  $('maximo').value = estado.maxPorDia;
  $('campo-maximo').hidden = estado.dias.length < 2;
  $('mais-dia').disabled = estado.dias.length >= MAX_DIAS;
  $('transporte').value = estado.transporte;
  $('transito').value = estado.transito;
  desenharLugares();
  desenharRotas();
  desenharMapa();
  if (foco) document.querySelector(`[data-a="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true });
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

function desenharLugares() {
  $('partida').textContent = estado.partida ? `Saindo de ${estado.partida.nome ?? lidos?.partida.nome ?? 'lugar do Google'}` : 'Escolha de onde você vai sair';
  $('chegada').innerHTML = estado.chegada
    ? `<span>Voltando para ${esc(estado.chegada.nome ?? lidos?.fim.nome ?? 'lugar do Google')}</span><button type="button" data-a="mesma-0">Voltar ao ponto de saída</button>`
    : '<span class="s">Volta para o mesmo lugar no fim do dia. Para terminar em outro, busque abaixo e use Terminar aqui.</span>';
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
      : lido ? estado.dias.map((d, k) => `${estado.dias.length > 1 ? `${rotulo(d.data).slice(0, 3)} ` : ''}${textoDoHorario(lido.horariosPorDia[k])}`).join(' · ') : '';
    const nome = nomeDe(l);
    const semana = (lido ?? fora)?.semana;
    const periodos = l.horario?.periodos ?? semana?.find((h) => h.length) ?? [];
    const marcados = l.horario?.semana ?? TODOS_OS_DIAS.filter((d) => !semana || semana[d].length);
    const hora = (campo, k, texto) => `<label>${texto}<input type="time" data-h="${campo}${k}" value="${esc(periodos[k]?.[campo] ?? '')}"></label>`;
    return `<li class="linha"><div><h3>${esc(nome)}</h3><span class="s">${esc(info)}${l.suposto ? '. Horário não informado: confirme abaixo' : ''}</span></div>
      ${escolherDia(l, i)}
      <button type="button" data-a="fixo-${i}" aria-pressed="${l.prioridade > 1}">${l.prioridade > 1 ? 'Imperdível' : 'Marcar imperdível'}</button>
      <button type="button" data-a="tirar-${i}" aria-label="Remover ${esc(nome)}">Remover</button>
      <details class="horas" data-id="${esc(l.placeId)}" data-i="${i}" ${abertos.has(l.placeId) ? 'open' : ''}><summary>Mudar dias e horários</summary>
        <fieldset class="semana"><legend>Abre em</legend>${SEMANA.map((d, k) => `<label><input type="checkbox" data-s="${k}" ${marcados.includes(k) ? 'checked' : ''}>${d}</label>`).join('')}</fieldset>
        <div class="campos">${hora('abre', 0, 'Abre')}${hora('fecha', 0, 'Fecha')}${hora('abre', 1, 'Reabre (se fechar no meio)')}${hora('fecha', 1, 'Fecha de novo')}</div>
        ${l.horario && !l.suposto ? `<button type="button" data-a="original-${i}">Voltar ao original</button>` : ''}</details></li>`;
  }).join('') || '<li class="linha s">Nenhum lugar ainda. Busque abaixo para adicionar.</li>';
  $('dica').textContent = google ? 'Busca do Google Maps. Também aceita o link de um lugar.'
    : 'Busca nos exemplos e no OpenStreetMap. Não achou? Encontre o lugar no Google Maps e cole aqui o endereço da página.';
  const livres = resultados.map((x, i) => [x, i]).filter(([x]) => !ids.has(x.placeId));
  $('resultados').innerHTML = livres.map(([x, i]) => `<li class="linha"><div><h3>${esc(x.nome)}</h3><span class="s">${esc(x.endereco)}${x.semHorario ? '. Sem horário' : ''}</span></div>
    ${x.hotel ? '' : `<button type="button" data-a="por-${i}" ${cheio ? 'disabled' : ''}>Adicionar</button>`}
    <button type="button" data-a="sair-${i}">Partir daqui</button><button type="button" data-a="terminar-${i}">Terminar aqui</button></li>`).join('');
  $('ver').textContent = ids.size ? `Ver rotas para ${ids.size} ${ids.size === 1 ? 'lugar' : 'lugares'}` : 'Ver rotas';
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

function desenharRotas() {
  const alvo = $('rotas');
  const desfazer = historico.length ? '<button type="button" data-a="desfazer">Desfazer</button>' : '';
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
    alvo.innerHTML = `<div class="topo"><h2>Nenhuma rota para mostrar</h2>${desfazer}</div>
      <p>${estado.escolhidos.length ? 'Tente outra data, saia mais cedo ou volte mais tarde.' : 'Adicione lugares para montar a rota.'}</p>${listaFora}`;
    return;
  }
  const resumo = (v) => `<b>${reais(v.precoTotal)}</b><span class="s">${varios ? `${v.dias.filter(Boolean).length} ${v.dias.filter(Boolean).length === 1 ? 'dia' : 'dias'}` : `Volta às ${v.dias[0].voltaAoHotel}`}, ${tempo(v.parado)} em trajeto e espera</span>`;
  const opcoes = rotas.map((v) => `<button type="button" data-a="rota-${v.prioridades[0]}" aria-pressed="${!estado.plano && v === atual}">
    <span>${esc(v.prioridades.length === 3 ? 'Melhor em tudo' : v.prioridades.map((i) => PRIORIDADES[i].nome).join(' e '))}</span>${resumo(v)}</button>`).join('');
  const minha = estado.plano ? `<button type="button" aria-pressed="true"><span>Minha rota</span>${resumo(atual)}</button>` : '';
  const abas = varios ? `<div class="dias" role="group" aria-label="Dias da viagem">${estado.dias.map((d, i) => {
    const n = atual.dias[i]?.etapas.length ?? 0;
    return `<button type="button" data-a="dia-${i}" aria-pressed="${i === estado.dia}">${rotulo(d.data)}<span class="s">${n ? `${n} ${n === 1 ? 'lugar' : 'lugares'}, ${reais(atual.dias[i].precoTotal)}` : 'Livre'}</span></button>`;
  }).join('')}</div>` : '';
  const cabecalho = `<div class="op">${opcoes}${minha}</div>${abas}
    <div class="topo"><h2>${varios ? rotulo(estado.dias[estado.dia].data) : 'Paradas'}</h2>${estado.plano ? '<button type="button" data-a="otimizar">Otimizar de novo</button>' : ''}${desfazer}</div>`;
  const doDia = roteiroDoDia();
  const origem = !exemplo ? 'Distâncias estimadas em linha reta, sem considerar o sentido das ruas.' : {
    pendente: '', medindo: 'Medindo as distâncias pelas ruas…',
    pronta: 'De carro, distâncias pelas ruas, respeitando mão e contramão. A pé, linha reta com 30% a mais, a 4,5 km/h. Moto e bicicleta são estimadas a partir do carro. Rotas: OSRM, dados © colaboradores do OpenStreetMap.',
    falhou: 'Distâncias estimadas em linha reta: o serviço de rotas não respondeu nesta rede.',
  }[medicao];
  const rodape = `<p class="s" id="origem-distancia" style="margin-top:16px">${origem}</p>${listaFora}${atual.exato ? '' : '<p class="s" style="margin-top:16px">Com mais de 12 lugares, a divisão em dias é aproximada e pode não ser a melhor possível.</p>'}${lidos.avisos && !exemplo ? '<p class="s" style="margin-top:16px">Há lugares com o horário da semana normal. Confirme se a data for feriado.</p>' : ''}`;
  if (!doDia) {
    alvo.innerHTML = `${cabecalho}<p>Dia livre: nenhum lugar ficou aqui. Para trazer um, escolha este dia no lugar, na aba Lugares.</p>${rodape}`;
    return;
  }

  const pontos = pontosDaRota();
  const trecho = (i, corrida) => {
    const para = pontos[i + 1];
    const pe = corrida.modo === 'pe';
    const indicado = recomendado(pontos[i], para);
    const botao = (modo) => {
      const c = calcularTrecho(modo, pontos[i], para);
      return `<button type="button" class="modo ${modo}" data-a="modo-${modo}-${i}" aria-pressed="${corrida.modo === modo}" aria-label="${MODOS[modo].nome}, ${tempo(c.minutos)}${c.preco ? `, ${reais(c.preco)}` : ''}">
        ${icone(modo)}<span>${tempo(c.minutos)}</span><small>${c.preco ? reais(c.preco) : 'Grátis'}</small></button>`;
    };
    return `<li class="trecho ${pe ? 'pe' : ''}">${MODOS[corrida.modo].de}, ${tempo(corrida.minutos)}${corrida.km ? `, ${corrida.km.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km` : ''}${corrida.preco ? `, cerca de ${reais(corrida.preco)}` : ''}${indicado === 'pe' ? '. Perto: vale ir andando' : ''}
      <div class="modos">${Object.keys(MODOS).map(botao).join('')}</div>
      <a href="${esc(linkMaps(para, corrida.modo))}" target="_blank" rel="noopener">Abrir no Google Maps</a>${['pe', 'bici'].includes(corrida.modo) ? '' : `<a href="${esc(linkUber(para))}" target="_blank" rel="noopener">Pedir Uber</a>`}</li>`;
  };
  const ultimo = doDia.etapas.length - 1;
  const paradas = doDia.etapas.map((e, i) => {
    const lugar = pontos[i + 1];
    const duracao = lugar.duracao;
    return `${trecho(i, e.corrida)}<li class="parada ${estado.passo === i + 1 ? 'atual' : ''}">
      <button type="button" class="nome" data-a="ir-${i + 1}"><span class="num">${i + 1}</span><span><h3>${esc(lugar.nome)}</h3>${e.entrada} às ${e.saida}${e.esperaMinutos ? `, espera ${tempo(e.esperaMinutos)} para abrir` : ''}</span></button>
      <div class="acoes"><button type="button" data-a="sobe-${i}" ${i === 0 ? 'disabled' : ''}>Antes</button><button type="button" data-a="desce-${i}" ${i === ultimo ? 'disabled' : ''}>Depois</button>
      <button type="button" data-a="menos-${i}" aria-label="Diminuir 15 minutos em ${esc(lugar.nome)}" ${duracao <= 15 ? 'disabled' : ''}>−</button><span>${tempo(duracao)}</span><button type="button" data-a="mais-${i}" aria-label="Aumentar 15 minutos em ${esc(lugar.nome)}">+</button>
      <button type="button" data-a="fora-${i}" aria-label="Remover ${esc(lugar.nome)}">Remover</button>${escolherDia(estado.escolhidos.find((l) => l.placeId === lugar.id), estado.escolhidos.findIndex((l) => l.placeId === lugar.id))}</div></li>`;
  }).join('');
  const ponta = (passo, hora, texto) => `<li class="parada ${estado.passo === passo ? 'atual' : ''}"><button type="button" class="nome" data-a="ir-${passo}"><span class="num">${passo ? 'F' : 'I'}</span><span><h3>${esc(texto)}</h3>${hora}</span></button></li>`;
  const comparacao = `<h2>Se fizer tudo no mesmo transporte</h2><div class="modos">${compararTransportes().map((c) => `<button type="button" class="modo ${c.modo}" data-a="tudo-${c.modo}-0" aria-pressed="${estado.transporte === c.modo}">
    ${icone(c.modo)}<b>${MODOS[c.modo].nome}</b><span>${c.fim ? `Termina ${c.fim}` : 'Não dá tempo'}</span><small>${c.perde ? `Perde ${c.perde} ${c.perde === 1 ? 'lugar' : 'lugares'}` : c.passa ? `Passa ${tempo(c.passa)}` : 'Dentro do horário'}</small><small>${c.preco ? reais(c.preco) : 'Grátis'}</small></button>`).join('')}</div>
    <p class="s" style="margin-top:8px">Mesmos lugares, na mesma ordem. Seu horário: ${estado.dias[estado.dia].saida} às ${estado.dias[estado.dia].volta}. ${estado.transporte === 'auto' ? '' : '<button type="button" data-a="tudo-auto-0">Voltar ao recomendado</button>'}</p>`;
  alvo.innerHTML = `${cabecalho}
    <ol>${ponta(0, `Saída às ${doDia.saidaDoHotel}`, lidos.partida.nome)}${paradas}${trecho(ultimo + 1, doDia.corridaDeVolta)}${ponta(ultimo + 2, `Chegada às ${doDia.voltaAoHotel}`, lidos.fim.nome)}</ol>
    ${comparacao}${rodape}`;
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

function desenharMapa() {
  desenharEsquema();
  desenharRuas();
}

const pontoDe = ({ lat, lng }) => `${lat},${lng}`;
const chaveDoTracado = (de, para) => `${pontoDe(de)}>${pontoDe(para)}`;

function desenharRuas() {
  if (!ruas) return;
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
    return { caminho: linha ?? [pontos[i], pontos[i + 1]], pe, falta: !pe && !linha, feito: i < estado.passo, atual: i === estado.passo - 1 };
  });
  $('tracar').disabled = !trechos.some((t) => t.falta);
  ruas.mostrar({ pontos: semVoltaRepetida(pontos), trechos, passo: estado.passo, aoTocar: irPara });
}

/** Busca o caminho pelas ruas. Só ao pedir, porque com o Google gasta uma consulta. */
async function tracar() {
  const pontos = pontosDaRota();
  $('tracar').disabled = true;
  mostrarErro('');
  try {
    let linhas;
    if (exemplo) linhas = await tracarLivre(pontos);
    else linhas = (await google.tracado(pontos)).map(decodificarLinha);
    linhas.forEach((l, i) => { if (l.length > 1) tracados.set(chaveDoTracado(pontos[i], pontos[i + 1]), l); });
  } catch (erro) {
    mostrarErro(erro.message);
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
    $('ferramentas').hidden = true;
  };
  addEventListener('mapa-recusado', () => { esconder(); mostrarErro('O Google recusou a chave do mapa. Confira se a Maps JavaScript API está ativa e se a chave aceita este endereço.'); });
  try {
    ruas = await (exemplo ? mapaLivre($('ruas')) : mapaGoogle($('ruas'), chaveDoMapa));
    document.querySelector('.mapa').classList.add('com-ruas');
    $('ferramentas').hidden = false;
    if (exemplo) $('fonte').textContent = $('fonte').textContent.replace(' O mapa é esquemático.', '');
    desenharRuas();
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

const acoes = {
  fixo: (i) => { const l = estado.escolhidos[i]; mudar({ escolhidos: editar(l.placeId, { prioridade: l.prioridade > 1 ? 1 : 10 }) }); },
  tirar: (i) => mudar({ escolhidos: estado.escolhidos.filter((_, j) => j !== i) }),
  por: (i) => {
    const { placeId, nome, dados, semHorario } = resultados[i];
    mudar({ escolhidos: [...estado.escolhidos, { placeId, nome, dados, ...(semHorario && { horario: HORARIO_SUPOSTO, suposto: true }) }] });
  },
  sair: (i) => { const { placeId, nome, dados } = resultados[i]; mudar({ partida: { placeId, nome, dados }, plano: null, modos: {} }); },
  terminar: (i) => { const { placeId, nome, dados } = resultados[i]; mudar({ chegada: { placeId, nome, dados }, plano: null }); },
  mesma: () => mudar({ chegada: null, plano: null }),
  tirardia: (i) => mudar({ dias: estado.dias.filter((_, j) => j !== i), dia: 0, plano: null, passo: 0 }),
  dia: (i) => { estado.dia = i; estado.passo = 0; desenhar(); },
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
  desfazer: () => { const antes = JSON.parse(historico.pop()); roteiros = antes.roteiros; abrirRoteiro(antes.ativo); },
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
  acoes[acao](Number(resto.at(-1)), resto[0]);
}
document.addEventListener('click', acionar);
$('mapa').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); acionar(e); }
});
$('ir-google').onclick = () => {
  abrir('lugares');
  $('config').open = true;
  $('config').scrollIntoView({ block: 'start' });
  if (!window.claude) $('chave').focus({ preventScroll: true });
};
$('tudo').onclick = () => ruas.verTudo();
$('tracar').onclick = tracar;
$('antes').onclick = () => irPara(estado.passo - 1);
$('depois').onclick = () => irPara(estado.passo + 1);
const abrir = (nome) => { aba = nome; desenhar(); };
$('aba-lugares').onclick = () => abrir('lugares');
$('aba-rotas').onclick = () => abrir('rotas');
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
  mudar({ dias: [...estado.dias, { ...ultimo, data: somarDias(ultimo.data, 1) }], plano: null });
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
$('nome').onchange = (e) => mudar({ nome: e.target.value.trim() || 'Sem nome' });
$('roteiro').onchange = (e) => abrirRoteiro(e.target.value);
const incluir = (roteiro) => { guardarHistorico(); roteiros.push(roteiro); aba = 'lugares'; abrirRoteiro(roteiro.id); };
$('novo').onclick = () => incluir(novoRoteiro({ nome: `Roteiro ${roteiros.length + 1}`, partida: estado.partida, chegada: estado.chegada, dias: estado.dias.map((d) => ({ ...d })) }));
$('duplicar').onclick = () => incluir(novoRoteiro({ ...JSON.parse(JSON.stringify(estado)), id: novoRoteiro().id, nome: `${estado.nome} (cópia)` }));
$('apagar').onclick = () => {
  guardarHistorico();
  roteiros = roteiros.filter((r) => r !== estado);
  aba = 'rotas'; // onde fica o botão Desfazer
  abrirRoteiro(roteiros[0].id);
};
$('escolhidos').addEventListener('toggle', (e) => {
  if (e.target.open) abertos.add(e.target.dataset.id); else abertos.delete(e.target.dataset.id);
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
$('form-chave').onsubmit = async (e) => {
  e.preventDefault();
  const chave = $('chave').value.trim();
  if (!chave) return;
  mostrarErro('');
  try {
    await criarClienteGoogle({ chave }).buscarLugares('Recife'); // confere a chave com uma consulta
    ($('lembrar').checked ? localStorage : sessionStorage).setItem(CHAVE_GOOGLE, chave);
    location.reload();
  } catch (erro) {
    mostrarErro(`A chave não funcionou. ${erro.message}`);
    $('erro').scrollIntoView({ block: 'center' });
  }
};
$('form-conta').onsubmit = async (e) => {
  e.preventDefault();
  const botao = e.target.querySelector('button');
  botao.disabled = true;
  mostrarErro('');
  try {
    await conta.pedirLink($('email').value.trim(), location.origin + location.pathname);
    $('conta-aviso').textContent = 'Enviamos um link para o seu e-mail. Abra neste mesmo navegador.';
  } catch (erro) {
    mostrarErro(erro.message);
    botao.disabled = false;
  }
};
$('sair').onclick = () => { conta.sair(); location.reload(); };
$('tirar-chave').onclick = () => {
  for (const onde of [localStorage, sessionStorage]) onde.removeItem(CHAVE_GOOGLE);
  location.reload();
};
$('transito').onchange = (e) => mudar({ transito: Number(e.target.value) });
$('transporte').onchange = (e) => acoes.tudo(0, e.target.value);
$('busca').onsubmit = async (e) => {
  e.preventDefault();
  mostrarErro('');
  const botao = e.target.querySelector('button');
  botao.disabled = true;
  setTimeout(() => { botao.disabled = false; }, 1100); // no máximo uma busca por segundo
  try {
    resultados = await cliente.buscarLugares($('texto').value);
    desenhar();
    if (!resultados.length) mostrarErro('Nenhum lugar encontrado. Tente outro nome.');
  } catch (erro) {
    mostrarErro(erro.message);
  }
};

// ---------- início ----------
function lerGuardado(chave) {
  try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; }
}
function lerChaveGoogle() {
  try { return sessionStorage.getItem(CHAVE_GOOGLE) ?? localStorage.getItem(CHAVE_GOOGLE); } catch { return null; }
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
  if (!google && conta.ativa && !window.claude) {
    const volta = conta.receber(location.hash);
    if (volta) history.replaceState(null, '', location.pathname + location.search); // tira o acesso do endereço
    if (volta && !volta.ok) avisoDaConta = 'O link de entrada venceu ou já foi usado. Peça outro.';
    if (conta.entrou()) {
      try {
        const servidor = await conta.pedir('estado');
        if (servidor.google) {
          google = clienteDoServidor(conta.pedir);
          chaveDoMapa = servidor.chaveDoMapa;
          $('config-titulo').textContent = 'Busca do Google Maps ativa';
          $('sem-chave').hidden = true;
        } else avisoDaConta = 'Você entrou, mas a chave do Google ainda não foi configurada no servidor.';
      } catch (erro) { avisoDaConta = erro.message; }
    }
    $('conta').hidden = false;
    $('form-conta').hidden = conta.entrou();
    $('com-conta').hidden = !conta.entrou();
  }
  const chave = google ? null : lerChaveGoogle();
  if (chave) {
    google = criarClienteGoogle({ chave });
    chaveDoMapa = chave;
    $('config-titulo').textContent = 'Busca do Google Maps ativa';
    $('sem-chave').hidden = true;
    $('com-chave').hidden = false;
  }
  exemplo = !google;
  $('ir-google').hidden = Boolean(google);
  if (window.claude) { // o painel do Claude bloqueia serviços externos
    $('sem-chave').hidden = true;
    $('no-claude').hidden = false;
  }
  $('origem').textContent = `${location.origin}/*`;
  $('fonte').textContent = google
    ? 'Lugares e horários: Google Maps. Preços e tempos são estimativas.'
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
