using IrrigaTon.Api.Agendamentos;
using Microsoft.EntityFrameworkCore;

namespace IrrigaTon.Api.Dados;

/// <summary>
/// Cadastra uma fazenda de exemplo que combina com o simulador no padrão (4 irrigadores com 2 sensores cada),
/// para o painel já abrir com algo. Só roda com o banco vazio e com Demonstracao:Semear ligado.
/// </summary>
public static class FazendaDeDemonstracao
{
    public static async Task SemearAsync(IrrigaTonDbContext db, DateTime agora, TimeZoneInfo fuso, CancellationToken ct)
    {
        if (await db.Setores.AnyAsync(ct) || await db.Aparelhos.AnyAsync(ct)) return;

        var norte = new Setor { Nome = "Talhão Norte", CriadoEm = agora };
        var sul = new Setor { Nome = "Talhão Sul", CriadoEm = agora };
        db.Setores.AddRange(norte, sul);
        await db.SaveChangesAsync(ct);

        var irrigadores = new List<Irrigador>();
        for (var n = 1; n <= 4; n++)
        {
            var setor = n <= 2 ? norte : sul;
            var irrigador = new Irrigador { Id = $"irrigador-{n:00}", Nome = $"Linha {n}", SetorId = setor.Id, CriadoEm = agora };
            irrigadores.Add(irrigador);
            db.Irrigadores.Add(irrigador);

            // No simulador, os sensores 1 e 2 ficam na área do irrigador 1, os 3 e 4 na do 2, e assim por diante
            for (var s = 2 * n - 1; s <= 2 * n; s++)
                db.Sensores.Add(new Sensor
                {
                    Id = $"sensor-{s:00}", Nome = $"Sensor {s}", IrrigadorId = irrigador.Id, SetorId = setor.Id, CriadoEm = agora
                });
        }

        var agendamentos = new[]
        {
            new Agendamento
            {
                Nome = "Manhã e fim de tarde",
                Tipo = TipoDeAgendamento.Horarios,
                Horarios = [new TimeOnly(6, 0), new TimeOnly(18, 0)],
                DuracaoSegundos = 20,
                PularSeNaoPrecisar = true,
                Setores = [sul],
                CriadoEm = agora
            },
            new Agendamento
            {
                Nome = "Ciclo curto da Linha 2",
                Tipo = TipoDeAgendamento.Intervalo,
                IntervaloMinutos = 15,
                DuracaoSegundos = 8,
                PularSeNaoPrecisar = false,
                Irrigadores = [irrigadores[1]],
                CriadoEm = agora
            }
        };
        foreach (var agendamento in agendamentos)
        {
            agendamento.ProximaExecucaoEm = Calendario.Proxima(agendamento, agora, fuso);
            db.Agendamentos.Add(agendamento);
        }

        await db.SaveChangesAsync(ct);
    }
}
