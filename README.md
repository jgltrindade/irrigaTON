# IrrigaTON

Irrigação inteligente para uma fazenda: sensores de umidade e de pH do solo enviam leituras por MQTT, e o sistema cruza a umidade média de cada solo com a previsão do tempo para decidir se liga a água. Cada solo é cadastrado com o irrigador e os sensores que tiver, os solos ficam agrupados em setores, e regas de rotina podem ser agendadas.

**Stack:** C# (.NET 10), Angular, MySQL, Mosquitto (MQTT) e API do Open-Meteo.

**[Ver a demonstração](https://jgltrindade.github.io/irrigaTON/)**: o painel no GitHub Pages, com uma fazenda simulada no navegador no lugar da API e sem tela de entrada. Dá para regar, criar agendamentos e cadastrar solos e aparelhos; recarregar a página começa uma fazenda nova.

## Status

- [x] Simulador do aparelho
- [x] API: recebe as leituras e grava no MySQL
- [x] Tudo no Docker, em duas stacks separadas (IoT e backend)
- [x] Previsão do tempo e regra de decisão
- [x] Comandos da bomba com confirmação do aparelho
- [x] Painel em tempo real
- [x] Fazenda: setores, solos com irrigador e sensores associados, e agendamentos
- [x] Consumo de água por solo e setor, rega conforme a necessidade, limite diário e culturas prontas
- [x] Entrada com senha no painel e na API, e uma senha por aparelho no broker

## Documentação

- [Guia de uso (PDF)](docs/guia-de-uso.pdf): como subir o sistema e operar o painel, tela a tela.
- [Documentação técnica](docs/README.md): arquitetura, tópicos MQTT, API, regra de irrigação, painel, configuração e desenvolvimento.

## Arquitetura

O projeto é dividido em duas stacks, que só se falam pelo broker MQTT:

```
 stack iot (iot/)                          stack backend (backend/)
┌──────────────────────────────┐          ┌──────────────────────────────┐
│ fazenda   ──► mosquitto ◄────┼── MQTT ──┼── api ──► mysql              │
└──────────────────────────────┘          │   ▲ └────────── HTTPS ───────┼──► Open-Meteo
                                          │   │ HTTP e SSE               │
                                          │   painel (nginx) ◄───────────┼─── navegador
                                          └──────────────────────────────┘
```

Redes Docker: `irrigaton-iot` (simulador e broker), `irrigaton-mqtt` (broker e API) e `irrigaton-backend` (API, banco e painel).

- O **simulador** (a fazenda: cada irrigador e cada sensor com a própria conexão) está só na rede `irrigaton-iot`: alcança o broker, mas não a API nem o banco.
- A **API** está na rede `irrigaton-backend`, com o banco, e na `irrigaton-mqtt`, onde só existe o broker. Ela não alcança o simulador.
- O broker é o único ponto de contato. Como a API usa sessão persistente, o broker guarda as mensagens enquanto ela estiver fora do ar e entrega tudo quando ela volta.

## Como rodar

Requisito: Docker. Para rodar fora do Docker, também o .NET SDK 10 e, para o painel, o Node.js.

```powershell
copy .env.example .env      # depois troque as senhas no .env
docker compose up -d --build
```

Para entrar no painel, use o `PAINEL_USUARIO` e a `PAINEL_SENHA` do `.env`.

Isso sobe as duas stacks. Ao iniciar, a API cria ou atualiza as tabelas do banco e, com o banco vazio, cadastra uma fazenda de exemplo que combina com o simulador: os setores Talhão Norte e Talhão Sul, 5 solos com um irrigador cada (três só com sensores de umidade, um com umidade e pH, e um só com pH) e 2 agendamentos. Para começar sem nada cadastrado, use `DEMONSTRACAO=false` no `.env`: os aparelhos do simulador entram sozinhos, sem solo, quando se conectam.

> **Vindo da versão sem senhas?** Acrescente ao seu `.env` as variáveis novas do `.env.example`: `PAINEL_USUARIO`, `PAINEL_SENHA`, `MQTT_SENHA_API` e `MQTT_SEGREDO_DOS_APARELHOS`. Sem elas, o Compose para e avisa qual falta. Na primeira vez que a API iniciar, as leituras com mais de 7 dias viram médias por hora; para guardar todas, use `LEITURAS_DIAS=0`.

> **Vindo da versão em que o sensor era associado ao irrigador?** A migração `Solos` cria um solo para cada irrigador ativo, com o nome e o setor dele, e leva junto os sensores e os agendamentos. Um sensor que tinha setor mas não tinha irrigador fica sem solo: associe no Cadastro.

> **Vindo da versão de um vaso só?** A migração `Fazenda` troca a tabela `dispositivos` por `aparelhos` e apaga as leituras, decisões e comandos antigos, que eram todos do simulador.

- Painel: `http://localhost:8080`
- API: `http://localhost:5080`

Para ver as mensagens passando:

```powershell
docker compose exec mosquitto sh /mosquitto/config/entrada.sh ouvir
```

Para ver o broker segurando as mensagens, pare a API por um tempo e depois consulte as leituras. As do período em que ela ficou parada chegam com `recebidaEm` depois de `medidaEm`.

```powershell
docker compose stop api
docker compose start api
```

### Cada stack sozinha

Elas também sobem separadas. Neste caso, os containers ficam em outros projetos do Compose, então pare antes as que subiram juntas (`docker compose down`).

```powershell
docker compose -f iot/compose.yml --env-file .env up -d --build
docker compose -f backend/compose.yml --env-file .env up -d --build
```

### Fora do Docker

Para depurar a API ou o simulador na máquina, pare o container correspondente (`docker compose stop api` ou `docker compose stop simulador`). O broker e o banco continuam acessíveis em `localhost:1883` e `localhost:3307`.

Na primeira vez, guarde as senhas do `.env` (`MYSQL_PASSWORD`, `MQTT_SENHA_API` e `PAINEL_SENHA`) fora do código:

```powershell
cd backend/IrrigaTon.Api
dotnet user-secrets set "ConnectionStrings:MySql" "Server=127.0.0.1;Port=3307;Database=irrigaton;Uid=irrigaton;Pwd=SUA_SENHA"
dotnet user-secrets set "Mqtt:Senha" "SUA_MQTT_SENHA_API"
dotnet user-secrets set "Acesso:Senha" "SUA_PAINEL_SENHA"
dotnet run
```

Para criar uma migration depois de mudar as entidades:

```powershell
cd backend
dotnet tool restore
dotnet ef migrations add NomeDaMudanca --project IrrigaTon.Api --output-dir Dados/Migracoes
```

### Modelo da fazenda

- **Setor:** um grupo de solos, como um talhão ou um pivô. Cada solo está em no máximo um setor. Comandos e agendamentos podem mirar um setor inteiro.
- **Solo:** um pedaço da fazenda, como uma linha, um canteiro ou um viveiro. É cadastrado por uma pessoa, que associa a ele um irrigador, sensores de umidade e sensores de pH, só os que tiver. Um solo sem irrigador só mede.
- **Irrigador:** liga e desliga a água de um solo. Cada solo tem no máximo um. A regra decide pela **média** dos sensores de umidade do solo.
- **Sensor:** mede a umidade **ou** o pH de no máximo um solo. Os dois tipos são independentes: um solo pode ter só um, só o outro ou os dois. O pH informa e avisa quando sai da faixa boa, mas não faz regar.
- **Limites:** cada solo pode definir a umidade mínima, a crítica e a máxima (opcional) e a faixa boa de pH. Quem não define usa o padrão da fazenda: mínima de 30%, crítica de 15%, sem máxima e pH de 5,5 a 6,5. Escolher uma cultura pronta, como tomate ou alface, preenche esses números; são pontos de partida, para ajustar ao seu solo.
- **Limite diário:** quanto cada solo pode regar por dia, 120 min no padrão. Depois dele, a regra para até o dia seguinte, para um sensor com defeito não regar sem parar.
- **Chuva:** cada solo diz se a chuva prevista adia a rega dele. Todos começam dizendo que sim; numa estufa, aonde a chuva não chega, é só desligar.
- **Correção de pH (beta):** num solo com sensor de pH e um irrigador com corretor no cano, a rega pode levar ácido ou alcalino junto quando o pH está longe da faixa boa. Vem desligada, e cada solo escolhe a partir de que distância corrige e quantas vezes por dia. [Como funciona](docs/regras.md#correção-de-ph-beta).
- **Vazão:** quantos litros por minuto o irrigador solta. Com ela, o painel mostra a água de cada solo e setor em litros; sem ela, em tempo de rega.

Os ids dos aparelhos são os mesmos dos tópicos MQTT (`irrigador-01`, `sensor-03`). Por isso:

- **Descoberta:** um aparelho que se conecta e não está cadastrado entra sozinho, sem solo. Um aparelho sem solo não entra em nenhuma média nem rega pela regra ou por agendamento.
- **Exclusão de um solo:** os aparelhos ficam sem solo, com o histórico, e o solo sai dos agendamentos.
- **Remoção:** remover um aparelho guarda o histórico e passa a ignorar as mensagens dele. O solo dele continua, com os outros aparelhos. Cadastrar de novo o mesmo id traz o aparelho de volta.

### Segurança

- **Painel e API:** um usuário e uma senha, os do `.env`. A sessão fica num cookie que o JavaScript não lê e que outros sites não conseguem usar. Todas as rotas da API pedem a sessão, menos entrar e sair. Dez tentativas por minuto, no máximo. Trocar a senha derruba as sessões abertas.
- **Broker:** ninguém entra sem senha. Cada aparelho usa o próprio id como usuário, tem a própria senha e só publica nos próprios tópicos. Só a API manda comandos.
- **Aparelho novo:** acrescente o id em `MQTT_APARELHOS` no `.env`, rode `docker compose up -d` e veja a senha para gravar nele com `docker compose exec mosquitto sh /mosquitto/config/entrada.sh senha sensor_a3`. Quando ele se conecta, entra sozinho no Cadastro.

As portas são publicadas só em `127.0.0.1` e sem TLS. Para usar de outra máquina, ponha um proxy com HTTPS na frente do painel e TLS no broker.

### Painel

O painel é um app Angular servido pelo nginx, que também repassa `/api` para a API. Depois da tela de entrada, tem quatro telas:

- **Fazenda:** feita para operar rápido, com o jeito de um app de casa conectada. A página fica centralizada, com um header em pílula no topo: a logo, as três telas num seletor e, à direita, o estado da conexão, o botão de tema claro ou escuro e o de sair. No celular, as telas descem para uma cápsula igual, flutuando no pé da tela: a tela atual aparece com o nome, e as outras só com o ícone. No topo, os setores viram abas, que ficam presas abaixo do header ao descer a página. Logo abaixo, um resumo em duas partes, que não pula quando algo muda: **Precisa de você**, com o total de avisos e o mais grave, e quem está regando, com o botão de parar (ou, sem ninguém regando, quando é a próxima rega). Cada solo é um bloco com o que ele tem de sensor, a umidade média, o pH ou os dois lado a lado, cada um com a sua situação; enquanto rega, o bloco enche de água como uma caixa, vazio no começo da rega e cheio no fim, e quem precisa de alguém ganha uma aba no topo com os motivos, amarela ou, no mais grave, vermelha. A rega é a um toque: durações prontas (10 s, 30 s e 1 min) em cada bloco e no cabeçalho de cada setor, e **Parar a rega** no lugar enquanto ele rega. Um solo sem irrigador mostra só as medidas e o atalho para associar um. Logo abaixo, o caminho do pedido: esperando, confirmado, recusado ou sem resposta. Tocar em **Precisa de você** abre um painel, que entra pela direita no computador e sobe do pé da tela no celular, com o que o sistema não resolve sozinho, já com o botão que resolve: irrigador offline, solo sem aparelho ou sem leitura, sensor parado, solo seco com a regra desligada (Regar) ou sem irrigador, umidade acima da máxima ou pH fora da faixa do solo, solo que chegou ao limite de rega do dia e continua seco, comando recusado ou sem resposta (Pedir de novo) e aparelhos sem solo (Resolver no Cadastro). Dali também dá para ver na página só os solos com aviso ou só os offline. No alto da página, ao lado dos setores, dá para trocar os cards pela **fazenda inteira em 3D**, com os mesmos avisos e filtros: os setores lado a lado, cada solo num bloco tão alto quanto a umidade (ou o pH) dele. Ela gira com um dedo e aproxima com dois, um botão simplifica o desenho, e tocar num solo tira o bloco do chão e abre as medidas e a rega dele. Ao lado dos setores, o tempo das próximas 12 horas, num relógio ou em cápsulas, uma por hora: até quando tem sol, quando chove e o que isso muda na rega. No celular, o tempo fica num botão flutuante à esquerda da cápsula das telas, e os setores, numa fileira que rola de lado. Depois, a **Água** dos últimos 7 dias, em litros, com o total de cada setor e solo no dia escolhido, as próximas regas agendadas e os últimos comandos.
- **Solo:** um cubo de terra com a grama, a planta da cultura escolhida, a linha de gotejamento (se tiver irrigador) e os sensores numerados em cima. A terra molhada sobe pelas faces até a umidade média e, enquanto rega, os bicos da mangueira espalham jatos na grama, a linha da água corre como uma onda e o fundo atrás do cubo enche de água, como o bloco da Fazenda. Embaixo, o número, a leitura de cada sensor (com o mesmo número do cubo) e as linhas dos limites do solo. Com sensor de pH, aparece também o pH numa escala com a faixa boa marcada; se o solo só tiver pH, ele toma o lugar da umidade. Logo abaixo, a rega com as durações prontas ou outra à escolha. Atalhos para os outros solos do mesmo setor, para passar de um a outro sem voltar à fazenda. Depois o histórico dos últimos 30 minutos, da umidade, do pH ou dos dois, com os trechos de rega e os limites (passe o mouse ou abra a tabela), a água de cada dia e quanto falta para o limite diário, os agendamentos que o regam, os comandos e o motivo de cada decisão. Sem irrigador, ficam só as medidas.
- **Agendamentos:** um dia por vez. Hoje e Amanhã ficam num toque, e Outro dia abre o calendário do mês, com um ponto para cada agendamento que rega na data. Um resumo diz quanto falta para a próxima rega e mostra as 24 horas de cada agendamento; embaixo, cada um é um cartão como o de um despertador, com a chave que pausa, e quem não rega no dia fica numa lista à parte. Para criar ou editar, completa-se uma frase: regar o quê, quando e por quanto tempo.
- **Cadastro:** duas abas, **Solos** e **Aparelhos**, feitas para uma fazenda grande caber no celular. Em Solos, cada setor é uma linha que abre os solos dele, e as cápsulas mostram um setor só; cada solo traz a planta da cultura, os tipos de aparelho que tem e, quando há, quantos estão offline. Em Aparelhos, quem está offline, sem leitura ou sem solo vem na frente, com filtros por situação e por tipo: aspersor cinza no irrigador, gota azul na umidade e frasco roxo no pH. A busca não liga para acentos. Um toque abre um painel com a regra automática e os aparelhos do solo; dali, **Associar aparelho** traz outro e **Editar solo** muda o nome, o setor, quem está no solo, a cultura, os limites de umidade e pH e o limite diário de rega, ou o exclui. Aparelhos sem solo, como os que entraram sozinhos pelo broker, aparecem num aviso no alto da lista. **Novo** cria solo, setor, irrigador ou sensor.

Os horários aparecem no fuso da fazenda, o mesmo dos agendamentos. Tudo chega em tempo real por Server-Sent Events (`GET /api/eventos`): a API publica cada leitura, mudança de status, decisão, comando e previsão assim que grava no banco, e avisa quando o cadastro muda, para o painel recarregar. Se a conexão cair, o navegador reconecta sozinho e o painel recarrega o estado antes de voltar a ouvir, para não perder nada do intervalo.

Para mexer no painel fora do Docker (precisa do Node.js 22, 24 ou 26), com a API rodando em `localhost:5080`:

```powershell
cd frontend
npm install
npm start
```

Ele abre em `http://localhost:4200` e repassa `/api` para a API pelo [proxy.conf.json](frontend/proxy.conf.json).

### API

Todas as rotas pedem a sessão: sem ela, respondem `401`.

| Endpoint | O que faz |
| --- | --- |
| `POST /api/entrar` e `POST /api/sair` | Abre e encerra a sessão. O corpo da entrada é `{"usuario": "...", "senha": "..."}` |
| `GET /api/acesso` | Quem está na sessão |
| `GET /api/fazenda` | Setores, solos, irrigadores, sensores e a situação das correções de pH de uma vez |
| `GET, POST /api/setores` e `PUT, DELETE /api/setores/{id}` | Setores. Excluir deixa os solos sem setor |
| `GET, POST /api/solos` e `PUT, DELETE /api/solos/{id}` | Solos: nome, setor, irrigador, sensores, cultura, limites e correção de pH. Excluir deixa os aparelhos sem solo |
| `GET, POST /api/irrigadores` e `PUT, DELETE /api/irrigadores/{id}` | Irrigadores: nome, solo, regra automática, vazão e corretor de pH |
| `GET, POST /api/sensores` e `PUT, DELETE /api/sensores/{id}` | Sensores: nome e solo. O `POST` também diz o que o sensor mede, em `mede`: `Umidade` (padrão) ou `Ph` |
| `PUT /api/irrigadores/{id}/solo` e `PUT /api/sensores/{id}/solo` | Associa um aparelho a um solo. O corpo é `{"soloId": 1}`, ou `null` para desassociar |
| `GET /api/sensores/{id}/leituras` | Leituras mais recentes primeiro. Aceita `?limite=100` e `?incluirInvalidas=true` |
| `GET /api/solos/{id}/umidade` | A média dos sensores de umidade do solo, ponto a ponto. Aceita `?minutos=30` |
| `GET /api/solos/{id}/ph` | O mesmo, com os sensores de pH |
| `GET /api/consumo` | A água de cada solo por dia, em segundos e em litros. Aceita `?dias=7` |
| `GET /api/decisoes` e `GET /api/irrigadores/{id}/decisoes` | Decisões da regra e dos agendamentos, com os dados usados. Aceita `?limite=50` |
| `GET /api/comandos` e `GET /api/irrigadores/{id}/comandos` | Comandos, com estado e tentativas. Aceita `?limite=50` |
| `POST /api/irrigadores/{id}/comandos` | Comando manual. Responde `202` na hora; o envio e a confirmação acontecem depois |
| `POST /api/setores/{id}/comandos` | O mesmo comando para cada irrigador online do setor. Diz quais ficaram de fora por estarem offline |
| `GET /api/comandos/{comandoId}` | Um comando, para acompanhar até a confirmação |
| `GET, POST /api/agendamentos` e `GET, PUT, DELETE /api/agendamentos/{id}` | Agendamentos |
| `POST /api/agendamentos/{id}/executar` | Roda um agendamento agora, sem mexer nos próximos horários |
| `GET /api/previsao` | A previsão que a regra está usando agora, ou `503` se não houver nenhuma confiável |
| `GET /api/configuracao` | Os limites padrão, as culturas prontas, a duração máxima de um comando e o fuso da fazenda |
| `GET /api/eventos` | Server-Sent Events: `leitura`, `sensor`, `irrigador`, `correcao`, `decisao`, `comando`, `previsao`, `agendamento` e `cadastro` |

Para regar um setor inteiro por 15 s:

```powershell
$entrada = @{ usuario = "fazenda"; senha = "SUA_PAINEL_SENHA" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:5080/api/entrar -ContentType application/json -Body $entrada -SessionVariable sessao
Invoke-RestMethod -Method Post -Uri http://localhost:5080/api/setores/1/comandos -WebSession $sessao -ContentType application/json -Body '{"acao":"ligar","duracaoSegundos":15}'
```

Como a API trata as falhas:

- **Duplicada:** descartada pelo `messageId`, que também tem índice único no banco.
- **Absurda:** gravada com o motivo em `motivoInvalida` e fora das consultas por padrão.
- **Atrasada:** gravada com o horário em que o sensor mediu, separado do horário em que chegou.
- **Banco fora do ar:** a API tenta de novo e só confirma a mensagem ao broker depois de gravar.

Cada leitura fica guardada por 7 dias. Depois, viram uma linha por sensor e hora, com a média, o mínimo e o máximo, na tabela `medias_por_hora`. As inválidas saem sem entrar na média.

### Regra de irrigação

A cada 30 segundos, a API avalia cada irrigador com a regra automática ligada, na ordem abaixo. A primeira condição que se aplica decide. A umidade é a média dos sensores de umidade do solo dele que estão online e mandaram leitura válida nos últimos 2 min; os outros ficam fora da conta. Sensores de pH não entram: um solo que só tem pH cai na condição 3, e só rega por agendamento ou por você.

| # | Condição | Decisão |
| --- | --- | --- |
| 1 | Irrigador offline | Não rega |
| 2 | Irrigador já ligado | Não rega |
| 3 | Nenhum sensor de umidade associado | Não rega |
| 4 | Nenhum sensor de umidade com leitura válida nos últimos 2 min | Não rega |
| 5 | Comando de ligar há menos de 2 min, confirmado ou a caminho | Não rega: a água ainda está chegando aos sensores |
| 6 | Umidade média de 30% ou mais | Não rega |
| 7 | O solo já regou 120 min hoje | Não rega: pode ser um sensor com defeito |
| 8 | Umidade média abaixo de 15% | **Rega**, sem olhar a previsão |
| 9 | Previsão indisponível | **Rega**, por segurança |
| 10 | Pelo menos 2 mm de chuva nas próximas 6 h, com 60% de chance ou mais | Adia a rega |
| 11 | Nenhuma das anteriores | **Rega** |

As condições 9 e 10 não valem para um solo que não considera a previsão de chuva, como o de uma estufa.

A rega dura o tempo de levar o solo à mínima dele mais 10 pontos, entre 5 e 60 s. Com 25% de umidade, por exemplo, são 10 s para chegar a 40%.

Os 30%, 15% e 120 min são os padrões: um solo com limites próprios usa os dele. Todos os padrões ficam na seção `Irrigacao` do `appsettings.json`. Os padrões combinam com o simulador, onde o solo seca em minutos.

A regra ([MotorDeDecisao.cs](backend/IrrigaTon.Api/Irrigacao/MotorDeDecisao.cs)) é uma função pura: não acessa banco, rede nem relógio. Por isso cada caso tem teste próprio.

Cada decisão é gravada com a umidade e a previsão usadas. Para o histórico não virar ruído, a decisão só é gravada quando o motivo muda ou quando a regra decide regar.

### Agendamentos

Um agendamento rega solos escolhidos, setores inteiros ou os dois, por um tempo fixo:

- **Em horários fixos:** por exemplo, às 06:00 e às 18:00.
- **A cada tanto tempo:** por exemplo, a cada 30 min, das 06:00 às 20:00. Sem início e fim, vale o dia todo.

Os dois tipos escolhem os dias da semana. Os horários são no fuso da fazenda (`Agendamentos:FusoHorario`, padrão `America/Sao_Paulo`), inclusive em mudanças de horário de verão.

- **Setor:** valem os solos que estão no setor na hora de rodar. Um solo que entrar no setor depois já entra na próxima rega.
- **Solo:** quem rega é o irrigador que estiver nele na hora. Um solo sem irrigador é pulado.
- **Pular se não precisar** (marcado por padrão): na hora marcada, o solo na umidade mínima dele ou acima (30% no padrão), ou acima da crítica (15%) com chuva prevista, se ele considera a chuva, fica sem regar. Desmarcado, rega sempre, como um timer.
- **Cada rodada deixa uma decisão** para cada irrigador, regando ou não, com o motivo. Um irrigador offline ou já ligado não recebe comando.
- **Dois agendamentos na mesma hora** para o mesmo irrigador regam uma vez só.
- **API fora do ar:** uma rodada com mais de 5 min de atraso é registrada como perdida e não rega. A próxima segue o calendário.

A regra automática continua valendo junto com os agendamentos. Para um irrigador regar só pelos agendamentos, desligue a regra dele em Cadastro.

### Comandos da bomba

```
 regra ou agendamento ──► decisão + comando (Pendente) ─── mesma transação no MySQL
                        │
           despachante ─┼─► publica em irrigacao/irrigadores/{id}/comando ──► Enviado
                        │
 irrigador ── irrigacao/irrigadores/{id}/comando/ack ──► Confirmado ou Recusado
                        │
            sem resposta em 10 s ──► reenvia (até 3 vezes) ──► SemResposta
```

- **Outbox:** a regra não publica nada. Ela grava a decisão e o comando juntos, e o despachante publica o que estiver pendente. Se a API cair entre decidir e publicar, o comando continua no banco e sai quando ela voltar.
- **Entrega pelo menos uma vez:** sem confirmação em 10 s, o comando é reenviado com o mesmo `comandoId`. O aparelho reconhece a repetição: responde de novo, mas não repete a ação.
- **Validade:** um comando com mais de 60 s não é mais enviado, porque a situação do solo pode ter mudado. Ele fica como `SemResposta`, e a regra pode decidir de novo na próxima rodada.
- **Resposta atrasada:** se a confirmação chegar depois de a API desistir, ela vale. O que importa é o que de fato aconteceu com a bomba.
- **Corrida:** a confirmação pode chegar enquanto o despachante grava o mesmo comando. O `Estado` é um token de concorrência no EF, então quem gravar com o estado velho recebe erro e relê, em vez de sobrescrever.
- **Comando manual:** é recusado com `409` se o irrigador estiver offline, e com `400` se a duração estiver fora de 1 a 300 s (o mesmo limite do aparelho).

Os tempos ficam na seção `Comandos` do `appsettings.json`.

### Previsão do tempo

A previsão vem do [Open-Meteo](https://open-meteo.com), que é gratuito e não pede chave. O local e o horizonte da previsão ficam na seção `Previsao` do `appsettings.json`. O padrão é São Paulo, nas próximas 6 h.

- **Cache:** a API consulta no máximo a cada 30 min. O Open-Meteo atualiza de hora em hora.
- **Falhas temporárias:** novas tentativas, timeout e circuit breaker vêm do `AddStandardResilienceHandler`.
- **Open-Meteo fora do ar:** a última previsão continua valendo por até 3 h. Depois disso a regra segue sem previsão (condição 9), e a API espera 1 min antes de tentar de novo.

### Testes

```powershell
cd backend
dotnet test
```

Rodam em todo pull request, junto com os do painel e com uma conferência do sistema inteiro no Docker ([testes.yml](.github/workflows/testes.yml)).

Cobrem cada caminho da regra (com a duração, o limite diário, a média de vários sensores e os agendamentos), o calendário dos agendamentos (dias, janelas, horário de verão), a execução deles (alvos por setor, atrasos, dois na mesma hora), o cadastro (associação, mudança de setor, remoção e volta de um aparelho), o recebimento das mensagens e das confirmações, a leitura da resposta do Open-Meteo, o cache da previsão, o consumo de água por dia e os estados de um comando. Usam um relógio falso e, onde precisam de banco, o provedor em memória do EF.

No painel, os testes cobrem as contas feitas na tela: as médias de umidade e de pH, a série que anda com as leituras ao vivo, os trechos de rega tirados dos comandos e a descrição de cada agendamento:

```powershell
cd frontend
npx ng test --watch=false
```

### Opções do simulador

O simulador é uma fazenda: cada irrigador molha uma área, e os sensores daquela área medem a umidade ou o pH dela. A rega puxa o pH um pouco para o neutro, e depois o solo volta ao dele. Cada área seca num ritmo diferente, e cada sensor tem um pequeno desvio próprio. Com `--sensores 2`, os sensores `sensor-01` e `sensor-02` ficam na área do `irrigador-01`, e assim por diante. O sensor de pH leva o número da área: `ph-04` fica na do `irrigador-04`. Quem diz para a API qual sensor é de qual irrigador é o cadastro: trocar a associação no painel muda a média, não a física.

No Docker, as opções vêm do `.env` (`SIMULADOR_IRRIGADORES`, `SIMULADOR_SENSORES`, `SIMULADOR_PH`, `SIMULADOR_SEM_UMIDADE`, `SIMULADOR_CORRETOR`, `SIMULADOR_PH_DO_SOLO`, `SIMULADOR_UMIDADE`, `SIMULADOR_INTERVALO` e `SIMULADOR_FALHAS`). Fora do Docker, o segredo dos aparelhos vai numa variável de ambiente:

```powershell
$env:MQTT_SEGREDO_DOS_APARELHOS = "O_MESMO_DO_ENV"
dotnet run iot/simulador/simulador.cs -- --irrigadores 6 --sensores 3 --umidade 35 --intervalo 2 --falhas 0.1
```

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `--irrigadores` | `5` | Quantos irrigadores |
| `--sensores` | `2` | Quantos sensores de umidade na área de cada irrigador |
| `--ph` | `4,5` | Em quais áreas há um sensor de pH. `""` para nenhuma |
| `--sem-umidade` | `5` | Quais áreas ficam sem sensores de umidade. `""` para nenhuma |
| `--corretor` | `4,5` | Quais irrigadores têm corretor de pH no cano. `""` para nenhum |
| `--ph-do-solo` | sorteado | O pH natural da terra, igual em todas as áreas. Com `7.4`, dá para ver a correção de pH trabalhar |
| `--umidade` | `45` | Umidade inicial do solo, em %, com variação entre as áreas |
| `--intervalo` | `5` | Segundos entre as leituras |
| `--falhas` | `0.05` | Chance de falha por leitura, de 0 a 1 |
| `--host` e `--porta` | `localhost` e `1883` | Endereço do broker |

As falhas são propositais: mensagem duplicada, leitura absurda ou perda de conexão de um aparelho. O backend lida com todas.

## Tópicos MQTT

| Tópico | Sentido | Conteúdo |
| --- | --- | --- |
| `irrigacao/sensores/{id}/telemetria` | sensor → backend | `messageId`, `deviceId`, `timestamp`, `umidadeSolo` ou `ph`, `temperatura` |
| `irrigacao/sensores/{id}/status` | sensor → backend | `online` ou `offline`, retido no broker |
| `irrigacao/irrigadores/{id}/status` | irrigador → backend | `online` ou `offline`, retido no broker |
| `irrigacao/irrigadores/{id}/estado` | irrigador → backend | `ligado`, `desligaEm`, `timestamp`, retido. Publicado ao conectar, ao ligar e ao desligar, inclusive quando a rega termina sozinha |
| `irrigacao/irrigadores/{id}/comando` | backend → irrigador | `comandoId`, `acao` (`LIGAR` ou `DESLIGAR`), `duracaoSegundos` e, numa rega com corretor de pH, `correcaoDePh` |
| `irrigacao/irrigadores/{id}/comando/ack` | irrigador → backend | `comandoId`, `sucesso`, `erro` e, se dosou, `correcaoDePh` |
