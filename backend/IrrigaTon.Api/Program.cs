using System.Text.Json.Serialization;
using IrrigaTon.Api.Comandos;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using IrrigaTon.Api.Mqtt;
using IrrigaTon.Api.Previsao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);

// A senha não fica no appsettings: veja "Como rodar" no README.
var conexao = builder.Configuration.GetConnectionString("MySql")
    ?? throw new InvalidOperationException(
        "Falta a connection string. Configure com: dotnet user-secrets set \"ConnectionStrings:MySql\" \"...\"");

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<CanalDeEventos>();
builder.Services.AddDbContext<IrrigaTonDbContext>(o => o.UseMySQL(conexao));
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));

// MQTT: uma conexão só, que recebe as mensagens e publica os comandos
builder.Services.Configure<MqttOpcoes>(builder.Configuration.GetSection("Mqtt"));
builder.Services.AddScoped<RecebedorDeMensagens>();
builder.Services.AddSingleton<MqttWorker>();
builder.Services.AddSingleton<IPublicadorMqtt>(s => s.GetRequiredService<MqttWorker>());
builder.Services.AddHostedService(s => s.GetRequiredService<MqttWorker>());

// Comandos da bomba
builder.Services.Configure<OpcoesDeComando>(builder.Configuration.GetSection("Comandos"));
builder.Services.AddHostedService<DespachanteDeComandos>();

// Previsão do tempo: novas tentativas, timeout e circuit breaker vêm do AddStandardResilienceHandler
builder.Services.Configure<OpcoesDePrevisao>(builder.Configuration.GetSection("Previsao"));
builder.Services.AddHttpClient<ClienteOpenMeteo>((servicos, http) =>
        http.BaseAddress = new Uri(servicos.GetRequiredService<IOptions<OpcoesDePrevisao>>().Value.Url))
    .AddStandardResilienceHandler();
builder.Services.AddSingleton<ServicoDePrevisao>();

// Regra de irrigação
builder.Services.Configure<RegrasDeIrrigacao>(builder.Configuration.GetSection("Irrigacao"));
builder.Services.AddHostedService<AvaliadorDeIrrigacao>();

var app = builder.Build();

// Em desenvolvimento sempre; no Docker, o compose liga com AplicarMigracoes=true.
if (app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("AplicarMigracoes"))
{
    using var escopo = app.Services.CreateScope();
    await escopo.ServiceProvider.GetRequiredService<IrrigaTonDbContext>().Database.MigrateAsync();
}

app.MapGet("/api/dispositivos", async (IrrigaTonDbContext db, CancellationToken ct) =>
    await db.Dispositivos.AsNoTracking().OrderBy(d => d.Id).ToListAsync(ct));

app.MapGet("/api/dispositivos/{id}/leituras", async (
    string id, IrrigaTonDbContext db, CancellationToken ct, int limite = 100, bool incluirInvalidas = false) =>
{
    if (!await db.Dispositivos.AnyAsync(d => d.Id == id, ct)) return Results.NotFound();

    var leituras = await db.Leituras.AsNoTracking()
        .Where(l => l.DispositivoId == id && (incluirInvalidas || l.MotivoInvalida == null))
        .OrderByDescending(l => l.MedidaEm)
        .Take(Math.Clamp(limite, 1, 1000))
        .ToListAsync(ct);

    return Results.Ok(leituras);
});

app.MapGet("/api/dispositivos/{id}/decisoes", async (
    string id, IrrigaTonDbContext db, CancellationToken ct, int limite = 50) =>
{
    if (!await db.Dispositivos.AnyAsync(d => d.Id == id, ct)) return Results.NotFound();

    var decisoes = await db.Decisoes.AsNoTracking()
        .Where(d => d.DispositivoId == id)
        .OrderByDescending(d => d.DecididaEm)
        .Take(Math.Clamp(limite, 1, 1000))
        .ToListAsync(ct);

    return Results.Ok(decisoes);
});

app.MapGet("/api/dispositivos/{id}/comandos", async (
    string id, IrrigaTonDbContext db, CancellationToken ct, int limite = 50) =>
{
    if (!await db.Dispositivos.AnyAsync(d => d.Id == id, ct)) return Results.NotFound();

    var comandos = await db.Comandos.AsNoTracking()
        .Where(c => c.DispositivoId == id)
        .OrderByDescending(c => c.CriadoEm)
        .Take(Math.Clamp(limite, 1, 1000))
        .ToListAsync(ct);

    return Results.Ok(comandos);
});

// Comando manual. Responde 202 na hora: o envio e a confirmação acontecem depois,
// e o estado pode ser acompanhado em GET /api/comandos/{id}.
app.MapPost("/api/dispositivos/{id}/comandos", async (
    string id, PedidoDeComando pedido, IrrigaTonDbContext db, CanalDeEventos eventos, TimeProvider relogio,
    CancellationToken ct) =>
{
    var dispositivo = await db.Dispositivos.FindAsync([id], ct);
    if (dispositivo is null) return Results.NotFound();

    if (pedido.Acao == AcaoDaBomba.Ligar && pedido.DuracaoSegundos is not (>= 1 and <= Comando.DuracaoMaximaSegundos))
        return Results.ValidationProblem(new Dictionary<string, string[]>
        {
            ["duracaoSegundos"] = [$"Para ligar, informe de 1 a {Comando.DuracaoMaximaSegundos} segundos."]
        });

    if (!dispositivo.Online)
        return Results.Problem("O aparelho está offline: o comando não chegaria.",
            statusCode: StatusCodes.Status409Conflict);

    var comando = Comando.Novo(
        id, pedido.Acao, pedido.DuracaoSegundos, OrigemDoComando.Manual, relogio.GetUtcNow().UtcDateTime);
    db.Comandos.Add(comando);
    await db.SaveChangesAsync(ct);
    eventos.Publicar(TipoDeEvento.Comando, comando);

    return Results.Accepted($"/api/comandos/{comando.Id}", comando);
});

app.MapGet("/api/comandos/{comandoId:guid}", async (Guid comandoId, IrrigaTonDbContext db, CancellationToken ct) =>
    await db.Comandos.AsNoTracking().FirstOrDefaultAsync(c => c.Id == comandoId, ct) is { } comando
        ? Results.Ok(comando)
        : Results.NotFound());

app.MapGet("/api/previsao", async (ServicoDePrevisao previsoes, CancellationToken ct) =>
    await previsoes.ObterAsync(ct) is { } previsao
        ? Results.Ok(previsao)
        : Results.Problem("Previsão indisponível: o Open-Meteo não respondeu e não há previsão recente guardada.",
            statusCode: StatusCodes.Status503ServiceUnavailable));

// Os limites que o painel desenha no gráfico, para não ficarem duplicados no frontend
app.MapGet("/api/configuracao", (IOptionsMonitor<RegrasDeIrrigacao> regras) => Results.Ok(new
{
    Irrigacao = regras.CurrentValue,
    DuracaoMaximaSegundos = Comando.DuracaoMaximaSegundos
}));

// Tudo o que acontece, em tempo real (Server-Sent Events). Ao reconectar, o painel recarrega pelos GETs acima.
app.MapGet("/api/eventos", (CanalDeEventos eventos, CancellationToken ct) =>
    TypedResults.ServerSentEvents(eventos.AssinarAsync(ct)));

app.Run();
