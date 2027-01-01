using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace IrrigaTon.Api.Cadastro;

/// <summary>
/// Setores, solos, irrigadores e sensores. Um solo existe por si, e os aparelhos são associados a ele.
/// Aparelhos removidos não são apagados: saem das listas,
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

        app.MapGet("/api/solos", async (IrrigaTonDbContext db, CancellationToken ct) =>
            await db.Solos.AsNoTracking().OrderBy(s => s.Nome).ToListAsync(ct));
        app.MapPost("/api/solos", CriarSolo);
        app.MapPut("/api/solos/{id:int}", AtualizarSolo);
        app.MapDelete("/api/solos/{id:int}", ExcluirSolo);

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

        // A associação também tem endpoints próprios, para quem só quer trocar o solo de um aparelho
        app.MapPut("/api/irrigadores/{id}/solo", MudarIrrigadorDeSolo);
        app.MapPut("/api/sensores/{id}/solo", async (
            string id, PedidoDeAssociacao pedido, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct) =>
            await db.Sensores.FirstOrDefaultAsync(s => s.Id == id && s.RemovidoEm == null, ct) is { } sensor
                ? await SalvarSensorAsync(sensor, new PedidoDeSensor(null, sensor.Nome, pedido.SoloId), db, eventos, ct, criado: false)
                : Results.NotFound());
    }

    /// <summary>Tudo o que o painel precisa para desenhar a fazenda, numa chamada só.</summary>
    public static async Task<Ok<FazendaResposta>> Fazenda(IrrigaTonDbContext db, CorrecoesDePh correcoes, CancellationToken ct)
    {
        var irrigadores = await db.Irrigadores.AsNoTracking().Where(i => i.RemovidoEm == null).OrderBy(i => i.Id).ToListAsync(ct);
        return TypedResults.Ok(new FazendaResposta(
            await db.Setores.AsNoTracking().OrderBy(s => s.Nome).ToListAsync(ct),
            await db.Solos.AsNoTracking().OrderBy(s => s.Nome).ToListAsync(ct),
            irrigadores,
            await db.Sensores.AsNoTracking().Where(s => s.RemovidoEm == null).OrderBy(s => s.Id).ToListAsync(ct),
            [.. (await correcoes.EstadosAsync(db, irrigadores, ct)).Select(c => new CorrecaoDoIrrigador(c.Key, c.Value))]));
    }

    /// <param name="Correcoes">Onde está a correção de pH dos irrigadores cujo solo corrige. Os outros não aparecem.</param>
    public record FazendaResposta(
        List<Setor> Setores, List<Solo> Solos, List<Irrigador> Irrigadores, List<Sensor> Sensores,
        List<CorrecaoDoIrrigador> Correcoes);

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

    /// <summary>Os solos do setor ficam sem setor; os agendamentos deixam de mirar nele.</summary>
    public static async Task<IResult> ExcluirSetor(
        int id, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct)
    {
        if (await db.Setores.FindAsync([id], ct) is not { } setor) return Results.NoContent();

        foreach (var solo in await db.Solos.Where(s => s.SetorId == id).ToListAsync(ct))
            solo.SetorId = null;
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

    // ---- Solos

    public static async Task<IResult> CriarSolo(
        PedidoDeSolo pedido, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio, CancellationToken ct) =>
        await SalvarSoloAsync(new Solo { Nome = "", CriadoEm = relogio.GetUtcNow().UtcDateTime }, pedido, db, eventos, ct, criado: true);

    public static async Task<IResult> AtualizarSolo(
        int id, PedidoDeSolo pedido, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct) =>
        await db.Solos.FindAsync([id], ct) is { } solo
            ? await SalvarSoloAsync(solo, pedido, db, eventos, ct, criado: false)
            : Results.NotFound();

    /// <summary>Grava o solo e quem está nele numa transação só: ninguém fica associado pela metade.</summary>
    private static async Task<IResult> SalvarSoloAsync(
        Solo solo, PedidoDeSolo pedido, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct, bool criado)
    {
        if (string.IsNullOrWhiteSpace(pedido.Nome) || Validacao.Nome(pedido.Nome) is not null)
            return Invalido("nome", "Dê um nome de 1 a 80 caracteres.");
        if (pedido.SetorId is { } setorId && !await db.Setores.AnyAsync(s => s.Id == setorId, ct))
            return Invalido("setorId", "Esse setor não existe.");
        if (pedido.LimitesDeUmidade?.Erro() is { } erroDeUmidade) return Invalido("limitesDeUmidade", erroDeUmidade);
        if (pedido.FaixaDePh?.Erro() is { } erroDePh) return Invalido("faixaDePh", erroDePh);
        if (Validacao.Cultura(pedido.Cultura) is { } erroDeCultura) return Invalido("cultura", erroDeCultura);
        if (Validacao.LimiteDiario(pedido.LimiteDiarioMinutos) is { } erroDoLimite)
            return Invalido("limiteDiarioMinutos", erroDoLimite);
        if (pedido.CorrecaoDePh?.Erro() is { } erroDaCorrecao) return Invalido("correcaoDePh", erroDaCorrecao);

        // Poucos aparelhos: filtra na memória, sem depender de como o provedor traduz listas
        var irrigadores = await db.Irrigadores.Where(i => i.RemovidoEm == null).ToListAsync(ct);
        var sensores = await db.Sensores.Where(s => s.RemovidoEm == null).ToListAsync(ct);
        var idsDosSensores = pedido.SensorIds?.ToHashSet() ?? [];

        if (pedido.IrrigadorId is { } irrigadorId && irrigadores.All(i => i.Id != irrigadorId))
            return Invalido("irrigadorId", "Esse irrigador não existe.");
        if (idsDosSensores.Except(sensores.Select(s => s.Id)).Any())
            return Invalido("sensorIds", "Algum sensor escolhido não existe mais.");

        solo.Nome = pedido.Nome.Trim();
        solo.SetorId = pedido.SetorId;
        solo.LimitesDeUmidade = pedido.LimitesDeUmidade?.Limites();
        solo.FaixaDePh = pedido.FaixaDePh?.Faixa();
        solo.Cultura = string.IsNullOrWhiteSpace(pedido.Cultura) ? null : pedido.Cultura.Trim();
        solo.LimiteDiarioMinutos = pedido.LimiteDiarioMinutos;
        solo.ConsideraChuva = pedido.ConsideraChuva;
        solo.CorrecaoDePh = pedido.CorrecaoDePh?.Correcao();
        if (criado) db.Solos.Add(solo);

        foreach (var irrigador in irrigadores)
        {
            if (irrigador.Id == pedido.IrrigadorId) irrigador.Solo = solo;
            else if (!criado && irrigador.SoloId == solo.Id) irrigador.SoloId = null;
        }
        foreach (var sensor in sensores)
        {
            if (idsDosSensores.Contains(sensor.Id)) sensor.Solo = solo;
            else if (!criado && sensor.SoloId == solo.Id) sensor.SoloId = null;
        }

        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { solo = solo.Id });
        return criado ? Results.Created($"/api/solos/{solo.Id}", solo) : Results.Ok(solo);
    }

    /// <summary>Os aparelhos dele ficam sem solo, e ele sai dos agendamentos. O histórico dos aparelhos continua.</summary>
    public static async Task<IResult> ExcluirSolo(
        int id, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct)
    {
        if (await db.Solos.FindAsync([id], ct) is not { } solo) return Results.NoContent();

        foreach (var irrigador in await db.Irrigadores.Where(i => i.SoloId == id).ToListAsync(ct))
            irrigador.SoloId = null;
        foreach (var sensor in await db.Sensores.Where(s => s.SoloId == id).ToListAsync(ct))
            sensor.SoloId = null;
        foreach (var agendamento in await db.Agendamentos.Include(a => a.Solos)
                     .Where(a => a.Solos.Any(s => s.Id == id)).ToListAsync(ct))
            agendamento.Solos.Remove(solo);

        db.Solos.Remove(solo);
        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { solo = id });
        return Results.NoContent();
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

    /// <summary>Só troca o solo: o resto do cadastro dele fica como estava.</summary>
    public static async Task<IResult> MudarIrrigadorDeSolo(
        string id, PedidoDeAssociacao pedido, IrrigaTonDbContext db, CanalDeEventos eventos, CancellationToken ct) =>
        await db.Irrigadores.FirstOrDefaultAsync(i => i.Id == id && i.RemovidoEm == null, ct) is { } irrigador
            ? await SalvarIrrigadorAsync(irrigador,
                new PedidoDeIrrigador(null, irrigador.Nome, pedido.SoloId, irrigador.RegaAutomatica,
                    irrigador.VazaoLitrosPorMinuto, irrigador.CorretorDePh), db, eventos, ct, criado: false)
            : Results.NotFound();

    private static async Task<IResult> SalvarIrrigadorAsync(
        Irrigador irrigador, PedidoDeIrrigador pedido, IrrigaTonDbContext db, CanalDeEventos eventos,
        CancellationToken ct, bool criado)
    {
        if (Validacao.Nome(pedido.Nome) is { } erroDeNome) return Invalido("nome", erroDeNome);
        if (Validacao.Vazao(pedido.VazaoLitrosPorMinuto) is { } erroDeVazao)
            return Invalido("vazaoLitrosPorMinuto", erroDeVazao);
        if (pedido.SoloId is { } soloId)
        {
            if (await db.Solos.AsNoTracking().FirstOrDefaultAsync(s => s.Id == soloId, ct) is not { } solo)
                return Invalido("soloId", "Esse solo não existe.");
            if (await db.Irrigadores.AsNoTracking().FirstOrDefaultAsync(i => i.SoloId == soloId && i.Id != irrigador.Id, ct) is { } dono)
                return Results.Problem(
                    $"{solo.Nome} já tem um irrigador, {(dono.Nome == "" ? dono.Id : dono.Nome)}. Troque pelo cadastro do solo.",
                    statusCode: StatusCodes.Status409Conflict);
        }

        irrigador.Nome = pedido.Nome?.Trim() ?? "";
        irrigador.RegaAutomatica = pedido.RegaAutomatica ?? true;
        irrigador.VazaoLitrosPorMinuto = pedido.VazaoLitrosPorMinuto;
        irrigador.CorretorDePh = pedido.CorretorDePh;
        irrigador.SoloId = pedido.SoloId;

        await db.SaveChangesAsync(ct);
        eventos.Publicar(TipoDeEvento.Cadastro, new { irrigador = irrigador.Id });
        return criado ? Results.Created($"/api/irrigadores/{irrigador.Id}", irrigador) : Results.Ok(irrigador);
    }

    /// <summary>O solo dele fica sem irrigador, com os sensores que tinha. O histórico continua.</summary>
    public static async Task<IResult> RemoverIrrigador(
        string id, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio, CancellationToken ct)
    {
        if (await db.Irrigadores.FirstOrDefaultAsync(i => i.Id == id && i.RemovidoEm == null, ct) is not { } irrigador)
            return Results.NoContent();

        irrigador.RemovidoEm = relogio.GetUtcNow().UtcDateTime;
        irrigador.SoloId = null;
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

        if (pedido.SoloId is { } soloId && !await db.Solos.AnyAsync(s => s.Id == soloId, ct))
            return Invalido("soloId", "Esse solo não existe.");

        sensor.Nome = pedido.Nome?.Trim() ?? "";
        sensor.SoloId = pedido.SoloId;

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
        sensor.SoloId = null;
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
