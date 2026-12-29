using IrrigaTon.Api.Dados;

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

    /// <summary>
    /// Quanto cada segundo de rega aumenta a umidade, em pontos percentuais. Depende do irrigador e do solo:
    /// o padrão é o do simulador.
    /// </summary>
    public double UmidadePorSegundo { get; init; } = 1.5;

    /// <summary>Quantos pontos acima da mínima a rega busca, para o solo não secar de novo em seguida.</summary>
    public double FolgaDaRega { get; init; } = 10;

    public int RegaMinimaSegundos { get; init; } = 5;

    /// <summary>O máximo de uma vez só. Se faltar água, a rodada seguinte mede de novo e completa.</summary>
    public int RegaMaximaSegundos { get; init; } = 60;

    /// <summary>
    /// Quanto um solo pode ser regado por dia antes de a regra parar, para um sensor com defeito, sempre
    /// marcando seco, não regar sem fim. Nulo ou zero desliga o limite.
    /// </summary>
    public int? LimiteDiarioMinutos { get; init; } = 120;

    /// <summary>Tempo mínimo entre duas regas, para a água ter tempo de chegar ao sensor.</summary>
    public int EsperaEntreRegasMinutos { get; init; } = 2;

    /// <summary>Uma leitura mais velha que isto não serve para decidir.</summary>
    public int LeituraValidaPorMinutos { get; init; } = 2;

    /// <summary>Adia a rega se a previsão tiver pelo menos esta chuva...</summary>
    public double ChuvaMinimaMm { get; init; } = 2;

    /// <summary>...com pelo menos esta probabilidade.</summary>
    public int ProbabilidadeMinima { get; init; } = 60;

    public int IntervaloDeAvaliacaoSegundos { get; init; } = 30;

    /// <summary>As mesmas regras, com o que o solo definiu para si no lugar dos padrões.</summary>
    public RegrasDeIrrigacao Para(LimitesDeUmidade? doSolo, int? limiteDiarioMinutos = null)
    {
        var regras = this with { LimiteDiarioMinutos = limiteDiarioMinutos ?? LimiteDiarioMinutos };
        return doSolo is null ? regras : regras with
        {
            UmidadeMinima = doSolo.Minima,
            UmidadeCritica = doSolo.Critica,
            UmidadeMaxima = doSolo.Maxima
        };
    }

    /// <summary>Até onde a rega leva a umidade: a mínima mais a folga, sem passar da máxima.</summary>
    public double Alvo() => Math.Min(UmidadeMinima + FolgaDaRega, UmidadeMaxima ?? 100);

    /// <summary>O tempo de rega que leva desta umidade até o alvo.</summary>
    public int DuracaoPara(double umidade)
    {
        var maxima = Math.Min(RegaMaximaSegundos, Comando.DuracaoMaximaSegundos);
        if (UmidadePorSegundo <= 0) return maxima;

        var segundos = Math.Ceiling((Alvo() - umidade) / UmidadePorSegundo);
        return (int)Math.Max(1, Math.Min(Math.Max(segundos, RegaMinimaSegundos), maxima));
    }
}
