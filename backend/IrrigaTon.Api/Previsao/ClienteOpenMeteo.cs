using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Previsao;

/// <summary>Consulta a previsão do tempo no Open-Meteo. Novas tentativas e timeout ficam no HttpClient.</summary>
public class ClienteOpenMeteo(HttpClient http, IOptions<OpcoesDePrevisao> opcoes, TimeProvider relogio)
{
    /// <summary>O bastante para o painel achar o próximo sol, mesmo de noite e com a previsão guardada há algumas horas.</summary>
    private const int HorasDoPainel = 36;

    public async Task<PrevisaoDoTempo> ConsultarAsync(CancellationToken ct)
    {
        var o = opcoes.Value;
        var consulta = string.Create(CultureInfo.InvariantCulture,
            $"?latitude={o.Latitude}&longitude={o.Longitude}" +
            $"&hourly=precipitation,precipitation_probability,cloud_cover,is_day" +
            $"&forecast_hours={Math.Max(o.HorasAFrente, HorasDoPainel)}&timezone=GMT");

        using var resposta = await http.GetAsync(consulta, ct);
        if (!resposta.IsSuccessStatusCode)
        {
            // O Open-Meteo explica o erro no campo "reason", mas um proxy no caminho pode devolver outra coisa
            string? motivo = null;
            try { motivo = (await resposta.Content.ReadFromJsonAsync<RespostaOpenMeteo>(ct))?.Reason; }
            catch (JsonException) { }

            throw new HttpRequestException(
                $"Open-Meteo respondeu {(int)resposta.StatusCode}: {motivo ?? "sem detalhes"}", null, resposta.StatusCode);
        }

        var horas = (await resposta.Content.ReadFromJsonAsync<RespostaOpenMeteo>(ct))?.Hourly;
        if (horas?.Precipitation is not { Length: > 0 } chuva)
            throw new InvalidDataException("Open-Meteo respondeu sem a previsão de chuva por hora");

        var daRegra = chuva.Take(o.HorasAFrente).ToArray();
        return new PrevisaoDoTempo(
            relogio.GetUtcNow().UtcDateTime,
            daRegra.Length,
            Math.Round(daRegra.Sum(mm => mm ?? 0), 2), // o Open-Meteo manda centésimos de mm
            horas.PrecipitationProbability?.Take(o.HorasAFrente).Max())
        {
            PorHora = PorHoraDoPainel(horas)
        };
    }

    /// <summary>
    /// A chuva e a chance do Open-Meteo são da hora que termina no horário; as nuvens e o dia, do momento.
    /// Aqui tudo passa a ser da hora que começa nele, e a última, sem a chuva dela, fica de fora.
    /// </summary>
    private static HoraPrevista[] PorHoraDoPainel(DadosPorHora horas)
    {
        var inicios = horas.Time ?? [];
        return
        [
            .. inicios.SkipLast(1).Select((em, i) => new HoraPrevista(
                DateTime.SpecifyKind(em, DateTimeKind.Utc),
                horas.Precipitation?.ElementAtOrDefault(i + 1),
                horas.PrecipitationProbability?.ElementAtOrDefault(i + 1),
                horas.CloudCover?.ElementAtOrDefault(i),
                horas.IsDay?.ElementAtOrDefault(i) is { } dia ? dia == 1 : null))
        ];
    }

    // Alguns modelos meteorológicos não calculam tudo: as horas sem dado vêm como null.
    private record RespostaOpenMeteo(DadosPorHora? Hourly, string? Reason);

    private record DadosPorHora(
        DateTime[]? Time,
        double?[]? Precipitation,
        [property: JsonPropertyName("precipitation_probability")] int?[]? PrecipitationProbability,
        [property: JsonPropertyName("cloud_cover")] int?[]? CloudCover,
        [property: JsonPropertyName("is_day")] int?[]? IsDay);
}
