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
public record PedidoDeSolo(
    string? Nome, int? SetorId, string? IrrigadorId = null, List<string>? SensorIds = null,
    PedidoDeLimitesDeUmidade? LimitesDeUmidade = null, PedidoDeFaixaDePh? FaixaDePh = null);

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

/// <param name="Id">Só no cadastro: o Id que o aparelho usa nos tópicos MQTT.</param>
/// <param name="SoloId">O solo que ele molha. Nulo deixa o irrigador sem solo.</param>
public record PedidoDeIrrigador(string? Id, string? Nome, int? SoloId, bool? RegaAutomatica);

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
}
