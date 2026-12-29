using IrrigaTon.Api.Dados;
using Microsoft.Extensions.Options;
using MQTTnet;
using MQTTnet.Formatter;
using MQTTnet.Protocol;

namespace IrrigaTon.Api.Mqtt;

/// <summary>Publica mensagens no broker. Separado do worker para quem publica não depender da conexão.</summary>
public interface IPublicadorMqtt
{
    bool Conectado { get; }
    Task PublicarAsync(string topico, string conteudo, CancellationToken ct);
}

/// <summary>
/// Mantém a conexão com o broker, entrega cada mensagem recebida ao <see cref="RecebedorDeMensagens"/>
/// e publica os comandos.
/// </summary>
public class MqttWorker(IServiceScopeFactory escopos, IOptions<MqttOpcoes> opcoes, ILogger<MqttWorker> log)
    : BackgroundService, IPublicadorMqtt
{
    private static readonly TimeSpan Espera = TimeSpan.FromSeconds(5);

    private readonly IMqttClient cliente = new MqttClientFactory().CreateMqttClient();

    public bool Conectado => cliente.IsConnected;

    public async Task PublicarAsync(string topico, string conteudo, CancellationToken ct)
    {
        var mensagem = new MqttApplicationMessageBuilder()
            .WithTopic(topico)
            .WithPayload(conteudo)
            .WithQualityOfServiceLevel(MqttQualityOfServiceLevel.AtLeastOnce)
            .Build();

        // Com QoS 1, só retorna depois de o broker confirmar que recebeu
        var resultado = await cliente.PublishAsync(mensagem, ct);
        if (!resultado.IsSuccess)
            throw new InvalidOperationException($"O broker recusou a mensagem: {resultado.ReasonCode} {resultado.ReasonString}");
    }

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var mqtt = opcoes.Value;

        // O broker só recebe a confirmação quando este método termina sem erro.
        cliente.ApplicationMessageReceivedAsync += e => ProcessarAsync(e.ApplicationMessage, ct);

        // Sessão persistente: se a API cair, o broker guarda as mensagens por até 1 hora.
        var conexao = new MqttClientOptionsBuilder()
            .WithProtocolVersion(MqttProtocolVersion.V500)
            .WithClientId(mqtt.ClientId)
            .WithTcpServer(mqtt.Host, mqtt.Porta)
            .WithCredentials(mqtt.Usuario, mqtt.Senha)
            .WithCleanStart(false)
            .WithSessionExpiryInterval(3600)
            .Build();

        var assinatura = new MqttClientSubscribeOptionsBuilder()
            .WithTopicFilter("irrigacao/sensores/+/telemetria", MqttQualityOfServiceLevel.AtLeastOnce)
            .WithTopicFilter("irrigacao/sensores/+/status", MqttQualityOfServiceLevel.AtLeastOnce)
            .WithTopicFilter("irrigacao/irrigadores/+/status", MqttQualityOfServiceLevel.AtLeastOnce)
            .WithTopicFilter("irrigacao/irrigadores/+/estado", MqttQualityOfServiceLevel.AtLeastOnce)
            .WithTopicFilter("irrigacao/irrigadores/+/comando/ack", MqttQualityOfServiceLevel.AtLeastOnce)
            .Build();

        while (!ct.IsCancellationRequested)
        {
            try
            {
                if (!cliente.IsConnected)
                {
                    // Uma senha errada não é uma exceção: o broker responde e desliga
                    var resposta = await cliente.ConnectAsync(conexao, ct);
                    if (resposta.ResultCode != MqttClientConnectResultCode.Success)
                        throw new InvalidOperationException($"o broker recusou a conexão ({resposta.ResultCode}). Confira Mqtt:Usuario e Mqtt:Senha");
                    await cliente.SubscribeAsync(assinatura, ct);
                    log.LogInformation("Conectado ao broker em {Host}:{Porta}", mqtt.Host, mqtt.Porta);
                }
            }
            catch (Exception erro) when (!ct.IsCancellationRequested)
            {
                log.LogWarning("Sem conexão com o broker, nova tentativa em {Espera}s: {Erro}",
                    Espera.TotalSeconds, erro.Message);
            }

            await Task.Delay(Espera, ct);
        }
    }

    public override void Dispose()
    {
        cliente.Dispose();
        base.Dispose();
        GC.SuppressFinalize(this);
    }

    private async Task ProcessarAsync(MqttApplicationMessage mensagem, CancellationToken ct)
    {
        while (true)
        {
            // Um escopo por tentativa, para o DbContext não carregar restos da anterior.
            await using var escopo = escopos.CreateAsyncScope();
            try
            {
                await escopo.ServiceProvider.GetRequiredService<RecebedorDeMensagens>()
                    .ReceberAsync(mensagem.Topic, mensagem.ConvertPayloadToString() ?? "", ct);
                return;
            }
            catch (Exception erro) when (!ct.IsCancellationRequested)
            {
                var db = escopo.ServiceProvider.GetRequiredService<IrrigaTonDbContext>();
                if (await db.Database.CanConnectAsync(ct))
                {
                    // O banco está de pé, então o problema é a mensagem: insistir travaria a fila.
                    log.LogError(erro, "Mensagem descartada, tópico {Topico}", mensagem.Topic);
                    return;
                }
                log.LogWarning("Banco fora do ar, nova tentativa em {Espera}s", Espera.TotalSeconds);
            }

            await Task.Delay(Espera, ct);
        }
    }
}
