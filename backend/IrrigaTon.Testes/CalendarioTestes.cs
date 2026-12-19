using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Dados;

namespace IrrigaTon.Testes;

/// <summary>Os horários são no fuso de São Paulo (UTC-3, sem horário de verão). 18/12/2026 é uma sexta.</summary>
public class CalendarioTestes
{
    private static readonly TimeZoneInfo Fuso = TimeZoneInfo.FindSystemTimeZoneById("America/Sao_Paulo");

    /// <summary>Um horário local de São Paulo, em UTC.</summary>
    private static DateTime Local(int dia, int hora, int minuto = 0) =>
        new DateTime(2026, 12, dia, hora, minuto, 0, DateTimeKind.Utc).AddHours(3);

    private static Agendamento Horarios(params string[] horarios) => new()
    {
        Nome = "teste",
        Tipo = TipoDeAgendamento.Horarios,
        Horarios = [.. horarios.Select(TimeOnly.Parse)],
        DuracaoSegundos = 10
    };

    private static Agendamento Intervalo(int minutos, string? inicio = null, string? fim = null) => new()
    {
        Nome = "teste",
        Tipo = TipoDeAgendamento.Intervalo,
        IntervaloMinutos = minutos,
        JanelaInicio = inicio is null ? null : TimeOnly.Parse(inicio),
        JanelaFim = fim is null ? null : TimeOnly.Parse(fim),
        DuracaoSegundos = 10
    };

    [Fact]
    public void Proximo_horario_do_mesmo_dia()
    {
        Assert.Equal(Local(18, 18), Calendario.Proxima(Horarios("06:00", "18:00"), Local(18, 8), Fuso));
    }

    [Fact]
    public void Depois_do_ultimo_horario_vai_para_o_dia_seguinte()
    {
        Assert.Equal(Local(19, 6), Calendario.Proxima(Horarios("18:00", "06:00"), Local(18, 19), Fuso));
    }

    [Fact]
    public void Exatamente_no_horario_conta_o_proximo()
    {
        // O executor recalcula logo depois de rodar: não pode cair no mesmo horário de novo
        Assert.Equal(Local(18, 18), Calendario.Proxima(Horarios("06:00", "18:00"), Local(18, 6), Fuso));
    }

    [Fact]
    public void Pula_os_dias_nao_marcados()
    {
        var segunda = Horarios("06:00");
        segunda.Dias = [DayOfWeek.Monday];

        Assert.Equal(Local(21, 6), Calendario.Proxima(segunda, Local(18, 8), Fuso));
    }

    [Fact]
    public void Dia_marcado_que_ja_passou_volta_na_semana_seguinte()
    {
        var sexta = Horarios("06:00");
        sexta.Dias = [DayOfWeek.Friday];

        Assert.Equal(Local(25, 6), Calendario.Proxima(sexta, Local(18, 8), Fuso));
    }

    [Theory]
    [InlineData(7, 30, 8, 0)]   // no meio da janela: o próximo múltiplo a partir das 06:00
    [InlineData(17, 0, 18, 0)]  // o fim da janela entra
    [InlineData(5, 0, 6, 0)]    // antes da janela: o início dela
    public void Intervalo_dentro_da_janela(int hora, int minuto, int horaEsperada, int minutoEsperado)
    {
        var aCadaDuasHoras = Intervalo(120, "06:00", "18:00");

        Assert.Equal(Local(18, horaEsperada, minutoEsperado),
            Calendario.Proxima(aCadaDuasHoras, Local(18, hora, minuto), Fuso));
    }

    [Fact]
    public void Intervalo_depois_da_janela_vai_para_o_dia_seguinte()
    {
        Assert.Equal(Local(19, 6), Calendario.Proxima(Intervalo(120, "06:00", "18:00"), Local(18, 18, 30), Fuso));
    }

    [Fact]
    public void Intervalo_sem_janela_conta_a_partir_da_meia_noite()
    {
        Assert.Equal(Local(18, 1, 30), Calendario.Proxima(Intervalo(90), Local(18, 1), Fuso));
        Assert.Equal(Local(19, 0), Calendario.Proxima(Intervalo(90), Local(18, 22, 31), Fuso));
    }

    [Fact]
    public void Desativado_ou_sem_dias_nao_tem_proxima()
    {
        var desativado = Horarios("06:00");
        desativado.Ativo = false;
        var semDias = Horarios("06:00");
        semDias.Dias = [];

        Assert.Null(Calendario.Proxima(desativado, Local(18, 5), Fuso));
        Assert.Null(Calendario.Proxima(semDias, Local(18, 5), Fuso));
    }

    [Fact]
    public void Horario_de_verao_segue_a_hora_local_e_pula_a_hora_que_nao_existe()
    {
        // Em Nova York, 08/03/2026 às 02:00 o relógio pula para 03:00: 02:30 não existe nesse dia
        var novaYork = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        var agendamento = Horarios("02:30", "07:00");
        var antes = new DateTime(2026, 3, 8, 6, 0, 0, DateTimeKind.Utc); // 01:00 EST

        var proxima = Calendario.Proxima(agendamento, antes, novaYork);

        // 07:00 local já é EDT (UTC-4), não mais EST (UTC-5)
        Assert.Equal(new DateTime(2026, 3, 8, 11, 0, 0, DateTimeKind.Utc), proxima);
    }
}
