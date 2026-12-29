# Regra, agendamentos e comandos

Um irrigador pode regar de três jeitos:

- **Regra automática:** a API decide pela umidade do solo e pela previsão. Pode ser desligada por irrigador.
- **Agendamento:** em horários marcados, com ou sem consultar a regra.
- **Manual:** um toque no painel ou um `POST` na API.

Os três terminam num **comando**, que segue o mesmo caminho até o aparelho.

## A umidade de um solo

O irrigador rega o solo a que está associado. A umidade de um solo é a **média** dos sensores de umidade dele que estão online e mandaram leitura válida nos últimos 2 min (`Irrigacao:LeituraValidaPorMinutos`). Um sensor offline, parado ou com leitura absurda fica fora da conta. A decisão grava quantos sensores entraram (`sensoresUsados`).

## O pH do solo

Um solo também pode ter sensores de pH, com ou sem os de umidade. O pH é a média dos sensores de pH válidos, com o mesmo prazo de validade. Ele **não entra na regra**, porque regar não corrige o pH do solo: fora da faixa boa do solo, o painel avisa em **Precisa de você**.

Um solo que só tem sensores de pH não é regado pela regra (motivo `SemSensores`). Os agendamentos e os comandos manuais funcionam como nos outros.

Um solo sem irrigador só mede: não há regra, agendamento nem comando para ele, e o painel avisa se ele secar.

## Os limites de cada solo

Um solo pode definir os próprios limites no Cadastro. Umidade e pH são independentes: dá para definir só um dos dois. Quem não define usa o padrão da fazenda, e acompanha se ele mudar.

| Limite | Padrão | O que faz |
| --- | --- | --- |
| Umidade mínima | 30% (`Irrigacao:UmidadeMinima`) | Abaixo dela, a regra rega |
| Umidade crítica | 15% (`Irrigacao:UmidadeCritica`) | Abaixo dela, rega mesmo com chuva prevista |
| Umidade máxima | Não tem (`Irrigacao:UmidadeMaxima`) | Acima dela, o painel avisa. Não entra na regra |
| pH mínimo e máximo | 5,5 e 6,5 (`Ph:Minimo` e `Ph:Maximo`) | Fora deles, o painel avisa. Não entram na regra |

A crítica fica abaixo da mínima, e a mínima, abaixo da máxima. Os três valores de umidade são definidos juntos, para um limite próprio não se misturar com um padrão que não combina com ele.

## Regra automática

A cada 30 s (`Irrigacao:IntervaloDeAvaliacaoSegundos`), o `AvaliadorDeIrrigacao` avalia cada irrigador com a regra ligada. As condições são testadas na ordem abaixo, e a primeira que se aplica decide.

| # | Condição | Decisão | Motivo |
| --- | --- | --- | --- |
| 1 | Irrigador offline | Não rega | `AparelhoOffline` |
| 2 | Irrigador já ligado | Não rega | `IrrigadorLigado` |
| 3 | Nenhum sensor de umidade no solo dele, ou irrigador sem solo | Não rega | `SemSensores` |
| 4 | Nenhum sensor de umidade com leitura válida | Não rega | `SemLeituraRecente` |
| 5 | Comando de ligar há menos de 2 min, confirmado ou a caminho | Não rega: a água ainda está chegando aos sensores | `AguardandoIntervalo` |
| 6 | Umidade na mínima do solo ou acima (30% no padrão) | Não rega | `UmidadeAdequada` |
| 7 | Umidade abaixo da crítica do solo (15% no padrão) | **Rega**, sem olhar a previsão | `UmidadeCritica` |
| 8 | Previsão indisponível | **Rega**, por segurança | `SemPrevisao` |
| 9 | Pelo menos 2 mm de chuva nas próximas 6 h, com 60% de chance ou mais | Adia | `ChuvaPrevista` |
| 10 | Nenhuma das anteriores | **Rega** por 10 s | `SoloSeco` |

A ordem importa. Por exemplo, a condição 5 vem antes da 6 porque, logo depois de uma rega, os sensores ainda não mostram a água. Sem essa espera, a regra regaria de novo a cada rodada.

Fora os limites próprios dos solos, todos os números vêm da seção `Irrigacao` do `appsettings.json` (veja [Configuração](configuracao.md)). Os padrões combinam com o simulador, onde o solo seca em minutos. Numa fazenda real, a espera entre regas e o intervalo de avaliação seriam maiores.

### Motivos de uma decisão

Os motivos da tabela acima aparecem em `motivo`, com um texto pronto em `descricao`. Há também `Agendado`, quando um agendamento rega no horário.

Para o histórico não virar ruído, a regra só grava uma decisão quando o motivo muda ou quando decide regar. Um irrigador que fica horas com a umidade adequada tem uma decisão, não uma a cada 30 s. Os agendamentos gravam sempre.

## Agendamentos

Um agendamento rega solos escolhidos, setores inteiros ou os dois, por um tempo fixo, de 1 a 300 s.

| Tipo | Exemplo |
| --- | --- |
| `Horarios` | Às 06:00 e às 18:00 |
| `Intervalo` | A cada 30 min, das 06:00 às 20:00. Sem janela, vale o dia todo. O mínimo é 5 min |

Os dois tipos escolhem os dias da semana. Os horários são no fuso da fazenda (`Agendamentos:FusoHorario`, padrão `America/Sao_Paulo`), inclusive em mudanças de horário de verão: um horário que cai no buraco da mudança, e por isso não existe naquele dia, é pulado. A conta fica em `Agendamentos/Calendario.cs`, que tem testes próprios.

O `ExecutorDeAgendamentos` verifica a cada 10 s os agendamentos ativos com `ProximaExecucaoEm` vencida.

- **Setor:** valem os solos que estão no setor na hora de rodar. Um solo que entra no setor depois já entra na próxima rega.
- **Solo:** quem rega é o irrigador que estiver nele na hora. Um solo sem irrigador é pulado.
- **Pular se não precisar** (padrão): no horário, o solo na umidade mínima dele ou acima, ou acima da crítica com chuva prevista, fica sem regar. Desmarcado, o agendamento rega sempre, como um timer.
- **Uma decisão por irrigador** em cada rodada, regando ou não, com o motivo. Um irrigador offline ou já ligado não recebe comando.
- **Dois agendamentos na mesma hora** para o mesmo irrigador regam uma vez só.
- **API fora do ar:** uma rodada com mais de 5 min de atraso (`ToleranciaDeAtrasoMinutos`) é registrada como perdida e não rega. A próxima segue o calendário. Isso evita uma enxurrada de regas atrasadas quando a API volta.
- **Executar agora** (`POST /api/agendamentos/{id}/executar`) roda o agendamento sem mexer nos próximos horários.

A regra automática continua valendo junto com os agendamentos. Para um irrigador regar só por agendamento, desligue a regra dele.

## O caminho de um comando

```mermaid
stateDiagram-v2
  [*] --> Pendente: regra, agendamento ou manual
  Pendente --> Enviado: despachante publica
  Pendente --> SemResposta: passou de 60 s sem conseguir publicar
  Enviado --> Confirmado: ack com sucesso
  Enviado --> Recusado: ack com erro
  Enviado --> Enviado: 10 s sem resposta, reenvia (até 3 envios)
  Enviado --> SemResposta: esgotou os envios ou passou de 60 s
  SemResposta --> Confirmado: ack atrasado com sucesso
  SemResposta --> Recusado: ack atrasado com erro
```

| Regra | Configuração |
| --- | --- |
| Sem resposta em 10 s, reenvia com o mesmo `comandoId` | `Comandos:EsperaPorRespostaSegundos` |
| No máximo 3 envios | `Comandos:MaxTentativas` |
| Um comando com mais de 60 s não é mais enviado: o solo pode ter mudado | `Comandos:ValidadeSegundos` |
| O despachante roda a cada 1 s | `Comandos:IntervaloDoDespachanteMs` |

- **Outbox:** a regra e os agendamentos gravam a decisão e o comando na mesma transação. Quem publica é só o `DespachanteDeComandos`.
- **Entrega pelo menos uma vez:** o reenvio usa o mesmo `comandoId`, e o aparelho reconhece a repetição. Ele responde de novo, mas não repete a ação.
- **Resposta atrasada:** uma confirmação que chega depois de `SemResposta` ainda vale. O que importa é o que aconteceu com a bomba.
- **Corrida:** a confirmação pode chegar enquanto o despachante grava o mesmo comando. A coluna `Estado` é um token de concorrência do EF Core: quem gravar com o estado velho recebe erro e relê, em vez de sobrescrever.
- **Comando manual:** recusado com `409` se o irrigador estiver offline e com `400` se a duração estiver fora de 1 a 300 s, o mesmo limite do aparelho.

## Previsão do tempo

A previsão vem do [Open-Meteo](https://open-meteo.com), que é gratuito e não pede chave. A API soma a chuva das próximas 6 h e guarda a maior probabilidade do período.

| Comportamento | Configuração |
| --- | --- |
| Consulta no máximo a cada 30 min. O Open-Meteo atualiza de hora em hora | `Previsao:AtualizarACadaMinutos` |
| Se o Open-Meteo falhar, a última previsão vale por até 3 h | `Previsao:ValidaPorHoras` |
| Depois disso, a regra segue sem previsão (condição 8) e a API tenta de novo a cada 1 min | |
| Local da fazenda, padrão São Paulo | `Previsao:Latitude`, `Previsao:Longitude` |

Novas tentativas, timeout e circuit breaker vêm do `AddStandardResilienceHandler` do .NET.
