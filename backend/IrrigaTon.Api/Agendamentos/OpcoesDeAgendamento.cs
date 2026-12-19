namespace IrrigaTon.Api.Agendamentos;

public class OpcoesDeAgendamento
{
    /// <summary>O fuso da fazenda, no formato IANA. Os horários dos agendamentos valem nele.</summary>
    public string FusoHorario { get; init; } = "America/Sao_Paulo";

    /// <summary>
    /// Se a API ficou fora do ar e passou do horário por mais que isto, a rega é dada como perdida
    /// em vez de acontecer atrasada: regar às 11h o que era para as 6h pode fazer mais mal que bem.
    /// </summary>
    public int ToleranciaDeAtrasoMinutos { get; init; } = 5;

    public int VerificarACadaSegundos { get; init; } = 10;

    public TimeZoneInfo Fuso() => TimeZoneInfo.FindSystemTimeZoneById(FusoHorario);
}
