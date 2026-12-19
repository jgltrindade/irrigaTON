using IrrigaTon.Api.Eventos;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Previsao;

/// <summary>
/// Guarda a última previsão, para não consultar o Open-Meteo a cada decisão.
/// Se ele sair do ar, continua usando a última previsão enquanto ela for recente.
/// </summary>
public class ServicoDePrevisao(
    IServiceScopeFactory escopos,
    IOptions<OpcoesDePrevisao> opcoes,
    CanalDeEventos eventos,
    TimeProvider relogio,
    ILogger<ServicoDePrevisao> log)
{
    private static readonly TimeSpan EsperaAposFalha = TimeSpan.FromMinutes(1);

    private readonly SemaphoreSlim trava = new(1, 1);
    private PrevisaoDoTempo? ultima;
    private DateTime proximaTentativa = DateTime.MinValue;

    /// <summary>A previsão mais recente, ou nulo se não há nenhuma confiável.</summary>
    public async Task<PrevisaoDoTempo?> ObterAsync(CancellationToken ct)
    {
        await trava.WaitAsync(ct);
        try
        {
            var o = opcoes.Value;
            var agora = relogio.GetUtcNow().UtcDateTime;

            if (ultima is not null && agora - ultima.ConsultadaEm < TimeSpan.FromMinutes(o.AtualizarACadaMinutos))
                return ultima;

            if (agora >= proximaTentativa)
            {
                try
                {
                    // O HttpClient tipado é transitório: um escopo por consulta, para não prender conexões velhas.
                    await using var escopo = escopos.CreateAsyncScope();
                    ultima = await escopo.ServiceProvider.GetRequiredService<ClienteOpenMeteo>().ConsultarAsync(ct);
                    eventos.Publicar(TipoDeEvento.Previsao, ultima);
                    log.LogInformation("Previsão atualizada: {Chuva} mm nas próximas {Horas} h, até {Probabilidade}%",
                        ultima.ChuvaMm, ultima.Horas, ultima.ProbabilidadeMaxima);
                    return ultima;
                }
                catch (Exception erro) when (!ct.IsCancellationRequested)
                {
                    proximaTentativa = agora + EsperaAposFalha;
                    log.LogWarning("Open-Meteo indisponível, nova tentativa em {Espera} min: {Erro}",
                        EsperaAposFalha.TotalMinutes, erro.Message);
                }
            }

            return ultima is not null && agora - ultima.ConsultadaEm < TimeSpan.FromHours(o.ValidaPorHoras)
                ? ultima
                : null;
        }
        finally
        {
            trava.Release();
        }
    }
}
