using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Cadastro;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using IrrigaTon.Api.Previsao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Comandos;

/// <summary>O dia a dia da fazenda: leituras, decisões, comandos, previsão e os eventos em tempo real.</summary>
public static class EndpointsDeOperacao
{
    public static void Mapear(IEndpointRouteBuilder app)
    {
        app.MapGet("/api/sensores/{id}/leituras", async (
            string id, IrrigaTonDbContext db, CancellationToken ct, int limite = 100, bool incluirInvalidas = false) =>
        {
            if (!await db.Sensores.AnyAsync(s => s.Id == id, ct)) return Results.NotFound();

            return Results.Ok(await db.Leituras.AsNoTracking()
                .Where(l => l.SensorId == id && (incluirInvalidas || l.MotivoInvalida == null))
                .OrderByDescending(l => l.MedidaEm)
                .Take(Math.Clamp(limite, 1, 1000))
                .ToListAsync(ct));
        });

        app.MapGet("/api/solos/{id:int}/umidade", SerieDeUmidade);
        app.MapGet("/api/solos/{id:int}/ph", SerieDePh);

        app.MapGet("/api/decisoes", async (IrrigaTonDbContext db, CancellationToken ct, int limite = 50) =>
            await db.Decisoes.AsNoTracking()
                .OrderByDescending(d => d.DecididaEm)
                .Take(Math.Clamp(limite, 1, 500))
                .ToListAsync(ct));

        app.MapGet("/api/irrigadores/{id}/decisoes", async (
            string id, IrrigaTonDbContext db, CancellationToken ct, int limite = 50) =>
        {
            if (!await db.Irrigadores.AnyAsync(i => i.Id == id, ct)) return Results.NotFound();

            return Results.Ok(await db.Decisoes.AsNoTracking()
                .Where(d => d.IrrigadorId == id)
                .OrderByDescending(d => d.DecididaEm)
                .Take(Math.Clamp(limite, 1, 500))
                .ToListAsync(ct));
        });

        app.MapGet("/api/comandos", async (IrrigaTonDbContext db, CancellationToken ct, int limite = 50) =>
            await db.Comandos.AsNoTracking()
                .OrderByDescending(c => c.CriadoEm)
                .Take(Math.Clamp(limite, 1, 500))
                .ToListAsync(ct));

        app.MapGet("/api/irrigadores/{id}/comandos", async (
            string id, IrrigaTonDbContext db, CancellationToken ct, int limite = 50) =>
        {
            if (!await db.Irrigadores.AnyAsync(i => i.Id == id, ct)) return Results.NotFound();

            return Results.Ok(await db.Comandos.AsNoTracking()
                .Where(c => c.IrrigadorId == id)
                .OrderByDescending(c => c.CriadoEm)
                .Take(Math.Clamp(limite, 1, 500))
                .ToListAsync(ct));
        });

        app.MapPost("/api/irrigadores/{id}/comandos", ComandarIrrigador);
        app.MapPost("/api/setores/{id:int}/comandos", ComandarSetor);

        app.MapGet("/api/comandos/{comandoId:guid}", async (Guid comandoId, IrrigaTonDbContext db, CancellationToken ct) =>
            await db.Comandos.AsNoTracking().FirstOrDefaultAsync(c => c.Id == comandoId, ct) is { } comando
                ? Results.Ok(comando)
                : Results.NotFound());

        app.MapGet("/api/previsao", async (ServicoDePrevisao previsoes, CancellationToken ct) =>
            await previsoes.ObterAsync(ct) is { } previsao
                ? Results.Ok(previsao)
                : Results.Problem("Previsão indisponível: o Open-Meteo não respondeu e não há previsão recente guardada.",
                    statusCode: StatusCodes.Status503ServiceUnavailable));

        // Os limites que o painel desenha, para não ficarem duplicados no frontend
        app.MapGet("/api/configuracao", (
            IOptionsMonitor<RegrasDeIrrigacao> regras, IOptionsMonitor<FaixaDePh> ph,
            IOptionsMonitor<OpcoesDeAgendamento> agendamentos, IOptionsMonitor<List<Cultura>> culturas) => Results.Ok(new
        {
            Irrigacao = regras.CurrentValue,
            Ph = ph.CurrentValue,
            Culturas = culturas.CurrentValue,
            DuracaoMaximaSegundos = Comando.DuracaoMaximaSegundos,
            agendamentos.CurrentValue.FusoHorario,
            IntervaloMinimoMinutos = PedidoDeAgendamento.IntervaloMinimoMinutos
        }));

        // Tudo o que acontece, em tempo real (Server-Sent Events). Ao reconectar, o painel recarrega pelos GETs.
        app.MapGet("/api/eventos", (CanalDeEventos eventos, CancellationToken ct) =>
            TypedResults.ServerSentEvents(eventos.AssinarAsync(ct)));
    }

    /// <summary>A média dos sensores de umidade associados hoje ao solo, nos últimos minutos.</summary>
    public static Task<IResult> SerieDeUmidade(
        int id, IrrigaTonDbContext db, IOptionsMonitor<RegrasDeIrrigacao> regras, TimeProvider relogio,
        CancellationToken ct, int minutos = 30) =>
        Serie(id, Grandeza.Umidade, SerieDoSolo.DeUmidade, db, regras, relogio, minutos, ct);

    /// <summary>A média dos sensores de pH associados hoje ao solo, nos últimos minutos.</summary>
    public static Task<IResult> SerieDePh(
        int id, IrrigaTonDbContext db, IOptionsMonitor<RegrasDeIrrigacao> regras, TimeProvider relogio,
        CancellationToken ct, int minutos = 30) =>
        Serie(id, Grandeza.Ph, SerieDoSolo.DePh, db, regras, relogio, minutos, ct);

    private static async Task<IResult> Serie<T>(
        int id, Grandeza grandeza, Func<IEnumerable<Leitura>, DateTime, TimeSpan, List<T>> calcular,
        IrrigaTonDbContext db, IOptionsMonitor<RegrasDeIrrigacao> regras, TimeProvider relogio, int minutos,
        CancellationToken ct)
    {
        if (!await db.Solos.AnyAsync(s => s.Id == id, ct)) return Results.NotFound();

        var validade = TimeSpan.FromMinutes(regras.CurrentValue.LeituraValidaPorMinutos);
        var desde = relogio.GetUtcNow().UtcDateTime.AddMinutes(-Math.Clamp(minutos, 1, 24 * 60));

        // Um pouco antes do início, para o primeiro ponto já ter a média de todos os sensores
        var leituras = await db.Leituras.AsNoTracking()
            .Where(l => l.MotivoInvalida == null && l.MedidaEm >= desde - validade
                && db.Sensores.Any(s => s.Id == l.SensorId && s.SoloId == id && s.Mede == grandeza && s.RemovidoEm == null))
            .ToListAsync(ct);

        return Results.Ok(calcular(leituras, desde, validade));
    }

    // Comando manual. Responde 202 na hora: o envio e a confirmação acontecem depois,
    // e o estado pode ser acompanhado em GET /api/comandos/{id}.
    public static async Task<IResult> ComandarIrrigador(
        string id, PedidoDeComando pedido, IrrigaTonDbContext db, CorrecoesDePh correcoes, CanalDeEventos eventos, TimeProvider relogio,
        CancellationToken ct)
    {
        var irrigador = await db.Irrigadores.AsNoTracking().FirstOrDefaultAsync(i => i.Id == id && i.RemovidoEm == null, ct);
        if (irrigador is null) return Results.NotFound();
        if (Validar(pedido) is { } invalido) return invalido;

        if (!irrigador.Online)
            return Results.Problem("O irrigador está offline: o comando não chegaria.",
                statusCode: StatusCodes.Status409Conflict);

        var correcao = (await correcoes.EstadosAsync(db, [irrigador], ct)).GetValueOrDefault(id)?.DaProximaRega();
        var comando = Comando.Novo(irrigador, pedido.Acao, pedido.DuracaoSegundos, OrigemDoComando.Manual,
            relogio.GetUtcNow().UtcDateTime, correcao: correcao);
        db.Comandos.Add(comando);
        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Comando, comando);

        return Results.Accepted($"/api/comandos/{comando.Id}", comando);
    }

    public record ComandosDoSetor(List<Comando> Comandos, List<string> Offline);

    /// <summary>Um comando para o irrigador de cada solo do setor, se estiver online. Os offline ficam listados na resposta.</summary>
    public static async Task<IResult> ComandarSetor(
        int id, PedidoDeComando pedido, IrrigaTonDbContext db, CorrecoesDePh correcoes, CanalDeEventos eventos, TimeProvider relogio,
        CancellationToken ct)
    {
        if (!await db.Setores.AnyAsync(s => s.Id == id, ct)) return Results.NotFound();
        if (Validar(pedido) is { } invalido) return invalido;

        var irrigadores = await db.Irrigadores.AsNoTracking()
            .Where(i => i.RemovidoEm == null && db.Solos.Any(s => s.Id == i.SoloId && s.SetorId == id))
            .OrderBy(i => i.Id)
            .ToListAsync(ct);
        if (irrigadores.Count == 0)
            return Results.Problem("Nenhum solo do setor tem irrigador.", statusCode: StatusCodes.Status409Conflict);

        var online = irrigadores.Where(i => i.Online).ToList();
        if (online.Count == 0)
            return Results.Problem("Todos os irrigadores do setor estão offline.", statusCode: StatusCodes.Status409Conflict);

        var agora = relogio.GetUtcNow().UtcDateTime;
        var correcaoDe = await correcoes.EstadosAsync(db, online, ct);
        var comandos = online
            .Select(i => Comando.Novo(i, pedido.Acao, pedido.DuracaoSegundos, OrigemDoComando.Manual, agora,
                correcao: correcaoDe.GetValueOrDefault(i.Id)?.DaProximaRega()))
            .ToList();
        db.Comandos.AddRange(comandos);
        await db.SaveChangesAsync(ct);
        foreach (var comando in comandos) eventos.Publicar(TipoDeEvento.Comando, comando);

        return Results.Accepted(null as string,
            new ComandosDoSetor(comandos, [.. irrigadores.Where(i => !i.Online).Select(i => i.Id)]));
    }

    private static IResult? Validar(PedidoDeComando pedido) =>
        pedido.Acao == AcaoDaBomba.Ligar && pedido.DuracaoSegundos is not (>= 1 and <= Comando.DuracaoMaximaSegundos)
            ? Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["duracaoSegundos"] = [$"Para ligar, informe de 1 a {Comando.DuracaoMaximaSegundos} segundos."]
            })
            : null;
}
