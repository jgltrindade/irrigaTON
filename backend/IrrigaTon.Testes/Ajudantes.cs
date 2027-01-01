using System.Net;
using Microsoft.AspNetCore.Http;
using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using IrrigaTon.Api.Previsao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Testes;

/// <summary>Opções que não mudam durante o teste.</summary>
public class OpcoesFixas<T>(T valor) : IOptionsMonitor<T>
{
    public T CurrentValue => valor;
    public T Get(string? name) => valor;
    public IDisposable? OnChange(Action<T, string?> listener) => null;
}

public static class Ajudantes
{
    public static IrrigaTonDbContext BancoEmMemoria() => new(new DbContextOptionsBuilder<IrrigaTonDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    /// <summary>Um serviço de previsão com o Open-Meteo sempre fora do ar: a regra segue sem previsão.</summary>
    public static ServicoDePrevisao PrevisaoIndisponivel(TimeProvider relogio)
    {
        var servicos = new ServiceCollection();
        servicos.AddOptions<OpcoesDePrevisao>();
        servicos.AddHttpClient<ClienteOpenMeteo>(http => http.BaseAddress = new Uri(new OpcoesDePrevisao().Url))
            .ConfigurePrimaryHttpMessageHandler(() => new ForaDoAr());
        var provedor = servicos.BuildServiceProvider();

        return new ServicoDePrevisao(
            provedor.GetRequiredService<IServiceScopeFactory>(),
            provedor.GetRequiredService<IOptions<OpcoesDePrevisao>>(),
            new CanalDeEventos(), relogio, NullLogger<ServicoDePrevisao>.Instance);
    }

    private class ForaDoAr : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage pedido, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));
    }

    /// <summary>A correção de pH com espera de 60 min e média de 10 min, no dia da fazenda de exemplo.</summary>
    public static CorrecoesDePh Correcoes(TimeProvider relogio) => new(
        new OpcoesFixas<OpcoesDeCorrecao>(new() { EsperaMinutos = 60, MediaMinutos = 10 }), new OpcoesFixas<FaixaDePh>(new()),
        new OpcoesFixas<RegrasDeIrrigacao>(new()), new OpcoesFixas<OpcoesDeAgendamento>(new()), relogio);

    public static int Status(IResult resultado) => Assert.IsAssignableFrom<IStatusCodeHttpResult>(resultado).StatusCode ?? 200;
}
