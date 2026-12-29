using IrrigaTon.Api.Irrigacao;

namespace IrrigaTon.Api.Cadastro;

/// <summary>
/// Uma cultura pronta (seção Culturas da configuração): escolher uma no cadastro do solo preenche os limites dele.
/// São pontos de partida. O solo guarda os próprios números, então mudar a lista não mexe em quem já escolheu.
/// </summary>
public class Cultura
{
    public required string Nome { get; init; }
    public required LimitesDeUmidade Umidade { get; init; }
    public required FaixaDePh Ph { get; init; }
}
