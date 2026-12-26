import test from 'node:test';
import assert from 'node:assert/strict';
import { lerHorarioOsm, lerLinkDoMaps } from '../publico/busca.js';
import { lerTabela } from '../publico/mapa.js';
import { horariosNoDia } from '../src/index.js';

const em = (texto, data) => horariosNoDia({ regularOpeningHours: { periods: lerHorarioOsm(texto) } }, data, new Date('2026-12-25T12:00:00Z')).horarios;

test('horários do OpenStreetMap', () => {
  const t = 'Mo-Fr 08:00-12:00,14:00-18:00; Sa 09:00-13:00; Su off; PH off';
  assert.deepEqual(em(t, '2027-01-11'), [{ abre: '08:00', fecha: '12:00' }, { abre: '14:00', fecha: '18:00' }]); // segunda
  assert.deepEqual(em(t, '2027-01-09'), [{ abre: '09:00', fecha: '13:00' }]); // sábado
  assert.deepEqual(em(t, '2027-01-10'), []); // domingo
  assert.deepEqual(em('Fr,Sa 18:00-02:00', '2027-01-09'), [{ abre: '00:00', fecha: '02:00' }, { abre: '18:00', fecha: '02:00' }]);
  assert.deepEqual(em('Sa-Mo 10:00-24:00', '2027-01-10'), [{ abre: '10:00', fecha: '00:00' }]);
  assert.deepEqual(em('24/7', '2027-01-10'), [{ abre: '00:00', fecha: '00:00' }]);
  assert.equal(lerHorarioOsm('Mo-Fr sunrise-sunset'), null);
  assert.equal(lerHorarioOsm(undefined), null);
});

test('link do Google Maps', () => {
  assert.deepEqual(
    lerLinkDoMaps('https://www.google.com/maps/place/Pra%C3%A7a+de+Boa+Viagem/@-8.13,-34.95,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-8.1321!4d-34.9002!16s'),
    { nome: 'Praça de Boa Viagem', lat: -8.1321, lng: -34.9002 },
  );
  assert.deepEqual(lerLinkDoMaps('https://maps.app.goo.gl/abc'), { curto: true });
  assert.deepEqual(lerLinkDoMaps('https://www.google.com.br/maps/@-8.1,-34.9,15z'), { incompleto: true });
  assert.equal(lerLinkDoMaps('Tasquinha do Tio'), null);
  assert.equal(lerLinkDoMaps('https://google.com.evil.example/maps/place/X/@1.0,2.0'), null);
});

test('tabela de distâncias mantém ida e volta diferentes', () => {
  const t = lerTabela({ code: 'Ok', distances: [[0, 2741.7], [1455.3, 0]], durations: [[0, 326.1], [234.6, 0]] });
  assert.equal(t[0][1].km, 2.7417);
  assert.equal(t[1][0].km, 1.4553);
  assert.equal(lerTabela({ code: 'Ok', distances: [[0, null], [1, 0]], durations: [[0, 5], [1, 0]] })[0][1], null);
  assert.equal(lerTabela({ code: 'TooBig' }), null);
});
