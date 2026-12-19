using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Previsao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Irrigacao;

/// <summary>De tempos em tempos, aplica a regra a cada aparelho e grava o que decidiu.</summary>
public class AvaliadorDeIrrigacao(
    IServiceScopeFactory escopos,
    ServicoDePrevisao previsoes,
    IOptionsMonitor<RegrasDeIrrigacao> regras,
    TimeProvider relogio,
    CanalDeEventos eventos,
    ILogger<AvaliadorDeIrrigacao> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(
            TimeSpan.FromSeconds(regras.CurrentValue.IntervaloDeAvaliacaoSegundos), relogio);

        do
        {
            try
            {
                await AvaliarTodosAsync(ct);
            }
            catch (Exception erro) when (!ct.IsCancellationRequested)
            {
                // Banco fora do ar, por exemplo: a próxima rodada tenta de novo
                log.LogWarning("Avaliação da irrigação falhou: {Erro}", erro.Message);
            }
        }
        while (await timer.WaitForNextTickAsync(ct));
    }

    private async Task AvaliarTodosAsync(CancellationToken ct)
    {
        await using var escopo = escopos.CreateAsyncScope();
        var db = escopo.ServiceProvider.GetRequiredService<IrrigaTonDbContext>();
        var r = regras.CurrentValue;

        // Uma previsão por rodada: os vasos estão todos no mesmo lugar
        var previsao = await previsoes.ObterAsync(ct);
        var agora = relogio.GetUtcNow().UtcDateTime;

        var novos = new List<object>(); // publicados no painel depois de gravar

        foreach (var dispositivo in await db.Dispositivos.AsNoTracking().ToListAsync(ct))
        {
            var id = dispositivo.Id;

            var ultimaLeitura = await db.Leituras.AsNoTracking()
                .Where(l => l.DispositivoId == id && l.MotivoInvalida == null)
                .OrderByDescending(l => l.MedidaEm)
                .FirstOrDefaultAsync(ct);

            // Conta como rega o comando de ligar que deu certo ou ainda está a caminho.
            // Se o aparelho recusou ou não respondeu, a regra pode tentar de novo na próxima rodada.
            var ultimaRegaEm = await db.Comandos.AsNoTracking()
                .Where(c => c.DispositivoId == id && c.Acao == AcaoDaBomba.Ligar
                    && (c.Estado == EstadoDoComando.Pendente
                        || c.Estado == EstadoDoComando.Enviado
                        || c.Estado == EstadoDoComando.Confirmado))
                .OrderByDescending(c => c.CriadoEm)
                .Select(c => (DateTime?)c.CriadoEm)
                .FirstOrDefaultAsync(ct);

            var motivoAnterior = await db.Decisoes.AsNoTracking()
                .Where(d => d.DispositivoId == id)
                .OrderByDescending(d => d.DecididaEm)
                .Select(d => (MotivoDaDecisao?)d.Motivo)
                .FirstOrDefaultAsync(ct);

            var veredito = MotorDeDecisao.Decidir(
                new EstadoDoVaso(dispositivo.Online, ultimaLeitura, ultimaRegaEm), previsao, r, agora);

            // Repetir "umidade adequada" a cada 30 s não acrescenta nada ao histórico
            if (!veredito.Regar && veredito.Motivo == motivoAnterior) continue;

            var decisao = new Decisao
            {
                DispositivoId = id,
                DecididaEm = agora,
                Regar = veredito.Regar,
                Motivo = veredito.Motivo,
                Descricao = veredito.Descricao,
                DuracaoSegundos = veredito.DuracaoSegundos,
                UmidadeSolo = ultimaLeitura?.UmidadeSolo,
                ChuvaPrevistaMm = previsao?.ChuvaMm,
                ProbabilidadeDeChuva = previsao?.ProbabilidadeMaxima,
                PrevisaoConsultadaEm = previsao?.ConsultadaEm
            };
            db.Decisoes.Add(decisao);
            novos.Add(decisao);

            // Decisão e comando são gravados juntos: nunca fica uma decisão de regar sem o comando.
            // Quem publica é o DespachanteDeComandos.
            if (veredito.Regar)
            {
                var comando = Comando.Novo(
                    id, AcaoDaBomba.Ligar, veredito.DuracaoSegundos, OrigemDoComando.Regra, agora, decisao);
                db.Comandos.Add(comando);
                novos.Add(comando);
            }

            if (veredito.Regar)
                log.LogInformation("{Id}: REGAR por {Duracao}s, {Descricao}", id, veredito.DuracaoSegundos, veredito.Descricao);
            else
                log.LogInformation("{Id}: não regar, {Descricao}", id, veredito.Descricao);
        }

        await db.SaveChangesAsync(ct);

        foreach (var item in novos)
            eventos.Publicar(item is Comando ? TipoDeEvento.Comando : TipoDeEvento.Decisao, item);
    }
}
