import { lerPeriodo, paraHora, paraMinutos, DIA } from './horario.js';

export const MAX_LUGARES = 12;
const EPS = 1e-9;

/**
 * Encontra o melhor roteiro que sai do hotel, visita os lugares e volta.
 *
 * nota = preço das corridas + (horas de deslocamento e espera) * valorDaHora
 *
 * Se não couber tudo no dia, fica o conjunto com a maior soma de prioridades;
 * entre roteiros com a mesma soma, vence a menor nota.
 *
 * @param {object} p
 * @param {{id: string}} p.hotel de onde sai
 * @param {{id: string}} [p.destino] onde termina; se não informado, volta ao hotel
 * @param {Array<{id: string, horarios: Array<{abre: string, fecha: string}>,
 *   duracao: number, prioridade?: number}>} p.lugares duracao em minutos
 * @param {(de: object, para: object) => {minutos: number, preco: number}} p.trajetos
 * @param {string} [p.saida] primeira hora possível de sair do hotel
 * @param {string} [p.saidaMaxima] se informada, também testa sair mais tarde
 * @param {number} [p.passoDaSaida] intervalo entre as saídas testadas, em minutos
 * @param {string} [p.voltaAte] limite para voltar ao hotel
 * @param {number} [p.valorDaHora] quanto vale 1h do usuário, em reais
 */
export function montarRoteiro({
  hotel,
  destino = hotel,
  lugares,
  trajetos,
  saida = '08:00',
  saidaMaxima = saida,
  passoDaSaida = 15,
  voltaAte = '23:00',
  valorDaHora = 30,
}) {
  validar(hotel, lugares, passoDaSaida, valorDaHora);
  const inicio = paraMinutos(saida);
  const ultimaSaida = paraMinutos(saidaMaxima);
  if (ultimaSaida < inicio) throw new Error('saidaMaxima não pode ser antes de saida.');
  let limite = paraMinutos(voltaAte);
  if (limite <= inicio) limite += DIA; // volta depois da meia-noite

  const paradas = prepararParadas(lugares);
  const matriz = criarMatriz([...lugares, hotel, destino], trajetos);

  let melhor = null;
  for (let t = inicio; t <= ultimaSaida; t += passoDaSaida) {
    for (const candidato of resolver(paradas, matriz, t, limite, valorDaHora)) {
      if (candidato && (!melhor || comparar(candidato, melhor) < 0)) melhor = candidato;
    }
  }
  return formatar(melhor, paradas, matriz, valorDaHora);
}

/**
 * Calcula horários e preços de uma ordem escolhida pelo usuário, sem otimizar.
 * Quem já estiver fechado na chegada é pulado e aparece em naoCouberam.
 * Aceita as opções de montarRoteiro, exceto saidaMaxima e passoDaSaida.
 */
export function avaliarOrdem({
  hotel, destino = hotel, lugares, trajetos, saida = '08:00', voltaAte = '23:00', valorDaHora = 30,
}) {
  validar(hotel, lugares, 1, valorDaHora);
  const inicio = paraMinutos(saida);
  let limite = paraMinutos(voltaAte);
  if (limite <= inicio) limite += DIA;
  const paradas = prepararParadas(lugares);
  const matriz = criarMatriz([...lugares, hotel, destino], trajetos);
  const casa = paradas.length;
  const final = casa + 1;

  let caminho = null;
  let visitas = 0;
  paradas.forEach((parada, i) => {
    const trajeto = matriz[caminho?.parada ?? casa][i];
    const chegada = (caminho?.fim ?? inicio) + trajeto.minutos;
    const entrada = proximaEntrada(parada, chegada);
    if (entrada === null) return;
    const fim = entrada + parada.duracao;
    if (fim + matriz[i][final].minutos > limite) return;
    visitas += parada.duracao;
    caminho = { parada: i, anterior: caminho, chegada, entrada, fim, preco: (caminho?.preco ?? 0) + trajeto.preco };
  });
  if (!caminho) return formatar(null, paradas, matriz, valorDaHora);
  const volta = matriz[caminho.parada][final];
  const chegada = caminho.fim + volta.minutos;
  const preco = caminho.preco + volta.preco;
  const nota = preco + ((chegada - inicio - visitas) / 60) * valorDaHora;
  return formatar({ caminho, saida: inicio, chegada, preco, nota }, paradas, matriz, valorDaHora);
}

/**
 * Programação dinâmica sobre (lugares já visitados, último lugar). Em cada
 * estado guarda só os caminhos que nenhum outro vence em horário E em preço,
 * então o resultado é exato sem testar todas as ordens.
 *
 * Devolve o melhor roteiro de cada conjunto de lugares, indexado pela máscara
 * de bits do conjunto; undefined quando o conjunto não cabe no dia.
 */
export function resolver(paradas, matriz, saida, limite, valorDaHora) {
  const n = paradas.length;
  const hotel = n;
  const destino = n + 1;
  const estados = Array.from({ length: 1 << n }, () => Array.from({ length: n }, () => []));

  const visitar = (anterior, de, para, hora, preco, mascara) => {
    const trajeto = matriz[de][para];
    const chegada = hora + trajeto.minutos;
    const entrada = proximaEntrada(paradas[para], chegada);
    if (entrada === null) return;
    const fim = entrada + paradas[para].duracao;
    if (fim + matriz[para][destino].minutos > limite) return;
    guardar(estados[mascara | (1 << para)][para], {
      parada: para, anterior, chegada, entrada, fim, preco: preco + trajeto.preco,
    });
  };

  for (let i = 0; i < n; i++) visitar(null, hotel, i, saida, 0, 0);

  const porConjunto = new Array(1 << n);
  for (let mascara = 1; mascara < 1 << n; mascara++) {
    let prioridade = 0;
    let visitas = 0;
    for (let i = 0; i < n; i++) {
      if (mascara & (1 << i)) {
        prioridade += paradas[i].prioridade;
        visitas += paradas[i].duracao;
      }
    }
    for (let ultimo = 0; ultimo < n; ultimo++) {
      for (const caminho of estados[mascara][ultimo]) {
        const volta = matriz[ultimo][destino];
        const chegada = caminho.fim + volta.minutos;
        const preco = caminho.preco + volta.preco;
        const nota = preco + ((chegada - saida - visitas) / 60) * valorDaHora;
        const candidato = { caminho, saida, chegada, preco, nota, prioridade };
        const melhor = porConjunto[mascara];
        if (!melhor || comparar(candidato, melhor) < 0) porConjunto[mascara] = candidato;

        for (let i = 0; i < n; i++) {
          if (!(mascara & (1 << i))) {
            visitar(caminho, ultimo, i, caminho.fim, caminho.preco, mascara);
          }
        }
      }
    }
  }
  return porConjunto;
}

/** Primeiro horário em que dá para entrar e completar a visita, ou null. */
function proximaEntrada({ periodos, duracao }, chegada) {
  for (const { inicio, fim } of periodos) {
    const entrada = Math.max(chegada, inicio);
    if (entrada + duracao <= fim) return entrada;
  }
  return null;
}

function guardar(caminhos, novo) {
  if (caminhos.some((c) => c.fim <= novo.fim && c.preco <= novo.preco + EPS)) return;
  const restantes = caminhos.filter((c) => !(novo.fim <= c.fim && novo.preco <= c.preco + EPS));
  caminhos.splice(0, caminhos.length, ...restantes, novo);
}

/** Maior prioridade, depois menor nota, depois volta mais cedo. */
function comparar(a, b) {
  if (Math.abs(a.prioridade - b.prioridade) > EPS) return b.prioridade - a.prioridade;
  if (Math.abs(a.nota - b.nota) > EPS) return a.nota - b.nota;
  return a.chegada - b.chegada;
}

export function prepararParadas(lugares) {
  return lugares.map((l) => ({
    lugar: l,
    duracao: l.duracao,
    prioridade: l.prioridade ?? 1,
    periodos: l.horarios.map(lerPeriodo).sort((a, b) => a.inicio - b.inicio),
  }));
}

export function criarMatriz(pontos, trajetos) {
  return pontos.map((de) =>
    pontos.map((para) => {
      if (de === para) return { minutos: 0, preco: 0 };
      const t = trajetos(de, para);
      if (!(t?.minutos >= 0) || !(t?.preco >= 0)) {
        throw new Error(`Trajeto inválido entre "${de.id}" e "${para.id}".`);
      }
      return t;
    }),
  );
}

export function formatar(melhor, paradas, matriz, valorDaHora) {
  const hotel = paradas.length;
  const destino = hotel + 1;
  const caminhos = [];
  for (let c = melhor?.caminho; c; c = c.anterior) caminhos.unshift(c);

  let de = hotel;
  let deslocamento = 0;
  let espera = 0;
  const etapas = caminhos.map((c) => {
    const trajeto = matriz[de][c.parada];
    de = c.parada;
    deslocamento += trajeto.minutos;
    espera += c.entrada - c.chegada;
    return {
      id: paradas[c.parada].lugar.id,
      corrida: { ...trajeto },
      chegada: paraHora(c.chegada),
      esperaMinutos: c.entrada - c.chegada,
      entrada: paraHora(c.entrada),
      saida: paraHora(c.fim),
    };
  });
  const volta = melhor ? { ...matriz[de][destino] } : null;
  if (volta) deslocamento += volta.minutos;

  const visitados = new Set(caminhos.map((c) => c.parada));
  const centavos = (v) => Math.round(v * 100) / 100;
  return {
    saidaDoHotel: melhor && paraHora(melhor.saida),
    etapas,
    corridaDeVolta: volta,
    voltaAoHotel: melhor && paraHora(melhor.chegada),
    precoTotal: centavos(melhor?.preco ?? 0),
    deslocamentoMinutos: deslocamento,
    esperaMinutos: espera,
    valorDaHora,
    nota: melhor && centavos(melhor.nota),
    naoCouberam: paradas.filter((_, i) => !visitados.has(i)).map((p) => p.lugar.id),
  };
}

function validar(hotel, lugares, passo, valorDaHora) {
  if (!hotel?.id) throw new Error('Informe o hotel com um id.');
  if (!Array.isArray(lugares) || lugares.length === 0) throw new Error('Informe ao menos um lugar.');
  if (lugares.length > MAX_LUGARES) {
    throw new Error(`Máximo de ${MAX_LUGARES} lugares por dia. Divida o roteiro em mais dias.`);
  }
  if (!(passo > 0)) throw new Error('passoDaSaida precisa ser maior que zero.');
  if (!(valorDaHora >= 0)) throw new Error('valorDaHora não pode ser negativo.');
  const ids = new Set([hotel.id]);
  for (const l of lugares) {
    if (!l.id || ids.has(l.id)) throw new Error(`Id ausente ou repetido: "${l.id}".`);
    ids.add(l.id);
    if (!(l.duracao > 0)) throw new Error(`"${l.id}" precisa de duracao em minutos.`);
    if (!Array.isArray(l.horarios)) throw new Error(`"${l.id}" precisa de horarios.`);
    if (l.prioridade !== undefined && !(l.prioridade > 0)) {
      throw new Error(`A prioridade de "${l.id}" precisa ser maior que zero.`);
    }
  }
}
