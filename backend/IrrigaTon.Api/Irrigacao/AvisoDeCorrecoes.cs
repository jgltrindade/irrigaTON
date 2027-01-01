using System.Threading.Channels;
using Microsoft.EntityFrameworkCore;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;

namespace IrrigaTon.Api.Irrigacao;

/// <param name="Correcao">Nula quando o solo dele deixou de corrigir o pH.</param>
public record CorrecaoDoIrrigador(string IrrigadorId, EstadoDaCorrecao? Correcao);

/// <summary>
/// Conta ao painel quando a correção de pH de um irrigador muda de situação. Um comando, a água abrindo ou
/// fechando e o cadastro mudam na hora; as leituras e o fim da espera são vistos de tempos em tempos.
/// </summary>
public class AvisoDeCorrecoes(
    IServiceScopeFactory escopos, CorrecoesDePh correcoes, CanalDeEventos eventos, TimeProvider relogio,
    ILogger<AvisoDeCorrecoes> log) : BackgroundService
{
    private static readonly TimeSpan Ronda = TimeSpan.FromSeconds(10);

    private Dictionary<string, EstadoDaCorrecao> avisadas = [];

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        // Uma vaga só: vários eventos seguidos viram uma conta
        var chamados = Channel.CreateBounded<bool>(new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropWrite });
        await Task.WhenAll(OuvirAsync(chamados.Writer, ct), MarcarRondaAsync(chamados.Writer, ct), AtenderAsync(chamados.Reader, ct));
    }

    private async Task OuvirAsync(ChannelWriter<bool> chamados, CancellationToken ct)
    {
        await foreach (var evento in eventos.AssinarAsync(ct))
            if (evento.EventType is TipoDeEvento.Comando or TipoDeEvento.Irrigador or TipoDeEvento.Cadastro)
                chamados.TryWrite(true);
    }

    private async Task MarcarRondaAsync(ChannelWriter<bool> chamados, CancellationToken ct)
    {
        using var timer = new PeriodicTimer(Ronda, relogio);
        do chamados.TryWrite(true);
        while (await timer.WaitForNextTickAsync(ct));
    }

    private async Task AtenderAsync(ChannelReader<bool> chamados, CancellationToken ct)
    {
        await foreach (var _ in chamados.ReadAllAsync(ct))
        {
            try
            {
                await using var escopo = escopos.CreateAsyncScope();
                await AvisarAsync(escopo.ServiceProvider.GetRequiredService<IrrigaTonDbContext>(), ct);
            }
            catch (Exception erro) when (!ct.IsCancellationRequested)
            {
                log.LogWarning("Aviso das correções de pH falhou: {Erro}", erro.Message);
            }
        }
    }

    public async Task AvisarAsync(IrrigaTonDbContext db, CancellationToken ct)
    {
        var irrigadores = await db.Irrigadores.AsNoTracking().Where(i => i.RemovidoEm == null).ToListAsync(ct);
        var atuais = await correcoes.EstadosAsync(db, irrigadores, ct);

        foreach (var (id, estado) in atuais)
            if (avisadas.GetValueOrDefault(id) != estado)
                eventos.Publicar(TipoDeEvento.Correcao, new CorrecaoDoIrrigador(id, estado));
        foreach (var id in avisadas.Keys.Where(id => !atuais.ContainsKey(id)))
            eventos.Publicar(TipoDeEvento.Correcao, new CorrecaoDoIrrigador(id, null));

        avisadas = atuais;
    }
}
