using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Dados;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Irrigacao;

/// <summary>Junta do banco o que o <see cref="MotorDeCorrecao"/> precisa saber de cada solo que corrige o pH.</summary>
public class CorrecoesDePh(
    IOptionsMonitor<OpcoesDeCorrecao> opcoes,
    IOptionsMonitor<FaixaDePh> faixaPadrao,
    IOptionsMonitor<RegrasDeIrrigacao> regras,
    IOptionsMonitor<OpcoesDeAgendamento> agendamentos,
    TimeProvider relogio)
{
    /// <returns>Um estado por irrigador, só para aqueles cujo solo ligou a correção.</returns>
    public async Task<Dictionary<string, EstadoDaCorrecao>> EstadosAsync(
        IrrigaTonDbContext db, IEnumerable<Irrigador> irrigadores, CancellationToken ct)
    {
        var estados = new Dictionary<string, EstadoDaCorrecao>();

        // Com a correção desligada em todos os solos, que é como tudo começa, a conta termina aqui
        var solos = await db.Solos.AsNoTracking()
            .Where(s => s.CorrecaoDePh != null)
            .ToDictionaryAsync(s => s.Id, ct);
        var quemCorrige = irrigadores.Where(i => i.SoloId is { } id && solos.ContainsKey(id)).ToList();
        if (quemCorrige.Count == 0) return estados;

        var agora = relogio.GetUtcNow().UtcDateTime;
        var o = opcoes.CurrentValue;
        var fuso = agendamentos.CurrentValue.Fuso();
        var inicioDoDia = Calendario.InicioDoDia(Calendario.DiaDe(agora, fuso), fuso);

        // As correções são do solo: trocar o irrigador não zera a espera nem o limite do dia
        var feitas = (await FeitasAsync(db, Antes(inicioDoDia, agora.AddMinutes(-Math.Max(o.EsperaMinutos, o.MediaMinutos))), ct))
            .ToLookup(c => c.SoloId);

        foreach (var irrigador in quemCorrige)
        {
            var solo = solos[irrigador.SoloId!.Value];
            var doSolo = feitas[solo.Id].OrderByDescending(c => c.CriadoEm).ToList();
            var ultima = doSolo.FirstOrDefault();

            // O que foi medido antes da última correção não diz se precisa de outra
            var desde = agora.AddMinutes(-o.MediaMinutos);
            if (ultima?.CriadoEm.AddSeconds(ultima.DuracaoSegundos ?? 0) is { } fim && fim > desde) desde = fim;

            estados[irrigador.Id] = MotorDeCorrecao.Avaliar(new DadosDaCorrecao(
                solo.CorrecaoDePh!,
                solo.FaixaDePh ?? faixaPadrao.CurrentValue,
                irrigador.CorretorDePh,
                await PhMedioAsync(db, solo.Id, desde, agora, ct),
                ultima is null ? null : new UltimaCorrecao(ultima.CriadoEm, ultima.CorrecaoDePh!.Value,
                    await EmAndamentoAsync(db, ultima, irrigador, agora, ct), ultima.CorrecaoConfirmada == true),
                doSolo.Count(c => c.CriadoEm >= inicioDoDia)), o, agora);
        }

        return estados;
    }

    /// <summary>
    /// As regas que levaram corretor. Uma sem resposta conta, porque o aparelho pode ter dosado:
    /// na dúvida, é melhor esperar do que dar uma dose em cima da outra.
    /// </summary>
    private static async Task<List<Comando>> FeitasAsync(IrrigaTonDbContext db, DateTime desde, CancellationToken ct) =>
        (await db.Comandos.AsNoTracking()
            .Where(c => c.CriadoEm >= desde && c.CorrecaoDePh != null && c.Estado != EstadoDoComando.Recusado)
            .ToListAsync(ct))
        .Where(c => c.Estado != EstadoDoComando.SemResposta || c.Tentativas > 0)
        .ToList();

    /// <summary>A caminho do aparelho, ou regando agora sem que outro comando tenha entrado no lugar.</summary>
    private static async Task<bool> EmAndamentoAsync(
        IrrigaTonDbContext db, Comando correcao, Irrigador irrigador, DateTime agora, CancellationToken ct)
    {
        if (correcao.IrrigadorId != irrigador.Id) return false;
        if (correcao.Estado is EstadoDoComando.Pendente or EstadoDoComando.Enviado) return true;

        return correcao.CorrecaoConfirmada == true && irrigador.LigadoEm(agora)
            && !await db.Comandos.AnyAsync(c => c.IrrigadorId == irrigador.Id
                && c.CriadoEm > correcao.CriadoEm && c.Estado == EstadoDoComando.Confirmado, ct);
    }

    /// <summary>A média dos sensores de pH do solo que estão medindo agora. Nula se nenhum está.</summary>
    private async Task<double?> PhMedioAsync(
        IrrigaTonDbContext db, int soloId, DateTime desde, DateTime agora, CancellationToken ct)
    {
        var validade = TimeSpan.FromMinutes(regras.CurrentValue.LeituraValidaPorMinutos);
        var sensores = (await db.Sensores.AsNoTracking()
                .Where(s => s.SoloId == soloId && s.Mede == Grandeza.Ph && s.RemovidoEm == null && s.Online)
                .ToListAsync(ct))
            .Where(s => s is { UltimoPh: not null, UltimaLeituraEm: { } em } && agora - em <= validade)
            .ToList();
        if (sensores.Count == 0) return null;

        // Um sensor por vez, para todos pesarem igual mesmo que um deles mande mais leituras
        var medias = new List<double>();
        foreach (var sensor in sensores)
            medias.Add(await db.Leituras
                .Where(l => l.SensorId == sensor.Id && l.MotivoInvalida == null && l.Ph != null && l.MedidaEm >= desde)
                .AverageAsync(l => l.Ph, ct) ?? sensor.UltimoPh!.Value);

        return Math.Round(medias.Average(), 2);
    }

    private static DateTime Antes(DateTime a, DateTime b) => a < b ? a : b;
}
