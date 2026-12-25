import test from 'node:test';
import assert from 'node:assert/strict';
import { avaliarOrdem, montarRoteiro, trajetosDaTabela, trajetosPorCoordenadas } from '../src/index.js';
import { exemplo } from '../exemplos/dados.js';

const ids = (r) => r.etapas.map((e) => e.id);
const fixo = (minutos, preco) => () => ({ minutos, preco });
const lugar = (id, abre, fecha, duracao, extra) => ({ id, horarios: [{ abre, fecha }], duracao, ...extra });
const hotel = { id: 'H' };

test('exemplo café, zoológico e mercado', () => {
  const r = montarRoteiro(exemplo);
  assert.deepEqual(ids(r), ['Café A', 'Zoológico', 'Mercado Central']);
  assert.equal(r.precoTotal, 95);
  assert.equal(r.esperaMinutos, 0);
  assert.equal(r.deslocamentoMinutos, 90);
  assert.equal(r.voltaAoHotel, '15:00');
  assert.equal(r.nota, 140);
});

test('valorDaHora muda a escolha entre barato e rápido', () => {
  const base = {
    hotel,
    lugares: [lugar('A', '08:00', '20:00', 60), lugar('B', '11:00', '20:00', 60)],
    // A->B é barato mas obriga a esperar B abrir; B->A custa mais e espera mais; ida direta é cara
    trajetos: trajetosDaTabela([
      ['H', 'A', 10, 10], ['A', 'H', 10, 40],
      ['H', 'B', 180, 5], ['B', 'H', 10, 10],
      ['A', 'B', 10, 40], ['B', 'A', 10, 5],
    ]),
  };
  assert.deepEqual(ids(montarRoteiro({ ...base, valorDaHora: 0 })), ['B', 'A']); // 50 contra 60
  assert.deepEqual(ids(montarRoteiro({ ...base, valorDaHora: 60 })), ['A', 'B']);
});

test('deixa de fora o que não cabe, respeitando a prioridade', () => {
  const lugares = [lugar('A', '09:00', '11:00', 120), lugar('B', '09:00', '11:00', 120, { prioridade: 5 })];
  const r = montarRoteiro({ hotel, lugares, trajetos: fixo(10, 10) });
  assert.deepEqual(ids(r), ['B']);
  assert.deepEqual(r.naoCouberam, ['A']);
});

test('nenhum lugar possível', () => {
  const r = montarRoteiro({ hotel, lugares: [{ id: 'A', horarios: [], duracao: 30 }], trajetos: fixo(10, 10) });
  assert.deepEqual(r.etapas, []);
  assert.deepEqual(r.naoCouberam, ['A']);
  assert.equal(r.voltaAoHotel, null);
});

test('intervalo de almoço: espera reabrir se a visita não termina antes', () => {
  const l = { id: 'A', duracao: 60, horarios: [{ abre: '14:00', fecha: '18:00' }, { abre: '08:00', fecha: '12:00' }] };
  const r = montarRoteiro({ hotel, lugares: [l], trajetos: fixo(30, 10), saida: '11:00' });
  assert.equal(r.etapas[0].entrada, '14:00');
  assert.equal(r.esperaMinutos, 150);
});

test('bar que fecha depois da meia-noite', () => {
  const r = montarRoteiro({
    hotel, lugares: [lugar('Bar', '18:00', '02:00', 120)], trajetos: fixo(30, 10),
    saida: '22:30', voltaAte: '03:00',
  });
  assert.equal(r.etapas[0].saida, '01:00');
  assert.equal(r.voltaAoHotel, '01:30');
});

test('saidaMaxima troca espera por sair mais tarde', () => {
  const r = montarRoteiro({
    hotel, lugares: [lugar('A', '13:00', '17:00', 60)], trajetos: fixo(30, 10), saidaMaxima: '14:00',
  });
  assert.equal(r.saidaDoHotel, '12:30');
  assert.equal(r.esperaMinutos, 0);
});

test('entradas inválidas geram erro claro', () => {
  const l = lugar('A', '08:00', '20:00', 60);
  const ok = { hotel, lugares: [l], trajetos: fixo(1, 1) };
  assert.throws(() => montarRoteiro({ ...ok, lugares: [l, l] }), /repetido/);
  assert.throws(() => montarRoteiro({ ...ok, saida: '25:00' }), /inválido/);
  assert.throws(() => montarRoteiro({ ...ok, trajetos: trajetosDaTabela([]) }), /Falta o trajeto/);
  assert.throws(() => montarRoteiro({ ...ok, trajetos: trajetosPorCoordenadas() }), /lat e lng/);
});

test('estimativa por coordenadas', () => {
  // 0,1 grau de latitude = 11,1 km em linha reta, 14,5 km na rua
  const t = trajetosPorCoordenadas()({ id: 'a', lat: -23.5, lng: -46.6 }, { id: 'b', lat: -23.6, lng: -46.6 });
  assert.equal(t.minutos, 35);
  assert.ok(Math.abs(t.preco - 44.41) < 0.02, String(t.preco));
});

test('igual à força bruta em 300 casos aleatórios', () => {
  let s = 42;
  const rnd = (a, b) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return a + Math.floor((s / 2147483648) * (b - a + 1));
  };
  for (let caso = 0; caso < 300; caso++) {
    const n = rnd(1, 5);
    const m = Array.from({ length: n + 1 }, () =>
      Array.from({ length: n + 1 }, () => ({ minutos: rnd(5, 60), preco: rnd(8, 60) })));
    const lugares = Array.from({ length: n }, (_, i) => {
      const abre = rnd(7, 15);
      return { ...lugar(String(i), `${abre}:00`, `${abre + rnd(1, 8)}:00`, rnd(2, 12) * 10, { prioridade: rnd(1, 3) }), abre };
    });
    const pos = (p) => (p.id === 'H' ? n : Number(p.id));
    const valorDaHora = rnd(0, 80);
    const r = montarRoteiro({ hotel, lugares, trajetos: (a, b) => m[pos(a)][pos(b)], valorDaHora, voltaAte: '20:00' });

    let melhor = { prio: 0, nota: null };
    const explorar = (de, hora, preco, parado, prio, usados) => {
      if (usados.size) {
        const fim = hora + m[de][n].minutos;
        const nota = preco + m[de][n].preco + ((parado + m[de][n].minutos) / 60) * valorDaHora;
        if (fim <= 1200 && (prio > melhor.prio || (prio === melhor.prio && nota < melhor.nota))) melhor = { prio, nota };
      }
      for (let i = 0; i < n; i++) {
        if (usados.has(i)) continue;
        const l = lugares[i];
        const entrada = Math.max(hora + m[de][i].minutos, l.abre * 60);
        const fecha = Number(l.horarios[0].fecha.split(':')[0]) * 60;
        if (entrada + l.duracao > fecha) continue;
        explorar(i, entrada + l.duracao, preco + m[de][i].preco, parado + entrada - hora, prio + l.prioridade, new Set([...usados, i]));
      }
    };
    explorar(n, 480, 0, 0, 0, new Set());
    const prio = r.etapas.reduce((t, e) => t + lugares[Number(e.id)].prioridade, 0);
    assert.equal(prio, melhor.prio, `caso ${caso}`);
    if (melhor.nota === null) assert.equal(r.nota, null);
    else assert.ok(Math.abs(r.nota - melhor.nota) < 0.006, `caso ${caso}: ${r.nota} x ${melhor.nota}`);
  }
});

test('avaliarOrdem respeita a ordem pedida e pula quem já fechou', () => {
  const [cafe, zoo, mercado] = exemplo.lugares;
  const r = avaliarOrdem({ ...exemplo, lugares: [zoo, mercado, cafe] });
  assert.deepEqual(ids(r), ['Zoológico', 'Mercado Central', 'Café A']);
  assert.equal(r.precoTotal, 98);
  assert.equal(r.esperaMinutos, 60);
  assert.equal(r.voltaAoHotel, '16:00');
  const tarde = avaliarOrdem({ ...exemplo, saida: '13:30', lugares: [zoo, mercado, cafe] });
  assert.deepEqual(ids(tarde), ['Zoológico', 'Café A']);
  assert.deepEqual(tarde.naoCouberam, ['Mercado Central']);
});

test('avaliarOrdem concorda com montarRoteiro na ordem ótima', () => {
  const otimo = montarRoteiro(exemplo);
  const lugares = ids(otimo).map((id) => exemplo.lugares.find((l) => l.id === id));
  assert.deepEqual(avaliarOrdem({ ...exemplo, lugares }), otimo);
});
