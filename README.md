# IrrigaTON

Irrigação inteligente: um vaso simulado envia a umidade do solo por MQTT, e o sistema cruza a leitura com a previsão do tempo para decidir se liga a bomba.

**Stack:** C# (.NET 10), Angular, MySQL, Mosquitto (MQTT) e API do Open-Meteo.

## Status

- [x] Simulador do aparelho
- [x] API: recebe as leituras e grava no MySQL
- [x] Tudo no Docker, em duas stacks separadas (IoT e backend)
- [x] Previsão do tempo e regra de decisão
- [x] Comandos da bomba com confirmação do aparelho
- [x] Painel em tempo real

## Arquitetura

O projeto é dividido em duas stacks, que só se falam pelo broker MQTT:

```
 stack iot (iot/)                          stack backend (backend/)
┌──────────────────────────────┐          ┌──────────────────────────────┐
│ simulador ──► mosquitto ◄────┼── MQTT ──┼── api ──► mysql              │
└──────────────────────────────┘          │   ▲ └────────── HTTPS ───────┼──► Open-Meteo
                                          │   │ HTTP e SSE               │
                                          │   painel (nginx) ◄───────────┼─── navegador
                                          └──────────────────────────────┘
```

Redes Docker: `irrigaton-iot` (simulador e broker), `irrigaton-mqtt` (broker e API) e `irrigaton-backend` (API, banco e painel).

- O **simulador** está só na rede `irrigaton-iot`: alcança o broker, mas não a API nem o banco.
- A **API** está na rede `irrigaton-backend`, com o banco, e na `irrigaton-mqtt`, onde só existe o broker. Ela não alcança o simulador.
- O broker é o único ponto de contato. Como a API usa sessão persistente, o broker guarda as mensagens enquanto ela estiver fora do ar e entrega tudo quando ela volta.

## Como rodar

Requisito: Docker. Para rodar fora do Docker, também o .NET SDK 10 e, para o painel, o Node.js.

```powershell
copy .env.example .env      # depois troque as senhas no .env
docker compose up -d --build
```

Isso sobe as duas stacks. Ao iniciar, a API cria ou atualiza as tabelas do banco.

- Painel: `http://localhost:8080`
- API: `http://localhost:5080`

Para ver as mensagens passando:

```powershell
docker compose exec mosquitto mosquitto_sub -v -t "irrigacao/#"
```

Para ver o broker segurando as mensagens, pare a API por um tempo e depois consulte as leituras. As do período em que ela ficou parada chegam com `recebidaEm` depois de `medidaEm`.

```powershell
docker compose stop api
docker compose start api
```

### Cada stack sozinha

Elas também sobem separadas. Neste caso, os containers ficam em outros projetos do Compose, então pare antes as que subiram juntas (`docker compose down`).

```powershell
docker compose -f iot/compose.yml up -d --build
docker compose -f backend/compose.yml --env-file .env up -d --build
```

### Fora do Docker

Para depurar a API ou o simulador na máquina, pare o container correspondente (`docker compose stop api` ou `docker compose stop simulador`). O broker e o banco continuam acessíveis em `localhost:1883` e `localhost:3307`.

Na primeira vez, guarde a senha do `.env` (a `MYSQL_PASSWORD`) fora do código:

```powershell
cd backend/IrrigaTon.Api
dotnet user-secrets set "ConnectionStrings:MySql" "Server=127.0.0.1;Port=3307;Database=irrigaton;Uid=irrigaton;Pwd=SUA_SENHA"
dotnet run
```

Para criar uma migration depois de mudar as entidades:

```powershell
cd backend
dotnet tool restore
dotnet ef migrations add NomeDaMudanca --project IrrigaTon.Api --output-dir Dados/Migracoes
```

### Painel

O painel é um app Angular servido pelo nginx, que também repassa `/api` para a API. Ele mostra:

- o vaso em corte, com a terra molhada na altura da umidade atual e as gotas caindo enquanto a bomba está ligada;
- a umidade dos últimos 30 minutos, com as faixas em que a bomba ficou ligada e os limites da regra (passe o mouse para ver cada leitura, ou abra a tabela);
- um controle para ligar e desligar a bomba na mão;
- os comandos enviados, do pedido até a confirmação do aparelho;
- as decisões da regra, com o motivo de cada uma.

Tudo chega em tempo real por Server-Sent Events (`GET /api/eventos`): a API publica cada leitura, mudança de status, decisão, comando e previsão assim que grava no banco. Se a conexão cair, o navegador reconecta sozinho e o painel recarrega o estado antes de voltar a ouvir, para não perder nada do intervalo.

Para mexer no painel fora do Docker (precisa do Node.js 22, 24 ou 26), com a API rodando em `localhost:5080`:

```powershell
cd frontend
npm install
npm start
```

Ele abre em `http://localhost:4200` e repassa `/api` para a API pelo [proxy.conf.json](frontend/proxy.conf.json).

### API

| Endpoint | O que devolve |
| --- | --- |
| `GET /api/dispositivos` | Aparelhos, com status e horário da última leitura |
| `GET /api/dispositivos/{id}/leituras` | Leituras mais recentes primeiro. Aceita `?limite=100` e `?incluirInvalidas=true` |
| `GET /api/dispositivos/{id}/decisoes` | Decisões da regra, mais recentes primeiro, com os dados usados em cada uma. Aceita `?limite=50` |
| `GET /api/previsao` | A previsão que a regra está usando agora, ou `503` se não houver nenhuma confiável |
| `GET /api/dispositivos/{id}/comandos` | Comandos da bomba, mais recentes primeiro, com estado e tentativas. Aceita `?limite=50` |
| `POST /api/dispositivos/{id}/comandos` | Comando manual. Responde `202` na hora; o envio e a confirmação acontecem depois |
| `GET /api/comandos/{comandoId}` | Um comando, para acompanhar até a confirmação |
| `GET /api/configuracao` | Os limites da regra em uso e a duração máxima de um comando, para o painel desenhar as marcas |
| `GET /api/eventos` | Fluxo de Server-Sent Events: `leitura`, `dispositivo`, `decisao`, `comando` e `previsao` |

Para ligar a bomba na mão:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:5080/api/dispositivos/vaso-01/comandos -ContentType application/json -Body '{"acao":"ligar","duracaoSegundos":15}'
```

Como a API trata as falhas:

- **Duplicada:** descartada pelo `messageId`, que também tem índice único no banco.
- **Absurda:** gravada com o motivo em `motivoInvalida` e fora das consultas por padrão.
- **Atrasada:** gravada com o horário em que o sensor mediu, separado do horário em que chegou.
- **Banco fora do ar:** a API tenta de novo e só confirma a mensagem ao broker depois de gravar.

### Regra de irrigação

A cada 30 segundos, a API avalia cada aparelho na ordem abaixo. A primeira condição que se aplica decide.

| # | Condição | Decisão |
| --- | --- | --- |
| 1 | Aparelho offline | Não rega |
| 2 | Nenhuma leitura válida nos últimos 2 min | Não rega |
| 3 | Bomba já ligada | Não rega |
| 4 | Comando de ligar há menos de 2 min, confirmado ou a caminho | Não rega: a água ainda está chegando ao sensor |
| 5 | Umidade de 30% ou mais | Não rega |
| 6 | Umidade abaixo de 15% | **Rega**, sem olhar a previsão |
| 7 | Previsão indisponível | **Rega**, por segurança |
| 8 | Pelo menos 2 mm de chuva nas próximas 6 h, com 60% de chance ou mais | Adia a rega |
| 9 | Nenhuma das anteriores | **Rega** por 10 s |

Todos os limites ficam na seção `Irrigacao` do `appsettings.json`. Os padrões combinam com o simulador, onde o solo seca em minutos.

A regra ([MotorDeDecisao.cs](backend/IrrigaTon.Api/Irrigacao/MotorDeDecisao.cs)) é uma função pura: não acessa banco, rede nem relógio. Por isso cada caso tem teste próprio.

Cada decisão é gravada com a umidade e a previsão usadas. Para o histórico não virar ruído, a decisão só é gravada quando o motivo muda ou quando a regra decide regar.

### Comandos da bomba

```
 regra ──► decisão + comando (Pendente) ─── mesma transação no MySQL
                        │
           despachante ─┼─► publica em irrigacao/{id}/comando ──► Enviado
                        │
 aparelho ── irrigacao/{id}/comando/ack ──► Confirmado ou Recusado
                        │
            sem resposta em 10 s ──► reenvia (até 3 vezes) ──► SemResposta
```

- **Outbox:** a regra não publica nada. Ela grava a decisão e o comando juntos, e o despachante publica o que estiver pendente. Se a API cair entre decidir e publicar, o comando continua no banco e sai quando ela voltar.
- **Entrega pelo menos uma vez:** sem confirmação em 10 s, o comando é reenviado com o mesmo `comandoId`. O aparelho reconhece a repetição: responde de novo, mas não repete a ação.
- **Validade:** um comando com mais de 60 s não é mais enviado, porque a situação do vaso pode ter mudado. Ele fica como `SemResposta`, e a regra pode decidir de novo na próxima rodada.
- **Resposta atrasada:** se a confirmação chegar depois de a API desistir, ela vale. O que importa é o que de fato aconteceu com a bomba.
- **Corrida:** a confirmação pode chegar enquanto o despachante grava o mesmo comando. O `Estado` é um token de concorrência no EF, então quem gravar com o estado velho recebe erro e relê, em vez de sobrescrever.
- **Comando manual:** é recusado com `409` se o aparelho estiver offline, e com `400` se a duração estiver fora de 1 a 300 s (o mesmo limite do aparelho).

Os tempos ficam na seção `Comandos` do `appsettings.json`.

### Previsão do tempo

A previsão vem do [Open-Meteo](https://open-meteo.com), que é gratuito e não pede chave. O local e o horizonte da previsão ficam na seção `Previsao` do `appsettings.json`. O padrão é São Paulo, nas próximas 6 h.

- **Cache:** a API consulta no máximo a cada 30 min. O Open-Meteo atualiza de hora em hora.
- **Falhas temporárias:** novas tentativas, timeout e circuit breaker vêm do `AddStandardResilienceHandler`.
- **Open-Meteo fora do ar:** a última previsão continua valendo por até 3 h. Depois disso a regra segue sem previsão (condição 7), e a API espera 1 min antes de tentar de novo.

### Testes

```powershell
cd backend
dotnet test
```

Cobrem cada caminho da regra, a leitura da resposta do Open-Meteo (horas sem dado, erros), o cache da previsão, os estados de um comando e o recebimento das confirmações. Usam um relógio falso e, onde precisam de banco, o provedor em memória do EF.

No painel, os testes cobrem como cada evento novo entra na lista que já está na tela (ordem, repetidos, leituras inválidas e a janela de 30 minutos):

```powershell
cd frontend
npx ng test --watch=false
```

### Opções do simulador

No Docker, as opções vêm do `.env` (`SIMULADOR_ID`, `SIMULADOR_UMIDADE`, `SIMULADOR_INTERVALO` e `SIMULADOR_FALHAS`). Por exemplo, `SIMULADOR_UMIDADE=32` faz a regra decidir regar em poucos minutos. Fora do Docker:

```powershell
dotnet run iot/simulador/simulador.cs -- --id vaso-02 --umidade 35 --intervalo 2 --falhas 0.2
```

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `--id` | `vaso-01` | Identificação do aparelho |
| `--umidade` | `45` | Umidade inicial do solo, em % |
| `--intervalo` | `5` | Segundos entre as leituras |
| `--falhas` | `0.1` | Chance de falha por leitura, de 0 a 1 |
| `--host` e `--porta` | `localhost` e `1883` | Endereço do broker |

As falhas são propositais: mensagem duplicada, leitura absurda ou perda de conexão. O backend lida com todas.

## Tópicos MQTT

Todos começam com `irrigacao/{id}/`.

| Tópico | Sentido | Conteúdo |
| --- | --- | --- |
| `telemetria` | aparelho → backend | `messageId`, `deviceId`, `timestamp`, `umidadeSolo`, `temperatura`, `bombaLigada` |
| `status` | aparelho → backend | `online` ou `offline`, retido no broker |
| `comando` | backend → aparelho | `comandoId`, `acao` (`LIGAR` ou `DESLIGAR`), `duracaoSegundos` |
| `comando/ack` | aparelho → backend | `comandoId`, `sucesso`, `erro` |
