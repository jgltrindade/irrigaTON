using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Irrigacao;
using Microsoft.EntityFrameworkCore;

namespace IrrigaTon.Api.Dados;

/// <summary>
/// Cadastra uma fazenda de exemplo que combina com o simulador no padrão, para o painel já abrir com algo:
/// as Linhas 1 a 3 só com sensores de umidade, a 4 com umidade e pH, e a 5 só com pH. As duas últimas têm corretor de pH
/// no cano, com a correção desligada. Só roda com o banco vazio e com Demonstracao:Semear ligado.
/// </summary>
public static class FazendaDeDemonstracao
{
    public static async Task SemearAsync(IrrigaTonDbContext db, DateTime agora, TimeZoneInfo fuso, CancellationToken ct)
    {
        if (await db.Setores.AnyAsync(ct) || await db.Solos.AnyAsync(ct) || await db.Aparelhos.AnyAsync(ct)) return;

        var norte = new Setor { Nome = "Talhão Norte", CriadoEm = agora };
        var sul = new Setor { Nome = "Talhão Sul", CriadoEm = agora };
        db.Setores.AddRange(norte, sul);
        await db.SaveChangesAsync(ct);

        var solos = new List<Solo>();
        for (var n = 1; n <= 5; n++)
        {
            var solo = new Solo { Nome = $"Linha {n}", SetorId = (n <= 2 ? norte : sul).Id, CriadoEm = agora };
            solos.Add(solo);
            db.Solos.Add(solo);
            db.Irrigadores.Add(new Irrigador { Id = $"irrigador-{n:00}", Nome = $"Irrigador {n}", Solo = solo, VazaoLitrosPorMinuto = 18 + 6 * (n % 3), CorretorDePh = n >= 4 ? CorretorDePh.Ambos : null, CriadoEm = agora });

            // No simulador, os sensores 1 e 2 ficam na área do irrigador 1, os 3 e 4 na do 2, e assim por diante
            if (n <= 4)
                for (var s = 2 * n - 1; s <= 2 * n; s++)
                    db.Sensores.Add(new Sensor
                    {
                        Id = $"sensor-{s:00}", Nome = $"Sensor {s}", Mede = Grandeza.Umidade, Solo = solo, CriadoEm = agora
                    });

            // Os de pH levam o número do irrigador da área deles
            if (n >= 4)
                db.Sensores.Add(new Sensor
                {
                    Id = $"ph-{n:00}", Nome = $"Sensor pH {n}", Mede = Grandeza.Ph, Solo = solo, CriadoEm = agora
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
                Solos = [solos[1]],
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
