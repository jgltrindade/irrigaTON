#:package MQTTnet@5.*
#:property PublishAot=false

// Simulador de um vaso com sensor de umidade e bomba d'água.
//
// Requisitos: .NET SDK 10+ e um broker MQTT em localhost:1883.
//   dotnet run simulador.cs
//   dotnet run simulador.cs -- --id vaso-02 --umidade 35 --intervalo 2 --falhas 0.2
//
// Tópicos (prefixo irrigacao/{id}):
//   telemetria   aparelho -> backend   leituras do sensor
//   status       aparelho -> backend   "online" ou "offline" (retido)
//   comando      backend  -> aparelho  {"comandoId":"abc","acao":"LIGAR","duracaoSegundos":10}
//   comando/ack  aparelho -> backend   confirmação do comando

using System.Globalization;
using System.Text.Json;
using MQTTnet;
using MQTTnet.Formatter;
using MQTTnet.Protocol;

var id = Arg("id", "vaso-01");
var host = Arg("host", "localhost");
var porta = int.Parse(Arg("porta", "1883"));
var intervalo = TimeSpan.FromSeconds(Numero("intervalo", 5));
var chanceDeFalha = Numero("falhas", 0.1); // 0 desliga as falhas, 1 falha sempre
var prefixo = $"irrigacao/{id}";

var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
var vaso = new Vaso(Numero("umidade", 45));
var pendentes = new Queue<Leitura>();            // leituras feitas sem conexão
var respostas = new Dictionary<string, Ack>();   // comandos já executados
var semConexaoAte = DateTimeOffset.MinValue;

using var cts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

using var cliente = new MqttClientFactory().CreateMqttClient();

// Se a conexão cair sem aviso, o próprio broker publica "offline" (Last Will).
var opcoes = new MqttClientOptionsBuilder()
    .WithProtocolVersion(MqttProtocolVersion.V500)
    .WithClientId(id)
    .WithTcpServer(host, porta)
    .WithWillTopic($"{prefixo}/status")
    .WithWillPayload("offline")
    .WithWillRetain()
    .WithWillQualityOfServiceLevel(MqttQualityOfServiceLevel.AtLeastOnce)
    .Build();

cliente.ApplicationMessageReceivedAsync += async e =>
{
    var texto = e.ApplicationMessage.ConvertPayloadToString();
    try
    {
        var comando = JsonSerializer.Deserialize<Comando>(texto, json);
        if (string.IsNullOrWhiteSpace(comando?.ComandoId))
        {
            Log("Comando sem comandoId, ignorado");
            return;
        }

        // O MQTT pode entregar a mesma mensagem duas vezes: responde, mas não repete a ação.
        if (!respostas.TryGetValue(comando.ComandoId, out var ack))
        {
            ack = Executar(comando);
            respostas[comando.ComandoId] = ack;
        }
        else Log($"Comando {comando.ComandoId} repetido, só reenviando o ack");

        await Publicar("comando/ack", JsonSerializer.Serialize(ack, json));
    }
    catch (JsonException)
    {
        Log($"Comando inválido, ignorado: {texto}");
    }
    catch (Exception erro) when (!cts.IsCancellationRequested)
    {
        Log($"Falha ao confirmar o comando: {erro.Message}");
    }
};

Log($"{id} iniciado, uma leitura a cada {intervalo.TotalSeconds}s, {chanceDeFalha:P0} de falhas");

try
{
    while (true)
    {
        var leitura = vaso.Ler(id);

        if (await Conectar())
        {
            try { await Enviar(leitura); }
            catch (Exception erro) when (!cts.IsCancellationRequested)
            {
                Log($"Falha no envio: {erro.Message}");
                pendentes.Enqueue(leitura);
            }
        }
        else
        {
            pendentes.Enqueue(leitura);
            if (pendentes.Count > 500) pendentes.Dequeue(); // memória limitada, como num aparelho real
            Log($"Sem conexão, {pendentes.Count} leitura(s) guardada(s)");
        }

        await Task.Delay(intervalo, cts.Token);
    }
}
catch (Exception) when (cts.IsCancellationRequested) { }

if (cliente.IsConnected)
{
    // O token já foi cancelado pelo Ctrl+C, então a despedida não o usa.
    await cliente.PublishStringAsync($"{prefixo}/status", "offline", MqttQualityOfServiceLevel.AtLeastOnce, retain: true);
    await cliente.DisconnectAsync();
}
Log("Encerrado");

async Task<bool> Conectar()
{
    if (DateTimeOffset.UtcNow < semConexaoAte) return false;
    if (cliente.IsConnected) return true;

    try
    {
        await cliente.ConnectAsync(opcoes, cts.Token);
        await cliente.SubscribeAsync($"{prefixo}/comando", MqttQualityOfServiceLevel.AtLeastOnce, cts.Token);
        await Publicar("status", "online", reter: true);
        Log("Conectado ao broker");
        return true;
    }
    catch (Exception erro) when (!cts.IsCancellationRequested)
    {
        Log($"Não conectou em {host}:{porta}: {erro.Message}");
        return false;
    }
}

async Task Enviar(Leitura leitura)
{
    // Primeiro as leituras guardadas, com o horário original delas.
    while (pendentes.TryPeek(out var antiga))
    {
        await PublicarLeitura(antiga);
        pendentes.Dequeue();
    }

    if (Random.Shared.NextDouble() >= chanceDeFalha)
    {
        await PublicarLeitura(leitura);
        return;
    }

    switch (Random.Shared.Next(3))
    {
        case 0:
            Log("FALHA: mensagem duplicada (mesmo messageId)");
            await PublicarLeitura(leitura);
            await PublicarLeitura(leitura);
            break;

        case 1:
            Log("FALHA: sensor com leitura absurda");
            await PublicarLeitura(leitura with { UmidadeSolo = Random.Shared.Next(2) == 0 ? -40 : 999 });
            break;

        default:
            Log("FALHA: conexão perdida");
            pendentes.Enqueue(leitura);
            semConexaoAte = DateTimeOffset.UtcNow + intervalo * 3;
            await cliente.DisconnectAsync(new MqttClientDisconnectOptionsBuilder()
                .WithReason(MqttClientDisconnectOptionsReason.DisconnectWithWillMessage)
                .Build());
            break;
    }
}

async Task PublicarLeitura(Leitura leitura)
{
    await Publicar("telemetria", JsonSerializer.Serialize(leitura, json));
    Log($"Umidade {leitura.UmidadeSolo}%  temperatura {leitura.Temperatura}°C  bomba {(leitura.BombaLigada ? "ligada" : "desligada")}");
}

Task Publicar(string topico, string conteudo, bool reter = false) =>
    cliente.PublishStringAsync($"{prefixo}/{topico}", conteudo, MqttQualityOfServiceLevel.AtLeastOnce, reter, cts.Token);

Ack Executar(Comando comando)
{
    switch (comando.Acao?.ToUpperInvariant())
    {
        case "LIGAR" when comando.DuracaoSegundos is > 0 and <= 300:
            vaso.Ligar(TimeSpan.FromSeconds(comando.DuracaoSegundos));
            Log($"Bomba ligada por {comando.DuracaoSegundos}s");
            return new Ack(comando.ComandoId!, true, null);

        case "LIGAR":
            Log("Comando recusado: duração fora do limite");
            return new Ack(comando.ComandoId!, false, "duracaoSegundos deve ficar entre 1 e 300");

        case "DESLIGAR":
            vaso.Desligar();
            Log("Bomba desligada");
            return new Ack(comando.ComandoId!, true, null);

        default:
            Log($"Comando recusado: ação '{comando.Acao}' desconhecida");
            return new Ack(comando.ComandoId!, false, "acao deve ser LIGAR ou DESLIGAR");
    }
}

string Arg(string nome, string padrao)
{
    var i = Array.IndexOf(args, $"--{nome}");
    return i >= 0 && i + 1 < args.Length ? args[i + 1] : padrao;
}

double Numero(string nome, double padrao) =>
    double.Parse(Arg(nome, padrao.ToString(CultureInfo.InvariantCulture)), CultureInfo.InvariantCulture);

void Log(string texto) => Console.WriteLine($"{DateTime.Now:HH:mm:ss}  {texto}");

record Leitura(Guid MessageId, string DeviceId, DateTimeOffset Timestamp, double UmidadeSolo, double Temperatura, bool BombaLigada);
record Comando(string? ComandoId, string? Acao, int DuracaoSegundos);
record Ack(string ComandoId, bool Sucesso, string? Erro);

// Física simplificada e acelerada: o solo seca em minutos, não em dias.
class Vaso(double umidade)
{
    const double SecagemPorSegundo = 0.05; // a 25 °C; mais calor seca mais rápido
    const double RegaPorSegundo = 1.5;

    readonly Lock trava = new();
    DateTimeOffset ultimaAtualizacao = DateTimeOffset.UtcNow;
    DateTimeOffset bombaAte = DateTimeOffset.MinValue;

    public void Ligar(TimeSpan duracao)
    {
        lock (trava) { Atualizar(); bombaAte = DateTimeOffset.UtcNow + duracao; }
    }

    public void Desligar()
    {
        lock (trava) { Atualizar(); bombaAte = DateTimeOffset.MinValue; }
    }

    public Leitura Ler(string id)
    {
        lock (trava)
        {
            Atualizar();
            var agora = DateTimeOffset.UtcNow;
            var ruido = Random.Shared.NextDouble() - 0.5;
            return new Leitura(Guid.NewGuid(), id, agora,
                Math.Round(Math.Clamp(umidade + ruido, 0, 100), 1),
                Math.Round(Temperatura(agora) + ruido, 1),
                agora < bombaAte);
        }
    }

    void Atualizar()
    {
        var agora = DateTimeOffset.UtcNow;
        var segundos = (agora - ultimaAtualizacao).TotalSeconds;
        // A bomba desliga sozinha: conta só o tempo em que ela ficou de fato ligada.
        var fimDaRega = bombaAte < agora ? bombaAte : agora;
        var segundosDeRega = Math.Max(0, (fimDaRega - ultimaAtualizacao).TotalSeconds);

        umidade -= segundos * SecagemPorSegundo * Temperatura(agora) / 25;
        umidade = Math.Clamp(umidade + segundosDeRega * RegaPorSegundo, 0, 100);
        ultimaAtualizacao = agora;
    }

    // Um "dia" dura 10 minutos, variando entre 18 °C e 32 °C.
    static double Temperatura(DateTimeOffset momento) =>
        25 + 7 * Math.Sin(momento.ToUnixTimeMilliseconds() / 1000.0 / 600 * 2 * Math.PI);
}
