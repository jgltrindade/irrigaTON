using IrrigaTon.Api.Dados;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Leituras;

/// <summary>
/// Troca as leituras antigas por uma média por hora de cada sensor, para a tabela não crescer sem fim.
/// </summary>
public class LimpezaDeLeituras(
    IServiceScopeFactory escopos,
    IOptionsMonitor<OpcoesDeLeituras> opcoes,
    TimeProvider relogio,
    ILogger<LimpezaDeLeituras> log) : BackgroundService
{
    /// <summary>Quantas leituras saem por vez: pouco o bastante para não segurar a tabela enquanto chegam novas.</summary>
    public const int Lote = 2000;

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(Math.Max(1, opcoes.CurrentValue.LimparACadaMinutos)), relogio);
        do
        {
            try
            {
                var total = 0;
                int limpas;
                do
                {
                    await using var escopo = escopos.CreateAsyncScope();
                    limpas = await LimparLoteAsync(escopo.ServiceProvider.GetRequiredService<IrrigaTonDbContext>(), ct);
                    total += limpas;
                } while (limpas == Lote);

                if (total > 0) log.LogInformation("{Total} leituras antigas resumidas em médias por hora", total);
            }
            catch (Exception erro) when (!ct.IsCancellationRequested)
            {
                log.LogWarning("Limpeza das leituras falhou, nova tentativa na próxima rodada: {Erro}", erro.Message);
            }
        } while (await timer.WaitForNextTickAsync(ct));
    }

    /// <summary>
    /// Resume e apaga as leituras mais antigas, numa gravação só: ou as duas coisas acontecem, ou nenhuma.
    /// O que conta é quando a leitura chegou, então a que veio atrasada também fica pelo prazo inteiro.
    /// </summary>
    /// <returns>Quantas leituras saíram. Menos que um lote quer dizer que acabou.</returns>
    public async Task<int> LimparLoteAsync(IrrigaTonDbContext db, CancellationToken ct)
    {
        var dias = opcoes.CurrentValue.DiasDeDetalhe;
        if (dias <= 0) return 0;
        var corte = relogio.GetUtcNow().UtcDateTime.AddDays(-dias);

        // O Id segue a ordem de chegada: as mais antigas são sempre as primeiras, sem varrer a tabela
        var antigas = (await db.Leituras.OrderBy(l => l.Id).Take(Lote).ToListAsync(ct))
            .TakeWhile(l => l.RecebidaEm < corte)
            .ToList();
        if (antigas.Count == 0) return 0;

        // As inválidas saem sem deixar rastro na média
        var horas = antigas
            .Where(l => l.MotivoInvalida is null && (l.UmidadeSolo ?? l.Ph) is not null)
            .GroupBy(l => (l.SensorId, Mede: l.Ph is null ? Grandeza.Umidade : Grandeza.Ph, Hora: InicioDaHora(l.MedidaEm)));

        foreach (var hora in horas)
        {
            var (sensor, mede, inicio) = hora.Key;
            // Uma hora pode cair em dois lotes, ou ganhar depois uma leitura que chegou atrasada
            var media = await db.MediasPorHora.FindAsync([sensor, mede, inicio], ct);
            if (media is null)
                db.MediasPorHora.Add(media = new MediaPorHora { SensorId = sensor, Mede = mede, Hora = inicio });
            foreach (var leitura in hora) media.Somar((leitura.UmidadeSolo ?? leitura.Ph)!.Value);
        }

        db.Leituras.RemoveRange(antigas);
        await db.SaveChangesAsync(ct);
        return antigas.Count;
    }

    private static DateTime InicioDaHora(DateTime em) => new(em.Year, em.Month, em.Day, em.Hour, 0, 0, em.Kind);
}
