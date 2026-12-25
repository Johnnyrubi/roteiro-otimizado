import test from 'node:test';
import assert from 'node:assert/strict';
import { avaliarOrdem, montarRoteiro, montarViagem, MAX_EXATO, trajetosPorCoordenadas } from '../src/index.js';
import { exemplo } from '../exemplos/dados.js';

const aberto = [{ abre: '09:00', fecha: '20:00' }];
const hotel = { id: 'H', lat: 0, lng: 0 };
const trajetos = trajetosPorCoordenadas();
const dias = [{ data: 'sab', hotel }, { data: 'dom', hotel }];
const ids = (v) => v.dias.map((r) => (r ? r.etapas.map((e) => e.id).sort().join('') : ''));
// A, B e C ficam juntos ao norte; X, Y e Z juntos ao sul
const norte = ['A', 'B', 'C'].map((id, i) => ({ id, lat: 0.1 + i * 0.002, lng: 0, duracao: 60 }));
const sul = ['X', 'Y', 'Z'].map((id, i) => ({ id, lat: -0.1 - i * 0.002, lng: 0, duracao: 60 }));
const com = (l, h = [aberto, aberto], extra = {}) => ({ ...l, horariosPorDia: h, ...extra });

test('agrupa por região sem que ninguém informe as regiões', () => {
  const lugares = [norte[0], sul[0], norte[1], sul[1], norte[2], sul[2]].map((l) => com(l));
  assert.deepEqual(ids(montarViagem({ dias, lugares, trajetos, maxPorDia: 3 })).sort(), ['ABC', 'XYZ']);
});

test('lugar que só abre no domingo leva o grupo dele junto', () => {
  const lugares = [...norte.map((l) => com(l, l.id === 'B' ? [[], aberto] : undefined)), ...sul.map((l) => com(l))];
  assert.deepEqual(ids(montarViagem({ dias, lugares, trajetos, maxPorDia: 3 })), ['XYZ', 'ABC']);
});

test('dia fixado pelo usuário vence o agrupamento', () => {
  const lugares = [...norte.map((l) => com(l, undefined, l.id === 'A' ? { dia: 'sab' } : {})), ...sul.map((l) => com(l, undefined, l.id === 'X' ? { dia: 'sab' } : {}))];
  const v = montarViagem({ dias, lugares, trajetos, maxPorDia: 3 });
  assert.match(ids(v)[0], /A.*X/);
  assert.deepEqual(v.naoCouberam, []);
});

test('fechado em todos os dias fica de fora; dia vazio vem null', () => {
  const v = montarViagem({ dias, lugares: [com(norte[0]), com(sul[0], [[], []])], trajetos });
  assert.deepEqual(v.naoCouberam, ['X']);
  assert.equal(v.dias.filter((d) => d === null).length, 1);
});

test('cada dia tem sua saída, sua volta e seu destino', () => {
  const aeroporto = { id: 'AERO', lat: -0.1, lng: 0.01 };
  const v = montarViagem({
    dias: [{ data: 'sab', hotel, saida: '14:00', voltaAte: '16:30' }, { data: 'dom', hotel, destino: aeroporto, saida: '08:30' }],
    lugares: [...norte, ...sul].map((l) => com(l)), trajetos, maxPorDia: 3,
  });
  assert.equal(v.dias[0].saidaDoHotel, '14:00');
  assert.ok(v.dias[0].voltaAoHotel <= '16:30');
  const ultimo = v.dias[1].etapas.at(-1).id;
  assert.deepEqual(v.dias[1].corridaDeVolta, trajetos(sul.find((l) => l.id === ultimo), aeroporto));
});

test('um dia dá o mesmo resultado de montarRoteiro', () => {
  const lugares = exemplo.lugares.map((l) => ({ ...l, horariosPorDia: [l.horarios] }));
  const v = montarViagem({ dias: [{ data: 'x', hotel: exemplo.hotel }], lugares, trajetos: exemplo.trajetos });
  assert.deepEqual(v.dias[0], montarRoteiro(exemplo));
});

function sorteio(semente) {
  let s = semente;
  return (a, b) => { s = (s * 1103515245 + 12345) % 2147483648; return a + Math.floor((s / 2147483648) * (b - a + 1)); };
}
function viagemAleatoria(rnd, n, d) {
  const lugares = Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, lat: rnd(-60, 60) / 1000, lng: rnd(-60, 60) / 1000, duracao: rnd(2, 8) * 15, prioridade: rnd(1, 2),
    horariosPorDia: Array.from({ length: d }, () => { const a = rnd(8, 14); return rnd(0, 3) ? [{ abre: `${a}:00`, fecha: `${a + rnd(2, 8)}:00` }] : []; }),
  }));
  return { dias: Array.from({ length: d }, (_, i) => ({ data: `d${i}`, hotel, voltaAte: '19:00' })), lugares, trajetos, maxPorDia: 3 };
}
const valor = (v, lugares) => ({
  prio: lugares.filter((l) => !v.naoCouberam.includes(l.id)).reduce((s, l) => s + l.prioridade, 0),
  nota: v.dias.reduce((s, r) => s + (r?.nota ?? 0), 0),
});

test('igual à força bruta em 40 viagens aleatórias', () => {
  const rnd = sorteio(7);
  for (let caso = 0; caso < 40; caso++) {
    const pedido = viagemAleatoria(rnd, 4, 2);
    const { lugares } = pedido;
    let melhor = { prio: 0, nota: 0 };
    for (let c = 0; c < 3 ** 4; c++) { // cada lugar: dia 0, dia 1 ou fora
      const onde = lugares.map((_, i) => Math.floor(c / 3 ** i) % 3);
      let nota = 0;
      let cabe = true;
      for (let d = 0; d < 2 && cabe; d++) {
        const doDia = lugares.filter((_, i) => onde[i] === d).map((l) => ({ ...l, horarios: l.horariosPorDia[d] }));
        if (!doDia.length) continue;
        if (doDia.length > 3) { cabe = false; break; }
        const notas = permutar(doDia).map((o) => avaliarOrdem({ ...pedido.dias[d], lugares: o, trajetos })).filter((r) => !r.naoCouberam.length).map((r) => r.nota);
        if (notas.length) nota += Math.min(...notas); else cabe = false;
      }
      const prio = lugares.reduce((s, l, i) => s + (onde[i] < 2 ? l.prioridade : 0), 0);
      if (cabe && (prio > melhor.prio || (prio === melhor.prio && nota < melhor.nota))) melhor = { prio, nota };
    }
    const v = montarViagem({ ...pedido, dias: pedido.dias.map((d) => ({ ...d, saida: '08:00' })) });
    const obtido = valor(v, lugares);
    assert.equal(obtido.prio, melhor.prio, `caso ${caso}`);
    assert.ok(Math.abs(obtido.nota - melhor.nota) < 0.03, `caso ${caso}: ${obtido.nota} x ${melhor.nota}`);
  }
});
const permutar = (a) => (a.length ? a.flatMap((x, i) => permutar(a.filter((_, j) => j !== i)).map((p) => [x, ...p])) : [[]]);

test('acima do limite exato respeita horários, dias e máximo por dia', () => {
  const pedido = viagemAleatoria(sorteio(3), MAX_EXATO + 10, 5);
  const v = montarViagem({ ...pedido, maxPorDia: 4 });
  assert.equal(v.exato, false);
  const vistos = v.dias.flatMap((r) => r?.etapas.map((e) => e.id) ?? []);
  assert.equal(new Set(vistos).size, vistos.length);
  assert.equal(vistos.length + v.naoCouberam.length, pedido.lugares.length);
  v.dias.forEach((r, d) => r?.etapas.forEach((e) => {
    assert.ok(r.etapas.length <= 4);
    const [h] = pedido.lugares.find((l) => l.id === e.id).horariosPorDia[d];
    assert.ok(e.entrada >= h.abre.padStart(5, '0') && e.saida <= h.fecha.padStart(5, '0'));
  }));
});
