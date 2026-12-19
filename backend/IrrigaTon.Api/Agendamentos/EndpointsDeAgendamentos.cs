using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Agendamentos;

public static class EndpointsDeAgendamentos
{
    public static void Mapear(IEndpointRouteBuilder app)
    {
        app.MapGet("/api/agendamentos", async (IrrigaTonDbContext db, CancellationToken ct) =>
            (await Completos(db).OrderBy(a => a.Nome).ToListAsync(ct)).Select(AgendamentoResposta.De));

        app.MapGet("/api/agendamentos/{id:int}", async (int id, IrrigaTonDbContext db, CancellationToken ct) =>
            await Completos(db).FirstOrDefaultAsync(a => a.Id == id, ct) is { } a
                ? Results.Ok(AgendamentoResposta.De(a))
                : Results.NotFound());

        app.MapPost("/api/agendamentos", Criar);
        app.MapPut("/api/agendamentos/{id:int}", Atualizar);

        app.MapDelete("/api/agendamentos/{id:int}", async (
            int id, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct) =>
        {
            if (await Completos(db).FirstOrDefaultAsync(a => a.Id == id, ct) is { } agendamento)
            {
                db.Agendamentos.Remove(agendamento);
                await db.SaveChangesAsync(ct);
                eventos.Publicar(TipoDeEvento.Cadastro, new { agendamento = id });
            }
            return Results.NoContent();
        });

        // Para testar uma rotina sem esperar o horário: o executor pega na próxima volta (até 10 s)
        app.MapPost("/api/agendamentos/{id:int}/executar", async (
            int id, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio, CancellationToken ct) =>
        {
            if (await Completos(db).FirstOrDefaultAsync(a => a.Id == id, ct) is not { } agendamento)
                return Results.NotFound();
            if (!agendamento.Ativo)
                return Results.Problem("O agendamento está desativado.", statusCode: StatusCodes.Status409Conflict);

            agendamento.ProximaExecucaoEm = relogio.GetUtcNow().UtcDateTime;
            await db.SaveChangesAsync(ct);
            eventos.Publicar(TipoDeEvento.Agendamento, AgendamentoResposta.De(agendamento));
            return Results.Accepted($"/api/agendamentos/{id}", AgendamentoResposta.De(agendamento));
        });
    }

    private static IQueryable<Agendamento> Completos(IrrigaTonDbContext db) =>
        db.Agendamentos.Include(a => a.Irrigadores).Include(a => a.Setores).AsSplitQuery();

    public static async Task<IResult> Criar(
        PedidoDeAgendamento pedido, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio,
        IOptionsMonitor<OpcoesDeAgendamento> opcoes, CancellationToken ct)
    {
        var agora = relogio.GetUtcNow().UtcDateTime;
        var agendamento = new Agendamento { Nome = "", CriadoEm = agora };

        if (await AplicarAsync(pedido, agendamento, db, agora, opcoes.CurrentValue, ct) is { } erro) return erro;

        db.Agendamentos.Add(agendamento);
        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { agendamento = agendamento.Id });
        return Results.Created($"/api/agendamentos/{agendamento.Id}", AgendamentoResposta.De(agendamento));
    }

    public static async Task<IResult> Atualizar(
        int id, PedidoDeAgendamento pedido, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio,
        IOptionsMonitor<OpcoesDeAgendamento> opcoes, CancellationToken ct)
    {
        if (await Completos(db).FirstOrDefaultAsync(a => a.Id == id, ct) is not { } agendamento)
            return Results.NotFound();

        var agora = relogio.GetUtcNow().UtcDateTime;
        if (await AplicarAsync(pedido, agendamento, db, agora, opcoes.CurrentValue, ct) is { } erro) return erro;

        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { agendamento = id });
        return Results.Ok(AgendamentoResposta.De(agendamento));
    }

    private static async Task<IResult?> AplicarAsync(
        PedidoDeAgendamento pedido, Agendamento agendamento, IrrigaTonDbContext db, DateTime agora,
        OpcoesDeAgendamento opcoes, CancellationToken ct)
    {
        var erros = pedido.Validar();
        if (erros.Count > 0) return Results.ValidationProblem(erros);

        // Poucos itens: filtra na memória, sem depender de como o provedor traduz listas
        var pedidosDeIrrigador = pedido.IrrigadorIds?.ToHashSet() ?? [];
        var pedidosDeSetor = pedido.SetorIds?.ToHashSet() ?? [];
        var irrigadores = (await db.Irrigadores.Where(i => i.RemovidoEm == null).ToListAsync(ct))
            .Where(i => pedidosDeIrrigador.Contains(i.Id)).ToList();
        var setores = (await db.Setores.ToListAsync(ct)).Where(s => pedidosDeSetor.Contains(s.Id)).ToList();

        if (irrigadores.Count != pedidosDeIrrigador.Count || setores.Count != pedidosDeSetor.Count)
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["alvos"] = ["Algum irrigador ou setor escolhido não existe mais."]
            });

        pedido.Aplicar(agendamento, irrigadores, setores);
        agendamento.ProximaExecucaoEm = Calendario.Proxima(agendamento, agora, opcoes.Fuso());
        return null;
    }
}
