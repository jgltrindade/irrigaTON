namespace IrrigaTon.Api.Previsao;

public class OpcoesDePrevisao
{
    public string Url { get; init; } = "https://api.open-meteo.com/v1/forecast";

    /// <summary>Onde estão os vasos. Por enquanto, um local só para todos.</summary>
    public double Latitude { get; init; } = -23.55;
    public double Longitude { get; init; } = -46.63;

    /// <summary>Quantas horas de previsão olhar a partir de agora.</summary>
    public int HorasAFrente { get; init; } = 6;

    /// <summary>A previsão do Open-Meteo muda de hora em hora: não adianta consultar mais que isso.</summary>
    public int AtualizarACadaMinutos { get; init; } = 30;

    /// <summary>Se o Open-Meteo sair do ar, a última previsão ainda vale por este tempo.</summary>
    public int ValidaPorHoras { get; init; } = 3;
}

/// <summary>Resumo da previsão para as próximas horas.</summary>
public record PrevisaoDoTempo(DateTime ConsultadaEm, int Horas, double ChuvaMm, int? ProbabilidadeMaxima);
