using System.Globalization;
using IrrigaTon.Api.Dados;

namespace IrrigaTon.Api.Agendamentos;

/// <summary>Um agendamento como a API devolve: horários em "HH:mm" e dias de 0 (domingo) a 6 (sábado).</summary>
public record AgendamentoResposta(
    int Id, string Nome, bool Ativo, TipoDeAgendamento Tipo,
    IReadOnlyList<string> Horarios, int? IntervaloMinutos, string? JanelaInicio, string? JanelaFim,
    IReadOnlyList<int> Dias, int DuracaoSegundos, bool PularSeNaoPrecisar,
    IReadOnlyList<string> IrrigadorIds, IReadOnlyList<int> SetorIds,
    DateTime CriadoEm, DateTime? UltimaExecucaoEm, DateTime? ProximaExecucaoEm)
{
    public static AgendamentoResposta De(Agendamento a) => new(
        a.Id, a.Nome, a.Ativo, a.Tipo,
        [.. a.Horarios.Order().Select(Hora)], a.IntervaloMinutos,
        a.JanelaInicio is { } inicio ? Hora(inicio) : null,
        a.JanelaFim is { } fim ? Hora(fim) : null,
        [.. a.Dias.Select(d => (int)d).Order()], a.DuracaoSegundos, a.PularSeNaoPrecisar,
        [.. a.Irrigadores.Where(i => i.RemovidoEm == null).Select(i => i.Id).Order()],
        [.. a.Setores.Select(s => s.Id).Order()],
        a.CriadoEm, a.UltimaExecucaoEm, a.ProximaExecucaoEm);

    private static string Hora(TimeOnly h) => h.ToString("HH:mm", CultureInfo.InvariantCulture);
}

/// <summary>Corpo do POST e do PUT de um agendamento.</summary>
public record PedidoDeAgendamento(
    string? Nome,
    TipoDeAgendamento Tipo,
    List<string>? Horarios,
    int? IntervaloMinutos,
    string? JanelaInicio,
    string? JanelaFim,
    List<int>? Dias,
    int DuracaoSegundos,
    List<string>? IrrigadorIds,
    List<int>? SetorIds,
    bool? Ativo = true,
    bool? PularSeNaoPrecisar = true)
{
    public const int IntervaloMinimoMinutos = 5;

    /// <summary>Os erros por campo, no formato do ValidationProblem. Vazio quando está tudo certo.</summary>
    public Dictionary<string, string[]> Validar()
    {
        var erros = new Dictionary<string, string[]>();
        void Erro(string campo, string texto) => erros[campo] = [texto];

        if (string.IsNullOrWhiteSpace(Nome) || Nome.Trim().Length > 80)
            Erro("nome", "Dê um nome de 1 a 80 caracteres.");

        if (DuracaoSegundos is < 1 or > Comando.DuracaoMaximaSegundos)
            Erro("duracaoSegundos", $"A rega dura de 1 a {Comando.DuracaoMaximaSegundos} segundos.");

        if (Dias is not { Count: > 0 } || Dias.Any(d => d is < 0 or > 6))
            Erro("dias", "Marque pelo menos um dia da semana.");

        if (Tipo == TipoDeAgendamento.Horarios)
        {
            if (Horarios is not { Count: > 0 and <= 24 } || Horarios.Any(h => !TentarHora(h, out _)))
                Erro("horarios", "Informe de 1 a 24 horários no formato 06:30.");
        }
        else
        {
            if (IntervaloMinutos is not (>= IntervaloMinimoMinutos and <= 1440))
                Erro("intervaloMinutos", $"O intervalo vai de {IntervaloMinimoMinutos} a 1440 minutos.");

            var inicioOk = TentarHoraOpcional(JanelaInicio, out var inicio);
            var fimOk = TentarHoraOpcional(JanelaFim, out var fim);
            if (!inicioOk) Erro("janelaInicio", "Use o formato 06:30.");
            if (!fimOk) Erro("janelaFim", "Use o formato 18:00.");
            if (inicioOk && fimOk && inicio is { } i && fim is { } f && f <= i)
                Erro("janelaFim", "O fim da janela precisa ser depois do início.");
        }

        if ((IrrigadorIds?.Count ?? 0) + (SetorIds?.Count ?? 0) == 0)
            Erro("alvos", "Escolha pelo menos um irrigador ou setor.");

        return erros;
    }

    /// <summary>Copia o pedido, já validado, para o agendamento.</summary>
    public void Aplicar(Agendamento a, List<Irrigador> irrigadores, List<Setor> setores)
    {
        a.Nome = Nome!.Trim();
        a.Tipo = Tipo;
        a.Ativo = Ativo ?? true;
        a.PularSeNaoPrecisar = PularSeNaoPrecisar ?? true;
        a.DuracaoSegundos = DuracaoSegundos;
        a.Dias = [.. Dias!.Distinct().Order().Select(d => (DayOfWeek)d)];

        if (Tipo == TipoDeAgendamento.Horarios)
        {
            a.Horarios = [.. Horarios!.Select(h => { TentarHora(h, out var hora); return hora; }).Distinct().Order()];
            a.IntervaloMinutos = null;
            a.JanelaInicio = a.JanelaFim = null;
        }
        else
        {
            a.Horarios = [];
            a.IntervaloMinutos = IntervaloMinutos;
            TentarHoraOpcional(JanelaInicio, out var inicio);
            TentarHoraOpcional(JanelaFim, out var fim);
            a.JanelaInicio = inicio;
            a.JanelaFim = fim;
        }

        a.Irrigadores = irrigadores;
        a.Setores = setores;
    }

    private static bool TentarHora(string? texto, out TimeOnly hora) =>
        TimeOnly.TryParseExact(texto, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out hora);

    private static bool TentarHoraOpcional(string? texto, out TimeOnly? hora)
    {
        hora = null;
        if (string.IsNullOrWhiteSpace(texto)) return true;
        if (!TentarHora(texto, out var h)) return false;
        hora = h;
        return true;
    }
}
