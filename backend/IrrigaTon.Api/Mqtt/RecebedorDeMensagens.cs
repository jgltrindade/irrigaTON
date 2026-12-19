using System.Text.Json;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using Microsoft.EntityFrameworkCore;

namespace IrrigaTon.Api.Mqtt;

/// <summary>Interpreta as mensagens dos aparelhos e grava no banco. Não conhece a conexão MQTT.</summary>
public class RecebedorDeMensagens(
    IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio, ILogger<RecebedorDeMensagens> log)
{
    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        RespectRequiredConstructorParameters = true, // campo faltando vira erro, e não zero
        RespectNullableAnnotations = true
    };

    public async Task ReceberAsync(string topico, string conteudo, CancellationToken ct)
    {
        // irrigacao/{id}/{tipo}, ou irrigacao/{id}/comando/ack
        switch (topico.Split('/'))
        {
            case ["irrigacao", { Length: > 0 and <= 64 } id, "telemetria"]:
                await ReceberTelemetriaAsync(id, conteudo, ct);
                break;
            case ["irrigacao", { Length: > 0 and <= 64 } id, "status"]:
                await ReceberStatusAsync(id, conteudo, ct);
                break;
            case ["irrigacao", { Length: > 0 and <= 64 } id, "comando", "ack"]:
                await ReceberRespostaDeComandoAsync(id, conteudo, ct);
                break;
            default:
                log.LogWarning("Tópico inesperado, ignorado: {Topico}", topico);
                break;
        }
    }

    private async Task ReceberRespostaDeComandoAsync(string id, string conteudo, CancellationToken ct)
    {
        RespostaDeComando? r;
        try { r = JsonSerializer.Deserialize<RespostaDeComando>(conteudo, Json); }
        catch (JsonException erro)
        {
            log.LogWarning("Resposta de comando ilegível de {Id}, ignorada: {Erro}", id, erro.Message);
            return;
        }

        if (r is null || !Guid.TryParse(r.ComandoId, out var comandoId))
        {
            log.LogWarning("Resposta de comando de {Id} ignorada: comandoId inválido", id);
            return;
        }

        // O despachante pode estar gravando o mesmo comando agora: se perder a corrida, relê e tenta de novo.
        for (var tentativa = 1; ; tentativa++)
        {
            var comando = await db.Comandos.FirstOrDefaultAsync(c => c.Id == comandoId && c.DispositivoId == id, ct);
            if (comando is null)
            {
                log.LogWarning("{Id} respondeu a um comando desconhecido: {ComandoId}", id, comandoId);
                return;
            }

            var estadoAnterior = comando.Estado;
            if (!comando.ReceberResposta(r.Sucesso, r.Erro, Agora))
            {
                log.LogInformation("Resposta repetida do comando {ComandoId}, ignorada", comandoId);
                return;
            }

            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateConcurrencyException) when (tentativa < 3)
            {
                db.ChangeTracker.Clear();
                continue;
            }

            if (estadoAnterior == EstadoDoComando.SemResposta)
                log.LogWarning("{Id}: resposta atrasada do comando {ComandoId}, que já tinha sido dado como perdido",
                    id, comandoId);

            eventos.Publicar(TipoDeEvento.Comando, comando);

            if (r.Sucesso)
                log.LogInformation("{Id} confirmou o comando {ComandoId} ({Acao})", id, comandoId, comando.Acao);
            else
                log.LogWarning("{Id} recusou o comando {ComandoId}: {Erro}", id, comandoId, comando.Erro);
            return;
        }
    }

    private async Task ReceberTelemetriaAsync(string id, string conteudo, CancellationToken ct)
    {
        Telemetria? t;
        try { t = JsonSerializer.Deserialize<Telemetria>(conteudo, Json); }
        catch (JsonException erro)
        {
            log.LogWarning("Telemetria ilegível de {Id}, ignorada: {Erro}", id, erro.Message);
            return;
        }

        if (t is null || t.DeviceId != id)
        {
            log.LogWarning("Telemetria de {Id} ignorada: o deviceId não bate com o tópico", id);
            return;
        }

        // O MQTT garante "pelo menos uma vez", então a mesma leitura pode chegar de novo.
        if (await db.Leituras.AnyAsync(l => l.MessageId == t.MessageId, ct))
        {
            log.LogInformation("Leitura {MessageId} de {Id} repetida, ignorada", t.MessageId, id);
            return;
        }

        var agora = Agora;
        var medidaEm = t.Timestamp.UtcDateTime;
        var motivo = MotivoParaInvalidar(t, agora);

        var dispositivo = await ObterOuCriarAsync(id, agora, ct);

        // Leituras guardadas durante uma queda chegam atrasadas: a data só anda para a frente.
        if (motivo is null && (dispositivo.UltimaLeituraEm is null || medidaEm > dispositivo.UltimaLeituraEm))
            dispositivo.UltimaLeituraEm = medidaEm;

        var leitura = new Leitura
        {
            MessageId = t.MessageId,
            DispositivoId = id,
            MedidaEm = medidaEm,
            RecebidaEm = agora,
            UmidadeSolo = t.UmidadeSolo,
            Temperatura = t.Temperatura,
            BombaLigada = t.BombaLigada,
            MotivoInvalida = motivo
        };
        db.Leituras.Add(leitura);
        await db.SaveChangesAsync(ct);

        eventos.Publicar(TipoDeEvento.Leitura, leitura);
        eventos.Publicar(TipoDeEvento.Dispositivo, dispositivo);

        if (motivo is null)
            log.LogInformation("{Id}: umidade {Umidade}%, {Temperatura}°C", id, t.UmidadeSolo, t.Temperatura);
        else
            log.LogWarning("{Id}: leitura inválida gravada, {Motivo}", id, motivo);
    }

    private async Task ReceberStatusAsync(string id, string conteudo, CancellationToken ct)
    {
        if (conteudo is not ("online" or "offline"))
        {
            log.LogWarning("Status desconhecido de {Id}, ignorado: {Status}", id, conteudo);
            return;
        }

        var dispositivo = await ObterOuCriarAsync(id, Agora, ct);
        dispositivo.Online = conteudo == "online";
        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Dispositivo, dispositivo);
        log.LogInformation("{Id} está {Status}", id, conteudo);
    }

    private async Task<Dispositivo> ObterOuCriarAsync(string id, DateTime agora, CancellationToken ct)
    {
        var dispositivo = await db.Dispositivos.FindAsync([id], ct);
        if (dispositivo is null)
        {
            dispositivo = new Dispositivo { Id = id, CriadoEm = agora };
            db.Dispositivos.Add(dispositivo);
        }
        return dispositivo;
    }

    private static string? MotivoParaInvalidar(Telemetria t, DateTime agora) => t switch
    {
        { UmidadeSolo: < 0 or > 100 } => "umidade fora de 0 a 100%",
        { Temperatura: < -20 or > 60 } => "temperatura fora de -20 a 60 °C",
        _ when t.Timestamp.UtcDateTime > agora.AddMinutes(5) => "horário no futuro",
        _ => null
    };

    private record Telemetria(
        Guid MessageId, string DeviceId, DateTimeOffset Timestamp,
        double UmidadeSolo, double Temperatura, bool BombaLigada);

    private record RespostaDeComando(string ComandoId, bool Sucesso, string? Erro);
}
