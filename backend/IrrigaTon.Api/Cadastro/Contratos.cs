using System.Text.RegularExpressions;
using IrrigaTon.Api.Dados;

namespace IrrigaTon.Api.Cadastro;

public record PedidoDeSetor(string? Nome);

/// <summary>
/// O solo inteiro, com o que está associado a ele: quem ficar de fora deste pedido fica sem solo.
/// Um aparelho que estava em outro solo muda para este.
/// </summary>
public record PedidoDeSolo(string? Nome, int? SetorId, string? IrrigadorId = null, List<string>? SensorIds = null);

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
