using IrrigaTon.Api.Irrigacao;

namespace IrrigaTon.Api.Dados;

public class Dispositivo
{
    public required string Id { get; init; }
    public bool Online { get; set; }
    public DateTime CriadoEm { get; init; }
    public DateTime? UltimaLeituraEm { get; set; }
}

public class Leitura
{
    public long Id { get; init; }

    /// <summary>Identificador gerado pelo aparelho. Tem índice único, para barrar duplicatas.</summary>
    public Guid MessageId { get; init; }

    public required string DispositivoId { get; init; }

    /// <summary>Quando o sensor mediu. Pode ser bem antes de <see cref="RecebidaEm"/> se o aparelho ficou offline.</summary>
    public DateTime MedidaEm { get; init; }

    public DateTime RecebidaEm { get; init; }
    public double UmidadeSolo { get; init; }
    public double Temperatura { get; init; }
    public bool BombaLigada { get; init; }

    /// <summary>Nulo quando a leitura é válida.</summary>
    public string? MotivoInvalida { get; init; }
}

/// <summary>
/// Uma decisão da regra de irrigação, com os dados usados nela.
/// Só é gravada quando muda o motivo ou quando decide regar, para o histórico não virar ruído.
/// </summary>
public class Decisao
{
    public long Id { get; init; }
    public required string DispositivoId { get; init; }
    public DateTime DecididaEm { get; init; }
    public bool Regar { get; init; }
    public MotivoDaDecisao Motivo { get; init; }
    public required string Descricao { get; init; }
    public int? DuracaoSegundos { get; init; }

    public double? UmidadeSolo { get; init; }
    public double? ChuvaPrevistaMm { get; init; }
    public int? ProbabilidadeDeChuva { get; init; }
    public DateTime? PrevisaoConsultadaEm { get; init; }
}
