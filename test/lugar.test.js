import test from 'node:test';
import assert from 'node:assert/strict';
import { classificar, faixaDePreco, criarClienteGoogle, proximosDias, situacao } from '../src/index.js';
import { lerArea } from '../src/google/area.js';

const em = (hora, data = '2026-12-26') => new Date(`${data}T${hora}:00-03:00`); // sábado
const todoDia = (abre, fecha) => [0, 1, 2, 3, 4, 5, 6].map((day) => ({
  open: { day, hour: abre }, close: { day: fecha <= abre ? (day + 1) % 7 : day, hour: fecha },
}));
const lugar = (periods, extra) => ({ utcOffsetMinutes: -180, regularOpeningHours: { periods }, ...extra });

test('situação agora: aberto, abre depois, já fechou, 24 horas, madrugada e sem horário', () => {
  const cafe = lugar(todoDia(8, 20));
  assert.deepEqual(situacao(cafe, em('10:00')), { aberto: true, muda: '20:00' });
  assert.deepEqual(situacao(cafe, em('07:00')), { aberto: false, muda: '08:00' });
  assert.deepEqual(situacao(cafe, em('20:00')), { aberto: false, muda: null });
  assert.deepEqual(situacao(lugar([{ open: { day: 0, hour: 0 } }]), em('03:00')), { aberto: true, muda: null });
  const bar = lugar(todoDia(18, 2));
  assert.deepEqual(situacao(bar, em('01:00')), { aberto: true, muda: '02:00' });
  assert.deepEqual(situacao(bar, em('23:00')), { aberto: true, muda: '02:00' });
  assert.equal(situacao({ utcOffsetMinutes: -180 }, em('10:00')), null);
});

test('próximos dias começam hoje no relógio do lugar', () => {
  const dias = proximosDias(lugar(todoDia(8, 20).slice(1)), em('22:30')); // em UTC já é domingo; domingo não abre
  assert.equal(dias.length, 7);
  assert.equal(dias[0].data, '2026-12-26');
  assert.deepEqual(dias[0].horarios, [{ abre: '08:00', fecha: '20:00' }]);
  assert.deepEqual(dias[1].horarios, []);
});

test('classificação pesa a quantidade de avaliações e respeita os filtros', () => {
  const lista = [
    lugar(todoDia(8, 20), { rating: 5, userRatingCount: 3 }),
    lugar(todoDia(8, 20), { rating: 4.7, userRatingCount: 1500 }),
    lugar(todoDia(18, 23), { rating: 4.8, userRatingCount: 900 }),
    lugar(todoDia(8, 20), { rating: 3.9, userRatingCount: 5000 }),
    lugar(todoDia(8, 20)),
  ];
  const agora = em('10:00');
  assert.deepEqual(classificar(lista, { agora }), [2, 1, 0, 3, 4]);
  assert.deepEqual(classificar(lista.slice(0, 2), { agora }), [1, 0], 'poucos votos não vencem');
  assert.deepEqual(classificar(lista, { agora, minimo: 4.5, soAbertos: true }), [1, 0]);
  assert.deepEqual(classificar(lista, { agora, ordem: 'google' }), [0, 1, 2, 3, 4]);
  assert.deepEqual(classificar(lista, { ordem: 'perto', distancia: (l) => -(l.rating ?? 0) }), [0, 2, 1, 3, 4]);
});

test('lista: uma consulta com área, nota e horário', async () => {
  let pedido;
  const cliente = criarClienteGoogle({ chave: 'k', fetch: async (url, o) => { pedido = { url, ...o, body: JSON.parse(o.body) }; return Response.json({ places: [{ id: 'a' }] }); } });
  const area = lerArea('-8.1,-34.95,-8,-34.85');
  assert.deepEqual(await cliente.listar('padarias', { area, dentro: true }), { lugares: [{ id: 'a' }], proxima: null });
  assert.match(pedido.url, /places:searchText$/);
  assert.deepEqual(pedido.body.locationRestriction.rectangle.low, { latitude: -8.1, longitude: -34.95 });
  for (const campo of ['places.rating', 'places.regularOpeningHours.periods']) assert.ok(pedido.headers['X-Goog-FieldMask'].split(',').includes(campo));
  assert.ok(pedido.headers['X-Goog-FieldMask'].split(',').includes('nextPageToken'));
  await cliente.listar('padarias', { area, pagina: 'tk' });
  assert.equal(pedido.body.pageToken, 'tk');
  assert.ok(pedido.body.locationBias && !pedido.body.locationRestriction);
  assert.equal(cliente.uso.listas, 2);
});

test('área inválida é recusada', () => {
  for (const t of [null, '', '1,2,3', '1,,2,3', '5,0,1,1', '0,0,91,1', 'a,b,c,d']) assert.equal(lerArea(t), null, String(t));
});

test('faixa de preço: filtra pelo que cabe no valor e ordena por número de avaliações', () => {
  const brl = (n) => ({ currencyCode: 'BRL', units: String(n) });
  const com = (de, ate, votos) => ({ userRatingCount: votos, priceRange: { startPrice: brl(de), ...(ate && { endPrice: brl(ate) }) } });
  const lugares = [com(20, 40, 5), com(60, 80, 90), com(80, 100, 30), com(80, 120, 7), com(100, null, 1), { userRatingCount: 500 }];
  const filtrar = (preco) => classificar(lugares, { ordem: 'google', preco });
  assert.deepEqual(filtrar({ de: 60, ate: 100 }), [1, 2]);
  assert.deepEqual(filtrar({ ate: 100 }), [0, 1, 2]);
  assert.deepEqual(filtrar({ de: 100 }), [3, 4]);
  assert.deepEqual(classificar(lugares, { ordem: 'votos' }), [5, 1, 2, 3, 0, 4]);
  assert.deepEqual(faixaDePreco(lugares[4]), { de: 100, ate: null });
  assert.equal(faixaDePreco({ priceRange: { startPrice: { currencyCode: 'USD', units: '5' } } }), null);
});
