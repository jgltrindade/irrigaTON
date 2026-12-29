namespace IrrigaTon.Api.Irrigacao;

/// <summary>
/// A faixa em que o pH do solo está bom. O padrão, que serve à maioria das culturas, vale para os solos
/// que não definiram a própria.
/// Só orienta o painel: o pH não se corrige regando, então não entra na regra de irrigação.
/// </summary>
public class FaixaDePh
{
    /// <summary>Abaixo disto o pH está baixo.</summary>
    public double Minimo { get; init; } = 5.5;

    /// <summary>Acima disto o pH está alto.</summary>
    public double Maximo { get; init; } = 6.5;
}
