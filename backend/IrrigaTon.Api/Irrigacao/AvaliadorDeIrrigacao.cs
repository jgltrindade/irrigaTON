using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Previsao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Irrigacao;

/// <summary>De tempos em tempos, aplica a regra automática a cada irrigador e grava o que decidiu.</summary>
public class AvaliadorDeIrrigacao(
    IServiceScopeFactory escopos,
    ServicoDePrevisao previsoes,
    IOptionsMonitor<RegrasDeIrrigacao> regras,
    IOptionsMonitor<OpcoesDeAgendamento> agendamentos,
    CorrecoesDePh correcoes,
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
                await using var escopo = escopos.CreateAsyncScope();
                var db = escopo.ServiceProvider.GetRequiredService<IrrigaTonDbContext>();
                await AvaliarTodosAsync(db, ct);
            }
            catch (Exception erro) when (!ct.IsCancellationRequested)
            {
                // Banco fora do ar, por exemplo: a próxima rodada tenta de novo
                log.LogWarning("Avaliação da irrigação falhou: {Erro}", erro.Message);
            }
        }
        while (await timer.WaitForNextTickAsync(ct));
    }

    public async Task AvaliarTodosAsync(IrrigaTonDbContext db, CancellationToken ct)
    {
        var r = regras.CurrentValue;

        // Uma previsão por rodada: a fazenda toda está no mesmo lugar
        var previsao = await previsoes.ObterAsync(ct);
        var agora = relogio.GetUtcNow().UtcDateTime;

        var irrigadores = await db.Irrigadores.AsNoTracking()
            .Where(i => i.RemovidoEm == null && i.RegaAutomatica)
            .ToListAsync(ct);
        var fuso = agendamentos.CurrentValue.Fuso();
        var inicioDoDia = Calendario.InicioDoDia(Calendario.DiaDe(agora, fuso), fuso);
        var estados = await EstadoDosIrrigadores.CarregarAsync(db, irrigadores, agora, inicioDoDia, ct);

        var correcaoDe = await correcoes.EstadosAsync(db, irrigadores, ct);

        // O último motivo da regra automática de cada irrigador, para não repetir a mesma decisão
        var motivosAnteriores = (await db.Decisoes.AsNoTracking()
                .Where(d => d.Origem == OrigemDaDecisao.Regra && d.Id == db.Decisoes
                    .Where(x => x.IrrigadorId == d.IrrigadorId && x.Origem == OrigemDaDecisao.Regra)
                    .Max(x => x.Id))
                .Select(d => new { d.IrrigadorId, d.Motivo })
                .ToListAsync(ct))
            .ToDictionary(d => d.IrrigadorId, d => d.Motivo);

        var novos = new List<object>(); // publicados no painel depois de gravar

        foreach (var irrigador in irrigadores)
        {
            var veredito = MotorDeDecisao.Decidir(estados[irrigador.Id], previsao, r, agora);

            // Repetir "umidade adequada" a cada 30 s não acrescenta nada ao histórico
            if (!veredito.Regar && motivosAnteriores.TryGetValue(irrigador.Id, out var anterior)
                && anterior == veredito.Motivo)
                continue;

            var correcao = veredito.Regar ? correcaoDe.GetValueOrDefault(irrigador.Id)?.DaProximaRega() : null;
            veredito = MotorDeCorrecao.Anotar(veredito, correcao);

            var decisao = EstadoDosIrrigadores.Registrar(irrigador.Id, veredito, previsao, agora);
            db.Decisoes.Add(decisao);
            novos.Add(decisao);

            // Decisão e comando são gravados juntos: nunca fica uma decisão de regar sem o comando.
            // Quem publica no MQTT é o DespachanteDeComandos.
            if (veredito.Regar)
            {
                var comando = Comando.Novo(
                    irrigador, AcaoDaBomba.Ligar, veredito.DuracaoSegundos, OrigemDoComando.Regra, agora, decisao, correcao);
                db.Comandos.Add(comando);
                novos.Add(comando);
                log.LogInformation("{Id}: REGAR por {Duracao}s, {Descricao}",
                    irrigador.Id, veredito.DuracaoSegundos, veredito.Descricao);
            }
            else
            {
                log.LogInformation("{Id}: não regar, {Descricao}", irrigador.Id, veredito.Descricao);
            }
        }

        if (novos.Count == 0) return;
        await db.SaveChangesAsync(ct);

        foreach (var item in novos)
            eventos.Publicar(item is Comando ? TipoDeEvento.Comando : TipoDeEvento.Decisao, item);
    }
}
