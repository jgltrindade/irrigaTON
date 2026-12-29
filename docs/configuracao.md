# Configuração

## Variáveis do `.env`

O Docker Compose lê o `.env` da raiz. Copie o `.env.example` e troque as senhas: o `.env` fica fora do Git.

| Variável | Padrão | O que faz |
| --- | --- | --- |
| `MYSQL_PASSWORD` | obrigatória | Senha do usuário `irrigaton` no MySQL, que a API usa |
| `MYSQL_ROOT_PASSWORD` | obrigatória | Senha do `root` do MySQL |
| `MYSQL_PORTA` | `3307` | Porta do MySQL na máquina. Não é 3306 para não brigar com um MySQL já instalado |
| `API_PORTA` | `5080` | Porta da API na máquina |
| `PAINEL_PORTA` | `8080` | Porta do painel na máquina |
| `DEMONSTRACAO` | `true` | Com o banco vazio, cadastra a fazenda de exemplo: Talhão Norte e Talhão Sul, 5 solos com um irrigador cada (três só com sensores de umidade, um com umidade e pH, e um só com pH) e 2 agendamentos |
| `MQTT_HOST` | `mosquitto` | Onde a API acha o broker. Mude para usar um broker de fora |
| `SIMULADOR_IRRIGADORES` | `5` | Quantos irrigadores o simulador cria |
| `SIMULADOR_SENSORES` | `2` | Quantos sensores de umidade na área de cada irrigador |
| `SIMULADOR_PH` | `4,5` | Em quais áreas há um sensor de pH. Vazio para nenhuma |
| `SIMULADOR_SEM_UMIDADE` | `5` | Quais áreas ficam sem sensores de umidade. Vazio para nenhuma |
| `SIMULADOR_UMIDADE` | `45` | Umidade inicial do solo, em % |
| `SIMULADOR_INTERVALO` | `5` | Segundos entre as leituras |
| `SIMULADOR_FALHAS` | `0.05` | Chance de falha por leitura, de 0 a 1 |

Sem `MYSQL_PASSWORD` ou `MYSQL_ROOT_PASSWORD`, o Compose para e avisa para copiar o `.env.example`.

As falhas do simulador são de propósito: leitura duplicada, leitura absurda, leitura atrasada e queda de conexão. Elas mostram como a API se defende. Use `SIMULADOR_FALHAS=0` para uma demonstração sem sustos.

## `appsettings.json` da API

Cada opção pode ser trocada por variável de ambiente, com `__` no lugar de `:` (por exemplo, `Irrigacao__UmidadeMinima=25`), sem precisar mexer no arquivo.

### `ConnectionStrings:MySql`

Não fica no arquivo, porque leva a senha. No Docker, o Compose monta a connection string com a `MYSQL_PASSWORD`. Fora do Docker, guarde com o *user-secrets*. Veja [Desenvolvimento](desenvolvimento.md#api-fora-do-docker).

### `Mqtt`

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `Host` | `localhost` | Endereço do broker. No Docker vale `mosquitto` |
| `Porta` | `1883` | |
| `ClientId` | `irrigaton-api` | Identifica a sessão persistente no broker. Duas APIs com o mesmo id derrubam uma à outra |

### `Irrigacao`

Os limites da regra automática. Os de umidade são o padrão: um solo pode definir os dele no Cadastro. O painel lê os mesmos valores por `GET /api/configuracao`.

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `UmidadeMinima` | `30` | Em %. Daqui para cima, o solo está bom e não rega |
| `UmidadeCritica` | `15` | Em %. Daqui para baixo, rega sem olhar a previsão |
| `UmidadeMaxima` | não tem | Em %. Daqui para cima, o painel avisa. A regra não usa |
| `DuracaoDaRegaSegundos` | `10` | Quanto dura uma rega da regra. Também é a primeira duração pronta no painel |
| `EsperaEntreRegasMinutos` | `2` | Depois de ligar, quanto esperar até avaliar de novo |
| `LeituraValidaPorMinutos` | `2` | Uma leitura mais velha que isso fica fora da média |
| `ChuvaMinimaMm` | `2` | Chuva prevista que faz adiar a rega |
| `ProbabilidadeMinima` | `60` | Em %. Chance mínima de chuva para adiar |
| `IntervaloDeAvaliacaoSegundos` | `30` | De quanto em quanto tempo a regra roda |

### `Ph`

A faixa boa do pH, para os solos que não definiram a deles. Só muda os avisos do painel; a regra não usa.

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `Minimo` | `5.5` | Abaixo disto, o pH está baixo |
| `Maximo` | `6.5` | Acima disto, o pH está alto |

### `Comandos`

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `EsperaPorRespostaSegundos` | `10` | Quanto esperar a confirmação antes de reenviar |
| `MaxTentativas` | `3` | Quantos envios no máximo |
| `ValidadeSegundos` | `60` | Depois disso, o comando não é mais enviado |
| `IntervaloDoDespachanteMs` | `1000` | De quanto em quanto tempo o despachante procura pendentes |

### `Agendamentos`

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `FusoHorario` | `America/Sao_Paulo` | O fuso da fazenda, em que os horários são lidos e mostrados |
| `ToleranciaDeAtrasoMinutos` | `5` | Uma rodada mais atrasada que isso é registrada como perdida |
| `VerificarACadaSegundos` | `10` | De quanto em quanto tempo o executor procura agendamentos vencidos |

### `Previsao`

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `Url` | `https://api.open-meteo.com/v1/forecast` | |
| `Latitude`, `Longitude` | `-23.55`, `-46.63` | O local da fazenda (São Paulo) |
| `HorasAFrente` | `6` | O horizonte da previsão |
| `AtualizarACadaMinutos` | `30` | O intervalo mínimo entre consultas |
| `ValidaPorHoras` | `3` | Por quanto tempo a última previsão vale se o Open-Meteo falhar |

### Outras

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `AplicarMigracoes` | `false` (`true` no Docker) | Aplica as migrações ao iniciar. Em desenvolvimento, aplica sempre |
| `Demonstracao:Semear` | `false` (no Docker, vem de `DEMONSTRACAO`) | Cadastra a fazenda de exemplo se o banco estiver vazio |

## Broker

O `iot/mosquitto/mosquitto.conf` é de desenvolvimento: aceita conexões sem senha e guarda as mensagens em disco (`persistence true`), num volume do Docker. A porta só é publicada em `127.0.0.1`. Num ambiente exposto, ligue usuário e senha (ou certificados) no broker e passe as credenciais para a API e para os aparelhos.

## Volumes

| Volume | Conteúdo |
| --- | --- |
| `irrigaton_mysql-dados` | O banco |
| `irrigaton_mosquitto-dados` | As mensagens guardadas pelo broker, como as da sessão da API |

Para começar do zero, apagando os dados: `docker compose down -v`.
