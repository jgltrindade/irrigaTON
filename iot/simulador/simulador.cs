#:package MQTTnet@5.*
#:property PublishAot=false

// Simulador de uma fazenda: irrigadores, cada um molhando uma área onde ficam sensores de umidade, de pH ou dos dois.
// Cada aparelho tem a própria conexão MQTT e o próprio Last Will, como aparelhos de verdade.
//
// Requisitos: .NET SDK 10+, um broker MQTT em localhost:1883 e, na variável MQTT_SEGREDO_DOS_APARELHOS,
// o mesmo segredo do broker. Cada aparelho entra com o próprio id e a própria senha, tirada desse segredo.
//   dotnet run simulador.cs
//   dotnet run simulador.cs -- --irrigadores 6 --sensores 3 --umidade 35 --intervalo 2 --falhas 0.1
//   dotnet run simulador.cs -- --irrigadores 3 --ph 2,3 --sem-umidade 3   (só umidade, os dois, só pH)
//   dotnet run simulador.cs -- --ph-do-solo 7.4 --corretor 4   (terra alcalina, e só o irrigador 4 com corretor)
//
// Ids: irrigador-01, irrigador-02... sensor-01, sensor-02... (umidade) e ph-01, ph-02... (pH)
// Na área do irrigador 1 ficam os primeiros sensores (com --sensores 2: sensor-01 e sensor-02), e assim por diante.
// O sensor de pH leva o número do irrigador da área: ph-04 fica na do irrigador-04.
// A API não sabe disso: quem diz o que está em cada solo é o cadastro.
//
// Tópicos:
//   irrigacao/sensores/{id}/telemetria       sensor -> backend   leituras
//   irrigacao/sensores/{id}/status           sensor -> backend   "online" ou "offline" (retido)
//   irrigacao/irrigadores/{id}/status        irrigador -> backend
//   irrigacao/irrigadores/{id}/estado        irrigador -> backend   {"ligado":true,"desligaEm":"...","timestamp":"..."} (retido)
//   irrigacao/irrigadores/{id}/comando       backend -> irrigador   {"comandoId":"abc","acao":"LIGAR","duracaoSegundos":10}
//   irrigacao/irrigadores/{id}/comando/ack   irrigador -> backend   confirmação do comando
//
// Correção de pH (beta): um LIGAR com "correcaoDePh":"BAIXAR" ou "SUBIR" pede corretor na água. O irrigador que tem
// corretor dosa e repete o campo na confirmação. O que não tem rega só com água e não repete.

using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using MQTTnet;
using MQTTnet.Formatter;
using MQTTnet.Protocol;

if (Environment.GetEnvironmentVariable("MQTT_SEGREDO_DOS_APARELHOS") is not { Length: > 0 } segredo)
{
    Console.Error.WriteLine("Falta a variável MQTT_SEGREDO_DOS_APARELHOS, a mesma do .env que o broker usa.");
    return 1;
}

var config = new Configuracao(
    Segredo: segredo,
    Host: Arg("host", "localhost"),
    Porta: int.Parse(Arg("porta", "1883")),
    Intervalo: TimeSpan.FromSeconds(Numero("intervalo", 5)),
    ChanceDeFalha: Numero("falhas", 0.05)); // 0 desliga as falhas, 1 falha sempre

var irrigadores = (int)Numero("irrigadores", 5);
var sensoresPorIrrigador = (int)Numero("sensores", 2);
var comPh = Lista("ph", "4,5");                // em quais áreas há um sensor de pH
var semUmidade = Lista("sem-umidade", "5");    // e em quais não há sensor de umidade
var comCorretor = Lista("corretor", "4,5");    // em quais o irrigador tem corretor de pH no cano
var umidadeInicial = Numero("umidade", 45);
var phDoSolo = Arg("ph-do-solo", "");          // o mesmo em todas as áreas; vazio sorteia um para cada

using var cts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

// Cada área seca num ritmo: sol, tipo de solo, inclinação...
var aparelhos = new List<Aparelho>();
var areas = new List<(Irrigador Irrigador, Area Area, List<Sensor> Sensores)>();
for (var i = 1; i <= irrigadores; i++)
{
    var area = new Area(umidadeInicial + Random.Shared.Next(-8, 9), secagem: 0.7 + Random.Shared.NextDouble() * 0.7,
        ph: phDoSolo == "" ? 5.2 + Random.Shared.NextDouble() * 1.6 : double.Parse(phDoSolo, CultureInfo.InvariantCulture));
    var irrigador = new Irrigador($"irrigador-{i:00}", area, comCorretor.Contains(i), config);
    var sensores = new List<Sensor>();
    if (!semUmidade.Contains(i))
        sensores.AddRange(Enumerable.Range((i - 1) * sensoresPorIrrigador + 1, sensoresPorIrrigador)
            .Select(s => new SensorDeUmidade($"sensor-{s:00}", area, config)));
    if (comPh.Contains(i)) sensores.Add(new SensorDePh($"ph-{i:00}", area, config));
    areas.Add((irrigador, area, sensores));
    aparelhos.Add(irrigador);
    aparelhos.AddRange(sensores);
}

Log.Escrever("fazenda", $"{irrigadores} irrigadores e {areas.Sum(a => a.Sensores.Count)} sensores, uma leitura a cada " +
    $"{config.Intervalo.TotalSeconds}s, {config.ChanceDeFalha:P0} de falhas");
foreach (var (irrigador, _, sensores) in areas)
    Log.Escrever("fazenda", $"  área do {irrigador.Id}: {(sensores.Count == 0 ? "sem sensores" : string.Join(", ", sensores.Select(s => s.Id)))}");

var resumo = Task.Run(async () =>
{
    // Um retrato da fazenda a cada 30 s, em vez de uma linha por leitura
    while (!cts.IsCancellationRequested)
    {
        await Task.Delay(TimeSpan.FromSeconds(30), cts.Token);
        foreach (var (irrigador, area, _) in areas)
            Log.Escrever(irrigador.Id, $"área com {area.Umidade:0.0}% e pH {area.Ph:0.0} {(area.BombaLigada ? "(regando)" : "")}");
    }
});

try
{
    await Task.WhenAll(aparelhos.Select(a => a.RodarAsync(cts.Token)).Append(resumo));
}
catch (Exception) when (cts.IsCancellationRequested) { }

await Task.WhenAll(aparelhos.Select(a => a.DespedirAsync()));
Log.Escrever("fazenda", "Encerrado");
return 0;

string Arg(string nome, string padrao)
{
    var i = Array.IndexOf(args, $"--{nome}");
    return i >= 0 && i + 1 < args.Length ? args[i + 1] : padrao;
}

double Numero(string nome, double padrao) =>
    double.Parse(Arg(nome, padrao.ToString(CultureInfo.InvariantCulture)), CultureInfo.InvariantCulture);

// "4,5" vira os números 4 e 5; vazio não escolhe nenhum
HashSet<int> Lista(string nome, string padrao) =>
    [.. Arg(nome, padrao).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(int.Parse)];

record Configuracao(string Segredo, string Host, int Porta, TimeSpan Intervalo, double ChanceDeFalha);

// Cada sensor manda só o campo do que mede
record Leitura(
    Guid MessageId, string DeviceId, DateTimeOffset Timestamp,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? UmidadeSolo,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Ph,
    double Temperatura);
record Estado(bool Ligado, DateTimeOffset? DesligaEm, DateTimeOffset Timestamp);
record Comando(string? ComandoId, string? Acao, int DuracaoSegundos, string? CorrecaoDePh = null);
record Ack(
    string ComandoId, bool Sucesso, string? Erro,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? CorrecaoDePh = null);

static class Log
{
    private static readonly Lock Trava = new();

    public static void Escrever(string quem, string texto)
    {
        lock (Trava) Console.WriteLine($"{DateTime.Now:HH:mm:ss}  {quem,-13} {texto}");
    }
}

/// <summary>O que todo aparelho faz: conectar, avisar que está online, deixar o Last Will e cair de vez em quando.</summary>
abstract class Aparelho(string id, string tipo, Configuracao config)
{
    protected static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public string Id { get; } = id;
    protected Configuracao Config { get; } = config;
    protected IMqttClient Cliente { get; } = new MqttClientFactory().CreateMqttClient();
    protected string Prefixo { get; } = $"irrigacao/{tipo}/{id}";

    private DateTimeOffset semConexaoAte = DateTimeOffset.MinValue;

    public abstract Task RodarAsync(CancellationToken ct);

    /// <summary>Chamado logo depois de conectar: assinar tópicos, publicar o estado...</summary>
    protected virtual Task AoConectarAsync(CancellationToken ct) => Task.CompletedTask;

    protected async Task<bool> ConectarAsync(CancellationToken ct)
    {
        if (DateTimeOffset.UtcNow < semConexaoAte) return false;
        if (Cliente.IsConnected) return true;

        // Se a conexão cair sem aviso, o próprio broker publica "offline" (Last Will).
        var opcoes = new MqttClientOptionsBuilder()
            .WithProtocolVersion(MqttProtocolVersion.V500)
            .WithClientId(Id)
            .WithTcpServer(Config.Host, Config.Porta)
            .WithCredentials(Id, Senha())
            .WithWillTopic($"{Prefixo}/status")
            .WithWillPayload("offline")
            .WithWillRetain()
            .WithWillQualityOfServiceLevel(MqttQualityOfServiceLevel.AtLeastOnce)
            .Build();

        try
        {
            var resposta = await Cliente.ConnectAsync(opcoes, ct);
            if (resposta.ResultCode != MqttClientConnectResultCode.Success)
                throw new InvalidOperationException($"o broker recusou a conexão ({resposta.ResultCode})");
            await AoConectarAsync(ct);
            await PublicarAsync("status", "online", ct, reter: true);
            Log.Escrever(Id, "conectado ao broker");
            return true;
        }
        catch (Exception erro) when (!ct.IsCancellationRequested)
        {
            Log.Escrever(Id, $"não conectou em {Config.Host}:{Config.Porta}: {erro.Message}");
            return false;
        }
    }

    /// <summary>A mesma conta do iot/mosquitto/entrada.sh. Num aparelho de verdade, a senha já viria gravada nele.</summary>
    private string Senha() =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes($"{Config.Segredo}:{Id}")))[..32];

    /// <summary>Uma queda de conexão de verdade: o broker publica o Last Will.</summary>
    protected async Task CairAsync()
    {
        Log.Escrever(Id, "FALHA: conexão perdida");
        semConexaoAte = DateTimeOffset.UtcNow + Config.Intervalo * 3;
        await Cliente.DisconnectAsync(new MqttClientDisconnectOptionsBuilder()
            .WithReason(MqttClientDisconnectOptionsReason.DisconnectWithWillMessage)
            .Build());
    }

    protected bool Falhar() => Random.Shared.NextDouble() < Config.ChanceDeFalha;

    protected Task PublicarAsync(string topico, string conteudo, CancellationToken ct, bool reter = false) =>
        Cliente.PublishStringAsync($"{Prefixo}/{topico}", conteudo, MqttQualityOfServiceLevel.AtLeastOnce, reter, ct);

    public async Task DespedirAsync()
    {
        if (!Cliente.IsConnected) return;
        try
        {
            // O token já foi cancelado pelo Ctrl+C, então a despedida não o usa.
            await Cliente.PublishStringAsync($"{Prefixo}/status", "offline", MqttQualityOfServiceLevel.AtLeastOnce, retain: true);
            await Cliente.DisconnectAsync();
        }
        catch (Exception) { /* saindo de qualquer jeito */ }
    }

    /// <summary>Espera um tempo aleatório antes de começar, para os aparelhos não falarem todos juntos.</summary>
    protected Task EspalharAsync(CancellationToken ct) =>
        Task.Delay(TimeSpan.FromMilliseconds(Random.Shared.NextDouble() * Config.Intervalo.TotalMilliseconds), ct);
}

/// <summary>Mede a umidade do solo da área onde está. Cada sensor tem um pequeno desvio próprio.</summary>
class SensorDeUmidade(string id, Area area, Configuracao config) : Sensor(id, config)
{
    private readonly double desvio = Random.Shared.NextDouble() * 5 - 2.5;

    protected override Leitura Medir(Leitura vazia, double ruido) =>
        vazia with { UmidadeSolo = Math.Round(Math.Clamp(area.Umidade + desvio + ruido, 0, 100), 1) };

    protected override Leitura Estragar(Leitura leitura) =>
        leitura with { UmidadeSolo = Random.Shared.Next(2) == 0 ? -40 : 999 };
}

/// <summary>Mede o pH do solo da área onde está. Não depende de haver um sensor de umidade por perto.</summary>
class SensorDePh(string id, Area area, Configuracao config) : Sensor(id, config)
{
    private readonly double desvio = Random.Shared.NextDouble() * 0.2 - 0.1;

    protected override Leitura Medir(Leitura vazia, double ruido) =>
        vazia with { Ph = Math.Round(Math.Clamp(area.Ph + desvio + ruido * 0.06, 0, 14), 2) };

    protected override Leitura Estragar(Leitura leitura) =>
        leitura with { Ph = Random.Shared.Next(2) == 0 ? -3 : 25 };
}

/// <summary>O que todo sensor faz: medir de tempos em tempos, guardar o que não conseguiu enviar e falhar às vezes.</summary>
abstract class Sensor(string id, Configuracao config) : Aparelho(id, "sensores", config)
{
    private readonly Queue<Leitura> pendentes = new(); // leituras feitas sem conexão

    /// <summary>Preenche a leitura com o que este sensor mede.</summary>
    /// <param name="ruido">De -0,5 a 0,5.</param>
    protected abstract Leitura Medir(Leitura vazia, double ruido);

    /// <summary>A mesma leitura com um valor impossível, como a de um sensor com defeito.</summary>
    protected abstract Leitura Estragar(Leitura leitura);

    public override async Task RodarAsync(CancellationToken ct)
    {
        await EspalharAsync(ct);

        while (!ct.IsCancellationRequested)
        {
            var leitura = Ler();

            if (await ConectarAsync(ct))
            {
                try { await EnviarAsync(leitura, ct); }
                catch (Exception erro) when (!ct.IsCancellationRequested)
                {
                    Log.Escrever(Id, $"falha no envio: {erro.Message}");
                    pendentes.Enqueue(leitura);
                }
            }
            else
            {
                pendentes.Enqueue(leitura);
                if (pendentes.Count > 500) pendentes.Dequeue(); // memória limitada, como num aparelho real
            }

            await Task.Delay(Config.Intervalo, ct);
        }
    }

    private Leitura Ler()
    {
        var ruido = Random.Shared.NextDouble() - 0.5;
        var agora = DateTimeOffset.UtcNow;
        return Medir(new Leitura(Guid.NewGuid(), Id, agora, null, null, Math.Round(Area.Temperatura(agora) + ruido, 1)), ruido);
    }

    private async Task EnviarAsync(Leitura leitura, CancellationToken ct)
    {
        // Primeiro as leituras guardadas, com o horário original delas.
        if (pendentes.Count > 0) Log.Escrever(Id, $"reenviando {pendentes.Count} leitura(s) guardada(s)");
        while (pendentes.TryPeek(out var antiga))
        {
            await PublicarAsync("telemetria", JsonSerializer.Serialize(antiga, Json), ct);
            pendentes.Dequeue();
        }

        if (!Falhar())
        {
            await PublicarAsync("telemetria", JsonSerializer.Serialize(leitura, Json), ct);
            return;
        }

        switch (Random.Shared.Next(3))
        {
            case 0:
                Log.Escrever(Id, "FALHA: mensagem duplicada (mesmo messageId)");
                await PublicarAsync("telemetria", JsonSerializer.Serialize(leitura, Json), ct);
                await PublicarAsync("telemetria", JsonSerializer.Serialize(leitura, Json), ct);
                break;

            case 1:
                Log.Escrever(Id, "FALHA: leitura absurda");
                await PublicarAsync("telemetria", JsonSerializer.Serialize(Estragar(leitura), Json), ct);
                break;

            default:
                pendentes.Enqueue(leitura);
                await CairAsync();
                break;
        }
    }
}

/// <summary>Liga e desliga a água da área. Avisa o estado sempre que muda, inclusive quando desliga sozinho.</summary>
class Irrigador(string id, Area area, bool temCorretor, Configuracao config) : Aparelho(id, "irrigadores", config)
{
    private readonly Dictionary<string, Ack> respostas = []; // comandos já executados
    private bool ligadoAvisado;

    public override async Task RodarAsync(CancellationToken ct)
    {
        Cliente.ApplicationMessageReceivedAsync += e => ReceberComandoAsync(e.ApplicationMessage.ConvertPayloadToString(), ct);
        await EspalharAsync(ct);

        var proximaChanceDeCair = DateTimeOffset.UtcNow + Config.Intervalo;
        while (!ct.IsCancellationRequested)
        {
            if (await ConectarAsync(ct))
            {
                // O fim da rega acontece aqui, sem comando: o irrigador avisa que desligou
                if (ligadoAvisado && !area.BombaLigada) await AvisarEstadoAsync(ct);

                if (DateTimeOffset.UtcNow >= proximaChanceDeCair)
                {
                    proximaChanceDeCair = DateTimeOffset.UtcNow + Config.Intervalo;
                    if (Falhar() && Random.Shared.Next(3) == 0) await CairAsync();
                }
            }

            await Task.Delay(TimeSpan.FromSeconds(1), ct);
        }
    }

    protected override async Task AoConectarAsync(CancellationToken ct)
    {
        await Cliente.SubscribeAsync($"{Prefixo}/comando", MqttQualityOfServiceLevel.AtLeastOnce, ct);
        await AvisarEstadoAsync(ct);
    }

    private async Task ReceberComandoAsync(string? texto, CancellationToken ct)
    {
        try
        {
            var comando = JsonSerializer.Deserialize<Comando>(texto ?? "", Json);
            if (string.IsNullOrWhiteSpace(comando?.ComandoId))
            {
                Log.Escrever(Id, "comando sem comandoId, ignorado");
                return;
            }

            // O MQTT pode entregar a mesma mensagem duas vezes: responde, mas não repete a ação.
            if (!respostas.TryGetValue(comando.ComandoId, out var ack))
            {
                ack = Executar(comando);
                respostas[comando.ComandoId] = ack;
                if (ack.Sucesso) await AvisarEstadoAsync(ct);
            }
            else Log.Escrever(Id, $"comando {comando.ComandoId} repetido, só reenviando a confirmação");

            await PublicarAsync("comando/ack", JsonSerializer.Serialize(ack, Json), ct);
        }
        catch (JsonException)
        {
            Log.Escrever(Id, $"comando inválido, ignorado: {texto}");
        }
        catch (Exception erro) when (!ct.IsCancellationRequested)
        {
            Log.Escrever(Id, $"falha ao confirmar o comando: {erro.Message}");
        }
    }

    private Ack Executar(Comando comando)
    {
        switch (comando.Acao?.ToUpperInvariant())
        {
            case "LIGAR" when comando.DuracaoSegundos is > 0 and <= 300:
                var correcao = temCorretor && comando.CorrecaoDePh is "BAIXAR" or "SUBIR" ? comando.CorrecaoDePh : null;
                area.Ligar(TimeSpan.FromSeconds(comando.DuracaoSegundos), correcao);
                Log.Escrever(Id, $"regando por {comando.DuracaoSegundos}s" + (correcao, comando.CorrecaoDePh) switch
                {
                    (not null, _) => correcao == "BAIXAR" ? ", baixando o pH" : ", subindo o pH",
                    (null, not null) => ", só com água: não tenho corretor de pH",
                    _ => ""
                });
                return new Ack(comando.ComandoId!, true, null, correcao);

            case "LIGAR":
                Log.Escrever(Id, "comando recusado: duração fora do limite");
                return new Ack(comando.ComandoId!, false, "duracaoSegundos deve ficar entre 1 e 300");

            case "DESLIGAR":
                area.Desligar();
                Log.Escrever(Id, "desligado");
                return new Ack(comando.ComandoId!, true, null);

            default:
                Log.Escrever(Id, $"comando recusado: ação '{comando.Acao}' desconhecida");
                return new Ack(comando.ComandoId!, false, "acao deve ser LIGAR ou DESLIGAR");
        }
    }

    private async Task AvisarEstadoAsync(CancellationToken ct)
    {
        var ligado = area.BombaLigada;
        var estado = new Estado(ligado, ligado ? area.DesligaEm : null, DateTimeOffset.UtcNow);
        await PublicarAsync("estado", JsonSerializer.Serialize(estado, Json), ct, reter: true);
        ligadoAvisado = ligado;
    }
}

/// <summary>Física simplificada e acelerada: o solo seca em minutos, não em dias.</summary>
class Area(double umidade, double secagem, double ph)
{
    const double SecagemPorSegundo = 0.05; // a 25 °C; mais calor seca mais rápido
    const double RegaPorSegundo = 1.5;

    // A água puxa o pH um pouco na direção do dela, e o solo volta devagar para o que era
    const double PhDaAgua = 7;
    const double PuxaoDaRega = 0.004;
    const double VoltaDoSolo = 0.002;

    // Com corretor, a água vem ácida ou alcalina, e muda um pouco o próprio solo: por isso a correção dura
    const double PhParaBaixar = 5;
    const double PhParaSubir = 8.4;
    const double MudancaDoSolo = 0.05;

    double phDoSolo = ph;
    double phAgora = ph;

    readonly Lock trava = new();
    DateTimeOffset ultimaAtualizacao = DateTimeOffset.UtcNow;
    DateTimeOffset bombaAte = DateTimeOffset.MinValue;
    string? corrigindo;

    public double Umidade
    {
        get { lock (trava) { Atualizar(); return umidade; } }
    }

    public double Ph
    {
        get { lock (trava) { Atualizar(); return phAgora; } }
    }

    public bool BombaLigada => DateTimeOffset.UtcNow < bombaAte;
    public DateTimeOffset DesligaEm => bombaAte;

    /// <param name="correcao">"BAIXAR", "SUBIR" ou nulo, para regar só com água.</param>
    public void Ligar(TimeSpan duracao, string? correcao)
    {
        lock (trava) { Atualizar(); bombaAte = DateTimeOffset.UtcNow + duracao; corrigindo = correcao; }
    }

    public void Desligar()
    {
        lock (trava) { Atualizar(); bombaAte = DateTimeOffset.MinValue; }
    }

    void Atualizar()
    {
        var agora = DateTimeOffset.UtcNow;
        var segundos = (agora - ultimaAtualizacao).TotalSeconds;
        // A bomba desliga sozinha: conta só o tempo em que ela ficou de fato ligada.
        var fimDaRega = bombaAte < agora ? bombaAte : agora;
        var segundosDeRega = Math.Max(0, (fimDaRega - ultimaAtualizacao).TotalSeconds);

        umidade -= segundos * SecagemPorSegundo * secagem * Temperatura(agora) / 25;
        umidade = Math.Clamp(umidade + segundosDeRega * RegaPorSegundo, 0, 100);
        var agua = corrigindo switch { "BAIXAR" => PhParaBaixar, "SUBIR" => PhParaSubir, _ => PhDaAgua };
        phAgora += (agua - phAgora) * (1 - Math.Exp(-PuxaoDaRega * segundosDeRega));
        if (corrigindo is not null) phDoSolo += (phAgora - phDoSolo) * (1 - Math.Exp(-MudancaDoSolo * segundosDeRega));
        phAgora += (phDoSolo - phAgora) * (1 - Math.Exp(-VoltaDoSolo * segundos));
        ultimaAtualizacao = agora;
    }

    // Um "dia" dura 10 minutos, variando entre 18 °C e 32 °C.
    public static double Temperatura(DateTimeOffset momento) =>
        25 + 7 * Math.Sin(momento.ToUnixTimeMilliseconds() / 1000.0 / 600 * 2 * Math.PI);
}
