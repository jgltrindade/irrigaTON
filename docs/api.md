# API HTTP

Base: `http://localhost:5080` direto na API, ou `http://localhost:8080/api` pelo nginx do painel.

- Corpo e respostas em JSON, com nomes em camelCase.
- Datas em UTC, no formato ISO 8601 (`2026-12-19T16:36:56Z`). Os horários dos agendamentos (`"06:30"`) são no fuso da fazenda.
- Enums viram texto: `"Ligar"`, `"Confirmado"`, `"Horarios"`.
- Todas as rotas pedem uma sessão, menos `POST /api/entrar` e `POST /api/sair`. A API é publicada só em `127.0.0.1`.

## Acesso

| Rota | O que faz |
| --- | --- |
| `POST /api/entrar` | Corpo: `{"usuario": "fazenda", "senha": "..."}`. Responde `200` com o usuário e o cookie `irrigaton`, ou `401`, sem dizer qual dos dois está errado |
| `GET /api/acesso` | `{"usuario": "fazenda"}`, ou `401` sem sessão. É como o painel sabe, ao abrir, se mostra a tela de entrada |
| `POST /api/sair` | Encerra a sessão deste navegador. Responde `204` |

O cookie é `HttpOnly` e `SameSite=Strict`, vale por 14 dias e se renova com o uso. Trocar o usuário ou a senha derruba todas as sessões. São aceitas 10 tentativas de entrada por minuto, somando todo mundo; depois disso, `429`.

No PowerShell, guarde a sessão numa variável e passe adiante com `-WebSession`:

```powershell
$entrada = @{ usuario = "fazenda"; senha = "SUA_PAINEL_SENHA" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:5080/api/entrar -ContentType application/json -Body $entrada -SessionVariable sessao
Invoke-RestMethod http://localhost:5080/api/fazenda -WebSession $sessao
```

## Erros

Os erros seguem o formato *Problem Details* (RFC 9457):

| Código | Quando |
| --- | --- |
| `400` | Pedido inválido. Vem com `errors`, um campo por chave: `{"errors": {"nome": ["Dê um nome de 1 a 80 caracteres."]}}` |
| `401` | Sem sessão, ou usuário e senha errados na entrada |
| `404` | O recurso não existe ou foi removido |
| `409` | Conflito com o estado atual: nome de setor repetido, id já cadastrado, solo que já tem irrigador, irrigador offline, agendamento desativado |
| `429` | Tentativas de entrada demais |
| `503` | Previsão indisponível |

`DELETE` de algo que já não existe responde `204`, como se tivesse apagado. Repetir uma remoção é seguro.

## Fazenda e cadastro

### `GET /api/fazenda`

O cadastro inteiro de uma vez, sem os aparelhos removidos. É o que o painel carrega ao abrir.

```json
{
  "setores": [{ "id": 1, "nome": "Talhão Norte", "criadoEm": "2026-12-19T12:27:38Z" }],
  "solos": [{ "id": 1, "nome": "Linha 1", "setorId": 1, "limitesDeUmidade": null, "faixaDePh": null, "cultura": null, "limiteDiarioMinutos": null, "consideraChuva": true, "correcaoDePh": { "tolerancia": 0.3, "maximoPorDia": 4 }, "criadoEm": "2026-12-19T12:27:38Z" }],
  "irrigadores": [{
    "id": "irrigador-01", "tipo": "Irrigador", "nome": "Irrigador 1", "soloId": 1, "online": true,
    "ligado": false, "desligaEm": null, "estadoInformadoEm": "2026-12-19T16:33:13Z",
    "regaAutomatica": true, "vazaoLitrosPorMinuto": 24, "corretorDePh": "Ambos", "criadoEm": "2026-12-19T12:27:38Z", "removidoEm": null
  }],
  "sensores": [{
    "id": "sensor-01", "tipo": "Sensor", "mede": "Umidade", "nome": "Sensor 1", "soloId": 1, "online": true,
    "ultimaLeituraEm": "2026-12-19T16:36:56Z",
    "ultimaUmidade": 19.9, "ultimoPh": null, "ultimaTemperatura": 18.3,
    "criadoEm": "2026-12-19T12:27:38Z", "removidoEm": null
  }],
  "correcoes": [{ "irrigadorId": "irrigador-01", "correcao": { "situacao": "Esperando", "sentido": null, "ate": "2026-12-19T16:41:02Z", "hoje": 1 } }]
}
```

`correcoes` (beta) traz só os irrigadores cujo solo corrige o pH: `situacao` é uma das de [Correção de pH](regras.md#correção-de-ph-beta), `sentido` (`Baixar` ou `Subir`) vem quando a rega de agora ou a próxima leva corretor, `ate` é até quando espera, e `hoje`, quantas correções já foram.

`GET /api/setores`, `GET /api/solos`, `GET /api/irrigadores` e `GET /api/sensores` devolvem cada lista separada.

### Setores

| Rota | Corpo | Resposta |
| --- | --- | --- |
| `POST /api/setores` | `{"nome": "Pivô 3"}` | `201` com o setor. `409` se o nome já existe |
| `PUT /api/setores/{id}` | `{"nome": "Pivô Leste"}` | `200` com o setor |
| `DELETE /api/setores/{id}` | | `204`. Os solos ficam sem setor, e o setor sai dos agendamentos |

### Solos

| Rota | Corpo | Resposta |
| --- | --- | --- |
| `POST /api/solos` | `{"nome": "Viveiro", "setorId": 1, "irrigadorId": null, "sensorIds": ["sensor-09", "ph-06"]}` | `201` com o solo |
| `PUT /api/solos/{id}` | O mesmo corpo | `200` com o solo |
| `DELETE /api/solos/{id}` | | `204`. Os aparelhos ficam sem solo, com o histórico, e o solo sai dos agendamentos |

O pedido diz quem fica no solo: um aparelho que estava em outro muda para este, e um que estava neste e não veio no pedido fica sem solo. Um solo aceita no máximo um irrigador e quantos sensores tiver, de umidade, de pH ou dos dois. Pode não ter nenhum aparelho.

O corpo também aceita os limites próprios do solo e se ele espera a chuva:

```json
{
  "nome": "Viveiro", "setorId": 1, "irrigadorId": null, "sensorIds": ["sensor-09", "ph-06"],
  "limitesDeUmidade": { "minima": 35, "critica": 20, "maxima": 60 },
  "faixaDePh": { "minimo": 6, "maximo": 7 },
  "cultura": "Alface", "limiteDiarioMinutos": 45, "consideraChuva": false,
  "correcaoDePh": { "tolerancia": 0.3, "maximoPorDia": 4 }
}
```

- Sem `limitesDeUmidade` ou sem `faixaDePh` (ou com `null`), o solo usa o padrão da fazenda. Como o `PUT` substitui o solo inteiro, omitir também apaga os limites que ele tinha.
- `maxima` é opcional. Os outros números são obrigatórios quando o objeto vem no pedido.
- `cultura` é só um nome, de até 40 caracteres. Não muda a regra: quem quer os limites de uma cultura pronta manda os números, que estão em `GET /api/configuracao`.
- `limiteDiarioMinutos` vai de 1 a 1440. Sem ele, vale o padrão da fazenda.
- `consideraChuva` diz se a chuva prevista adia a rega do solo. Sem ele, adia.
- `correcaoDePh` (beta) liga a correção do pH junto com a rega. `tolerancia` vai de 0,1 a 3, e `maximoPorDia`, de 1 a 24. Sem ele, ou com `null`, o pH só avisa. Um solo sem corretor ou sem sensor de pH aceita a opção, mas não corrige nada até ter os dois.
- Responde `400` se a ordem não for crítica, mínima e máxima, se a umidade sair de 0 a 100 ou se o pH sair de 0 a 14.

### Irrigadores

| Rota | Corpo | Resposta |
| --- | --- | --- |
| `POST /api/irrigadores` | `{"id": "irrigador-05", "nome": "Irrigador 5", "soloId": 5, "regaAutomatica": true, "vazaoLitrosPorMinuto": 30}` | `201`. Um id removido do mesmo tipo volta à ativa, com o histórico. `409` se o id está em uso ou se o solo já tem irrigador |
| `PUT /api/irrigadores/{id}` | `{"nome": "Irrigador 5", "soloId": 5, "regaAutomatica": false, "vazaoLitrosPorMinuto": 30}` | `200`, ou `409` se o solo já tem outro irrigador |
| `DELETE /api/irrigadores/{id}` | | `204`. O solo dele continua, sem irrigador |
| `PUT /api/irrigadores/{id}/solo` | `{"soloId": 5}` | `200`. Só troca o solo; `null` desassocia |

> **O `PUT` substitui o cadastro inteiro.** Um campo omitido volta ao padrão: nome vazio, sem solo, regra ligada, sem vazão e sem corretor de pH. Mande sempre todos os campos.

`corretorDePh` (beta), no `POST` e no `PUT`, diz o que o corretor no cano do irrigador sabe fazer: `Baixar`, `Subir` ou `Ambos`. Sem ele, ou com `null`, o irrigador não tem corretor.

Para trocar o irrigador de um solo por outro de uma vez, use o `PUT /api/solos/{id}`.

### Sensores

| Rota | Corpo | Resposta |
| --- | --- | --- |
| `POST /api/sensores` | `{"id": "sensor-09", "nome": "Sensor 9", "mede": "Umidade", "soloId": 5}` | `201` |
| `PUT /api/sensores/{id}` | `{"nome": "Sensor 9", "soloId": null}` | `200`. Também substitui o cadastro inteiro |
| `DELETE /api/sensores/{id}` | | `204` |
| `PUT /api/sensores/{id}/solo` | `{"soloId": 5}` | `200`. Só troca o solo; `null` desassocia |

`mede` é `Umidade` (o padrão) ou `Ph`, e vale para sempre: um `PUT` com outro valor recebe `400`. A última leitura aparece em `ultimaUmidade` ou em `ultimoPh`, conforme o sensor, e o outro campo fica nulo.

Os ids seguem a mesma regra dos tópicos MQTT: de 1 a 64 letras, números, hífen ou sublinhado. Nomes vão até 80 caracteres; um nome vazio faz o painel mostrar o id.

## Leituras e histórico

| Rota | Parâmetros | O que devolve |
| --- | --- | --- |
| `GET /api/sensores/{id}/leituras` | `limite` (padrão 100), `incluirInvalidas` (padrão `false`) | Leituras, da mais recente para a mais antiga |
| `GET /api/solos/{id}/umidade` | `minutos` (padrão 30) | A média dos sensores de umidade associados hoje, ponto a ponto: `[{"em": "...", "umidade": 22.6, "sensores": 2}]` |
| `GET /api/solos/{id}/ph` | `minutos` (padrão 30) | O mesmo, com os sensores de pH: `[{"em": "...", "ph": 6.12, "sensores": 1}]`. Vazio se o solo não tem nenhum |
| `GET /api/consumo` | `dias` (padrão 7) | A água de cada solo por dia, em segundos e em litros |
| `GET /api/decisoes` e `GET /api/irrigadores/{id}/decisoes` | `limite` (padrão 50) | Decisões da regra e dos agendamentos |
| `GET /api/comandos` e `GET /api/irrigadores/{id}/comandos` | `limite` (padrão 50) | Comandos, com estado e tentativas |
| `GET /api/comandos/{comandoId}` | | Um comando, para acompanhar até a confirmação |

### `GET /api/consumo`

A água de cada solo, dia a dia, no fuso da fazenda. `dias` vai de 1 a 31 (padrão 7), e o último é hoje.

```json
{
  "dias": ["2026-12-18", "2026-12-19"],
  "solos": [{
    "soloId": 1,
    "dias": [
      { "dia": "2026-12-18", "segundos": 1860, "litros": 744, "segundosSemVazao": 0 },
      { "dia": "2026-12-19", "segundos": 420, "litros": 168, "segundosSemVazao": 0 }
    ]
  }]
}
```

`segundosSemVazao` é a parte do tempo que não virou litros, porque o irrigador não tem vazão informada. De onde sai a conta está em [O consumo de água](regras.md#o-consumo-de-água).

Uma leitura:

```json
{
  "id": 26341, "messageId": "c9320b64-a08d-4aca-95d5-41398629b5a6", "sensorId": "sensor-01",
  "medidaEm": "2026-12-19T16:36:56.276Z", "recebidaEm": "2026-12-19T16:36:56.278Z",
  "umidadeSolo": 19.9, "ph": null, "temperatura": 18.3, "motivoInvalida": null
}
```

Num sensor de pH, `ph` traz o valor e `umidadeSolo` é nulo.

Uma decisão guarda os dados que valiam na hora:

```json
{
  "id": 824, "irrigadorId": "irrigador-04", "decididaEm": "2026-12-19T16:36:32Z",
  "origem": "Regra", "agendamentoId": null, "regar": false,
  "motivo": "AguardandoIntervalo", "descricao": "última rega há menos de 2 min",
  "duracaoSegundos": null, "umidadeSolo": 27.2, "sensoresUsados": 2,
  "chuvaPrevistaMm": 5, "probabilidadeDeChuva": 96, "previsaoConsultadaEm": "2026-12-19T16:12:33Z"
}
```

Os motivos possíveis estão em [Regra e agendamentos](regras.md#motivos-de-uma-decisão).

## Comandos manuais

### `POST /api/irrigadores/{id}/comandos`

```json
{ "acao": "ligar", "duracaoSegundos": 30 }
```

`acao` aceita `ligar` ou `desligar`, sem diferenciar maiúsculas. Para ligar, `duracaoSegundos` vai de 1 a 300; para desligar, é ignorada.

A resposta é `202` na hora, com o comando ainda `Pendente`, e o cabeçalho `Location` aponta para `/api/comandos/{comandoId}`. O envio e a confirmação acontecem depois e chegam pelo evento `comando`.

```json
{
  "id": "8b4642d5-8b88-4767-b165-293d95d543c6", "irrigadorId": "irrigador-01",
  "acao": "Ligar", "duracaoSegundos": 30, "origem": "Manual",
  "criadoEm": "2026-12-19T16:36:02Z", "decisaoId": null, "estado": "Pendente",
  "tentativas": 0, "ultimoEnvioEm": null, "respondidoEm": null, "erro": null,
  "correcaoDePh": null, "correcaoConfirmada": null
}
```

`correcaoDePh` (beta) vem com `Baixar` ou `Subir` se a rega leva corretor; quem decide isso é a API, e não o pedido. `correcaoConfirmada` fica nula até o aparelho responder e diz se ele confirmou a dose.

Responde `409` se o irrigador estiver offline e `400` se a duração estiver fora da faixa.

### `POST /api/setores/{id}/comandos`

O mesmo corpo, para o irrigador **online** de cada solo do setor. Responde `202` com os comandos criados e os ids que ficaram de fora:

```json
{ "comandos": [ { "id": "...", "irrigadorId": "irrigador-01", "estado": "Pendente" } ], "offline": ["irrigador-02"] }
```

Responde `409` se nenhum solo do setor tiver irrigador ou se todos estiverem offline.

Exemplo, para regar o setor 1 por 15 s:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:5080/api/setores/1/comandos -ContentType application/json -Body '{"acao":"ligar","duracaoSegundos":15}'
```

## Agendamentos

| Rota | Resposta |
| --- | --- |
| `GET /api/agendamentos` e `GET /api/agendamentos/{id}` | Os agendamentos |
| `POST /api/agendamentos` | `201` |
| `PUT /api/agendamentos/{id}` | `200` |
| `DELETE /api/agendamentos/{id}` | `204` |
| `POST /api/agendamentos/{id}/executar` | `202`. Roda agora, sem mexer nos próximos horários. `409` se estiver desativado |

Em horários fixos:

```json
{
  "nome": "Manhã e fim de tarde", "tipo": "Horarios", "horarios": ["06:00", "18:00"],
  "dias": [1, 2, 3, 4, 5], "duracaoSegundos": 20,
  "soloIds": [], "setorIds": [2], "ativo": true, "pularSeNaoPrecisar": true
}
```

A cada tanto tempo, dentro de uma janela:

```json
{
  "nome": "Ciclo curto da Linha 2", "tipo": "Intervalo", "intervaloMinutos": 30,
  "janelaInicio": "06:00", "janelaFim": "20:00", "dias": [0, 1, 2, 3, 4, 5, 6],
  "duracaoSegundos": 8, "soloIds": [2], "setorIds": []
}
```

| Campo | Regra |
| --- | --- |
| `nome` | De 1 a 80 caracteres |
| `tipo` | `Horarios` ou `Intervalo` |
| `horarios` | De 1 a 24 horários `HH:mm`, para `Horarios` |
| `intervaloMinutos` | De 5 a 1440, para `Intervalo` |
| `janelaInicio`, `janelaFim` | `HH:mm`, opcionais. Sem os dois, vale o dia todo. O fim precisa ser depois do início |
| `dias` | Pelo menos um, de `0` (domingo) a `6` (sábado) |
| `duracaoSegundos` | De 1 a 300 |
| `soloIds`, `setorIds` | Pelo menos um alvo, somando os dois. Um solo sem irrigador é pulado |
| `ativo`, `pularSeNaoPrecisar` | Padrão `true` |

A resposta traz também `ultimaExecucaoEm` e `proximaExecucaoEm` (em UTC). `proximaExecucaoEm` é nula quando o agendamento está desativado.

## Previsão e configuração

`GET /api/previsao` devolve a previsão que a regra está usando agora, ou `503` se não houver nenhuma confiável:

```json
{
  "consultadaEm": "2026-12-19T16:12:33Z", "horas": 6, "chuvaMm": 5, "probabilidadeMaxima": 96,
  "porHora": [{ "em": "2026-12-19T16:00:00Z", "chuvaMm": 0.9, "probabilidade": 45, "nuvens": 90, "dia": true }]
}
```

`chuvaMm` e `probabilidadeMaxima` são das `horas` que a regra leva em conta. `porHora` traz o tempo de cada uma das próximas 35 horas, para o painel: `em` é o começo da hora (em UTC) e `nuvens`, a parte do céu coberta, em %. Um campo que o Open-Meteo não informou vem nulo.

`GET /api/configuracao` devolve os limites padrão, que valem para os solos sem limites próprios, e o que mais o painel mostra:

```json
{
  "irrigacao": {
    "umidadeMinima": 30, "umidadeCritica": 15, "umidadeMaxima": null,
    "umidadePorSegundo": 1.5, "folgaDaRega": 10, "regaMinimaSegundos": 5, "regaMaximaSegundos": 60, "limiteDiarioMinutos": 120,
    "esperaEntreRegasMinutos": 2, "leituraValidaPorMinutos": 2,
    "chuvaMinimaMm": 2, "probabilidadeMinima": 60, "intervaloDeAvaliacaoSegundos": 30
  },
  "ph": { "minimo": 5.5, "maximo": 6.5 },
  "culturas": [{ "nome": "Tomate", "umidade": { "minima": 34, "critica": 20, "maxima": 65 }, "ph": { "minimo": 5.8, "maximo": 6.8 } }],
  "duracaoMaximaSegundos": 300, "fusoHorario": "America/Sao_Paulo", "intervaloMinimoMinutos": 5
}
```

## Tempo real: `GET /api/eventos`

Um fluxo de [Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html). Cada evento tem um nome em `event:` e o objeto em `data:`.

| Evento | Conteúdo | Quando |
| --- | --- | --- |
| `leitura` | Uma leitura | Chegou uma leitura de sensor |
| `sensor` | O sensor inteiro | Mudou o status ou a última leitura |
| `irrigador` | O irrigador inteiro | Mudou o status ou o estado (ligado, desliga em) |
| `correcao` | Beta. `{"irrigadorId": "irrigador-04", "correcao": {...}}`, como em `/api/fazenda`. `correcao` nula: o solo deixou de corrigir | Mudou a situação da correção de pH |
| `decisao` | Uma decisão | A regra ou um agendamento decidiu |
| `comando` | Um comando | Foi criado ou mudou de estado |
| `previsao` | A previsão | O Open-Meteo trouxe uma nova |
| `agendamento` | Um agendamento | Rodou, e a próxima execução mudou |
| `cadastro` | `{"setor": 1}`, `{"solo": 1}`, `{"irrigador": "..."}`, `{"sensor": "..."}`, `{"agendamento": 2}` ou `{"aparelhoNovo": "..."}` | Algo foi criado, mudado ou removido. Quem ouve recarrega o cadastro |

```
event: comando
data: {"id":"8b4642d5-...","irrigadorId":"irrigador-01","acao":"Ligar","estado":"Confirmado",...}
```

Para ver o fluxo no terminal:

```powershell
curl.exe -N http://localhost:5080/api/eventos
```

O evento só sai depois de gravado no banco. O fluxo não guarda histórico: quem reconecta deve recarregar o estado pelos `GET` antes de voltar a ouvir, como o painel faz.
