# roteiro-otimizado

Monta a melhor ordem de visitas para um dia, equilibrando preço das corridas e tempo, e respeitando o horário de funcionamento de cada lugar. É um algoritmo exato, sem IA e sem dependências.

## Como usar

Precisa de Node 20 ou mais novo.

```bash
npm run exemplo
npm test
```

```js
import { montarRoteiro, trajetosPorCoordenadas } from './src/index.js';

const roteiro = montarRoteiro({
  hotel: { id: 'Hotel', lat: -23.56, lng: -46.65 },
  lugares: [
    { id: 'Café', lat: -23.55, lng: -46.64, duracao: 60, horarios: [{ abre: '08:00', fecha: '21:00' }] },
    { id: 'Bar', lat: -23.55, lng: -46.69, duracao: 120, horarios: [{ abre: '18:00', fecha: '02:00' }], prioridade: 2 },
  ],
  trajetos: trajetosPorCoordenadas(),
  saida: '09:00',
  saidaMaxima: '18:00',
  voltaAte: '23:30',
  valorDaHora: 30,
});
```

## Como a escolha é feita

```
nota = preço das corridas + (horas de deslocamento e espera) × valorDaHora
```

Vence a menor nota. `valorDaHora: 0` busca só o menor preço; valores altos priorizam tempo. Se não couber tudo no dia, fica o conjunto com a maior soma de `prioridade` (padrão 1), e o resto aparece em `naoCouberam`.

## Opções

| Opção | Padrão | Para que serve |
|---|---|---|
| `saida` | `08:00` | Hora de sair do hotel |
| `saidaMaxima` | igual a `saida` | Permite sair mais tarde para esperar menos |
| `passoDaSaida` | `15` | Intervalo, em minutos, entre as saídas testadas |
| `voltaAte` | `23:00` | Limite para voltar ao hotel |
| `valorDaHora` | `30` | Quanto vale 1h do usuário, em reais |

Em cada lugar, `horarios` aceita mais de um período (fecha para almoço) e fechamento depois da meia-noite. Lista vazia significa fechado no dia.

## Tempo e preço das corridas

- `trajetosPorCoordenadas(tarifas)` estima pela distância. As tarifas padrão são ilustrativas: ajuste para a sua cidade.
- `trajetosDaTabela(linhas)` usa valores informados por você.
- Para usar uma API de rotas, busque os dados antes e passe uma função `(de, para) => ({ minutos, preco })`.

## Limites

- Até 12 lugares por dia.
- O tempo e o preço de um trajeto não mudam ao longo do dia (sem horário de pico).
- Um dia por vez.
