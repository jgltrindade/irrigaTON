# Regra, agendamentos e comandos

Um irrigador pode regar de três jeitos:

- **Regra automática:** a API decide pela umidade do solo e pela previsão. Pode ser desligada por irrigador.
- **Agendamento:** em horários marcados, com ou sem consultar a regra.
- **Manual:** um toque no painel ou um `POST` na API.

Os três terminam num **comando**, que segue o mesmo caminho até o aparelho.

## A umidade de um solo

O irrigador rega o solo a que está associado. A umidade de um solo é a **média** dos sensores de umidade dele que estão online e mandaram leitura válida nos últimos 2 min (`Irrigacao:LeituraValidaPorMinutos`). Um sensor offline, parado ou com leitura absurda fica fora da conta. A decisão grava quantos sensores entraram (`sensoresUsados`).

## O pH do solo

Um solo também pode ter sensores de pH, com ou sem os de umidade. O pH é a média dos sensores de pH válidos, com o mesmo prazo de validade. Ele **não entra na regra**, porque água pura não corrige o pH do solo: fora da faixa boa do solo, o painel avisa em **Precisa de você**. Com um corretor de pH no cano, a rega pode levar a correção junto: veja [Correção de pH](#correção-de-ph-beta).

Um solo que só tem sensores de pH não é regado pela regra (motivo `SemSensores`). Os agendamentos e os comandos manuais funcionam como nos outros.

Um solo sem irrigador só mede: não há regra, agendamento nem comando para ele, e o painel avisa se ele secar.

## Os limites de cada solo

Um solo pode definir os próprios limites no Cadastro. Umidade e pH são independentes: dá para definir só um dos dois. Quem não define usa o padrão da fazenda, e acompanha se ele mudar.

| Limite | Padrão | O que faz |
| --- | --- | --- |
| Umidade mínima | 30% (`Irrigacao:UmidadeMinima`) | Abaixo dela, a regra rega |
| Umidade crítica | 15% (`Irrigacao:UmidadeCritica`) | Abaixo dela, rega mesmo com chuva prevista |
| Umidade máxima | Não tem (`Irrigacao:UmidadeMaxima`) | Acima dela, o painel avisa. Não entra na regra |
| pH mínimo e máximo | 5,5 e 6,5 (`Ph:Minimo` e `Ph:Maximo`) | Fora deles, o painel avisa. Não fazem regar, mas são a base da [correção de pH](#correção-de-ph-beta) |
| Limite diário de rega | 120 min (`Irrigacao:LimiteDiarioMinutos`) | Ao chegar nele, a regra para até o dia seguinte |

A crítica fica abaixo da mínima, e a mínima, abaixo da máxima. Os três valores de umidade são definidos juntos, para um limite próprio não se misturar com um padrão que não combina com ele.

### Culturas prontas

Escolher a cultura no Cadastro (alface, tomate, milho...) preenche os limites de umidade e de pH do solo. A lista vem da seção `Culturas` do `appsettings.json`. O solo guarda o nome da cultura e uma **cópia** dos números: a regra só olha os números, e mudar a lista depois não muda os solos já cadastrados.

Os valores que vêm no projeto são pontos de partida, não uma recomendação agronômica: a umidade certa depende do tipo de solo, e o pH, da análise dele. Ajuste os números de cada solo ou a lista inteira.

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
| 7 | O solo já regou o limite do dia (120 min no padrão) | Não rega, nem com a umidade crítica | `LimiteDiario` |
| 8 | Umidade abaixo da crítica do solo (15% no padrão) | **Rega**, sem olhar a previsão | `UmidadeCritica` |
| 9 | Previsão indisponível | **Rega**, por segurança | `SemPrevisao` |
| 10 | Pelo menos 2 mm de chuva nas próximas 6 h, com 60% de chance ou mais | Adia | `ChuvaPrevista` |
| 11 | Nenhuma das anteriores | **Rega** | `SoloSeco` |

As condições 9 e 10 só valem para quem espera a chuva. Um solo com **Considerar a previsão de chuva** desligado no Cadastro passa da 8 direto para a 11, e o texto da decisão diz isso. É o certo para estufas, vasos e outros lugares aonde a chuva não chega. Todo solo começa com a opção ligada.

A ordem importa. Por exemplo, a condição 5 vem antes da 6 porque, logo depois de uma rega, os sensores ainda não mostram a água. Sem essa espera, a regra regaria de novo a cada rodada.

Fora os limites próprios dos solos, todos os números vêm da seção `Irrigacao` do `appsettings.json` (veja [Configuração](configuracao.md)). Os padrões combinam com o simulador, onde o solo seca em minutos. Numa fazenda real, a espera entre regas e o intervalo de avaliação seriam maiores.

### Quanto dura a rega

A regra rega o tempo de levar o solo até o **alvo**: a umidade mínima dele mais uma folga de 10 pontos (`Irrigacao:FolgaDaRega`), sem passar da máxima. Sem a folga, o solo voltaria a ficar seco logo depois.

```
duração = (alvo − umidade) ÷ umidade que cada segundo de água soma
```

Com os padrões, um solo com 25% rega (40 − 25) ÷ 1,5 = 10 s. Cada rega fica entre 5 e 60 s: se 60 s não bastam, a regra avalia de novo depois da espera de 2 min. O texto da decisão mostra a conta: *umidade de 25% e sem chuva prevista: 10 s para chegar a 40%*.

O quanto cada segundo soma (`Irrigacao:UmidadePorSegundo`, 1,5 ponto) é o do simulador. Numa fazenda real, meça: regue por um tempo conhecido e veja quanto a umidade subiu.

### O limite diário

Um sensor com defeito, sempre marcando seco, faria a regra regar sem parar. Por isso cada solo tem um limite de rega por dia, em minutos, próprio ou o padrão da fazenda.

- **O que conta:** toda a água que o solo recebeu desde a meia-noite no fuso da fazenda, da regra, dos agendamentos e de quem regou na mão.
- **O que para:** só a regra. Agendamentos e comandos manuais continuam regando, porque alguém os pediu.
- **A última rega** é encurtada para caber no que resta do dia.
- **O aviso:** se o solo chega ao limite e continua seco, o painel avisa em **Precisa de você**. É sinal de sensor com defeito, de água que não chega ou de limite baixo.

### Motivos de uma decisão

Os motivos da tabela acima aparecem em `motivo`, com um texto pronto em `descricao`. Há também `Agendado`, quando um agendamento rega no horário.

Para o histórico não virar ruído, a regra só grava uma decisão quando o motivo muda ou quando decide regar. Um irrigador que fica horas com a umidade adequada tem uma decisão, não uma a cada 30 s. Os agendamentos gravam sempre.

## Correção de pH (beta)

> **Em beta, e desligada por padrão.** Foi testada com o simulador, e não com um dosador de verdade. Antes de ligar numa plantação, confira o pH à mão, ajuste os tempos e acompanhe as primeiras correções.

Um irrigador pode ter no cano um **corretor de pH**: um dosador que mistura ácido ou alcalino na água. Num solo com um irrigador desses e um sensor de pH, dá para ligar a correção no Cadastro. Daí em diante, quando o pH está longe da faixa boa, a próxima rega já vai com a correção.

- **O pH não faz regar.** A regra, os agendamentos e os pedidos à mão decidem como sempre. A correção só pega carona numa rega que já ia acontecer, seja de quem for.
- **A API não escolhe a dose.** Ela manda `BAIXAR` ou `SUBIR` junto com o comando. Medir a água e dosar é trabalho do aparelho, que precisa ter o próprio limite de segurança.
- **Na dúvida, só água.** Sem leitura, sem corretor ou depois do limite do dia, a rega continua, sem correção.

Cada solo escolhe dois números:

| Opção | Sugestão do painel | Aceita | O que faz |
| --- | --- | --- | --- |
| Distância da faixa | 0,3 | De 0,1 a 3 | Quanto o pH precisa sair da faixa boa para ser corrigido. Mais perto que isso, o painel só avisa |
| Correções por dia | 4 | De 1 a 24 | Quantas regas podem levar corretor por dia, no fuso da fazenda |

### Quando a rega leva corretor

O `MotorDeCorrecao` testa as condições na ordem abaixo, e a primeira que se aplica decide:

| # | Condição | Situação |
| --- | --- | --- |
| 1 | Uma rega com corretor está a caminho ou acontecendo | `Corrigindo` |
| 2 | Nenhum sensor de pH com leitura válida | `SemLeitura` |
| 3 | pH médio na faixa boa | `NaFaixa` |
| 4 | O corretor não vai para esse lado, ou o irrigador não tem um | `SemCorretor` |
| 5 | pH mais perto da faixa que a distância do solo | `PertoDaFaixa` |
| 6 | O solo já fez as correções do dia | `LimiteDoDia` |
| 7 | A última correção ainda está fazendo efeito | `Esperando`, ou `SemConfirmacao` se o aparelho não confirmou que dosou |
| 8 | Nenhuma das anteriores | `Pronta`: a próxima rega leva corretor |

- **O pH médio** é o dos últimos 5 min (`CorrecaoDePh:MediaMinutos`), e só do que foi medido depois da última correção. Uma leitura solta pesa pouco.
- **A espera** de 5 min (`CorrecaoDePh:EsperaMinutos`) conta do pedido da última correção. Sem ela, cada rega poria mais corretor antes de a anterior aparecer no sensor.
- **Sem confirmação conta como feita**, na espera e no limite do dia: o aparelho pode ter dosado sem conseguir responder. Só uma recusa não conta.
- **A conta é do solo.** Trocar o irrigador não zera a espera nem o limite.
- **No histórico,** a decisão termina com *Vai com correção para baixar o pH, que está longe da faixa boa*, e o comando guarda o sentido e se o aparelho confirmou.

> **Numa fazenda de verdade, aumente os tempos.** Os 5 min combinam com o simulador, onde a terra reage em segundos. No solo, o pH leva horas ou dias para mudar: comece com uma espera de pelo menos 12 h (`CorrecaoDePh:EsperaMinutos` em `720`), uma média de 1 h ou mais e uma ou duas correções por dia, e ajuste com quem acompanha a lavoura.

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
- **Pular se não precisar** (padrão): no horário, o solo na umidade mínima dele ou acima, ou acima da crítica com chuva prevista, fica sem regar. A chuva não conta para um solo que não a considera. Desmarcado, o agendamento rega sempre, como um timer.
- **Uma decisão por irrigador** em cada rodada, regando ou não, com o motivo. Um irrigador offline ou já ligado não recebe comando.
- **Dois agendamentos na mesma hora** para o mesmo irrigador regam uma vez só.
- **API fora do ar:** uma rodada com mais de 5 min de atraso (`ToleranciaDeAtrasoMinutos`) é registrada como perdida e não rega. A próxima segue o calendário. Isso evita uma enxurrada de regas atrasadas quando a API volta.
- **Executar agora** (`POST /api/agendamentos/{id}/executar`) roda o agendamento sem mexer nos próximos horários.

A regra automática continua valendo junto com os agendamentos. Para um irrigador regar só por agendamento, desligue a regra dele.

## O consumo de água

O consumo sai dos comandos **confirmados** pelo aparelho, e não de uma medição: tempo com a água aberta vezes a vazão do irrigador, em litros por minuto, informada no Cadastro.

- Cada comando guarda o solo e a vazão que valiam na hora. Mudar o irrigador de solo ou corrigir a vazão não reescreve o que já passou.
- Um comando feito antes de alguém informar a vazão usa a atual do irrigador. Sem nenhuma, a API devolve só o tempo, e o painel mostra minutos no lugar de litros.
- Uma rega interrompida por **Parar** ou por outro comando conta só até ali. Uma rega que atravessa a meia-noite conta no dia em que começou.
- Se o irrigador perde a energia no meio de uma rega, a conta ainda considera a rega inteira. Para uma medição exata, seria preciso um hidrômetro.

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

A previsão vem do [Open-Meteo](https://open-meteo.com), que é gratuito e não pede chave. A API soma a chuva das próximas 6 h e guarda a maior probabilidade do período. As nuvens e as horas de sol vêm na mesma consulta, só para o painel: não mudam a rega.

| Comportamento | Configuração |
| --- | --- |
| Consulta no máximo a cada 30 min. O Open-Meteo atualiza de hora em hora | `Previsao:AtualizarACadaMinutos` |
| Se o Open-Meteo falhar, a última previsão vale por até 3 h | `Previsao:ValidaPorHoras` |
| Depois disso, a regra segue sem previsão (condição 9) e a API tenta de novo a cada 1 min | |
| Local da fazenda, padrão São Paulo | `Previsao:Latitude`, `Previsao:Longitude` |

Novas tentativas, timeout e circuit breaker vêm do `AddStandardResilienceHandler` do .NET.
