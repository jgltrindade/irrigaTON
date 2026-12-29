using IrrigaTon.Api.Dados;

namespace IrrigaTon.Api.Agendamentos;

/// <summary>Calcula quando um agendamento roda. Não acessa banco nem relógio, então cada caso tem teste.</summary>
public static class Calendario
{
    /// <summary>
    /// O primeiro horário do agendamento depois de <paramref name="depoisDe"/> (UTC), também em UTC.
    /// Nulo se não houver nenhum na próxima semana, como um agendamento sem dias marcados.
    /// </summary>
    public static DateTime? Proxima(Agendamento agendamento, DateTime depoisDe, TimeZoneInfo fuso)
    {
        if (!agendamento.Ativo || agendamento.Dias.Count == 0) return null;

        var local = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(depoisDe, DateTimeKind.Utc), fuso);
        var hoje = DateOnly.FromDateTime(local);
        var horarios = HorariosDoDia(agendamento).ToList();

        // Até 7 dias à frente: hoje pode já ter passado e só um dia da semana estar marcado
        for (var d = 0; d <= 7; d++)
        {
            var dia = hoje.AddDays(d);
            if (!agendamento.Dias.Contains(dia.DayOfWeek)) continue;

            foreach (var hora in horarios)
            {
                var momento = dia.ToDateTime(hora);
                if (momento <= local || fuso.IsInvalidTime(momento)) continue; // pula o buraco do horário de verão
                return TimeZoneInfo.ConvertTimeToUtc(momento, fuso);
            }
        }

        return null;
    }

    /// <summary>O dia da fazenda num momento em UTC.</summary>
    public static DateOnly DiaDe(DateTime utc, TimeZoneInfo fuso) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), fuso));

    /// <summary>Quando o dia da fazenda começa, em UTC.</summary>
    public static DateTime InicioDoDia(DateOnly dia, TimeZoneInfo fuso)
    {
        var inicio = dia.ToDateTime(TimeOnly.MinValue);
        while (fuso.IsInvalidTime(inicio)) inicio = inicio.AddMinutes(30); // o horário de verão já começou à meia-noite
        return TimeZoneInfo.ConvertTimeToUtc(inicio, fuso);
    }

    /// <summary>Os horários de um dia, em ordem.</summary>
    public static IEnumerable<TimeOnly> HorariosDoDia(Agendamento agendamento) => agendamento.Tipo switch
    {
        TipoDeAgendamento.Horarios => agendamento.Horarios.Distinct().Order(),
        _ => Intervalos(agendamento)
    };

    private static IEnumerable<TimeOnly> Intervalos(Agendamento agendamento)
    {
        if (agendamento.IntervaloMinutos is not (> 0 and var minutos)) yield break;

        var inicio = (agendamento.JanelaInicio ?? TimeOnly.MinValue).ToTimeSpan();
        var fim = (agendamento.JanelaFim ?? TimeOnly.MaxValue).ToTimeSpan(); // o fim da janela entra

        for (var t = inicio; t <= fim && t < TimeSpan.FromDays(1); t += TimeSpan.FromMinutes(minutos))
            yield return TimeOnly.FromTimeSpan(t);
    }
}
