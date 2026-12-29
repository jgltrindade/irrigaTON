using System.Text.RegularExpressions;
using IrrigaTon.Api.Dados;

namespace IrrigaTon.Api.Cadastro;

public record PedidoDeSetor(string? Nome);

/// <param name="Id">Só no cadastro: o Id que o aparelho usa nos tópicos MQTT.</param>
public record PedidoDeIrrigador(string? Id, string? Nome, int? SetorId, bool? RegaAutomatica);

/// <param name="IrrigadorId">Nulo deixa o sensor desassociado. Associado, o sensor fica no setor do irrigador.</param>
/// <param name="Mede">
/// Só no cadastro: umidade, se não vier. Depois não muda, porque é o que o aparelho é.
/// </param>
public record PedidoDeSensor(string? Id, string? Nome, int? SetorId, string? IrrigadorId, Grandeza? Mede = null);

public record PedidoDeAssociacao(string? IrrigadorId);

public static partial class Validacao
{
    /// <summary>Letras, números, hífen e sublinhado: nada que quebre um tópico MQTT, como / + ou #.</summary>
    [GeneratedRegex("^[A-Za-z0-9_-]{1,64}$")]
    public static partial Regex IdDeAparelho();

    public static string? Nome(string? nome) => nome?.Trim() is { Length: > 80 } ? "O nome vai até 80 caracteres." : null;
}
