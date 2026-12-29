# Contrato MQTT

Para entrar na fazenda, um aparelho precisa seguir este contrato. O simulador em `iot/simulador/simulador.cs` é a implementação de referência: cada irrigador e cada sensor tem a própria conexão, como aparelhos de verdade.

## Conexão

| Item | Valor |
| --- | --- |
| Broker | `mosquitto:1883` dentro do Docker, `localhost:1883` na máquina |
| Protocolo | MQTT 5 |
| Autenticação | Nenhuma no ambiente de desenvolvimento. A porta só é publicada em `127.0.0.1` |
| QoS | 1 ("pelo menos uma vez") em todas as mensagens |
| Ids | Letras, números, hífen e sublinhado, de 1 a 64 caracteres (`irrigador-01`, `sensor_a3`). Nada de `/`, `+` ou `#`, que quebrariam o tópico |

Todo aparelho deve:

1. Deixar um **Last Will** em `.../status` com o texto `offline`, retido e com QoS 1. Se a conexão cair sem aviso, o próprio broker avisa a API.
2. Logo depois de conectar, publicar `online` em `.../status`, retido.
3. Ao desligar de propósito, publicar `offline` em `.../status`, retido, antes de sair.

## Tópicos

| Tópico | Sentido | Retido | Conteúdo |
| --- | --- | --- | --- |
| `irrigacao/sensores/{id}/telemetria` | sensor → API | não | Uma leitura (JSON) |
| `irrigacao/sensores/{id}/status` | sensor → API | sim | `online` ou `offline` (texto puro) |
| `irrigacao/irrigadores/{id}/status` | irrigador → API | sim | `online` ou `offline` (texto puro) |
| `irrigacao/irrigadores/{id}/estado` | irrigador → API | sim | Se está regando e até quando (JSON) |
| `irrigacao/irrigadores/{id}/comando` | API → irrigador | não | Ligar ou desligar (JSON) |
| `irrigacao/irrigadores/{id}/comando/ack` | irrigador → API | não | A resposta a um comando (JSON) |

A API assina os cinco tópicos que chegam a ela com o curinga `+` no lugar do id. Mensagens em outros tópicos são ignoradas e registradas no log.

### Telemetria

```json
{
  "messageId": "c9320b64-a08d-4aca-95d5-41398629b5a6",
  "deviceId": "sensor-01",
  "timestamp": "2026-12-19T16:36:56.276Z",
  "umidadeSolo": 19.9,
  "temperatura": 18.3
}
```

| Campo | Tipo | Regra |
| --- | --- | --- |
| `messageId` | GUID | Gerado pelo aparelho, um por leitura. Uma leitura repetida com o mesmo `messageId` é descartada |
| `deviceId` | texto | Precisa ser igual ao `{id}` do tópico. Se não for, a mensagem é ignorada |
| `timestamp` | ISO 8601 | Quando o sensor **mediu**. Um aparelho que guardou leituras durante uma queda manda os horários originais |
| `umidadeSolo` | número | Em %, de 0 a 100. Só nos sensores de umidade |
| `ph` | número | De 0 a 14. Só nos sensores de pH, no lugar de `umidadeSolo` |
| `temperatura` | número | Em °C, de -20 a 60 |

Cada sensor mede uma coisa só: a mensagem traz `umidadeSolo` **ou** `ph`, nunca os dois. Um aparelho que meça os dois entra como dois sensores, cada um com o seu id.

Os outros campos são obrigatórios. Um campo faltando invalida a mensagem inteira; ele não vira zero.

Uma leitura fora das faixas, da grandeza que o sensor não mede, ou com horário mais de 5 min no futuro, é **gravada mesmo assim**, com o motivo em `motivoInvalida`. Ela fica fora da regra e das consultas, a não ser que se peça `?incluirInvalidas=true`. Assim dá para investigar um sensor com defeito.

### Estado do irrigador

```json
{ "ligado": true, "desligaEm": "2026-12-19T16:37:30Z", "timestamp": "2026-12-19T16:37:00Z" }
```

O irrigador publica o estado ao conectar, ao ligar e ao desligar, inclusive quando a rega termina sozinha. A mensagem é retida, então a API pode recebê-la de novo ao reconectar. Por isso, um estado com `timestamp` igual ou anterior ao último já visto é ignorado.

`desligaEm` é quando o irrigador vai desligar sozinho; é nulo quando ele está parado. Se o aviso de desligar se perder, a API considera o irrigador parado assim que passa de `desligaEm`.

### Comando

```json
{ "comandoId": "8b4642d5-8b88-4767-b165-293d95d543c6", "acao": "LIGAR", "duracaoSegundos": 10 }
```

| Campo | Valores |
| --- | --- |
| `comandoId` | GUID do comando. Um reenvio usa o mesmo id |
| `acao` | `LIGAR` ou `DESLIGAR` |
| `duracaoSegundos` | De 1 a 300 para `LIGAR`; `0` para `DESLIGAR` |

O aparelho **sempre** responde em `.../comando/ack`, inclusive a um comando repetido. Se o `comandoId` já foi visto, ele responde de novo, mas não repete a ação. Ligar um irrigador que já rega troca o fim da rega pelo novo.

### Resposta a um comando

```json
{ "comandoId": "8b4642d5-8b88-4767-b165-293d95d543c6", "sucesso": true, "erro": null }
```

Uma recusa leva o motivo em `erro`, por exemplo `"duracaoSegundos deve ficar entre 1 e 300"`. O painel mostra esse texto. Uma resposta que chega depois de a API desistir de esperar ainda vale. Veja [o caminho de um comando](regras.md#o-caminho-de-um-comando).

## Aparelhos novos e removidos

- **Novo:** um id que a API não conhece e manda qualquer mensagem é cadastrado sozinho, sem setor e sem associação. O tipo vem do tópico (`sensores` ou `irrigadores`), e o que um sensor mede vem da primeira leitura dele. Para entrar na média de um irrigador, um sensor novo precisa ser associado no painel, em Aparelhos.
- **Removido:** as mensagens de um aparelho removido são ignoradas. Cadastrar de novo o mesmo id pela API traz o aparelho de volta, com o histórico.
- **Mesmo id, outro tipo:** cadastrar pela API como irrigador um id que já é de um sensor, ou o contrário, é recusado com `409`.

## Para ver as mensagens

```powershell
docker compose exec mosquitto mosquitto_sub -v -t "irrigacao/#"
```

Para mandar um comando à mão, direto para o aparelho e sem passar pela API (o comando não fica no histórico):

```powershell
docker compose exec mosquitto mosquitto_pub -t "irrigacao/irrigadores/irrigador-01/comando" -m '{"comandoId":"teste-1","acao":"LIGAR","duracaoSegundos":5}'
```
