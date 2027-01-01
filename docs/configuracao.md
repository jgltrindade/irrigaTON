# Configuração

## Variáveis do `.env`

O Docker Compose lê o `.env` da raiz. Copie o `.env.example` e troque as senhas: o `.env` fica fora do Git.

| Variável | Padrão | O que faz |
| --- | --- | --- |
| `MYSQL_PASSWORD` | obrigatória | Senha do usuário `irrigaton` no MySQL, que a API usa |
| `MYSQL_ROOT_PASSWORD` | obrigatória | Senha do `root` do MySQL |
| `PAINEL_SENHA` | obrigatória | A senha para entrar no painel, com pelo menos 8 caracteres |
| `PAINEL_USUARIO` | `fazenda` | O usuário para entrar no painel |
| `MQTT_SENHA_API` | obrigatória | A senha da API no broker |
| `MQTT_SEGREDO_DOS_APARELHOS` | obrigatória | De onde sai a senha de cada aparelho. Trocar muda a senha de todos |
| `MQTT_APARELHOS` | vazio | Ids dos aparelhos de verdade, separados por vírgula, além dos simulados |
| `LEITURAS_DIAS` | `7` | Por quantos dias cada leitura fica guardada antes de virar média por hora. `0` guarda todas |
| `MYSQL_PORTA` | `3307` | Porta do MySQL na máquina. Não é 3306 para não brigar com um MySQL já instalado |
| `API_PORTA` | `5080` | Porta da API na máquina |
| `PAINEL_PORTA` | `8080` | Porta do painel na máquina |
| `DEMONSTRACAO` | `true` | Com o banco vazio, cadastra a fazenda de exemplo: Talhão Norte e Talhão Sul, 5 solos com um irrigador cada (três só com sensores de umidade, um com umidade e pH, e um só com pH) e 2 agendamentos |
| `MQTT_HOST` | `mosquitto` | Onde a API acha o broker. Mude para usar um broker de fora |
| `SIMULADOR_IRRIGADORES` | `5` | Quantos irrigadores o simulador cria |
| `SIMULADOR_SENSORES` | `2` | Quantos sensores de umidade na área de cada irrigador |
| `SIMULADOR_PH` | `4,5` | Em quais áreas há um sensor de pH. Vazio para nenhuma |
| `SIMULADOR_SEM_UMIDADE` | `5` | Quais áreas ficam sem sensores de umidade. Vazio para nenhuma |
| `SIMULADOR_CORRETOR` | `4,5` | Quais irrigadores têm corretor de pH no cano (beta). Vazio para nenhum |
| `SIMULADOR_PH_DO_SOLO` | vazio | O pH natural da terra, para ver a correção trabalhar: `7.4`, por exemplo. Vazio sorteia um por área |
| `SIMULADOR_UMIDADE` | `45` | Umidade inicial do solo, em % |
| `SIMULADOR_INTERVALO` | `5` | Segundos entre as leituras |
| `SIMULADOR_FALHAS` | `0.05` | Chance de falha por leitura, de 0 a 1 |

Sem uma das obrigatórias, o Compose para e diz qual falta.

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
| `ClientId` | `irrigaton-api` | Identifica a sessão persistente num broker de fora. O do projeto usa o nome do usuário no lugar: duas APIs com o mesmo usuário derrubam uma à outra |
| `Usuario` | `api` | O usuário da API no broker |
| `Senha` | não fica no arquivo | No Docker, vem da `MQTT_SENHA_API`. Fora dele, do *user-secrets* |

### `Acesso`

Quem entra no painel. Sem uma senha de pelo menos 8 caracteres, a API não inicia.

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `Usuario` | `fazenda` | |
| `Senha` | não fica no arquivo | No Docker, vem da `PAINEL_SENHA`. Fora dele, do *user-secrets* |
| `DiasDeSessao` | `14` | Quanto dura uma sessão sem uso |
| `PastaDasChaves` | a do ASP.NET (`/chaves` no Docker) | Onde ficam as chaves que cifram a sessão. Sem elas, todo mundo entra de novo |

### `Leituras`

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `DiasDeDetalhe` | `7` | Depois disso, contando de quando a leitura chegou, só ficam as médias por hora. `0` guarda tudo |
| `LimparACadaMinutos` | `60` | De quanto em quanto tempo a limpeza roda. Também roda quando a API inicia |

### `Irrigacao`

Os limites da regra automática. Os de umidade são o padrão: um solo pode definir os dele no Cadastro. O painel lê os mesmos valores por `GET /api/configuracao`.

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `UmidadeMinima` | `30` | Em %. Daqui para cima, o solo está bom e não rega |
| `UmidadeCritica` | `15` | Em %. Daqui para baixo, rega sem olhar a previsão |
| `UmidadeMaxima` | não tem | Em %. Daqui para cima, o painel avisa. A regra não usa |
| `UmidadePorSegundo` | `1.5` | Quantos pontos de umidade cada segundo de água soma. É daí que sai a duração da rega. O padrão é o do simulador |
| `FolgaDaRega` | `10` | Em pontos de umidade. A rega busca a mínima do solo mais esta folga |
| `RegaMinimaSegundos` | `5` | A menor rega da regra |
| `RegaMaximaSegundos` | `60` | A maior rega da regra de uma vez só |
| `LimiteDiarioMinutos` | `120` | Quanto cada solo pode regar por dia até a regra parar. Um solo pode definir o dele. `0` desliga |
| `EsperaEntreRegasMinutos` | `2` | Depois de ligar, quanto esperar até avaliar de novo |
| `LeituraValidaPorMinutos` | `2` | Uma leitura mais velha que isso fica fora da média |
| `ChuvaMinimaMm` | `2` | Chuva prevista que faz adiar a rega |
| `ProbabilidadeMinima` | `60` | Em %. Chance mínima de chuva para adiar |
| `IntervaloDeAvaliacaoSegundos` | `30` | De quanto em quanto tempo a regra roda |

> **Vindo de uma versão com `DuracaoDaRegaSegundos`?** Essa opção saiu: agora a duração é calculada. Se você tinha `Irrigacao__DuracaoDaRegaSegundos` em algum lugar, pode apagar, porque ela não faz mais nada. Para regas de tempo fixo, iguale `RegaMinimaSegundos` e `RegaMaximaSegundos`.

### `Culturas`

As culturas prontas do Cadastro, com os limites que cada uma preenche. Mudar a lista não muda os solos já cadastrados. O painel desenha a planta de cada uma no cubo do solo; uma cultura nova, sem desenho em `plantas.ts`, aparece como uma muda. Os valores do projeto são pontos de partida: confirme com quem entende do seu solo e da sua cultura.

```json
{ "Nome": "Tomate", "Umidade": { "Minima": 34, "Critica": 20, "Maxima": 65 }, "Ph": { "Minimo": 5.8, "Maximo": 6.8 } }
```

### `Ph`

A faixa boa do pH, para os solos que não definiram a deles. Muda os avisos do painel e a [correção de pH](regras.md#correção-de-ph-beta); a regra não usa.

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `Minimo` | `5.5` | Abaixo disto, o pH está baixo |
| `Maximo` | `6.5` | Acima disto, o pH está alto |

### `CorrecaoDePh`

O ritmo da correção de pH (beta). Quem liga a correção, e com que distância da faixa, é cada solo, no Cadastro.

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `EsperaMinutos` | `5` | Depois de uma correção, quanto esperar até poder fazer outra |
| `MediaMinutos` | `5` | De quantos minutos é o pH médio que decide |

Os padrões são os do simulador. Numa fazenda de verdade, use horas: `CorrecaoDePh__EsperaMinutos=720` e `CorrecaoDePh__MediaMinutos=60` são um começo prudente.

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
| `HorasAFrente` | `6` | Quantas horas de chuva a regra leva em conta. O painel mostra mais, sem depender disso |
| `AtualizarACadaMinutos` | `30` | O intervalo mínimo entre consultas |
| `ValidaPorHoras` | `3` | Por quanto tempo a última previsão vale se o Open-Meteo falhar |

### Outras

| Opção | Padrão | O que faz |
| --- | --- | --- |
| `AplicarMigracoes` | `false` (`true` no Docker) | Aplica as migrações ao iniciar. Em desenvolvimento, aplica sempre |
| `Demonstracao:Semear` | `false` (no Docker, vem de `DEMONSTRACAO`) | Cadastra a fazenda de exemplo se o banco estiver vazio |

## Broker

Fica em `iot/mosquitto/`:

| Arquivo | O que faz |
| --- | --- |
| `mosquitto.conf` | Recusa conexões sem senha e guarda as mensagens em disco (`persistence true`), num volume do Docker |
| `permissoes.acl` | Quem publica e quem recebe em cada tópico |
| `entrada.sh` | Gera o arquivo de senhas a cada início, a partir do `.env`, e inicia o broker |

O broker conhece os aparelhos do simulador (pela quantidade do `.env`) e os de `MQTT_APARELHOS`. Depois de mudar o `.env`, rode `docker compose up -d` para ele ler de novo.

A porta só é publicada em `127.0.0.1` e a conexão não é cifrada. Num ambiente exposto, ligue o TLS no broker, para as senhas não passarem abertas pela rede.

## Volumes

| Volume | Conteúdo |
| --- | --- |
| `irrigaton_mysql-dados` | O banco |
| `irrigaton_api-chaves` | As chaves que cifram as sessões do painel |
| `irrigaton_mosquitto-dados` | As mensagens guardadas pelo broker, como as da sessão da API |

Para começar do zero, apagando os dados: `docker compose down -v`.
