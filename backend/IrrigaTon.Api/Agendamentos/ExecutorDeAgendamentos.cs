using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using IrrigaTon.Api.Previsao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Agendamentos;

/// <summary>
/// Roda os agendamentos que chegaram no horário. Para o irrigador de cada solo alvo, grava a decisão e,
/// se for regar, o comando, na mesma transação. Quem publica no MQTT é o DespachanteDeComandos.
/// </summary>
public class ExecutorDeAgendamentos(
    IServiceScopeFactory escopos,
    ServicoDePrevisao previsoes,
    IOptionsMonitor<RegrasDeIrrigacao> regras,
    IOptionsMonitor<OpcoesDeAgendamento> opcoes,
    CorrecoesDePh correcoes,
    TimeProvider relogio,
    CanalDeEventos eventos,
    ILogger<ExecutorDeAgendamentos> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(opcoes.CurrentValue.VerificarACadaSegundos), relogio);

        do
        {
            try
            {
                await using var escopo = escopos.CreateAsyncScope();
                await ExecutarVencidosAsync(escopo.ServiceProvider.GetRequiredService<IrrigaTonDbContext>(), ct);
            }
            catch (Exception erro) when (!ct.IsCancellationRequested)
            {
                log.LogWarning("Execução dos agendamentos falhou: {Erro}", erro.Message);
            }
        }
        while (await timer.WaitForNextTickAsync(ct));
    }

    public async Task ExecutarVencidosAsync(IrrigaTonDbContext db, CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        var o = opcoes.CurrentValue;

        var vencidos = await db.Agendamentos
            .Include(a => a.Solos)
            .Include(a => a.Setores)
            .AsSplitQuery()
            .Where(a => a.Ativo && a.ProximaExecucaoEm != null && a.ProximaExecucaoEm <= agora)
            .ToListAsync(ct);
        if (vencidos.Count == 0) return;

        var previsao = await previsoes.ObterAsync(ct);
        var irrigadores = await db.Irrigadores.AsNoTracking().Where(i => i.RemovidoEm == null).ToListAsync(ct);
        var solos = await db.Solos.AsNoTracking().ToListAsync(ct);
        var inicioDoDia = Calendario.InicioDoDia(Calendario.DiaDe(agora, o.Fuso()), o.Fuso());
        var estados = await EstadoDosIrrigadores.CarregarAsync(db, irrigadores, agora, inicioDoDia, ct);
        var correcaoDe = await correcoes.EstadosAsync(db, irrigadores, ct);
        var novos = new List<object>();

        foreach (var agendamento in vencidos)
        {
            var atraso = agora - agendamento.ProximaExecucaoEm!.Value;
            if (atraso > TimeSpan.FromMinutes(o.ToleranciaDeAtrasoMinutos))
            {
                log.LogWarning("Agendamento {Nome}: a rega das {Horario:t} UTC foi perdida ({Atraso:0} min de atraso)",
                    agendamento.Nome, agendamento.ProximaExecucaoEm, atraso.TotalMinutes);
            }
            else
            {
                foreach (var irrigador in Alvos(agendamento, solos, irrigadores))
                {
                    var veredito = MotorDeDecisao.DecidirAgendado(
                        estados[irrigador.Id], previsao, regras.CurrentValue, agora,
                        agendamento.DuracaoSegundos, agendamento.PularSeNaoPrecisar);

                    var correcao = veredito.Regar ? correcaoDe.GetValueOrDefault(irrigador.Id)?.DaProximaRega() : null;
                    veredito = MotorDeCorrecao.Anotar(veredito, correcao);

                    var decisao = EstadoDosIrrigadores.Registrar(
                        irrigador.Id, veredito, previsao, agora, OrigemDaDecisao.Agendamento, agendamento.Id);
                    db.Decisoes.Add(decisao);
                    novos.Add(decisao);

                    if (!veredito.Regar) continue;

                    var comando = Comando.Novo(irrigador, AcaoDaBomba.Ligar, veredito.DuracaoSegundos,
                        OrigemDoComando.Agendamento, agora, decisao, correcao);
                    db.Comandos.Add(comando);
                    novos.Add(comando);

                    // Dois agendamentos no mesmo minuto não ligam o mesmo irrigador duas vezes
                    estados[irrigador.Id] = estados[irrigador.Id] with { Ligado = true };
                }

                agendamento.UltimaExecucaoEm = agora;
                log.LogInformation("Agendamento {Nome} executado", agendamento.Nome);
            }

            agendamento.ProximaExecucaoEm = Calendario.Proxima(agendamento, agora, o.Fuso());
        }

        await db.SaveChangesAsync(ct);

        foreach (var item in novos)
            eventos.Publicar(item is Comando ? TipoDeEvento.Comando : TipoDeEvento.Decisao, item);
        foreach (var agendamento in vencidos)
            eventos.Publicar(TipoDeEvento.Agendamento, AgendamentoResposta.De(agendamento));
    }

    /// <summary>
    /// Os irrigadores dos solos escolhidos um a um, mais os dos solos que estão hoje nos setores escolhidos, sem repetir.
    /// Um solo sem irrigador não tem o que ligar e fica de fora.
    /// </summary>
    public static IEnumerable<Irrigador> Alvos(
        Agendamento agendamento, IEnumerable<Solo> solos, IEnumerable<Irrigador> ativos)
    {
        var setores = agendamento.Setores.Select(s => s.Id).ToHashSet();
        var alvos = solos.Where(s => s.SetorId is { } setor && setores.Contains(setor)).Select(s => s.Id)
            .Concat(agendamento.Solos.Select(s => s.Id))
            .ToHashSet();
        return ativos.Where(i => i.SoloId is { } solo && alvos.Contains(solo));
    }
}
