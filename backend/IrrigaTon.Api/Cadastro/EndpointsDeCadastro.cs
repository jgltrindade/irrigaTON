using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace IrrigaTon.Api.Cadastro;

/// <summary>
/// Setores, irrigadores e sensores. Aparelhos removidos não são apagados: saem das listas,
/// param de ser aceitos pelo MQTT e voltam se forem cadastrados de novo com o mesmo Id.
/// </summary>
public static class EndpointsDeCadastro
{
    public static void Mapear(IEndpointRouteBuilder app)
    {
        app.MapGet("/api/fazenda", Fazenda);

        app.MapGet("/api/setores", async (IrrigaTonDbContext db, CancellationToken ct) =>
            await db.Setores.AsNoTracking().OrderBy(s => s.Nome).ToListAsync(ct));
        app.MapPost("/api/setores", CriarSetor);
        app.MapPut("/api/setores/{id:int}", RenomearSetor);
        app.MapDelete("/api/setores/{id:int}", ExcluirSetor);

        app.MapGet("/api/irrigadores", async (IrrigaTonDbContext db, CancellationToken ct) =>
            await db.Irrigadores.AsNoTracking().Where(i => i.RemovidoEm == null).OrderBy(i => i.Id).ToListAsync(ct));
        app.MapPost("/api/irrigadores", CadastrarIrrigador);
        app.MapPut("/api/irrigadores/{id}", AtualizarIrrigador);
        app.MapDelete("/api/irrigadores/{id}", RemoverIrrigador);

        app.MapGet("/api/sensores", async (IrrigaTonDbContext db, CancellationToken ct) =>
            await db.Sensores.AsNoTracking().Where(s => s.RemovidoEm == null).OrderBy(s => s.Id).ToListAsync(ct));
        app.MapPost("/api/sensores", CadastrarSensor);
        app.MapPut("/api/sensores/{id}", AtualizarSensor);
        app.MapDelete("/api/sensores/{id}", RemoverSensor);

        // A associação também tem endpoints próprios, para quem só quer trocar o irrigador de um sensor
        app.MapPut("/api/sensores/{id}/irrigador", async (
            string id, PedidoDeAssociacao pedido, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct) =>
        {
            if (await db.Sensores.FirstOrDefaultAsync(s => s.Id == id && s.RemovidoEm == null, ct) is not { } sensor)
                return Results.NotFound();
            return await SalvarSensorAsync(sensor, new PedidoDeSensor(null, sensor.Nome, sensor.SetorId, pedido.IrrigadorId),
                db, eventos, ct, criado: false);
        });
        app.MapDelete("/api/sensores/{id}/irrigador", async (
            string id, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct) =>
        {
            if (await db.Sensores.FirstOrDefaultAsync(s => s.Id == id && s.RemovidoEm == null, ct) is not { } sensor)
                return Results.NotFound();
            return await SalvarSensorAsync(sensor, new PedidoDeSensor(null, sensor.Nome, sensor.SetorId, null),
                db, eventos, ct, criado: false);
        });
    }

    /// <summary>Tudo o que o painel precisa para desenhar a fazenda, numa chamada só.</summary>
    public static async Task<Ok<FazendaResposta>> Fazenda(IrrigaTonDbContext db, CancellationToken ct) =>
        TypedResults.Ok(new FazendaResposta(
            await db.Setores.AsNoTracking().OrderBy(s => s.Nome).ToListAsync(ct),
            await db.Irrigadores.AsNoTracking().Where(i => i.RemovidoEm == null).OrderBy(i => i.Id).ToListAsync(ct),
            await db.Sensores.AsNoTracking().Where(s => s.RemovidoEm == null).OrderBy(s => s.Id).ToListAsync(ct)));

    public record FazendaResposta(List<Setor> Setores, List<Irrigador> Irrigadores, List<Sensor> Sensores);

    // ---- Setores

    public static async Task<IResult> CriarSetor(
        PedidoDeSetor pedido, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio, CancellationToken ct)
    {
        if (await ValidarNomeDeSetorAsync(pedido.Nome, null, db, ct) is { } erro) return erro;

        var setor = new Setor { Nome = pedido.Nome!.Trim(), CriadoEm = relogio.GetUtcNow().UtcDateTime };
        db.Setores.Add(setor);
        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { setor = setor.Id });
        return Results.Created($"/api/setores/{setor.Id}", setor);
    }

    public static async Task<IResult> RenomearSetor(
        int id, PedidoDeSetor pedido, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct)
    {
        if (await db.Setores.FindAsync([id], ct) is not { } setor) return Results.NotFound();
        if (await ValidarNomeDeSetorAsync(pedido.Nome, id, db, ct) is { } erro) return erro;

        setor.Nome = pedido.Nome!.Trim();
        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { setor = id });
        return Results.Ok(setor);
    }

    /// <summary>Os aparelhos do setor ficam sem setor; os agendamentos deixam de mirar nele.</summary>
    public static async Task<IResult> ExcluirSetor(
        int id, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct)
    {
        if (await db.Setores.FindAsync([id], ct) is not { } setor) return Results.NoContent();

        foreach (var aparelho in await db.Aparelhos.Where(a => a.SetorId == id).ToListAsync(ct))
            aparelho.SetorId = null;
        foreach (var agendamento in await db.Agendamentos.Include(a => a.Setores)
                     .Where(a => a.Setores.Any(s => s.Id == id)).ToListAsync(ct))
            agendamento.Setores.Remove(setor);

        db.Setores.Remove(setor);
        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { setor = id });
        return Results.NoContent();
    }

    private static async Task<IResult?> ValidarNomeDeSetorAsync(string? nome, int? id, IrrigaTonDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(nome) || Validacao.Nome(nome) is not null)
            return Invalido("nome", "Dê um nome de 1 a 80 caracteres.");

        var limpo = nome.Trim();
        if (await db.Setores.AnyAsync(s => s.Nome == limpo && s.Id != id, ct))
            return Results.Problem($"Já existe um setor chamado {limpo}.", statusCode: StatusCodes.Status409Conflict);
        return null;
    }

    // ---- Irrigadores

    public static async Task<IResult> CadastrarIrrigador(
        PedidoDeIrrigador pedido, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio, CancellationToken ct)
    {
        if (pedido.Id is null || !Validacao.IdDeAparelho().IsMatch(pedido.Id))
            return Invalido("id", "Use de 1 a 64 letras, números, hífen ou sublinhado.");

        var irrigador = await ObterParaCadastroAsync<Irrigador>(pedido.Id, db, relogio, ct);
        if (irrigador.Erro is { } erro) return erro;
        return await SalvarIrrigadorAsync(irrigador.Aparelho!, pedido, db, eventos, ct, criado: true);
    }

    public static async Task<IResult> AtualizarIrrigador(
        string id, PedidoDeIrrigador pedido, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct)
    {
        if (await db.Irrigadores.FirstOrDefaultAsync(i => i.Id == id && i.RemovidoEm == null, ct) is not { } irrigador)
            return Results.NotFound();
        return await SalvarIrrigadorAsync(irrigador, pedido, db, eventos, ct, criado: false);
    }

    private static async Task<IResult> SalvarIrrigadorAsync(
        Irrigador irrigador, PedidoDeIrrigador pedido, IrrigaTonDbContext db, CanalDeEventos eventos,
        CancellationToken ct, bool criado)
    {
        if (Validacao.Nome(pedido.Nome) is { } erroDeNome) return Invalido("nome", erroDeNome);
        if (pedido.SetorId is { } setorId && !await db.Setores.AnyAsync(s => s.Id == setorId, ct))
            return Invalido("setorId", "Esse setor não existe.");

        irrigador.Nome = pedido.Nome?.Trim() ?? "";
        irrigador.RegaAutomatica = pedido.RegaAutomatica ?? true;

        // Os sensores acompanham o irrigador quando ele muda de setor
        if (irrigador.SetorId != pedido.SetorId)
        {
            irrigador.SetorId = pedido.SetorId;
            foreach (var sensor in await db.Sensores.Where(s => s.IrrigadorId == irrigador.Id).ToListAsync(ct))
                sensor.SetorId = pedido.SetorId;
        }

        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { irrigador = irrigador.Id });
        return criado ? Results.Created($"/api/irrigadores/{irrigador.Id}", irrigador) : Results.Ok(irrigador);
    }

    /// <summary>Os sensores dele ficam desassociados, e ele sai dos agendamentos. O histórico continua.</summary>
    public static async Task<IResult> RemoverIrrigador(
        string id, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio, CancellationToken ct)
    {
        if (await db.Irrigadores.FirstOrDefaultAsync(i => i.Id == id && i.RemovidoEm == null, ct) is not { } irrigador)
            return Results.NoContent();

        irrigador.RemovidoEm = relogio.GetUtcNow().UtcDateTime;
        foreach (var sensor in await db.Sensores.Where(s => s.IrrigadorId == id).ToListAsync(ct))
            sensor.IrrigadorId = null;
        foreach (var agendamento in await db.Agendamentos.Include(a => a.Irrigadores)
                     .Where(a => a.Irrigadores.Any(i => i.Id == id)).ToListAsync(ct))
            agendamento.Irrigadores.Remove(irrigador);

        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { irrigador = id });
        return Results.NoContent();
    }

    // ---- Sensores

    public static async Task<IResult> CadastrarSensor(
        PedidoDeSensor pedido, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio, CancellationToken ct)
    {
        if (pedido.Id is null || !Validacao.IdDeAparelho().IsMatch(pedido.Id))
            return Invalido("id", "Use de 1 a 64 letras, números, hífen ou sublinhado.");

        var sensor = await ObterParaCadastroAsync<Sensor>(pedido.Id, db, relogio, ct);
        if (sensor.Erro is { } erro) return erro;

        // Um sensor removido que volta sem dizer o que mede continua medindo o mesmo de antes
        if (pedido.Mede is { } grandeza) sensor.Aparelho!.PassarAMedir(grandeza);
        return await SalvarSensorAsync(sensor.Aparelho!, pedido, db, eventos, ct, criado: true);
    }

    public static async Task<IResult> AtualizarSensor(
        string id, PedidoDeSensor pedido, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct)
    {
        if (await db.Sensores.FirstOrDefaultAsync(s => s.Id == id && s.RemovidoEm == null, ct) is not { } sensor)
            return Results.NotFound();
        if (pedido.Mede is { } grandeza && grandeza != sensor.Mede)
            return Invalido("mede", "O que um sensor mede não muda. Remova o sensor e cadastre de novo.");
        return await SalvarSensorAsync(sensor, pedido, db, eventos, ct, criado: false);
    }

    private static async Task<IResult> SalvarSensorAsync(
        Sensor sensor, PedidoDeSensor pedido, IrrigaTonDbContext db, CanalDeEventos eventos,
        CancellationToken ct, bool criado)
    {
        if (Validacao.Nome(pedido.Nome) is { } erroDeNome) return Invalido("nome", erroDeNome);

        int? setorId;
        if (pedido.IrrigadorId is { } irrigadorId)
        {
            var irrigador = await db.Irrigadores.AsNoTracking()
                .FirstOrDefaultAsync(i => i.Id == irrigadorId && i.RemovidoEm == null, ct);
            if (irrigador is null) return Invalido("irrigadorId", "Esse irrigador não existe.");
            setorId = irrigador.SetorId; // associado, o sensor fica no setor do irrigador
        }
        else
        {
            if (pedido.SetorId is { } id && !await db.Setores.AnyAsync(s => s.Id == id, ct))
                return Invalido("setorId", "Esse setor não existe.");
            setorId = pedido.SetorId;
        }

        sensor.Nome = pedido.Nome?.Trim() ?? "";
        sensor.IrrigadorId = pedido.IrrigadorId;
        sensor.SetorId = setorId;

        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { sensor = sensor.Id });
        return criado ? Results.Created($"/api/sensores/{sensor.Id}", sensor) : Results.Ok(sensor);
    }

    public static async Task<IResult> RemoverSensor(
        string id, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio, CancellationToken ct)
    {
        if (await db.Sensores.FirstOrDefaultAsync(s => s.Id == id && s.RemovidoEm == null, ct) is not { } sensor)
            return Results.NoContent();

        sensor.RemovidoEm = relogio.GetUtcNow().UtcDateTime;
        sensor.IrrigadorId = null;
        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { sensor = id });
        return Results.NoContent();
    }

    // ---- Comum

    /// <summary>
    /// Um Id novo vira um aparelho novo; um Id removido do mesmo tipo volta à ativa.
    /// Um Id em uso, ou de outro tipo, é conflito.
    /// </summary>
    private static async Task<(T? Aparelho, IResult? Erro)> ObterParaCadastroAsync<T>(
        string id, IrrigaTonDbContext db, TimeProvider relogio, CancellationToken ct) where T : Aparelho
    {
        var existente = await db.Aparelhos.FirstOrDefaultAsync(a => a.Id == id, ct);
        switch (existente)
        {
            case null:
                var agora = relogio.GetUtcNow().UtcDateTime;
                T novo = typeof(T) == typeof(Sensor)
                    ? (T)(Aparelho)new Sensor { Id = id, CriadoEm = agora }
                    : (T)(Aparelho)new Irrigador { Id = id, CriadoEm = agora };
                db.Aparelhos.Add(novo);
                return (novo, null);

            case T { RemovidoEm: not null } removido:
                removido.RemovidoEm = null;
                return (removido, null);

            case T:
                return (null, Results.Problem($"{id} já está cadastrado.", statusCode: StatusCodes.Status409Conflict));

            default:
                return (null, Results.Problem($"{id} já é o Id de um {existente.Tipo.ToString().ToLowerInvariant()}.",
                    statusCode: StatusCodes.Status409Conflict));
        }
    }

    private static IResult Invalido(string campo, string texto) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { [campo] = [texto] });
}
