namespace IrrigaTon.Api.Leituras;

public class OpcoesDeLeituras
{
    /// <summary>Por quantos dias cada leitura fica guardada. Depois, só as médias por hora. Zero guarda tudo para sempre.</summary>
    public int DiasDeDetalhe { get; init; } = 7;

    public int LimparACadaMinutos { get; init; } = 60;
}
