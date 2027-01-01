using System.Text.RegularExpressions;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Irrigacao;

namespace IrrigaTon.Api.Cadastro;

public record PedidoDeSetor(string? Nome);

/// <summary>
/// O solo inteiro, com o que está associado a ele: quem ficar de fora deste pedido fica sem solo.
/// Um aparelho que estava em outro solo muda para este.
/// </summary>
/// <param name="LimitesDeUmidade">Nulo deixa o solo com os limites padrão da fazenda.</param>
/// <param name="FaixaDePh">Nula deixa o solo com a faixa padrão da fazenda.</param>
/// <param name="Cultura">O que está plantado, só para informar. Os limites vêm no próprio pedido.</param>
/// <param name="LimiteDiarioMinutos">Nulo deixa o solo com o limite diário padrão da fazenda.</param>
/// <param name="ConsideraChuva">Se a chuva prevista adia a rega. Considera, se não vier.</param>
/// <param name="CorrecaoDePh">Beta. Nula deixa o pH só avisando.</param>
public record PedidoDeSolo(
    string? Nome, int? SetorId, string? IrrigadorId = null, List<string>? SensorIds = null,
    PedidoDeLimitesDeUmidade? LimitesDeUmidade = null, PedidoDeFaixaDePh? FaixaDePh = null,
    string? Cultura = null, int? LimiteDiarioMinutos = null, bool ConsideraChuva = true,
    PedidoDeCorrecaoDePh? CorrecaoDePh = null);

/// <summary>Os números podem faltar no pedido, e isso é um erro a explicar, não um zero.</summary>
public record PedidoDeLimitesDeUmidade(double? Minima, double? Critica, double? Maxima = null)
{
    public string? Erro() =>
        Minima is null || Critica is null ? "Informe a mínima e a crítica, ou use os limites padrão."
        : Critica < 0 || Minima > 100 || Maxima > 100 ? "Os limites de umidade vão de 0 a 100%."
        : Critica >= Minima ? "A umidade crítica precisa ficar abaixo da mínima."
        : Maxima <= Minima ? "A umidade máxima precisa ficar acima da mínima."
        : null;

    public LimitesDeUmidade Limites() => new() { Minima = Minima!.Value, Critica = Critica!.Value, Maxima = Maxima };
}

public record PedidoDeFaixaDePh(double? Minimo, double? Maximo)
{
    public string? Erro() =>
        Minimo is null || Maximo is null ? "Informe o mínimo e o máximo do pH, ou use a faixa padrão."
        : Minimo < 0 || Maximo > 14 ? "O pH vai de 0 a 14."
        : Minimo >= Maximo ? "O pH mínimo precisa ficar abaixo do máximo."
        : null;

    public FaixaDePh Faixa() => new() { Minimo = Minimo!.Value, Maximo = Maximo!.Value };
}

public record PedidoDeCorrecaoDePh(double? Tolerancia, int? MaximoPorDia)
{
    public string? Erro() =>
        Tolerancia is null || MaximoPorDia is null ? "Informe a distância da faixa e as correções por dia, ou desligue a correção."
        : Tolerancia is < 0.1 or > 3 ? "A distância da faixa vai de 0,1 a 3."
        : MaximoPorDia is < 1 or > 24 ? "As correções vão de 1 a 24 por dia."
        : null;

    public CorrecaoDePh Correcao() => new() { Tolerancia = Tolerancia!.Value, MaximoPorDia = MaximoPorDia!.Value };
}

/// <param name="Id">Só no cadastro: o Id que o aparelho usa nos tópicos MQTT.</param>
/// <param name="SoloId">O solo que ele molha. Nulo deixa o irrigador sem solo.</param>
/// <param name="VazaoLitrosPorMinuto">Nula deixa o irrigador sem vazão: o consumo dele aparece só em tempo de rega.</param>
/// <param name="CorretorDePh">Beta. Nulo quando não há corretor de pH no cano dele.</param>
public record PedidoDeIrrigador(
    string? Id, string? Nome, int? SoloId, bool? RegaAutomatica, double? VazaoLitrosPorMinuto = null,
    CorretorDePh? CorretorDePh = null);

/// <param name="SoloId">O solo que ele mede. Nulo deixa o sensor sem solo.</param>
/// <param name="Mede">
/// Só no cadastro: umidade, se não vier. Depois não muda, porque é o que o aparelho é.
/// </param>
public record PedidoDeSensor(string? Id, string? Nome, int? SoloId, Grandeza? Mede = null);

public record PedidoDeAssociacao(int? SoloId);

public static partial class Validacao
{
    /// <summary>Letras, números, hífen e sublinhado: nada que quebre um tópico MQTT, como / + ou #.</summary>
    [GeneratedRegex("^[A-Za-z0-9_-]{1,64}$")]
    public static partial Regex IdDeAparelho();

    public static string? Nome(string? nome) => nome?.Trim() is { Length: > 80 } ? "O nome vai até 80 caracteres." : null;

    public static string? Cultura(string? cultura) =>
        cultura?.Trim() is { Length: > 40 } ? "A cultura vai até 40 caracteres." : null;

    public static string? LimiteDiario(int? minutos) =>
        minutos is < 1 or > 24 * 60 ? "O limite diário vai de 1 a 1440 minutos." : null;

    public static string? Vazao(double? litrosPorMinuto) =>
        litrosPorMinuto is <= 0 or > 10_000 ? "A vazão precisa ser maior que zero e ir até 10.000 litros por minuto." : null;
}
