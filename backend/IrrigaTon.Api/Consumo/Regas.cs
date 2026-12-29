using IrrigaTon.Api.Dados;
using Microsoft.EntityFrameworkCore;

namespace IrrigaTon.Api.Consumo;

/// <summary>O que um comando confirmado diz sobre a água: quando a bomba obedeceu, por quanto tempo e em que solo.</summary>
/// <param name="Em">Quando o aparelho confirmou.</param>
public record ComandoConfirmado(
    string IrrigadorId, int? SoloId, AcaoDaBomba Acao, DateTime Em, int Segundos, double? VazaoLitrosPorMinuto);

/// <summary>Um trecho em que a água correu.</summary>
/// <param name="Litros">Nulo quando ninguém informou a vazão do irrigador.</param>
public record Rega(int? SoloId, DateTime Inicio, double Segundos, double? Litros);

/// <summary>Reconstrói as regas a partir dos comandos confirmados, que ficam todos guardados.</summary>
public static class Regas
{
    /// <summary>
    /// Cada comando de ligar vale pelo tempo pedido, ou até o próximo comando do mesmo irrigador
    /// (parar, ou ligar de novo), ou até agora, o que vier antes.
    /// </summary>
    public static List<Rega> Calcular(IEnumerable<ComandoConfirmado> comandos, DateTime agora)
    {
        var regas = new List<Rega>();
        foreach (var doIrrigador in comandos.GroupBy(c => c.IrrigadorId))
        {
            var emOrdem = doIrrigador.OrderBy(c => c.Em).ToList();
            for (var n = 0; n < emOrdem.Count; n++)
            {
                var c = emOrdem[n];
                if (c.Acao != AcaoDaBomba.Ligar) continue;

                var fim = c.Em.AddSeconds(c.Segundos);
                if (n + 1 < emOrdem.Count && emOrdem[n + 1].Em < fim) fim = emOrdem[n + 1].Em;
                if (agora < fim) fim = agora;

                var segundos = (fim - c.Em).TotalSeconds;
                if (segundos > 0) regas.Add(new Rega(c.SoloId, c.Em, segundos, c.VazaoLitrosPorMinuto * segundos / 60));
            }
        }
        return regas;
    }

    /// <summary>As regas que começaram de <paramref name="desde"/> até agora, em todos os solos.</summary>
    public static async Task<List<Rega>> CarregarAsync(
        IrrigaTonDbContext db, DateTime desde, DateTime agora, CancellationToken ct)
    {
        // Um pouco antes, porque a confirmação chega depois de o comando ser criado
        var criadosDesde = desde.AddMinutes(-10);
        var comandos = await db.Comandos.AsNoTracking()
            .Where(c => c.Estado == EstadoDoComando.Confirmado && c.RespondidoEm != null && c.CriadoEm >= criadosDesde)
            .Select(c => new { c.IrrigadorId, c.SoloId, c.Acao, c.RespondidoEm, c.DuracaoSegundos, c.VazaoLitrosPorMinuto })
            .ToListAsync(ct);

        // Quem informou a vazão depois também vê em litros o que já tinha regado sem ela
        var vazoes = await db.Irrigadores.AsNoTracking()
            .Where(i => i.VazaoLitrosPorMinuto != null)
            .ToDictionaryAsync(i => i.Id, i => i.VazaoLitrosPorMinuto, ct);

        return Calcular(comandos.Select(c => new ComandoConfirmado(
                c.IrrigadorId, c.SoloId, c.Acao, c.RespondidoEm!.Value, c.DuracaoSegundos ?? 0,
                c.VazaoLitrosPorMinuto ?? vazoes.GetValueOrDefault(c.IrrigadorId))), agora)
            .Where(r => r.Inicio >= desde)
            .ToList();
    }
}
