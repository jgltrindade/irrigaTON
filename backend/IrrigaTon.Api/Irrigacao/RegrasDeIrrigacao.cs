namespace IrrigaTon.Api.Irrigacao;

/// <summary>
/// Os limites da regra. Os de umidade valem para os solos que não definiram os próprios.
/// Os padrões combinam com o simulador, onde o solo seca em minutos.
/// </summary>
public record RegrasDeIrrigacao
{
    /// <summary>Abaixo disto o solo está seco e pode ser regado.</summary>
    public double UmidadeMinima { get; init; } = 30;

    /// <summary>Abaixo disto rega mesmo com chuva prevista: a planta não aguenta esperar.</summary>
    public double UmidadeCritica { get; init; } = 15;

    /// <summary>Acima disto o painel avisa que há água demais. Não entra na regra, e o padrão é não ter.</summary>
    public double? UmidadeMaxima { get; init; }

    public int DuracaoDaRegaSegundos { get; init; } = 10;

    /// <summary>Tempo mínimo entre duas regas, para a água ter tempo de chegar ao sensor.</summary>
    public int EsperaEntreRegasMinutos { get; init; } = 2;

    /// <summary>Uma leitura mais velha que isto não serve para decidir.</summary>
    public int LeituraValidaPorMinutos { get; init; } = 2;

    /// <summary>Adia a rega se a previsão tiver pelo menos esta chuva...</summary>
    public double ChuvaMinimaMm { get; init; } = 2;

    /// <summary>...com pelo menos esta probabilidade.</summary>
    public int ProbabilidadeMinima { get; init; } = 60;

    public int IntervaloDeAvaliacaoSegundos { get; init; } = 30;

    /// <summary>As mesmas regras, com os limites de umidade do solo no lugar dos padrões, se ele tiver os próprios.</summary>
    public RegrasDeIrrigacao Para(LimitesDeUmidade? doSolo) => doSolo is null ? this : this with
    {
        UmidadeMinima = doSolo.Minima,
        UmidadeCritica = doSolo.Critica,
        UmidadeMaxima = doSolo.Maxima
    };
}
