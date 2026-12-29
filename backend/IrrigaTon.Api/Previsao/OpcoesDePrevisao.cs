namespace IrrigaTon.Api.Previsao;

public class OpcoesDePrevisao
{
    public string Url { get; init; } = "https://api.open-meteo.com/v1/forecast";

    /// <summary>Onde estão os vasos. Por enquanto, um local só para todos.</summary>
    public double Latitude { get; init; } = -23.55;
    public double Longitude { get; init; } = -46.63;

    /// <summary>Quantas horas de chuva, a partir de agora, a regra leva em conta.</summary>
    public int HorasAFrente { get; init; } = 6;

    /// <summary>A previsão do Open-Meteo muda de hora em hora: não adianta consultar mais que isso.</summary>
    public int AtualizarACadaMinutos { get; init; } = 30;

    /// <summary>Se o Open-Meteo sair do ar, a última previsão ainda vale por este tempo.</summary>
    public int ValidaPorHoras { get; init; } = 3;
}

/// <summary>Resumo da previsão para as próximas horas.</summary>
public record PrevisaoDoTempo(DateTime ConsultadaEm, int Horas, double ChuvaMm, int? ProbabilidadeMaxima)
{
    /// <summary>O tempo de cada hora, para o painel. Vai além das horas da regra, para mostrar quando o sol volta.</summary>
    public IReadOnlyList<HoraPrevista> PorHora { get; init; } = [];
}

/// <summary>
/// O tempo na hora que começa em <paramref name="Em"/> (UTC). <paramref name="Nuvens"/> é a parte do céu coberta, em %.
/// Nulo é o que o Open-Meteo não informou.
/// </summary>
public record HoraPrevista(DateTime Em, double? ChuvaMm, int? Probabilidade, int? Nuvens, bool? Dia);
