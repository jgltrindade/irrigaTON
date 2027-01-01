# Arquitetura

## Visão geral

O sistema tem cinco peças, em duas stacks do Docker Compose que só se falam pelo broker MQTT:

| Peça | Tecnologia | Papel |
| --- | --- | --- |
| Simulador | C# (`dotnet run` de um arquivo só) | A fazenda: cada irrigador e cada sensor com a própria conexão MQTT |
| Broker | Mosquitto 2 | Recebe e entrega as mensagens; guarda as da API enquanto ela estiver fora |
| API | ASP.NET Core (.NET 10), EF Core | Recebe as leituras, decide, manda os comandos e serve o painel |
| Banco | MySQL 8.4 | Cadastro, leituras, decisões, comandos e agendamentos |
| Painel | Angular 22, servido pelo nginx | A tela de operação; o nginx também repassa `/api` para a API |

```mermaid
flowchart LR
  subgraph iot["stack iot (iot/)"]
    sim["simulador<br/>irrigadores e sensores"]
    mq[("mosquitto")]
  end
  subgraph backend["stack backend (backend/)"]
    api["api<br/>.NET 10"]
    db[("mysql")]
    painel["painel<br/>nginx + Angular"]
  end
  om["Open-Meteo"]
  nav["navegador"]

  sim <-- MQTT --> mq
  mq <-- MQTT --> api
  api --> db
  api -- HTTPS --> om
  nav -- HTTP --> painel
  painel -- "/api e SSE" --> api
```

### Redes

O isolamento entre as stacks é feito pelas redes do Docker:

| Rede | Quem está nela | Para quê |
| --- | --- | --- |
| `irrigaton-iot` | simulador, mosquitto | Os aparelhos alcançam o broker e nada mais |
| `irrigaton-mqtt` | mosquitto, api | A única passagem entre as stacks |
| `irrigaton-backend` | api, mysql, painel | O lado do servidor |

O simulador não tem rota para a API nem para o banco. Isso imita uma fazenda real, onde os aparelhos estão numa rede própria e só enxergam o broker. Trocar o simulador por aparelhos de verdade não muda nada do lado do servidor, desde que eles sigam o [contrato MQTT](mqtt.md).

As portas são publicadas só em `127.0.0.1`: painel em 8080, API em 5080, MySQL em 3307 e broker em 1883.

### Quem pode o quê

| Quem | Como entra | O que alcança |
| --- | --- | --- |
| Pessoa no painel | Usuário e senha do `.env`; a sessão fica num cookie | Toda a API. Sem sessão, só as rotas de entrar e sair |
| API no broker | Usuário `api` e a `MQTT_SENHA_API` | Ouve todos os aparelhos e publica só em `.../comando` |
| Cada aparelho | O próprio id e a própria senha | Publica só nos próprios tópicos; o irrigador recebe só os próprios comandos |

A API recusa por padrão: uma rota nova já nasce pedindo sessão, sem precisar lembrar de protegê-la. As permissões do broker ficam em `iot/mosquitto/permissoes.acl`.

## Peças da API

A API é um único processo com cinco serviços em segundo plano, além das rotas HTTP.

| Serviço | Arquivo | O que faz |
| --- | --- | --- |
| `MqttWorker` | `Mqtt/MqttWorker.cs` | Mantém a conexão com o broker, assina os tópicos e publica os comandos. Se a conexão ou o banco caem, espera 5 s e tenta de novo |
| `RecebedorDeMensagens` | `Mqtt/RecebedorDeMensagens.cs` | Interpreta cada mensagem, valida e grava. Não conhece a conexão MQTT, o que facilita os testes |
| `AvaliadorDeIrrigacao` | `Irrigacao/AvaliadorDeIrrigacao.cs` | A cada 30 s, roda a regra para cada irrigador com a regra automática ligada |
| `ExecutorDeAgendamentos` | `Agendamentos/ExecutorDeAgendamentos.cs` | A cada 10 s, roda os agendamentos que chegaram na hora |
| `DespachanteDeComandos` | `Comandos/DespachanteDeComandos.cs` | A cada 1 s, publica os comandos pendentes e reenvia os que ficaram sem resposta |
| `LimpezaDeLeituras` | `Leituras/LimpezaDeLeituras.cs` | A cada hora, troca as leituras com mais de 7 dias por médias por hora, em lotes. Cada lote resume e apaga na mesma transação |
| `ServicoDePrevisao` | `Previsao/ServicoDePrevisao.cs` | Guarda a previsão do Open-Meteo em memória e renova a cada 30 min |
| `CanalDeEventos` | `Eventos/CanalDeEventos.cs` | Distribui os eventos para cada painel aberto, por Server-Sent Events |

A decisão de regar é uma função pura, `MotorDeDecisao.Decidir` em `Irrigacao/MotorDeDecisao.cs`: não acessa banco, rede nem relógio. O avaliador e o executor de agendamentos montam os dados e gravam o resultado. Todo o tempo vem de um `TimeProvider`, que os testes trocam por um relógio falso.

## Fluxos principais

### Uma leitura chega

```mermaid
sequenceDiagram
  participant S as sensor
  participant B as mosquitto
  participant A as api
  participant D as mysql
  participant P as painel
  S->>B: irrigacao/sensores/sensor-01/telemetria (QoS 1)
  B->>A: entrega a mensagem
  A->>A: valida, descarta se o messageId já existe
  A->>D: grava a leitura e a última medida do sensor
  A-->>B: confirma (só depois de gravar)
  A-->>P: eventos "leitura" e "sensor"
```

A API só confirma a mensagem ao broker depois de gravar. Se o banco estiver fora, ela não confirma, e o broker entrega de novo. Como a entrega é "pelo menos uma vez", a mesma leitura pode chegar duas vezes. O `messageId` tem índice único e barra a repetição.

### A regra decide regar

```mermaid
sequenceDiagram
  participant R as AvaliadorDeIrrigacao
  participant D as mysql
  participant X as DespachanteDeComandos
  participant B as mosquitto
  participant I as irrigador
  R->>R: MotorDeDecisao.Decidir(...) = Regar 14 s
  R->>D: grava decisão + comando Pendente (mesma transação)
  X->>D: busca pendentes
  X->>B: irrigacao/irrigadores/irrigador-01/comando
  X->>D: comando Enviado
  B->>I: entrega
  I->>B: .../estado (ligado, desligaEm) e .../comando/ack
  B->>X: ack
  X->>D: comando Confirmado
```

Esse é o padrão **outbox**: a regra não publica nada. Ela grava a decisão e o comando juntos, e o despachante publica depois. Se a API cair entre decidir e publicar, o comando continua no banco e sai quando ela voltar. Os detalhes de reenvio e validade estão em [Regra e agendamentos](regras.md#o-caminho-de-um-comando).

### O painel acompanha

O painel carrega o estado inteiro por HTTP e depois só ouve `GET /api/eventos`. A API publica cada evento **depois** de gravar no banco, então o painel nunca mostra algo que não foi salvo. Cada painel aberto tem a própria fila de 256 eventos. Se um navegador ficar lento, ele perde os eventos mais antigos sem atrasar os outros. Quando a conexão volta, o painel recarrega tudo antes de voltar a ouvir. Veja [Painel](painel.md#tempo-real).

## Modelo de dados

```mermaid
erDiagram
  setores ||--o{ solos : "agrupa"
  solos ||--o| aparelhos : "irrigador"
  solos ||--o{ aparelhos : "sensores"
  aparelhos ||--o{ leituras : "sensor mede"
  aparelhos ||--o{ medias_por_hora : "resumo das antigas"
  aparelhos ||--o{ decisoes : "sobre o irrigador"
  aparelhos ||--o{ comandos : "para o irrigador"
  decisoes ||--o| comandos : "gera"
  agendamentos ||--o{ decisoes : "origem"
  agendamentos }o--o{ solos : "agendamento_solos"
  agendamentos }o--o{ setores : "agendamento_setores"
```

| Tabela | Conteúdo | Índices e regras |
| --- | --- | --- |
| `setores` | Id e nome | Nome único. Excluir um setor deixa os solos sem setor |
| `solos` | Id, nome, setor e cultura e limites próprios de umidade, de pH e de rega por dia, e a correção de pH (beta): a distância da faixa e o máximo por dia | Limites nulos: o solo usa o padrão da configuração. Correção nula: o pH só avisa. Excluir um solo deixa os aparelhos dele sem solo |
| `aparelhos` | Sensores e irrigadores na mesma tabela, separados pela coluna `Tipo`. Nos sensores, `Mede` diz se é de umidade ou de pH. O solo fica em `SoloId` (sensores) e em `IrrigadorSoloId` (irrigadores), que também têm a vazão e o corretor de pH | `IrrigadorSoloId` é único: um irrigador por solo. O `Id` é o do tópico MQTT. Remover só preenche `RemovidoEm`, para guardar o histórico |
| `leituras` | Umidade ou pH, e temperatura, com o horário em que o sensor mediu e o horário em que chegou | `MessageId` único; índice por sensor e horário. Leituras absurdas ficam com o motivo em `MotivoInvalida` |
| `medias_por_hora` | O que sobra das leituras antigas: a média, o mínimo, o máximo e a quantidade | Uma linha por sensor, grandeza e hora |
| `decisoes` | Cada decisão, com a umidade, os sensores usados e a previsão que valiam na hora | Índice por irrigador e horário |
| `comandos` | Ligar ou desligar, a origem, o estado, as tentativas, o solo e a vazão que valiam na hora, e se a rega leva corretor de pH e o aparelho confirmou | `Estado` é token de concorrência; índice por estado e horário para o despachante, e por solo e horário para o consumo |
| `agendamentos` | Tipo, horários ou intervalo, dias, duração e alvos | Índice por `Ativo` e `ProximaExecucaoEm`, que o executor consulta a cada 10 s |

O sensor guarda a última leitura válida (`UltimaUmidade` ou `UltimoPh`, e `UltimaLeituraEm`). Assim, a regra e o painel não precisam consultar a tabela de leituras a cada rodada. A última leitura só anda para a frente: uma leitura antiga que chega atrasada é gravada, mas não substitui a mais nova.

As migrações ficam em `backend/IrrigaTon.Api/Dados/Migracoes`. A API aplica as pendentes ao iniciar, em desenvolvimento ou quando `AplicarMigracoes=true` (como no Docker).

## Decisões de projeto

| Decisão | Por quê |
| --- | --- |
| Duas stacks ligadas só pelo broker | Os aparelhos e o servidor ficam separados como numa fazenda real. Cada stack sobe sozinha |
| Sessão MQTT persistente (`CleanStart=false`, expira em 1 h) | Se a API cair, o broker guarda as mensagens e entrega tudo quando ela voltar |
| Confirmar ao broker só depois de gravar | Uma queda do banco não perde leitura nenhuma |
| `messageId` único no banco | A entrega "pelo menos uma vez" não duplica leituras |
| Sessão em cookie, e não um token no JavaScript | O `EventSource` do navegador não manda cabeçalhos, e um script malicioso não consegue ler o cookie |
| Um acesso só, vindo da configuração | A fazenda tem uma equipe pequena; não há cadastro de pessoas para manter |
| Senha de cada aparelho calculada de um segredo e do id | Só o segredo precisa ser guardado, e a senha tirada de um aparelho não serve para outro |
| Leituras antigas viram médias por hora | A 5 s por leitura, cada sensor grava 17 mil linhas por dia; o detalhe só interessa por um tempo |
| Outbox para os comandos | Decidir e publicar não precisam dar certo juntos: o comando sai quando der |
| Confirmação de cada comando pelo aparelho | O que vale é o que aconteceu com a bomba, não o que a API pediu |
| Consumo calculado dos comandos, e não gravado à parte | Os comandos confirmados já dizem quando a água correu. Não há uma segunda conta para ficar diferente da primeira |
| Limite diário só para a regra | Protege de um sensor com defeito sem impedir quem decidiu regar |
| Regra como função pura | Cada caminho da decisão tem teste próprio, sem banco nem relógio |
| Server-Sent Events em vez de WebSocket | O painel só precisa ouvir. O SSE reconecta sozinho e passa pelo nginx com pouca configuração |
| Aparelho removido não é apagado | O histórico continua consultável, e cadastrar de novo o mesmo id traz o aparelho de volta |
| Descoberta automática | Um aparelho novo que se conecta já aparece no painel, sem solo, pronto para ser associado |
| Solo separado dos aparelhos | O pedaço de terra fica; o irrigador e os sensores podem faltar, ser trocados ou mudar de lugar |
