namespace IrrigaTon.Api.Dados;

public enum TipoDeAgendamento
{
    /// <summary>Em horários fixos do dia, como 06:00 e 18:00.</summary>
    Horarios,

    /// <summary>A cada tantos minutos, dentro de uma janela do dia (ou o dia todo).</summary>
    Intervalo
}

/// <summary>
/// Uma rotina de rega. Os horários são no fuso da fazenda, não em UTC:
/// "06:00" é seis da manhã lá, o ano todo.
/// </summary>
public class Agendamento
{
    public int Id { get; init; }
    public required string Nome { get; set; }
    public bool Ativo { get; set; } = true;
    public TipoDeAgendamento Tipo { get; set; }

    /// <summary>Para <see cref="TipoDeAgendamento.Horarios"/>.</summary>
    public List<TimeOnly> Horarios { get; set; } = [];

    /// <summary>Para <see cref="TipoDeAgendamento.Intervalo"/>: começa no início da janela e repete a cada tantos minutos.</summary>
    public int? IntervaloMinutos { get; set; }
    public TimeOnly? JanelaInicio { get; set; }
    public TimeOnly? JanelaFim { get; set; }

    public List<DayOfWeek> Dias { get; set; } = [.. Enum.GetValues<DayOfWeek>()];

    public int DuracaoSegundos { get; set; }

    /// <summary>
    /// Ligado, o agendamento consulta a regra no horário e não rega se o solo já estiver úmido
    /// ou se houver chuva prevista. Desligado, rega de qualquer jeito.
    /// </summary>
    public bool PularSeNaoPrecisar { get; set; } = true;

    // Os alvos: solos escolhidos um a um e setores inteiros, regados pelo irrigador que cada solo tiver na hora.
    // O setor vale pelo que ele tem na hora de regar, então um solo novo no setor já entra.
    public List<Solo> Solos { get; set; } = [];
    public List<Setor> Setores { get; set; } = [];

    public DateTime CriadoEm { get; init; }
    public DateTime? UltimaExecucaoEm { get; set; }

    /// <summary>Em UTC. Nula quando o agendamento está desativado ou não tem nenhum horário possível.</summary>
    public DateTime? ProximaExecucaoEm { get; set; }
}
