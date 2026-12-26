import { DIA, paraMinutos } from './horario.js';
import { criarMatriz, formatar, MAX_LUGARES, prepararParadas, resolver } from './roteiro.js';

/** Até este total de lugares a divisão em dias é a melhor possível; acima, é aproximada. */
export const MAX_EXATO = 12;
const EPS = 1e-9;

/**
 * Divide os lugares entre os dias e monta a rota de cada dia, tudo junto.
 *
 * Não agrupa por região antes: escolhe a divisão com a menor soma de notas. Como
 * cruzar a cidade custa corrida e tempo, lugares próximos tendem a cair no mesmo
 * dia, e um lugar só sai do grupo quando o horário ou o dia de abertura obriga.
 *
 * @param {object} p
 * @param {Array<{data: string, hotel: {id: string}, destino?: {id: string},
 *   saida?: string, voltaAte?: string}>} p.dias
 * @param {Array<{id: string, duracao: number, prioridade?: number, dia?: string,
 *   horariosPorDia: Array<Array<{abre: string, fecha: string}>>}>} p.lugares
 *   horariosPorDia segue a ordem de dias (vazio = fechado); dia fixa a data
 * @param {(de: object, para: object) => {minutos: number, preco: number}} p.trajetos
 * @param {number} [p.valorDaHora]
 * @param {number} [p.maxPorDia]
 */
export function montarViagem({ dias, lugares, trajetos, valorDaHora = 30, maxPorDia = MAX_LUGARES }) {
  validar(dias, lugares, maxPorDia);
  const limitePorDia = Math.min(maxPorDia, MAX_LUGARES);
  const agendas = dias.map((dia, d) => {
    const saida = paraMinutos(dia.saida ?? '08:00');
    let limite = paraMinutos(dia.voltaAte ?? '23:00');
    if (limite <= saida) limite += DIA;
    const doDia = lugares.map((l) => ({ ...l, horarios: l.dia && l.dia !== dia.data ? [] : l.horariosPorDia[d] }));
    return {
      saida, limite,
      paradas: prepararParadas(doDia),
      matriz: criarMatriz([...lugares, dia.hotel, dia.destino ?? dia.hotel], trajetos),
    };
  });

  /** Resolve um dia só com os lugares indicados. */
  const resolverDia = (d, indices) => {
    const { saida, limite, paradas, matriz } = agendas[d];
    const pontos = [...indices, lugares.length, lugares.length + 1];
    const parte = pontos.map((i) => pontos.map((j) => matriz[i][j]));
    const escolhidas = indices.map((i) => paradas[i]);
    return { escolhidas, parte, porConjunto: resolver(escolhidas, parte, saida, limite, valorDaHora) };
  };

  const exato = lugares.length <= MAX_EXATO;
  const divisao = (exato ? dividirExato : dividirAproximado)({
    dias: dias.length, lugares, agendas, limitePorDia, resolverDia,
  });

  const roteiros = divisao.map((indices, d) => {
    if (!indices.length) return null;
    const { escolhidas, parte, porConjunto } = resolverDia(d, indices);
    return formatar(porConjunto[(1 << indices.length) - 1], escolhidas, parte, valorDaHora);
  });
  const visitados = new Set(divisao.flat());
  return {
    dias: roteiros,
    naoCouberam: lugares.filter((_, i) => !visitados.has(i)).map((l) => l.id),
    exato,
  };
}

/**
 * Tem a nota de cada conjunto em cada dia; junta um dia por vez guardando a
 * menor soma para cada conjunto já visitado.
 */
function dividirExato({ dias, lugares, limitePorDia, resolverDia }) {
  const n = lugares.length;
  const total = 1 << n;
  const todos = lugares.map((_, i) => i);
  let soma = new Float64Array(total).fill(Infinity);
  soma[0] = 0;
  const escolhas = [];
  for (let d = 0; d < dias; d++) {
    const { porConjunto } = resolverDia(d, todos);
    const nota = new Float64Array(total).fill(Infinity);
    nota[0] = 0;
    for (let m = 1; m < total; m++) {
      if (porConjunto[m] && contar(m) <= limitePorDia) nota[m] = porConjunto[m].nota;
    }
    const nova = new Float64Array(total).fill(Infinity);
    const escolha = new Int32Array(total);
    for (let m = 0; m < total; m++) {
      for (let hoje = m; ; hoje = (hoje - 1) & m) {
        const valor = soma[m ^ hoje] + nota[hoje];
        if (valor < nova[m] - EPS) { nova[m] = valor; escolha[m] = hoje; }
        if (hoje === 0) break;
      }
    }
    soma = nova;
    escolhas.push(escolha);
  }

  let melhor = 0;
  let maior = 0;
  for (let m = 1; m < total; m++) {
    if (soma[m] === Infinity) continue;
    const p = somarPrioridade(lugares, todos.filter((i) => m & (1 << i)));
    if (p > maior + EPS || (p > maior - EPS && soma[m] < soma[melhor])) { melhor = m; maior = p; }
  }
  const divisao = [];
  for (let d = dias - 1; d >= 0; d--) {
    const hoje = escolhas[d][melhor];
    divisao.unshift(todos.filter((i) => hoje & (1 << i)));
    melhor ^= hoje;
  }
  return divisao;
}

/** Insere um lugar por vez no melhor dia e depois melhora movendo e trocando. */
function dividirAproximado({ dias, lugares, agendas, limitePorDia, resolverDia }) {
  const notas = new Map();
  const nota = (d, indices) => {
    if (!indices.length) return 0;
    if (indices.length > limitePorDia) return Infinity;
    const ordenados = [...indices].sort((a, b) => a - b);
    const chave = `${d}:${ordenados}`;
    if (!notas.has(chave)) {
      notas.set(chave, resolverDia(d, ordenados).porConjunto[(1 << ordenados.length) - 1]?.nota ?? Infinity);
    }
    return notas.get(chave);
  };
  const FORA = dias; // última lista: quem não coube
  const lista = Array.from({ length: dias + 1 }, () => []);
  const sem = (l, i) => l.filter((x) => x !== i);
  const diasAbertos = (i) => agendas.filter((a) => a.paradas[i].periodos.length).length;

  const ordem = lugares.map((_, i) => i).sort((a, b) =>
    (lugares[b].prioridade ?? 1) - (lugares[a].prioridade ?? 1) || diasAbertos(a) - diasAbertos(b) || a - b);
  lista[FORA] = ordem;

  /** Aplica a mudança se ela visita mais (em prioridade) ou custa menos. */
  const tentar = (mudancas) => {
    let ganho = 0;
    let custo = 0;
    for (const [d, nova] of mudancas) {
      if (d === FORA) { ganho += somarPrioridade(lugares, lista[FORA]) - somarPrioridade(lugares, nova); continue; }
      const valor = nota(d, nova);
      if (valor === Infinity) return null;
      custo += valor - nota(d, lista[d]);
    }
    return ganho > EPS || (ganho > -EPS && custo < -1e-6) ? { mudancas, ganho, custo } : null;
  };
  const melhorDe = (opcoes) => opcoes.filter(Boolean).sort((a, b) => b.ganho - a.ganho || a.custo - b.custo)[0];
  const aplicar = (opcao) => opcao?.mudancas.forEach(([d, nova]) => { lista[d] = nova; });

  for (const i of ordem) {
    aplicar(melhorDe(Array.from({ length: dias }, (_, d) =>
      tentar([[FORA, sem(lista[FORA], i)], [d, [...lista[d], i]]]))));
  }
  for (let volta = 0; volta < 200; volta++) {
    const opcoes = [];
    for (let a = 0; a <= FORA; a++) {
      for (const i of lista[a]) {
        for (let b = 0; b <= FORA; b++) {
          if (a === b) continue;
          opcoes.push(tentar([[a, sem(lista[a], i)], [b, [...lista[b], i]]]));
          if (a < b) {
            for (const j of lista[b]) {
              opcoes.push(tentar([[a, [...sem(lista[a], i), j]], [b, [...sem(lista[b], j), i]]]));
            }
          }
        }
      }
    }
    const melhor = melhorDe(opcoes);
    if (!melhor) break;
    aplicar(melhor);
  }
  return lista.slice(0, dias).map((l) => l.sort((a, b) => a - b));
}

const somarPrioridade = (lugares, indices) => indices.reduce((s, i) => s + (lugares[i].prioridade ?? 1), 0);

function contar(m) {
  let c = 0;
  for (let x = m; x; x &= x - 1) c++;
  return c;
}

function validar(dias, lugares, maxPorDia) {
  if (!Array.isArray(dias) || !dias.length) throw new Error('Informe ao menos um dia.');
  if (new Set(dias.map((d) => d.data)).size !== dias.length) throw new Error('Há dias repetidos na viagem.');
  if (dias.some((d) => !d.hotel?.id)) throw new Error('Cada dia precisa de um ponto de partida.');
  if (!Array.isArray(lugares) || !lugares.length) throw new Error('Informe ao menos um lugar.');
  if (!(maxPorDia >= 1)) throw new Error('maxPorDia precisa ser ao menos 1.');
  const ids = new Set();
  for (const l of lugares) {
    if (!l.id || ids.has(l.id)) throw new Error(`Id ausente ou repetido: "${l.id}".`);
    ids.add(l.id);
    if (!(l.duracao > 0)) throw new Error(`"${l.id}" precisa de duracao em minutos.`);
    if (l.horariosPorDia?.length !== dias.length) throw new Error(`"${l.id}" precisa de horários para cada dia.`);
  }
}
