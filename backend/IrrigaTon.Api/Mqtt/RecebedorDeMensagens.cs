using System.Text.Json;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using Microsoft.EntityFrameworkCore;

namespace IrrigaTon.Api.Mqtt;

/// <summary>
/// Interpreta as mensagens dos aparelhos e grava no banco. Não conhece a conexão MQTT.
/// Um aparelho desconhecido que se apresenta é cadastrado sozinho, sem setor e sem associação;
/// um aparelho removido é ignorado até ser cadastrado de novo.
/// </summary>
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
        switch (topico.Split('/'))
        {
            case ["irrigacao", "sensores", { Length: > 0 and <= 64 } id, "telemetria"]:
                await ReceberTelemetriaAsync(id, conteudo, ct);
                break;
            case ["irrigacao", "sensores", { Length: > 0 and <= 64 } id, "status"]:
                await ReceberStatusAsync<Sensor>(id, conteudo, ct);
                break;
            case ["irrigacao", "irrigadores", { Length: > 0 and <= 64 } id, "status"]:
                await ReceberStatusAsync<Irrigador>(id, conteudo, ct);
                break;
            case ["irrigacao", "irrigadores", { Length: > 0 and <= 64 } id, "estado"]:
                await ReceberEstadoAsync(id, conteudo, ct);
                break;
            case ["irrigacao", "irrigadores", { Length: > 0 and <= 64 } id, "comando", "ack"]:
                await ReceberRespostaDeComandoAsync(id, conteudo, ct);
                break;
            default:
                log.LogWarning("Tópico inesperado, ignorado: {Topico}", topico);
                break;
        }
    }

    private async Task ReceberTelemetriaAsync(string id, string conteudo, CancellationToken ct)
    {
        if (Ler<Telemetria>(id, conteudo) is not { } t) return;

        // Cada sensor mede uma coisa só: o campo que veio diz qual é
        if (t.Mede is not { } grandeza)
        {
            log.LogWarning("Telemetria de {Id} ignorada: mande umidadeSolo ou ph, um dos dois", id);
            return;
        }

        if (t.DeviceId != id)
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
        if (await ObterOuCadastrarAsync<Sensor>(id, agora, ct) is not { } sensor) return;

        // Quem sabe o que o aparelho mede é ele mesmo: na primeira leitura, o cadastro se acerta.
        // Depois disso, uma leitura da outra grandeza é defeito, e não mudança.
        // A última leitura fica no sensor mesmo depois que a limpeza apaga as antigas.
        if (sensor.Mede != grandeza && sensor.UltimaLeituraEm is null && !await db.Leituras.AnyAsync(l => l.SensorId == id, ct))
        {
            sensor.PassarAMedir(grandeza);
            log.LogInformation("{Id} é um sensor de {Grandeza}", id, Nome(grandeza));
        }

        var medidaEm = t.Timestamp.UtcDateTime;
        var motivo = MotivoParaInvalidar(t, sensor.Mede, agora);

        // Leituras guardadas durante uma queda chegam atrasadas: a última leitura só anda para a frente.
        if (motivo is null && (sensor.UltimaLeituraEm is null || medidaEm > sensor.UltimaLeituraEm))
        {
            sensor.UltimaLeituraEm = medidaEm;
            sensor.UltimaUmidade = t.UmidadeSolo;
            sensor.UltimoPh = t.Ph;
            sensor.UltimaTemperatura = t.Temperatura;
        }

        var leitura = new Leitura
        {
            MessageId = t.MessageId,
            SensorId = id,
            MedidaEm = medidaEm,
            RecebidaEm = agora,
            UmidadeSolo = t.UmidadeSolo,
            Ph = t.Ph,
            Temperatura = t.Temperatura,
            MotivoInvalida = motivo
        };
        db.Leituras.Add(leitura);
        await db.SaveChangesAsync(ct);

        eventos.Publicar(TipoDeEvento.Leitura, leitura);
        eventos.Publicar(TipoDeEvento.Sensor, sensor);

        if (motivo is null)
            log.LogDebug("{Id}: {Grandeza} {Valor}, {Temperatura}°C", id, Nome(grandeza), t.UmidadeSolo ?? t.Ph, t.Temperatura);
        else
            log.LogWarning("{Id}: leitura inválida gravada, {Motivo}", id, motivo);
    }

    private async Task ReceberStatusAsync<T>(string id, string conteudo, CancellationToken ct) where T : Aparelho
    {
        if (conteudo is not ("online" or "offline"))
        {
            log.LogWarning("Status desconhecido de {Id}, ignorado: {Status}", id, conteudo);
            return;
        }

        if (await ObterOuCadastrarAsync<T>(id, Agora, ct) is not { } aparelho) return;

        aparelho.Online = conteudo == "online";
        await db.SaveChangesAsync(ct);
        Publicar(aparelho);
        log.LogInformation("{Id} está {Status}", id, conteudo);
    }

    /// <summary>O irrigador avisa quando liga e quando desliga, inclusive sozinho, no fim do tempo pedido.</summary>
    private async Task ReceberEstadoAsync(string id, string conteudo, CancellationToken ct)
    {
        if (Ler<EstadoInformado>(id, conteudo) is not { } e) return;
        if (await ObterOuCadastrarAsync<Irrigador>(id, Agora, ct) is not { } irrigador) return;

        // O estado é retido no broker: ao reconectar, a API pode receber de novo um aviso antigo.
        var informadoEm = e.Timestamp.UtcDateTime;
        if (irrigador.EstadoInformadoEm is { } anterior && informadoEm <= anterior) return;

        irrigador.Ligado = e.Ligado;
        irrigador.DesligaEm = e.Ligado ? e.DesligaEm?.UtcDateTime : null;
        irrigador.EstadoInformadoEm = informadoEm;
        await db.SaveChangesAsync(ct);
        Publicar(irrigador);
        log.LogInformation("{Id}: {Estado}", id, e.Ligado ? "regando" : "parado");
    }

    private async Task ReceberRespostaDeComandoAsync(string id, string conteudo, CancellationToken ct)
    {
        if (Ler<RespostaDeComando>(id, conteudo) is not { } r) return;

        if (!Guid.TryParse(r.ComandoId, out var comandoId))
        {
            log.LogWarning("Resposta de comando de {Id} ignorada: comandoId inválido", id);
            return;
        }

        // O despachante pode estar gravando o mesmo comando agora: se perder a corrida, relê e tenta de novo.
        for (var tentativa = 1; ; tentativa++)
        {
            var comando = await db.Comandos.FirstOrDefaultAsync(c => c.Id == comandoId && c.IrrigadorId == id, ct);
            if (comando is null)
            {
                log.LogWarning("{Id} respondeu a um comando desconhecido: {ComandoId}", id, comandoId);
                return;
            }

            var estadoAnterior = comando.Estado;
            if (!comando.ReceberResposta(r.Sucesso, r.Erro, Agora, r.Correcao))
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

            if (comando.CorrecaoConfirmada == false)
                log.LogWarning("{Id} regou, mas não confirmou a correção de pH do comando {ComandoId}", id, comandoId);
            else if (r.Sucesso)
                log.LogInformation("{Id} confirmou o comando {ComandoId} ({Acao})", id, comandoId, comando.Acao);
            else
                log.LogWarning("{Id} recusou o comando {ComandoId}: {Erro}", id, comandoId, comando.Erro);
            return;
        }
    }

    /// <returns>Nulo se o aparelho foi removido ou se o Id já é de outro tipo de aparelho.</returns>
    private async Task<T?> ObterOuCadastrarAsync<T>(string id, DateTime agora, CancellationToken ct) where T : Aparelho
    {
        var aparelho = await db.Aparelhos.FirstOrDefaultAsync(a => a.Id == id, ct);

        switch (aparelho)
        {
            case null:
                T novo = typeof(T) == typeof(Sensor)
                    ? (T)(Aparelho)new Sensor { Id = id, CriadoEm = agora }
                    : (T)(Aparelho)new Irrigador { Id = id, CriadoEm = agora };
                db.Aparelhos.Add(novo);
                eventos.Publicar(TipoDeEvento.Cadastro, new { aparelhoNovo = id });
                log.LogInformation("Aparelho novo: {Id}, cadastrado sem solo", id);
                return novo;

            case { RemovidoEm: not null }:
                log.LogInformation("{Id} foi removido: mensagem ignorada", id);
                return null;

            case T certo:
                return certo;

            default:
                log.LogWarning("{Id} é um {Tipo}, mas mandou mensagem como {Esperado}: ignorada",
                    id, aparelho.Tipo, typeof(T).Name);
                return null;
        }
    }

    private void Publicar(Aparelho aparelho) =>
        eventos.Publicar(aparelho is Sensor ? TipoDeEvento.Sensor : TipoDeEvento.Irrigador, aparelho);

    private T? Ler<T>(string id, string conteudo) where T : class
    {
        try
        {
            return JsonSerializer.Deserialize<T>(conteudo, Json);
        }
        catch (JsonException erro)
        {
            log.LogWarning("Mensagem ilegível de {Id} ({Tipo}), ignorada: {Erro}", id, typeof(T).Name, erro.Message);
            return null;
        }
    }

    private static string? MotivoParaInvalidar(Telemetria t, Grandeza esperada, DateTime agora) => t switch
    {
        _ when t.Mede != esperada => $"leitura de {Nome(t.Mede!.Value)} num sensor de {Nome(esperada)}",
        { UmidadeSolo: < 0 or > 100 } => "umidade fora de 0 a 100%",
        { Ph: < 0 or > 14 } => "pH fora de 0 a 14",
        { Temperatura: < -20 or > 60 } => "temperatura fora de -20 a 60 °C",
        _ when t.Timestamp.UtcDateTime > agora.AddMinutes(5) => "horário no futuro",
        _ => null
    };

    private static string Nome(Grandeza grandeza) => grandeza == Grandeza.Ph ? "pH" : "umidade";

    private record Telemetria(
        Guid MessageId, string DeviceId, DateTimeOffset Timestamp, double Temperatura,
        double? UmidadeSolo = null, double? Ph = null)
    {
        /// <summary>Nulo quando não veio nenhum dos dois campos, ou vieram os dois.</summary>
        public Grandeza? Mede => (UmidadeSolo, Ph) switch
        {
            (not null, null) => Grandeza.Umidade,
            (null, not null) => Grandeza.Ph,
            _ => null
        };
    }

    private record EstadoInformado(bool Ligado, DateTimeOffset? DesligaEm, DateTimeOffset Timestamp);

    private record RespostaDeComando(string ComandoId, bool Sucesso, string? Erro, string? CorrecaoDePh = null)
    {
        /// <summary>Nulo se o aparelho não disse nada, ou disse algo que a API não conhece: não dá para contar como feita.</summary>
        public SentidoDoPh? Correcao => CorrecaoDePh switch
        {
            "BAIXAR" => SentidoDoPh.Baixar,
            "SUBIR" => SentidoDoPh.Subir,
            _ => null
        };
    }
}
