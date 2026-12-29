# Desenvolvimento

## Requisitos

| Para | Precisa de |
| --- | --- |
| Rodar tudo | Docker com o Compose |
| Mexer na API ou no simulador | .NET SDK 10 |
| Mexer no painel | Node.js 22, 24 ou 26, com npm (o `packageManager` do `package.json` fixa o npm) |

## Pastas

```
.
├── compose.yml                 sobe as duas stacks juntas
├── .env.example                copie para .env e troque as senhas
├── iot/                        stack dos aparelhos
│   ├── compose.yml
│   ├── mosquitto/mosquitto.conf
│   └── simulador/simulador.cs  a fazenda simulada, num arquivo só
├── backend/                    stack do servidor
│   ├── compose.yml
│   ├── IrrigaTon.Api/
│   │   ├── Agendamentos/       calendário, executor e rotas
│   │   ├── Cadastro/           setores, solos, irrigadores e sensores
│   │   ├── Comandos/           despachante (outbox) e rotas de operação
│   │   ├── Dados/              entidades, DbContext, migrações e fazenda de exemplo
│   │   ├── Eventos/            o canal de Server-Sent Events
│   │   ├── Irrigacao/          a regra (função pura) e o avaliador
│   │   ├── Mqtt/               conexão com o broker e leitura das mensagens
│   │   ├── Previsao/           cliente do Open-Meteo e cache
│   │   └── Program.cs
│   └── IrrigaTon.Testes/       xUnit
├── frontend/                   o painel (veja painel.md)
└── docs/                       esta documentação
```

As pastas da API são por assunto, não por camada. Cada uma junta a entidade, as regras e as rotas daquele assunto. As rotas usam *minimal APIs*, mapeadas em `Program.cs` por `EndpointsDe*.Mapear(app)`.

## API fora do Docker

Para depurar a API na máquina, pare o container dela. O broker e o banco continuam no Docker, em `localhost:1883` e `localhost:3307`.

```powershell
docker compose stop api
```

Na primeira vez, guarde a connection string com o *user-secrets*. A senha é a `MYSQL_PASSWORD` do seu `.env`, e ela nunca vai para o código:

```powershell
cd backend/IrrigaTon.Api
dotnet user-secrets set "ConnectionStrings:MySql" "Server=127.0.0.1;Port=3307;Database=irrigaton;Uid=irrigaton;Pwd=SUA_SENHA"
dotnet run
```

Em `Development`, a API aplica as migrações sozinha ao iniciar e sobe em `http://localhost:5080`.

## Simulador fora do Docker

```powershell
docker compose stop simulador
dotnet run iot/simulador/simulador.cs -- --irrigadores 6 --sensores 3 --umidade 35 --intervalo 2 --falhas 0.1
```

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `--irrigadores` | `5` | Quantos irrigadores |
| `--sensores` | `2` | Quantos sensores de umidade na área de cada irrigador |
| `--ph` | `4,5` | Em quais áreas há um sensor de pH. `""` para nenhuma |
| `--sem-umidade` | `5` | Quais áreas ficam sem sensores de umidade. `""` para nenhuma |
| `--umidade` | `45` | Umidade inicial, em %, com variação entre as áreas |
| `--intervalo` | `5` | Segundos entre as leituras |
| `--falhas` | `0.05` | Chance de falha por leitura, de 0 a 1 |
| `--host`, `--porta` | `localhost`, `1883` | O broker |

Cada irrigador molha uma área, e os sensores da área medem a umidade ou o pH dela. Com `--sensores 2`, `sensor-01` e `sensor-02` ficam na área do `irrigador-01`, e `ph-04` fica na do `irrigador-04`. A API não sabe disso: quem diz o que está em cada solo é o cadastro. Trocar a associação no painel muda a média, não a física.

## Painel fora do Docker

Com a API rodando em `localhost:5080`, no Docker ou fora:

```powershell
cd frontend
npm install
npm start
```

O painel abre em `http://localhost:4200` e recarrega a cada mudança.

Sem a API, `npx ng serve --configuration demo` abre o painel com a fazenda simulada da [demonstração](painel.md#demonstração-no-github-pages).

## Testes

```powershell
cd backend
dotnet test
```

São 141 casos em xUnit, sem banco nem broker de verdade. Usam um relógio falso (`TimeProvider`) e, onde precisam de banco, o provedor em memória do EF Core.

| Arquivo | Cobre |
| --- | --- |
| `MotorDeDecisaoTestes` | Cada linha da regra, com os limites padrão e os do solo, com a média de vários sensores e com os agendamentos |
| `CalendarioTestes` | Dias da semana, janelas, intervalos e horário de verão |
| `ExecutorDeAgendamentosTestes` | Alvos por setor e por solo, solo sem irrigador, atrasos e dois agendamentos na mesma hora |
| `CadastroTestes` | Solos, limites próprios e associações, troca de aparelhos entre solos, conflitos, remoção e volta de um aparelho |
| `RecebedorDeMensagensTestes` | Leituras válidas, duplicadas, absurdas e atrasadas; status, estado e confirmações |
| `ComandoTestes` | Os estados de um comando, reenvio, validade e resposta atrasada |
| `PrevisaoTestes` | A leitura da resposta do Open-Meteo e o cache |
| `CanalDeEventosTestes` | A fila de cada painel e o descarte dos eventos mais antigos |

No painel:

```powershell
cd frontend
npx ng test --watch=false
```

Cobrem as contas feitas na tela: as médias de umidade e de pH, a série que anda com as leituras, os trechos de rega tirados dos comandos, as pendências e quanto da rega já passou. O `fazenda.store.spec.ts` usa uma API e um `EventSource` falsos para checar que os eventos que chegam durante a carga esperam por ela. O `demo/fazenda-simulada.spec.ts` confere a fazenda da demonstração: o histórico ao abrir, um comando até a confirmação, os erros e os horários dos agendamentos.

## Migrações

Depois de mudar uma entidade ou o `IrrigaTonDbContext`:

```powershell
cd backend
dotnet tool restore
dotnet ef migrations add NomeDaMudanca --project IrrigaTon.Api --output-dir Dados/Migracoes
```

A API aplica a migração na próxima vez que iniciar.

## Convenções

- Código, nomes e textos em português.
- Senhas nunca no código nem no `appsettings.json`: *user-secrets* na máquina e variáveis de ambiente no Docker.
- Arquivos `.conf`, `.yml`, `.sh` e `Dockerfile` com quebra de linha LF. O `.gitattributes` garante isso, porque o Linux dos containers não lê CRLF.
- Tudo que depende da hora recebe um `TimeProvider`, para os testes controlarem o tempo.
- A lógica de decisão fica em funções puras, separada de quem lê o banco e publica no broker.

## Comandos úteis

```powershell
docker compose logs -f api                                   # o log da API
docker compose exec mosquitto mosquitto_sub -v -t "irrigacao/#"  # as mensagens passando
curl.exe -N http://localhost:5080/api/eventos                # os eventos do painel
docker compose stop api; docker compose start api            # ver o broker segurar as mensagens
docker compose down -v                                       # apagar tudo e começar do zero
```
