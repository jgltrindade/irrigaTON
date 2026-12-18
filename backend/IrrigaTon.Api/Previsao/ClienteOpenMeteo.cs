using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Previsao;

/// <summary>Consulta a previsão de chuva no Open-Meteo. Novas tentativas e timeout ficam no HttpClient.</summary>
public class ClienteOpenMeteo(HttpClient http, IOptions<OpcoesDePrevisao> opcoes, TimeProvider relogio)
{
    public async Task<PrevisaoDoTempo> ConsultarAsync(CancellationToken ct)
    {
        var o = opcoes.Value;
        var consulta = string.Create(CultureInfo.InvariantCulture,
            $"?latitude={o.Latitude}&longitude={o.Longitude}" +
            $"&hourly=precipitation,precipitation_probability&forecast_hours={o.HorasAFrente}&timezone=GMT");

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

        return new PrevisaoDoTempo(
            relogio.GetUtcNow().UtcDateTime,
            chuva.Length,
            Math.Round(chuva.Sum(mm => mm ?? 0), 2), // o Open-Meteo manda centésimos de mm
            horas.PrecipitationProbability?.Max());
    }

    // Alguns modelos meteorológicos não calculam tudo: as horas sem dado vêm como null.
    private record RespostaOpenMeteo(PorHora? Hourly, string? Reason);

    private record PorHora(
        double?[]? Precipitation,
        [property: JsonPropertyName("precipitation_probability")] int?[]? PrecipitationProbability);
}
