# Painel

O painel é um app Angular 22 com componentes *standalone*, *signals* e sem Zone.js. Em produção, o nginx serve os arquivos estáticos e repassa `/api` para a API, inclusive o fluxo de eventos. Em desenvolvimento, o `ng serve` faz o mesmo pelo `proxy.conf.json`.

## Organização

```
frontend/src/
├── index.html            o tema é aplicado aqui, antes do Angular subir
├── styles.css            os tokens de cor, tipografia e raio, no claro e no escuro
└── app/
    ├── app.*             a moldura: o header com a logo, as seções, o estado da conexão e os botões de tema e de sair.
    │                     Sem sessão, mostra a tela de entrada no lugar da página
    ├── app.routes.ts     as quatro telas, baixadas logo depois da primeira
    ├── navegacao.ts      a troca de tela: se uma não abre porque saiu uma versão nova, o endereço é carregado de novo;
    │                     sem conexão, a tela aberta fica e um recado avisa
    ├── dados/            estado, chamadas à API e contas, sem nada de tela
    ├── componentes/      peças reutilizadas pelas telas
    ├── fazenda-3d/       a fazenda inteira em 3D, a outra vista dos solos na tela Fazenda
    ├── paginas/          uma pasta de arquivos por tela
    ├── ambiente.ts       como o painel fala com a API (o build da demonstração troca pelo ambiente.demo.ts)
    └── demo/             a fazenda simulada da demonstração, que faz o papel da API
```

| Rota | Tela | O que faz |
| --- | --- | --- |
| `/` | `PaginaFazenda` | Operação do dia a dia: avisos, quem está regando, blocos por setor ou a fazenda em 3D, tempo das próximas 12 h, água por setor, próximas regas e comandos recentes. As abas dos setores ficam presas abaixo do header |
| `/solos/:id` | `PaginaSolo` | Um solo: medidas, rega (se tiver irrigador), sensores, gráficos de 30 min (umidade e pH), água por dia, agendamentos, comandos e decisões |
| `/agendamentos` | `PaginaAgendamentos` | Os agendamentos de um dia por vez, hoje, amanhã ou uma data do calendário, e o painel para ver, criar, editar e excluir |
| `/cadastro` | `PaginaCadastro` | Setores, solos, irrigadores, sensores e associações, nas abas Solos e Aparelhos. `?solo=3` já abre o painel do solo. `/aparelhos`, o endereço antigo, leva para cá |

### `dados/`

| Arquivo | Papel |
| --- | --- |
| `fazenda.store.ts` | O estado da fazenda em *signals*. Carrega pelos `GET`, aplica os eventos ao vivo e envia os comandos |
| `acesso.ts` | Se há uma sessão, entrar e sair. Um interceptador leva à tela de entrada quando a API responde `401` |
| `api.service.ts` | Uma função por rota da API, e `mensagemDeErro`, que transforma um *Problem Details* numa frase para a tela |
| `modelos.ts` | Os tipos que a API devolve |
| `mesclagem.ts` | Funções puras para juntar um evento ao estado: substituir um item, mesclar um comando, andar as séries de umidade e de pH, calcular as médias de umidade e de pH |
| `limites.ts` | Os limites que valem em cada solo, os próprios ou os padrões, e a conferência deles no formulário, igual à da API |
| `cadastro.ts` | As listas do Cadastro: os solos por setor, a busca sem acento, os filtros e quem precisa de alguém |
| `pendencias.ts` | O que aparece em **Precisa de você**: irrigador offline, solo sem aparelho ou sem leitura, sensor parado, solo seco com a regra desligada ou sem irrigador, umidade acima da máxima, pH fora da faixa, solo seco que chegou ao limite de rega do dia, comando recusado ou sem resposta, aparelhos sem solo |
| `dia-dos-agendamentos.ts` | Os agendamentos vistos por um dia: os horários, como o `Calendario` da API, quem rega e quem não rega nele, as próximas regas, os litros, o nome sugerido e o que falta para salvar |
| `correcao-de-ph.ts` | A correção de pH (beta) em palavras: de onde em diante ela age, a situação na tela do solo e o que o aviso de pH diz |
| `consumo.ts` | As somas da água, por dia, por solo e por setor, e o texto delas: em litros ou, sem vazão informada, em tempo |
| `tempo.ts` | A previsão hora a hora em trechos de sol, nuvens, chuva e noite, e em palavras: até quando tem sol, quando ele volta, quando chove |
| `chuva.ts` | A chuva que a regra leva em conta, em palavras, e o que ela muda na rega |
| `relogio.ts` | Um *signal* com a hora, atualizado a cada segundo. Faz os "há 5 s" contarem e a água subir no bloco |
| `formatos.ts` | Números, durações e horários no fuso da fazenda |
| `tema.ts` | Claro ou escuro |

As contas ficam em funções puras, fora dos componentes, e têm testes no Vitest (`*.spec.ts`).

### `componentes/`

| Componente | Onde aparece |
| --- | --- |
| `tela-de-entrada` | Usuário e senha, no lugar da página enquanto não há sessão |
| `cartao-de-solo` | O bloco de cada solo na Fazenda, com a umidade e o pH lado a lado, conforme os sensores do solo. Enquanto rega, enche de água do começo ao fim da rega. Quem precisa de alguém ganha uma aba no topo, no vazio acima do cubo, sem mudar o tamanho do bloco. A barra de rega sai de baixo dele, como uma bandeja de lado a lado |
| `aba-de-avisos` | A aba do bloco de um solo que precisa de alguém: os motivos em sequência, do mais grave para o menos. Os que não cabem inteiros viram uma conta, como **+2**. Abre e fecha por trás do bloco, e só se anima quando um aviso muda, não ao abrir a página |
| `botoes-de-rega` | A barra de rega, no bloco, no setor e na tela do solo: a pessoa escolhe a duração (10 s, 30 s ou 1 min), com um toque ou arrastando a cápsula, e toca em **Regar**. Durante a rega, no mesmo lugar, mostra quanto falta e **Parar** |
| `agua-na-barra` | A água da barra de rega: enche até a duração escolhida e escoa com o tempo que falta |
| `avisos-da-fazenda` | **Precisa de você**: uma linha com o total e o aviso mais grave, que abre a lista num painel, vindo do pé da tela no celular e da direita no computador. No painel, dá para deixar na página só os solos com aviso ou offline |
| `previsao-do-tempo` | O tempo das próximas 12 h, no relógio ou em cápsulas, até quando tem sol, a chuva e o que a previsão muda na rega. No computador, é um cartão ao lado dos setores |
| `chuva-flutuante` | O mesmo tempo nas telas de uma coluna (até 840 px): um botão à esquerda da cápsula das seções, que abre a previsão num painel, junto com as regas agendadas |
| `relogio-do-tempo` | As próximas 12 h numa roda que começa em cima, no agora, e segue para a direita: cada trecho na cor do tempo, a hora de cada mudança do lado de fora e o tempo de agora no meio. As divisórias entre dois tempos têm uma ponta de seta leve, que mostra o sentido. Ao abrir, cada tempo chega no sentido da roda; a chuva cai e a água balança no trecho dela, como nas cápsulas |
| `capsulas-do-tempo` | As mesmas 12 h em cápsulas, uma por hora, com a de agora maior: o sol sobe e desce, a chuva enche a dela e uma gota marca as regas agendadas |
| `vista-do-tempo` | A troca entre o relógio e as cápsulas: o anel se desenrola como uma fita (a conta está em `do-relogio-a-capsula.ts`). A escolha fica no navegador |
| `vista-da-fazenda` | A troca entre os cards e a fazenda em 3D, na linha dos setores. Começa nos cards, e a escolha fica no navegador |
| `desenho-do-tempo` | O sol, a lua, as nuvens e a chuva, no traço dos cubos |
| `fundo-que-desliza` | O fundo da opção escolhida, que desliza até a nova nos seletores e nas cápsulas (seções, Solos e Aparelhos, setores, filtros e tempo). Só usa transforms, para não engasgar enquanto a página nova é montada |
| `folha-do-pe` | O painel que sobe do pé da tela, usado pelos avisos, pela chuva, pelos Agendamentos e pelo Cadastro. Em telas largas, entra pela direita |
| `painel-do-cadastro` | Tudo o que se faz com um solo, um aparelho ou um setor: ver, associar, criar, editar e excluir. As telas de dentro se empilham, e a seta volta uma |
| `escolha-do-dia` | Nos Agendamentos, a cápsula **Hoje**, **Amanhã** e **Outro dia**, que abre o calendário do mês |
| `resumo-do-dia` | A próxima rega ou as regas do dia escolhido, com uma faixa de 24 h para cada agendamento. A de um pausado fica, apagada, para o cartão não mudar de tamanho |
| `cartao-de-agendamento` | Um agendamento como um despertador: a hora grande, o que rega, a próxima vez e a chave que pausa |
| `painel-do-agendamento` | Ver um agendamento, excluir, ou montar um completando a frase. Cada parte da frase é uma tela: `agendar-o-que`, `agendar-quando` e `agendar-quanto` |
| `ajuste-de-numero`, `chave` | Um número grande entre um menos e um mais, e o interruptor de ligar e desligar |
| `linha-de-solo`, `linha-de-aparelho` | Cada solo e cada aparelho numa linha das listas do Cadastro, com o estilo comum em `linha-do-cadastro.css` |
| `planta-da-cultura` | A planta da cultura num quadrinho, com os mesmos desenhos de `plantas.ts` |
| `recado` | O balão com o resultado de uma ação, no alto da tela. O que deu certo some sozinho; um erro fica até a próxima ação no Cadastro e, no resto do painel, some depois de alguns segundos |
| `cubo-de-terra` | O cubo em si, usado no bloco e na tela do solo, com a planta da cultura, a mangueira, os sensores (estaca azul com gota para umidade, roxa com "pH" para pH, cinza com luz vermelha sem sinal) e a água. Os desenhos das plantas ficam em `plantas.ts`: uma cultura nova sem desenho aparece como uma muda |
| `medidor-de-solo` | O cubo de terra na tela do solo: a terra molhada sobe até a média, enquanto rega, a linha da água vira onda e o fundo atrás do cubo enche de água como o bloco da Fazenda, e embaixo vêm o número, cada sensor e as linhas dos limites do solo. Mostra a umidade, o pH ou os dois, conforme os sensores do solo |
| `icone-de-aparelho` | O ícone e a cor de cada tipo de aparelho no Cadastro: aspersor, gota (umidade) e frasco (pH) |
| `escala-de-ph` | O pH na escala de 4 a 9 (ou mais, se a faixa do solo pedir), com a faixa boa marcada, na tela do solo. Num solo que corrige, marca também de onde em diante a rega leva corretor |
| `grafico-do-solo` | A umidade média ou o pH dos últimos 30 min, com os trechos de rega e os limites, e a tabela equivalente |
| `agua-por-dia` | O total de água do período e uma coluna para cada um dos últimos 7 dias. Tocar numa coluna escolhe o dia. Na Fazenda e no solo |
| `agua-dos-setores` | O cartão **Água** da Fazenda: os dias e, no período escolhido, quanto foi para cada setor e solo |
| `tabela-de-comandos`, `lista-de-decisoes` | O histórico na tela do solo |
| `situacao` | Em palavras, a umidade, o pH, o estado do irrigador e o andamento de um pedido de rega |
| `icone-de-estado` | Os ícones de bom, atenção, crítico e andamento, para que a cor nunca seja a única pista |

### `fazenda-3d/`

A fazenda inteira num canvas, com os setores lado a lado e cada solo num bloco em cima da água que tem: quanto mais alto, maior a umidade (ou o pH). É outra vista dos mesmos solos, com as abas de setor, os avisos e os filtros da página, e só é carregada quando a pessoa a abre. No computador, vai de uma ponta à outra da janela, e os cartões que ficam ao lado dos cards descem para baixo dela. No celular, ocupa a tela sem rolar a página; a água, as próximas regas, os comandos recentes e a rega do setor inteiro ficam na vista dos cards.

| Arquivo | Papel |
| --- | --- |
| `fazenda-3d.ts` | O componente: as etiquetas dos solos, que são botões de verdade em cima do desenho, os botões de girar, umidade ou pH, simplificar e aproximar, e a ficha do solo aberto |
| `ficha-do-solo.ts` | O mesmo que o card diz e faz: medidas, avisos, caminho do pedido e a barra de rega. Fica no pé da cena ou, se ela é larga, à direita do bloco |
| `cena.ts` | O que muda aos poucos (altura, cor, rega, foco) e a ordem do desenho. Só redesenha enquanto algo se mexe |
| `camera.ts` | De onde se vê: girar, inclinar, aproximar e enquadrar a fazenda, um setor ou um solo. Projeção sem perspectiva, para as alturas se compararem |
| `etiquetas.ts` | Sobe a etiqueta que a da frente taparia, para os nomes aparecerem inteiros |
| `lugares.ts` | Arruma os setores no terreno. O cadastro não guarda onde cada um fica de verdade: a arrumação é só para caberem juntos |
| `bloco.ts`, `pincel.ts`, `cores.ts` | O desenho de um solo, com as mesmas plantas, sensores e cores do cubo dos cards |
| `onda.ts` | A onda da água, que dá a volta no bloco: as faces se encontram na mesma altura em cada quina |
| `gestos.ts` | Um dedo gira, dois aproximam e levam. Com o mouse, arrastar gira, Ctrl e a roda aproximam, e a roda sozinha rola a página |

## Estado e tempo real

O `FazendaStore` é um serviço único (`providedIn: 'root'`). As telas leem *signals* e *computeds* dele, como `solos()`, `regando()` e `pendencias()`, e nunca guardam cópia própria do cadastro.

```mermaid
sequenceDiagram
  participant P as painel
  participant A as api
  P->>A: GET /api/acesso (sem sessão, 401: tela de entrada)
  P->>A: abre GET /api/eventos (EventSource)
  A-->>P: conexão aberta
  P->>A: GET configuracao, previsao, comandos, fazenda, agendamentos, consumo
  A-->>P: estado inteiro
  loop ao vivo
    A-->>P: event: leitura / sensor / irrigador / comando / ...
    P->>P: aplica o evento no signal certo
  end
  Note over P,A: a conexão cai
  P->>P: "Reconectando à API"
  P->>A: o EventSource reconecta sozinho
  P->>A: recarrega tudo pelos GET
```

### Tempo real

- **Ordem:** o painel abre o fluxo **antes** de carregar o estado. Os eventos de cadastro e de comando que chegam durante a carga ficam retidos e são aplicados na ordem quando ela termina. Assim, nada que aconteça durante a carga se perde, e a tela nunca mostra uma fazenda pela metade. Se a primeira carga falha, os retidos são descartados: a próxima carga traz tudo.
- **Reconexão:** numa queda, o `EventSource` reconecta sozinho. Se a resposta é um erro, como o `502` do nginx enquanto a API reinicia, ele desiste; o store tenta de novo a cada 3 s, ou vai para a tela de entrada se a sessão acabou. A cada `onopen`, o store recarrega tudo, para cobrir o que aconteceu enquanto a conexão estava fora. O header mostra "Conectando", "Ao vivo" ou "Reconectando à API".
- **Cadastro:** o evento `cadastro` não traz o item, só avisa. O store junta avisos seguidos numa recarga só, depois de 250 ms.
- **Correção de pH:** a situação vem à parte do irrigador, em `correcoes` e no evento `correcao`, porque muda com as leituras e com o tempo. O store junta as duas em `irrigadorPorSolo`. Numa rega com corretor, a água fica violeta no bloco, na tela do solo e no 3D.
- **Resposta otimista:** quem acabou de salvar algo chama `atualizarLocal` com a resposta da API, sem esperar o evento.
- **Solo aberto:** as séries de umidade e de pH, as decisões e os comandos detalhados só são mantidos para o solo aberto na tela. Se o cadastro muda, ele é recarregado.

- **Consumo:** não tem evento próprio. O store pede `GET /api/consumo` de novo quando uma rega termina, quando o cadastro muda e quando o dia vira na fazenda.

### Comandos

`regar`, `parar`, `comandarSetor` e `pararTodos` mostram o andamento de cada pedido. O store guarda quem está enviando (`enviando`), a última falha de cada alvo (`falhas`) e o resultado da última ação (`recado`), que o app mostra num balão. O andamento depois disso vem dos eventos `comando`: esperando, confirmado, recusado ou sem resposta.

## Tema claro e escuro

- `styles.css` define os tokens do claro em `:root` e os do escuro em `:root[data-tema='escuro']`.
- O `TemaService` decide o tema e o escreve em `data-tema` no `<html>`. Até a pessoa escolher, segue o `prefers-color-scheme` do sistema, inclusive se ele mudar com o painel aberto. Depois de um toque no botão, a escolha fica no `localStorage` (`irrigaton.tema`).
- Um script curto no `index.html` aplica o tema antes do Angular subir. Sem ele, a página abriria clara por um instante antes de escurecer.

Os componentes usam só os tokens (`var(--painel)`, `var(--agua)`...), nunca cores fixas. Por isso, trocar de tema não pede nada de cada componente.

## Acessibilidade e movimento

- Cada estado tem ícone e texto, além da cor.
- Os botões com ícone têm `aria-label`. As áreas que mudam sozinhas, como o retorno de um pedido, usam `role="status"`.
- O foco do teclado é visível em tudo que é clicável. A fila de cápsulas do tempo rola com o dedo, com o mouse e com as setas do teclado.
- Com "reduzir movimento" ligado no sistema, a água do bloco não ondula e as transições somem.
- O resumo da Fazenda tem sempre as mesmas duas partes, os avisos e quem rega, para a página não pular quando algo muda.

## Build e servidor

```powershell
cd frontend
npm install
npm start                       # http://localhost:4200, com /api repassado para localhost:5080
npx ng build                    # gera dist/painel
npx ng test --watch=false       # Vitest
```

O `Dockerfile` do painel compila com Node e copia o resultado para um nginx. O `nginx.conf`:

- repassa `/api/eventos` sem buffer e com leitura de até 1 h, como o SSE precisa;
- resolve o nome `api` a cada 10 s, para um reinício da API não quebrar o painel;
- guarda em cache para sempre os arquivos com hash no nome, e nunca o `index.html`;
- devolve o `index.html` para qualquer rota desconhecida, para o roteador do Angular cuidar dela.

## Demonstração no GitHub Pages

A [demonstração](https://jgltrindade.github.io/irrigaTON/) é o mesmo painel, sem API. O build com `--configuration demo` troca o `ambiente.ts` pelo `ambiente.demo.ts`, que:

- põe um interceptador no `HttpClient`: os pedidos para `/api/` não saem do navegador e são respondidos pela `FazendaSimulada` (`demo/fazenda-simulada.ts`), com os mesmos códigos e o mesmo formato de erro da API;
- troca o `EventSource` pela `FonteSimulada`, que entrega os eventos ao vivo da fazenda simulada no formato do SSE.

A `FazendaSimulada` segue as regras da API: a regra automática na mesma ordem e com os mesmos textos, o caminho de um comando até a confirmação, a correção de pH, os agendamentos no fuso da fazenda e a física do `iot/simulador`. A fazenda do começo fica em `demo/fazenda-de-exemplo.ts`: um sítio com estufas, horta, roça na várzea e café na encosta, em que cada aviso do painel aparece em algum solo (irrigador offline, sensor parado, pH alto e baixo, umidade alta, limite do dia, comando sem resposta). O **Canteiro de teste**, sem setor, serve para conferir as animações dos avisos: fica 7 segundos sem aviso e 7 com "pH alto", sem parar. Ela começa 30 minutos no passado e anda até agora sem avisar ninguém, para as telas já abrirem com histórico. Nada é guardado: recarregar a página começa uma fazenda nova. Fora desse build, nada da pasta `demo/` entra no painel.

Na demonstração não há tela de entrada nem botão de sair.

O workflow `.github/workflows/pages.yml` roda os testes, compila a demonstração com o `--base-href` do repositório e publica no Pages a cada push na `main` que mexe no painel. O Pages não conhece as rotas do Angular, então o workflow copia o `index.html` para o `404.html`: um endereço como `/irrigaTON/agendamentos` cai nele, e o roteador abre a tela certa.

Para rodar a demonstração na sua máquina, sem API:

```powershell
cd frontend
npx ng serve --configuration demo
```
