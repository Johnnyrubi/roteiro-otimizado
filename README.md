# roteiro-otimizado

**[Abrir a tela](https://johnnyrubi.github.io/roteiro-otimizado/)** com lugares de exemplo do Recife, sem instalar nada.

Monta a melhor ordem de visitas para um dia, equilibrando preço das corridas e tempo, e respeitando o horário de funcionamento de cada lugar. É um algoritmo exato, sem IA e sem dependências.

## Como usar

Precisa de Node 20.12 ou mais novo.

```bash
npm run tela      # abre em http://localhost:3000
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

## Tela

`npm run tela` sobe um servidor só para o seu computador. Sem `GOOGLE_API_KEY`, a tela usa lugares de exemplo do Recife; com a chave no `.env`, busca lugares e horários no Google. A chave fica no servidor.

### Site

O site é a branch `gh-pages`. Para atualizar, faça o commit e rode `./publicar.sh`. Ele não tem servidor. A busca de lugares funciona de três formas:

- **Sem chave:** exemplos do Recife e OpenStreetMap (Nominatim, no máximo uma busca por segundo somando todos os usuários; serve para testes, não para um app com muito acesso).
- **Link do Google Maps:** cole o endereço completo da página de um lugar. Traz nome e posição; o horário é informado à mão.
- **Google Maps no site:** o botão "Ativar Google Maps" usa o servidor no Supabase (veja abaixo). Ninguém digita chave.

A tela tem duas partes: à esquerda, o mapa e a lista de lugares; à direita, a viagem aberta.

- **Itinerário:** os dias em sequência, cada um com sua cor no mapa. Dá para arrastar uma parada para outra posição ou outro dia, anotar por lugar e por dia e abrir o dia inteiro no Google Maps (até 9 paradas).
- **Reservas:** hospedagem, voo, restaurante e outras. As que têm data aparecem no dia certo.
- **Gastos:** soma as corridas estimadas, as reservas com valor e os lançamentos, compara com o orçamento e divide por pessoa.
- **Listas:** mala, tarefas ou qualquer outra, com modelos prontos.
- **Ajustes:** saída e chegada, dias, transporte e horários dos lugares.

Dá para ter vários roteiros, salvos no navegador. "Meus roteiros" lista todos. O botão "Criar roteiro", no mapa, abre a marcação: cada ponto tocado entra no roteiro novo.

### No Codespaces

Abra no [GitHub Codespaces](https://codespaces.new/Johnnyrubi/roteiro-otimizado/tree/viagem-em-dias) e clique em "Create codespace". A tela inicia sozinha; se a aba não abrir, vá em "Ports" (Portas) e abra a porta 3000. Mantenha a porta privada. Quando terminar, pare o codespace em https://github.com/codespaces para não gastar a cota.

O mapa mostra ruas de verdade:

- **Sem chave:** OpenStreetMap. O botão "Traçar pelas ruas" usa o servidor público do OSRM, que é só para testes sem fins comerciais.
- **Com as chaves:** Google Maps. Além de `GOOGLE_API_KEY`, preencha `GOOGLE_MAPS_BROWSER_KEY` com uma segunda chave, porque esta aparece no navegador. Restrinja-a à Maps JavaScript API e ao endereço do site. Cada abertura da página conta como um carregamento de mapa, e "Traçar pelas ruas" gasta uma consulta da Routes.
- **Se o mapa não abrir:** aparece um desenho esquemático.

O roteiro é calculado no navegador, então trocar a rota, a ordem ou o transporte não gasta consultas. O servidor não tem login nem limite de uso: não o publique na internet assim.

## Com o Google Maps

Lê lugares e horários na Places API (New). Crie uma chave, copie `.env.example` para `.env` e preencha `GOOGLE_API_KEY`. Para protótipo, serve a [chave de demonstração](https://mapsplatform.google.com/maps-demo-key/), que não pede cartão e tem limite diário.

```bash
npm run google -- --data 2026-12-29 --cidade Recife --hotel "Hotel Central" "Caixa Cultural" "Cais do Sertão"
```

O exemplo usa a primeira sugestão de cada nome e mostra o endereço para você conferir. No app, deixe o usuário escolher:

```js
import { criarClienteGoogle, montarRoteiroComGoogle } from './src/index.js';

const cliente = criarClienteGoogle({ chave: process.env.GOOGLE_API_KEY });
const sugestoes = await cliente.buscarLugares('Caixa Cultural Recife'); // [{ placeId, nome, endereco }]

const resultado = await montarRoteiroComGoogle({
  cliente,
  data: '2026-12-29',
  hotel: { nome: 'Meu hotel', lat: -8.063, lng: -34.873 },
  lugares: [
    { placeId: sugestoes[0].placeId, duracao: 90, emCartaz: { de: '2026-12-18', ate: '2027-01-17' } },
  ],
});
```

- **Horários:** para hoje e os próximos seis dias, usa o horário da data, com os feriados que o lugar informou ao Google. Depois disso, usa a grade semanal e inclui um aviso.
- **Exposições:** o Google não informa. Use `emCartaz` e, se o horário for diferente, `horarios`.
- **Sem horário no Google:** o lugar sai do roteiro com o motivo em `foraDoRoteiro`, a menos que você informe `horarios`.

### Consumo

| Ação | Consultas |
|---|---|
| `buscarLugares` | 1 por busca; não chame a cada tecla |
| Montar o roteiro | 1 por lugar, e 1 para o hotel se ele não tiver `lat` e `lng` |
| `usarRoutes: true` (desligado por padrão) | 1 por rota medida, no máximo 3 por roteiro |

`cliente.uso` mostra quantas foram feitas. Defina também um limite de cota no painel do Google.

### Regras do Google

- A chave fica no servidor, nunca no app.
- Guarde no banco só o `placeId`. Consulte horários e endereços de novo a cada roteiro.
- Mostre a atribuição "Google Maps" junto dos dados. Veja as [políticas](https://developers.google.com/maps/documentation/places/web-service/policies).

## Como a escolha é feita

```
nota = preço das corridas + (horas de deslocamento e espera) × valorDaHora
```

Vence a menor nota. `valorDaHora: 0` busca só o menor preço; valores altos priorizam tempo. Se não couber tudo no dia, fica o conjunto com a maior soma de `prioridade` (padrão 1), e o resto aparece em `naoCouberam`.

## Viagem de vários dias

```js
import { montarViagem } from './src/index.js';

const viagem = montarViagem({
  dias: [
    { data: '2026-12-26', hotel, saida: '09:00', voltaAte: '20:00' },
    { data: '2026-12-27', hotel, destino: aeroporto, saida: '10:00', voltaAte: '16:00' },
  ],
  lugares: [
    // um horário por dia, na mesma ordem; lista vazia = fechado
    { id: 'Museu', lat, lng, duracao: 90, horariosPorDia: [[], [{ abre: '10:00', fecha: '17:00' }]] },
    { id: 'Café', lat, lng, duracao: 45, horariosPorDia: [aberto, aberto], dia: '2026-12-26' }, // dia fixo
  ],
  trajetos,
  maxPorDia: 4,
});
```

A divisão em dias e a ordem de cada dia são escolhidas juntas, pela menor soma de notas. Não há um passo separado de agrupar por região: lugares próximos caem no mesmo dia porque isso economiza corrida e tempo, e mudam de dia quando o horário obriga. Até 12 lugares, o resultado é o melhor possível; acima disso, é aproximado (`exato: false`). Em 60 viagens de teste com 10 lugares, o modo aproximado ficou em média 2% acima da melhor nota, e 12% no pior caso.

Sem `maxPorDia`, ele junta tudo em poucos dias, porque sair do hotel menos vezes custa menos.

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

### Distância pelas ruas na tela

Sem chave do Google, a tela mede todos os pares de lugares no OSRM, com dados do OpenStreetMap: uma consulta de carro, que respeita mão e contramão. Moto e bicicleta usam a mesma rota, com fatores escolhidos à mão (`MODOS` em `publico/app.js`). A pé, continua a estimativa em linha reta com 30% a mais, a 4,5 km/h, porque o perfil a pé errou perto do cais. O tempo de carro é sem trânsito e é multiplicado pela opção "Trânsito" (1, 1,4 ou 2, valores escolhidos à mão). Se o serviço não responder, volta à estimativa em linha reta e avisa.

O servidor usado é público, mantido pela FOSSGIS, e **não pode ficar atrás de cobrança**. Para um app pago, hospede o OSRM ou contrate um provedor. No modo Google, a tela ainda usa a linha reta.

## Limites

- Até 12 lugares por dia. Na tela, até 30 lugares e 7 dias por viagem.
- O tempo e o preço de um trajeto não mudam ao longo do dia (sem horário de pico).
- Em lugar aberto 24 horas, a visita não pode atravessar a meia-noite.

## Servidor no Supabase

`supabase/functions/google` consulta o Google com a chave guardada no servidor. O botão "Ativar Google Maps" cria um visitante anônimo no Supabase, sem cadastro (opção "Allow anonymous sign-ins"). O uso é contado na tabela `consumo`, com limites por visitante, por dia e por mês em `servico.js`.

- Segredos da função: `GOOGLE_API_KEY` (Places API (New) e Routes API) e `MAPS_KEY` (Maps JavaScript API, restrita ao endereço do site). Cadastre no painel do Supabase, nunca no código.
- `publico/config.js` guarda o endereço e a chave pública do projeto, que podem aparecer no navegador.
- Com `GOOGLE_API_KEY` no `.env`, `node servidor.js` usa a chave local em vez do Supabase.
- Dá para ligar várias categorias juntas: cada uma gasta uma consulta `listas` por área. Ao mover o mapa, a área nova é buscada sozinha, até 25 consultas por dia no navegador (`AUTO_POR_DIA` em `publico/app.js`); depois disso aparece "Buscar nesta área". Religar na mesma área não gasta.
- "Mostrar mais" pede a página seguinte, de até 20 lugares, e gasta uma consulta. O Google para em 60 por busca.
- O filtro de preço usa `priceRange`, que muitos lugares não têm: eles ficam de fora quando o filtro está ligado.
- A localização só é pedida ao tocar em um botão. Ela fica guardada no navegador apenas se virar o ponto de partida, e aí é usada nos serviços de rota como qualquer outro ponto.
- A busca por categoria ou nome usa uma consulta `listas` (Text Search, até 20 lugares com nota e horário). Adicionar um lugar da lista não gasta leitura de `detalhes`; clicar em um ponto do mapa do Google gasta uma.
- Abrir um lugar do Google mostra fotos, comentários e comodidades. Gasta uma consulta `completos` (Place Details Enterprise + Atmosphere) e uma `fotos` por foto vista. A primeira abre sozinha; as outras, só ao tocar em "Próxima". Cada uma tem 1.000 consultas grátis por mês no Google, e os limites do servidor param em 900. O Google entrega até 5 comentários por lugar. Nada disso é guardado no navegador.
- `.github/workflows/servidor.yml` publica a função quando o código do servidor muda. Precisa do segredo `SUPABASE_ACCESS_TOKEN` no GitHub. Mudanças no banco (`supabase/migrations`) são aplicadas à mão.
