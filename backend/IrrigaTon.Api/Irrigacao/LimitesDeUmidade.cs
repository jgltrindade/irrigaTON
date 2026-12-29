namespace IrrigaTon.Api.Irrigacao;

/// <summary>
/// Os limites de umidade que um solo definiu para si, no lugar dos padrões de <see cref="RegrasDeIrrigacao"/>.
/// Vêm sempre juntos, para um limite próprio nunca se misturar com um padrão que não combina com ele.
/// </summary>
public class LimitesDeUmidade
{
    /// <summary>Abaixo disto o solo está seco e pode ser regado.</summary>
    public double Minima { get; init; }

    /// <summary>Abaixo disto rega mesmo com chuva prevista.</summary>
    public double Critica { get; init; }

    /// <summary>Acima disto o painel avisa que há água demais. Nula quando o solo não tem um máximo.</summary>
    public double? Maxima { get; init; }
}
