using System.Text.Json.Serialization;
using IrrigaTon.Api.Acesso;
using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Cadastro;
using IrrigaTon.Api.Comandos;
using IrrigaTon.Api.Consumo;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using IrrigaTon.Api.Leituras;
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

// Quem entra no painel, e o que cada pedido precisa ter
EndpointsDeAcesso.Configurar(builder);

// MQTT: uma conexão só, que recebe as mensagens e publica os comandos
builder.Services.Configure<MqttOpcoes>(builder.Configuration.GetSection("Mqtt"));
builder.Services.AddScoped<RecebedorDeMensagens>();
builder.Services.AddSingleton<MqttWorker>();
builder.Services.AddSingleton<IPublicadorMqtt>(s => s.GetRequiredService<MqttWorker>());
builder.Services.AddHostedService(s => s.GetRequiredService<MqttWorker>());

// Comandos para os irrigadores
builder.Services.Configure<OpcoesDeComando>(builder.Configuration.GetSection("Comandos"));
builder.Services.AddHostedService<DespachanteDeComandos>();

// Previsão do tempo: novas tentativas, timeout e circuit breaker vêm do AddStandardResilienceHandler
builder.Services.Configure<OpcoesDePrevisao>(builder.Configuration.GetSection("Previsao"));
builder.Services.AddHttpClient<ClienteOpenMeteo>((servicos, http) =>
        http.BaseAddress = new Uri(servicos.GetRequiredService<IOptions<OpcoesDePrevisao>>().Value.Url))
    .AddStandardResilienceHandler();
builder.Services.AddSingleton<ServicoDePrevisao>();

// Regra automática e agendamentos
builder.Services.Configure<RegrasDeIrrigacao>(builder.Configuration.GetSection("Irrigacao"));
builder.Services.Configure<FaixaDePh>(builder.Configuration.GetSection("Ph"));
builder.Services.Configure<OpcoesDeCorrecao>(builder.Configuration.GetSection("CorrecaoDePh"));
builder.Services.AddSingleton<CorrecoesDePh>();
builder.Services.Configure<List<Cultura>>(builder.Configuration.GetSection("Culturas"));
builder.Services.Configure<OpcoesDeAgendamento>(builder.Configuration.GetSection("Agendamentos"));
builder.Services.AddHostedService<AvaliadorDeIrrigacao>();
builder.Services.AddHostedService<ExecutorDeAgendamentos>();
builder.Services.AddHostedService<AvisoDeCorrecoes>();

// As leituras antigas viram médias por hora
builder.Services.Configure<OpcoesDeLeituras>(builder.Configuration.GetSection("Leituras"));
builder.Services.AddHostedService<LimpezaDeLeituras>();

var app = builder.Build();

// Em desenvolvimento sempre; no Docker, o compose liga com AplicarMigracoes=true.
if (app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("AplicarMigracoes"))
{
    using var escopo = app.Services.CreateScope();
    var db = escopo.ServiceProvider.GetRequiredService<IrrigaTonDbContext>();
    await db.Database.MigrateAsync();

    if (app.Configuration.GetValue<bool>("Demonstracao:Semear"))
        await FazendaDeDemonstracao.SemearAsync(db, TimeProvider.System.GetUtcNow().UtcDateTime,
            app.Services.GetRequiredService<IOptions<OpcoesDeAgendamento>>().Value.Fuso(), CancellationToken.None);
}

app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();

EndpointsDeAcesso.Mapear(app);
EndpointsDeCadastro.Mapear(app);
EndpointsDeOperacao.Mapear(app);
EndpointsDeConsumo.Mapear(app);
EndpointsDeAgendamentos.Mapear(app);

app.Run();
