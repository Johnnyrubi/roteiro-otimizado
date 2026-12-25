import { trajetosDaTabela } from '../src/index.js';

// Preços e tempos de corrida inventados, só para demonstração.
export const exemplo = {
  hotel: { id: 'Hotel' },
  lugares: [
    { id: 'Café A', horarios: [{ abre: '08:00', fecha: '21:00' }], duracao: 60 },
    { id: 'Zoológico', horarios: [{ abre: '07:00', fecha: '23:00' }], duracao: 180 },
    { id: 'Mercado Central', horarios: [{ abre: '13:00', fecha: '17:00' }], duracao: 90 },
  ],
  trajetos: trajetosDaTabela([
    ['Hotel', 'Café A', 10, 12],
    ['Hotel', 'Zoológico', 30, 38],
    ['Hotel', 'Mercado Central', 25, 25],
    ['Café A', 'Zoológico', 25, 28],
    ['Café A', 'Mercado Central', 20, 18],
    ['Zoológico', 'Mercado Central', 30, 30],
  ]),
  saida: '08:00',
  valorDaHora: 30,
};
