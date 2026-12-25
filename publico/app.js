import {
  avaliarOrdem, criarClienteGoogle, lerLugares, linkDeNavegacao, MAX_LUGARES, montarRoteiro, trajetoAPe, trajetosPorCoordenadas,
} from './src/index.js';
import { buscarNoOsm, lerLinkDoMaps, resultadoDoLink } from './busca.js';
import { clienteDeExemplo, roteirosDeExemplo } from './exemplo.js';
import { decodificarLinha, mapaGoogle, mapaLivre, tracarLivre } from './mapa.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const reais = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const tempo = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`);

const PRIORIDADES = [
  { nome: 'Mais barata', valorDaHora: 0 },
  { nome: 'Equilibrada', valorDaHora: 30 },
  { nome: 'Mais rápida', valorDaHora: 120 },
];
const MINUTOS_A_PE = 15;
const CHAVE = 'roteiros';
const CHAVE_ANTIGA = 'roteiro-exemplo';
const CHAVE_GOOGLE = 'chave-google';
const HORARIO_SUPOSTO = [{ abre: '09:00', fecha: '18:00' }];

const novoRoteiro = (dados) => ({
  id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, nome: 'Novo roteiro',
  partida: null, escolhidos: [], data: proximoPasseio(), saida: '09:00', volta: '22:00',
  andar: true, prioridade: 1, ordem: null, modos: {}, passo: 0, ...dados,
});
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

/** Amanhã, ou terça se amanhã for segunda, quando muitos museus fecham. */
function proximoPasseio() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  if (d.getDay() === 1) d.setDate(d.getDate() + 1);
  return dataLocal(d);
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

const clienteDoServidor = () => ({
  buscarLugares: (texto) => pedir(`./api/buscar?${new URLSearchParams({ q: texto })}`),
  detalhes: (id) => pedir(`./api/detalhes?${new URLSearchParams({ id })}`),
  tracado: (pontos) => pedir(`./api/tracado?${new URLSearchParams({ pontos: pontos.map(pontoDe).join(';') })}`),
});

const ehDoGoogle = (id) => !clienteDeExemplo.tem(id) && !/^(osm|link)-/.test(id);
const lidosDoGoogle = new Map();
/** Junta as fontes. Cada lugar do Google é lido uma vez por visita à página. */
const cliente = {
  detalhes(id) {
    if (clienteDeExemplo.tem(id)) return clienteDeExemplo.detalhes(id);
    const guardado = roteiros.flatMap((r) => [r.partida, ...r.escolhidos]).find((l) => l?.placeId === id)?.dados;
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
      return [...locais, ...await buscarNoOsm(texto, lidos?.hotel)];
    } catch (erro) {
      if (locais.length) return locais;
      throw new Error('Não consegui buscar nesta rede. Tente outra conexão ou cole o link do lugar no Google Maps.', { cause: erro });
    }
  },
};

// ---------- cálculo ----------
const chaveDoTrecho = (de, para) => `${de.id}>${para.id}`;
const deCarro = trajetosPorCoordenadas();

function trajeto(de, para) {
  const pe = trajetoAPe(de, para);
  const modo = estado.modos[chaveDoTrecho(de, para)] ?? (estado.andar && pe.minutos <= MINUTOS_A_PE ? 'pe' : 'carro');
  return modo === 'pe' ? { ...pe, modo } : { ...deCarro(de, para), modo };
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
      const leitura = await lerLugares({ cliente, data: estado.data, hotel: estado.partida, lugares: estado.escolhidos });
      if (minha !== versao) return;
      lidos = leitura;
      calcular();
    }
  } catch (erro) {
    if (minha !== versao) return;
    mostrarErro(erro.message);
  }
  desenhar();
}

function calcular() {
  const { hotel, candidatos } = lidos;
  if (!candidatos.length) return;
  const base = { hotel, trajetos: trajeto, saida: estado.saida, voltaAte: estado.volta };
  rotas = [];
  for (const [i, { nome, valorDaHora }] of PRIORIDADES.entries()) {
    const r = montarRoteiro({ ...base, lugares: candidatos, valorDaHora });
    const ordem = r.etapas.map((e) => e.id).join('>');
    const igual = rotas.find((x) => x.ordem === ordem);
    if (igual) igual.prioridades.push(i);
    else rotas.push({ ...r, ordem, prioridades: [i] });
  }
  atual = rotas.find((r) => r.prioridades.includes(estado.prioridade));
  if (estado.ordem) {
    const porId = new Map(candidatos.map((c) => [c.id, c]));
    const ids = [...estado.ordem.filter((id) => porId.has(id)), ...candidatos.map((c) => c.id).filter((id) => !estado.ordem.includes(id))];
    atual = avaliarOrdem({ ...base, lugares: ids.map((id) => porId.get(id)), valorDaHora: PRIORIDADES[estado.prioridade].valorDaHora });
  }
  estado.passo = Math.min(estado.passo, atual.etapas.length + 1);
}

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
/** Mexer em uma parada ou trecho congela a ordem que está na tela. */
const ordemAtual = () => estado.ordem ?? atual.etapas.map((e) => e.id);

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
  $('data').value = estado.data;
  $('saida').value = estado.saida;
  $('volta').value = estado.volta;
  $('andar').checked = estado.andar;
  desenharLugares();
  desenharRotas();
  desenharMapa();
  if (foco) document.querySelector(`[data-a="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true });
  salvar();
}

/** Guarda no navegador. Do Google, só o identificador: nome e horário são lidos de novo. */
function salvar() {
  const limpar = (l) => (l && ehDoGoogle(l.placeId) ? { ...l, nome: undefined } : l);
  const paraGuardar = roteiros.map((r) => ({ ...r, partida: limpar(r.partida), escolhidos: r.escolhidos.map(limpar) }));
  try { localStorage.setItem(CHAVE, JSON.stringify({ roteiros: paraGuardar, ativo: estado.id })); } catch { /* sem armazenamento */ }
}

function desenharLugares() {
  $('partida').textContent = estado.partida ? `Saindo de ${estado.partida.nome ?? lidos?.hotel.nome ?? 'lugar do Google'}` : 'Escolha de onde você vai sair';
  const ids = new Set(estado.escolhidos.map((l) => l.placeId));
  const cheio = ids.size >= MAX_LUGARES;
  $('escolhidos').innerHTML = estado.escolhidos.map((l, i) => {
    const lido = lidos?.candidatos.find((c) => c.id === l.placeId);
    const fora = lidos?.foraDoRoteiro.find((f) => f.id === l.placeId);
    const info = fora ? `Fora: ${fora.motivo}`
      : lido ? lido.horarios.map((h) => (h.abre === h.fecha ? 'Aberto 24 horas' : `${h.abre} às ${h.fecha}`)).join(', ') : '';
    const nome = l.nome ?? lido?.nome ?? fora?.nome ?? 'Lugar do Google';
    const h = (l.horarios ?? lido?.horarios)?.[0] ?? { abre: '', fecha: '' };
    return `<li class="linha"><div><h3>${esc(nome)}</h3><span class="s">${esc(info)}${l.suposto ? '. Horário não informado: confirme abaixo' : ''}</span></div>
      <button type="button" data-a="fixo-${i}" aria-pressed="${l.prioridade > 1}">${l.prioridade > 1 ? 'Imperdível' : 'Marcar imperdível'}</button>
      <button type="button" data-a="tirar-${i}" aria-label="Remover ${esc(nome)}">Remover</button>
      <details class="horas" data-id="${esc(l.placeId)}" ${abertos.has(l.placeId) ? 'open' : ''}><summary>Mudar horário</summary><div class="campos">
        <label>Abre<input type="time" data-h="abre" data-i="${i}" value="${esc(h.abre)}"></label><label>Fecha<input type="time" data-h="fecha" data-i="${i}" value="${esc(h.fecha)}"></label>
        ${l.horarios && !l.suposto ? `<button type="button" data-a="original-${i}">Voltar ao original</button>` : ''}</div></details></li>`;
  }).join('') || '<li class="linha s">Nenhum lugar ainda. Busque abaixo para adicionar.</li>';
  $('dica').textContent = google ? 'Busca do Google Maps. Também aceita o link de um lugar.'
    : 'Busca nos exemplos e no OpenStreetMap. Não achou? Encontre o lugar no Google Maps e cole aqui o endereço da página.';
  const livres = resultados.map((r, i) => [r, i]).filter(([r]) => !ids.has(r.placeId) && r.placeId !== estado.partida?.placeId);
  $('resultados').innerHTML = livres.map(([r, i]) => `<li class="linha"><div><h3>${esc(r.nome)}</h3><span class="s">${esc(r.endereco)}${r.semHorario ? '. Sem horário' : ''}</span></div>
    ${r.hotel ? '' : `<button type="button" data-a="por-${i}" ${cheio ? 'disabled' : ''}>Adicionar</button>`}
    <button type="button" data-a="sair-${i}">Partir daqui</button></li>`).join('');
  $('ver').textContent = ids.size ? `Ver rotas para ${ids.size} ${ids.size === 1 ? 'lugar' : 'lugares'}` : 'Ver rotas';
  $('ver').disabled = !ids.size || !estado.partida;
}

function desenharRotas() {
  const alvo = $('rotas');
  const desfazer = historico.length ? '<button type="button" data-a="desfazer">Desfazer</button>' : '';
  const fora = [
    ...(lidos?.foraDoRoteiro ?? []),
    ...(atual?.naoCouberam ?? []).map((id) => ({
      nome: lidos.candidatos.find((c) => c.id === id).nome,
      motivo: estado.ordem ? 'fechado na chegada ou passa do horário de volta nesta ordem' : 'não coube no dia',
    })),
  ];
  const listaFora = fora.length ? `<h2>Ficou de fora</h2><ul>${fora.map((f) => `<li class="linha"><div><h3>${esc(f.nome ?? 'Lugar')}</h3><span class="s">${esc(f.motivo)}</span></div></li>`).join('')}</ul>` : '';
  if (!atual?.etapas.length) {
    alvo.innerHTML = `<div class="topo"><h2>Nenhuma rota para mostrar</h2>${desfazer}</div>
      <p>${estado.escolhidos.length ? 'Tente outra data, saia mais cedo ou volte mais tarde.' : 'Adicione lugares para montar a rota.'}</p>${listaFora}`;
    return;
  }
  const opcoes = rotas.map((r) => `<button type="button" data-a="rota-${r.prioridades[0]}" aria-pressed="${!estado.ordem && r === atual}">
    <span>${esc(r.prioridades.length === 3 ? 'Melhor em tudo' : r.prioridades.map((i) => PRIORIDADES[i].nome).join(' e '))}</span>
    <b>${reais(r.precoTotal)}</b><span class="s">Volta às ${r.voltaAoHotel}, ${tempo(r.deslocamentoMinutos + r.esperaMinutos)} em trajeto e espera</span></button>`).join('');
  const minha = estado.ordem ? `<button type="button" aria-pressed="true"><span>Minha rota</span><b>${reais(atual.precoTotal)}</b>
    <span class="s">Volta às ${atual.voltaAoHotel}, ${tempo(atual.deslocamentoMinutos + atual.esperaMinutos)} em trajeto e espera</span></button>` : '';

  const pontos = pontosDaRota();
  const trecho = (i, corrida) => {
    const para = pontos[i + 1];
    const pe = corrida.modo === 'pe';
    const botao = (modo, texto) => `<button type="button" data-a="modo-${modo}-${i}" aria-pressed="${corrida.modo === modo}">${texto}</button>`;
    return `<li class="trecho ${pe ? 'pe' : ''}">${pe ? 'A pé' : 'De carro'}, ${tempo(corrida.minutos)}${pe ? '' : `, cerca de ${reais(corrida.preco)}`}
      <div class="acoes">${botao('carro', 'Carro')}${botao('pe', 'A pé')}</div>
      <a href="${esc(linkMaps(para, pe))}" target="_blank" rel="noopener">Abrir no Google Maps</a>${pe ? '' : `<a href="${esc(linkUber(para))}" target="_blank" rel="noopener">Pedir Uber</a>`}</li>`;
  };
  const ultimo = atual.etapas.length - 1;
  const paradas = atual.etapas.map((e, i) => {
    const lugar = pontos[i + 1];
    const duracao = lugar.duracao;
    return `${trecho(i, e.corrida)}<li class="parada ${estado.passo === i + 1 ? 'atual' : ''}">
      <button type="button" class="nome" data-a="ir-${i + 1}"><span class="num">${i + 1}</span><span><h3>${esc(lugar.nome)}</h3>${e.entrada} às ${e.saida}${e.esperaMinutos ? `, espera ${tempo(e.esperaMinutos)} para abrir` : ''}</span></button>
      <div class="acoes"><button type="button" data-a="sobe-${i}" ${i === 0 ? 'disabled' : ''}>Antes</button><button type="button" data-a="desce-${i}" ${i === ultimo ? 'disabled' : ''}>Depois</button>
      <button type="button" data-a="menos-${i}" aria-label="Diminuir 15 minutos em ${esc(lugar.nome)}" ${duracao <= 15 ? 'disabled' : ''}>−</button><span>${tempo(duracao)}</span><button type="button" data-a="mais-${i}" aria-label="Aumentar 15 minutos em ${esc(lugar.nome)}">+</button>
      <button type="button" data-a="fora-${i}" aria-label="Remover ${esc(lugar.nome)}">Remover</button></div></li>`;
  }).join('');
  const ponta = (passo, hora, texto) => `<li class="parada ${estado.passo === passo ? 'atual' : ''}"><button type="button" class="nome" data-a="ir-${passo}"><span class="num">${passo ? 'F' : 'I'}</span><span><h3>${esc(texto)}</h3>${hora}</span></button></li>`;
  const semanais = lidos.candidatos.filter((c) => c.fonteDoHorario === 'semanal').length;
  alvo.innerHTML = `<div class="op">${opcoes}${minha}</div>
    <div class="topo"><h2>Paradas</h2>${estado.ordem ? '<button type="button" data-a="otimizar">Otimizar de novo</button>' : ''}${desfazer}</div>
    <ol>${ponta(0, `Saída às ${atual.saidaDoHotel}`, lidos.hotel.nome)}${paradas}${trecho(ultimo + 1, atual.corridaDeVolta)}${ponta(ultimo + 2, `Chegada às ${atual.voltaAoHotel}`, lidos.hotel.nome)}</ol>
    ${listaFora}${semanais && !exemplo ? '<p class="s" style="margin-top:16px">Há lugares com o horário da semana normal. Confirme se a data for feriado.</p>' : ''}`;
}

function pontosDaRota() {
  const porId = new Map(lidos.candidatos.map((c) => [c.id, c]));
  return [lidos.hotel, ...atual.etapas.map((e) => porId.get(e.id)), lidos.hotel];
}

function linkMaps(para, pe) {
  const url = new URL(linkDeNavegacao(para));
  if (!ehDoGoogle(para.id)) {
    url.searchParams.delete('destination_place_id');
    url.searchParams.set('destination', `${para.lat},${para.lng}`);
  }
  url.searchParams.set('travelmode', pe ? 'walking' : 'driving');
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
  $('tudo').disabled = !atual?.etapas.length;
  if (!atual?.etapas.length) {
    $('tracar').disabled = true;
    ruas.limpar();
    return;
  }
  const pontos = pontosDaRota();
  const corridas = [...atual.etapas.map((e) => e.corrida), atual.corridaDeVolta];
  const trechos = corridas.map((c, i) => {
    const pe = c.modo === 'pe';
    const linha = pe ? null : tracados.get(chaveDoTracado(pontos[i], pontos[i + 1]));
    return { caminho: linha ?? [pontos[i], pontos[i + 1]], pe, falta: !pe && !linha, feito: i < estado.passo, atual: i === estado.passo - 1 };
  });
  $('tracar').disabled = !trechos.some((t) => t.falta);
  ruas.mostrar({ pontos: pontos.slice(0, -1), trechos, passo: estado.passo, aoTocar: irPara });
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
  const n = atual?.etapas.length ?? 0;
  $('antes').disabled = !n || estado.passo === 0;
  $('depois').disabled = !n || estado.passo === n + 1;
  if (!n) {
    svg.innerHTML = '';
    $('legenda').textContent = 'Escolha lugares para ver o percurso.';
    return;
  }
  const pontos = pontosDaRota();
  const pos = posicionar(pontos.slice(0, -1), w, h);
  pos.push(pos[0]);
  const corridas = [...atual.etapas.map((e) => e.corrida), atual.corridaDeVolta];
  const linhas = corridas.map((c, i) => `<line x1="${pos[i].x}" y1="${pos[i].y}" x2="${pos[i + 1].x}" y2="${pos[i + 1].y}" stroke="var(--sun)" stroke-linecap="round" stroke-width="${i === estado.passo - 1 ? 9 : 5}" opacity="${i < estado.passo ? 1 : 0.4}" ${c.modo === 'pe' ? 'stroke-dasharray="1 14"' : ''}/>`).join('');
  const nos = pos.slice(0, -1).map((p, i) => `<g class="no" data-a="ir-${i}" role="button" tabindex="0" aria-label="${esc(pontos[i].nome)}">
    <circle cx="${p.x}" cy="${p.y}" r="19" fill="${i ? '#fff' : 'var(--sun)'}"/>${i
      ? `<text x="${p.x}" y="${p.y}" fill="#0d2038">${i}</text>`
      : `<path d="M${p.x - 9} ${p.y}l9-8 9 8M${p.x - 6} ${p.y - 1}v8h12v-8" fill="none" stroke="#0d2038" stroke-width="2.5" stroke-linejoin="round"/>`}</g>`).join('');
  const antes = $('aqui')?.style.transform;
  const destino = `translate(${pos[estado.passo].x}px,${pos[estado.passo].y}px)`;
  svg.innerHTML = `${linhas}${nos}<g id="aqui" style="transform:${antes || destino}" pointer-events="none"><circle r="25" fill="none" stroke="#ff7a59" stroke-width="6"/></g>`;
  $('aqui').getBoundingClientRect(); // aplica a posição anterior para a transição partir dela
  $('aqui').style.transform = destino;

  const i = estado.passo;
  const [nome, texto] = i === 0 ? [pontos[0].nome, `Saída às ${atual.saidaDoHotel}`]
    : i === n + 1 ? [pontos[0].nome, `Chegada às ${atual.voltaAoHotel}`]
      : [pontos[i].nome, `Parada ${i} de ${n}, ${atual.etapas[i - 1].entrada} às ${atual.etapas[i - 1].saida}`];
  $('legenda').innerHTML = `<b>${esc(nome)}</b>${esc(texto)}`;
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

/** Ordem com os lugares visíveis trocados; os pulados continuam no fim. */
function moverParada(i, j) {
  const visiveis = trocar(atual.etapas.map((e) => e.id), i, j);
  return [...visiveis, ...ordemAtual().filter((id) => !visiveis.includes(id))];
}

const editar = (id, dados) => estado.escolhidos.map((l) => (l.placeId === id ? { ...l, ...dados } : l));
const mudarDuracao = (i, delta) => {
  const { id } = atual.etapas[i];
  const duracao = Math.max(15, lidos.candidatos.find((c) => c.id === id).duracao + delta);
  mudar({ escolhidos: editar(id, { duracao }) });
};

const acoes = {
  fixo: (i) => { const l = estado.escolhidos[i]; mudar({ escolhidos: editar(l.placeId, { prioridade: l.prioridade > 1 ? 1 : 10 }) }); },
  tirar: (i) => mudar({ escolhidos: estado.escolhidos.filter((_, j) => j !== i) }),
  por: (i) => {
    const { placeId, nome, dados, semHorario } = resultados[i];
    mudar({ escolhidos: [...estado.escolhidos, { placeId, nome, dados, ...(semHorario && { horarios: HORARIO_SUPOSTO, suposto: true }) }] });
  },
  sair: (i) => { const { placeId, nome, dados } = resultados[i]; mudar({ partida: { placeId, nome, dados }, ordem: null, modos: {} }); },
  original: (i) => {
    const l = estado.escolhidos[i];
    const semHorario = l.dados && !l.dados.regularOpeningHours;
    mudar({ escolhidos: editar(l.placeId, semHorario ? { horarios: HORARIO_SUPOSTO, suposto: true } : { horarios: undefined }) });
  },
  rota: (i) => mudar({ prioridade: i, ordem: null, passo: 0 }),
  ir: irPara,
  sobe: (i) => mudar({ ordem: moverParada(i, i - 1), passo: i }),
  desce: (i) => mudar({ ordem: moverParada(i, i + 1), passo: i + 2 }),
  menos: (i) => mudarDuracao(i, -15),
  mais: (i) => mudarDuracao(i, 15),
  fora: (i) => { const { id } = atual.etapas[i]; mudar({ escolhidos: estado.escolhidos.filter((l) => l.placeId !== id) }); },
  otimizar: () => mudar({ ordem: null, modos: {} }),
  desfazer: () => { const antes = JSON.parse(historico.pop()); roteiros = antes.roteiros; abrirRoteiro(antes.ativo); },
  modo: (i, modo) => {
    const pontos = pontosDaRota();
    mudar({ ordem: ordemAtual(), modos: { ...estado.modos, [chaveDoTrecho(pontos[i], pontos[i + 1])]: modo }, passo: i + 1 });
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
for (const id of ['data', 'saida', 'volta']) {
  $(id).onchange = (e) => (e.target.value ? mudar({ [id]: e.target.value }) : desenhar());
}
$('nome').onchange = (e) => mudar({ nome: e.target.value.trim() || 'Sem nome' });
$('roteiro').onchange = (e) => abrirRoteiro(e.target.value);
const incluir = (roteiro) => { guardarHistorico(); roteiros.push(roteiro); aba = 'lugares'; abrirRoteiro(roteiro.id); };
$('novo').onclick = () => incluir(novoRoteiro({ nome: `Roteiro ${roteiros.length + 1}`, partida: estado.partida, data: estado.data }));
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
  const campos = e.target.closest('.campos');
  const [abre, fecha] = ['abre', 'fecha'].map((c) => campos.querySelector(`[data-h=${c}]`).value);
  if (!abre || !fecha) return;
  mudar({ escolhidos: editar(estado.escolhidos[e.target.dataset.i].placeId, { horarios: [{ abre, fecha }], suposto: false }) });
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
$('tirar-chave').onclick = () => {
  for (const onde of [localStorage, sessionStorage]) onde.removeItem(CHAVE_GOOGLE);
  location.reload();
};
$('andar').onchange = (e) => mudar({ andar: e.target.checked });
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
      google = clienteDoServidor();
      chaveDoMapa = servidor.chaveDoMapa;
      $('config').hidden = true;
    }
  } catch { /* página sem servidor */ }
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
  if (salvo?.roteiros?.length) {
    roteiros = salvo.roteiros.map((r) => novoRoteiro(r));
  } else {
    roteiros = roteirosDeExemplo.map((r) => novoRoteiro(r));
    const antigo = lerGuardado(CHAVE_ANTIGA); // versão com um roteiro só
    if (antigo?.escolhidos) roteiros[0] = novoRoteiro({ ...antigo, nome: roteiros[0].nome });
    aba = 'rotas';
  }
  // Um passeio guardado em data que já passou volta para a próxima data.
  const hoje = dataLocal(new Date());
  for (const r of roteiros) if (r.data < hoje) r.data = proximoPasseio();
  estado = roteiros.find((r) => r.id === salvo?.ativo) ?? roteiros[0];
  aba = salvo?.aba ?? aba;
  if (exemplo) resultados = await clienteDeExemplo.buscarLugares('');
  new ResizeObserver(desenharEsquema).observe($('mapa'));
  await atualizar();
  await abrirRuas(chaveDoMapa);
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ roteiros, ativo: estado.id, aba }));
if (hot?.ready) hot.ready((d) => iniciar(d?.roteiros ? d : null));
else iniciar(hot?.data?.roteiros ? hot.data : null);
