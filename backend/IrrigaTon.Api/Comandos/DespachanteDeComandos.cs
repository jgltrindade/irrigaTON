using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Mqtt;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Comandos;

/// <summary>
/// Publica os comandos gravados no banco e reenvia os que o aparelho não confirmou.
/// A confirmação em si chega pelo <see cref="RecebedorDeMensagens"/>.
/// </summary>
public class DespachanteDeComandos(
    IServiceScopeFactory escopos,
    IPublicadorMqtt mqtt,
    IOptionsMonitor<OpcoesDeComando> opcoes,
    TimeProvider relogio,
    CanalDeEventos eventos,
    ILogger<DespachanteDeComandos> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(
            TimeSpan.FromMilliseconds(opcoes.CurrentValue.IntervaloDoDespachanteMs), relogio);

        while (await timer.WaitForNextTickAsync(ct))
        {
            try
            {
                await DespacharAsync(ct);
            }
            catch (Exception erro) when (!ct.IsCancellationRequested)
            {
                log.LogWarning("Despacho de comandos falhou: {Erro}", erro.Message);
            }
        }
    }

    private async Task DespacharAsync(CancellationToken ct)
    {
        await using var escopo = escopos.CreateAsyncScope();
        var db = escopo.ServiceProvider.GetRequiredService<IrrigaTonDbContext>();
        var o = opcoes.CurrentValue;

        var abertos = await db.Comandos
            .Where(c => c.Estado == EstadoDoComando.Pendente || c.Estado == EstadoDoComando.Enviado)
            .OrderBy(c => c.CriadoEm)
            .ToListAsync(ct);

        foreach (var comando in abertos)
        {
            var agora = relogio.GetUtcNow().UtcDateTime;

            switch (comando.Avaliar(agora, o))
            {
                case ProximoPasso.Desistir:
                    comando.Desistir();
                    if (!await SalvarAsync(db, ct)) break;
                    eventos.Publicar(TipoDeEvento.Comando, comando);
                    log.LogWarning("{Id}: comando {ComandoId} sem resposta, {Erro}",
                        comando.IrrigadorId, comando.Id, comando.Erro);
                    break;

                // Sem broker, espera: o comando expira sozinho se a queda demorar
                case ProximoPasso.Enviar when mqtt.Conectado:
                    // Grava antes de publicar. Se a resposta chegasse antes da gravação,
                    // o "Enviado" atrasado apagaria o "Confirmado".
                    comando.MarcarEnviado(agora);
                    if (!await SalvarAsync(db, ct)) break;
                    eventos.Publicar(TipoDeEvento.Comando, comando);

                    try
                    {
                        await mqtt.PublicarAsync($"irrigacao/irrigadores/{comando.IrrigadorId}/comando", comando.ParaMqtt(), ct);
                        log.LogInformation("{Id}: comando {ComandoId} enviado ({Acao}, tentativa {Tentativa})",
                            comando.IrrigadorId, comando.Id, comando.Acao, comando.Tentativas);
                    }
                    catch (Exception erro) when (!ct.IsCancellationRequested)
                    {
                        // Fica como enviado: depois da espera, vai de novo, como se a mensagem tivesse se perdido
                        log.LogWarning("{Id}: falha ao publicar o comando {ComandoId}: {Erro}",
                            comando.IrrigadorId, comando.Id, erro.Message);
                    }
                    break;
            }
        }
    }

    /// <returns>Falso se outra parte mudou o comando no meio, como a confirmação do aparelho.</returns>
    private static async Task<bool> SalvarAsync(IrrigaTonDbContext db, CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
            return true;
        }
        catch (DbUpdateConcurrencyException conflito)
        {
            foreach (var entrada in conflito.Entries) entrada.State = EntityState.Detached;
            return false;
        }
    }
}
