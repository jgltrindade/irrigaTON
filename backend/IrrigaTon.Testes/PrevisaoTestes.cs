using System.Net;
using System.Text;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Previsao;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace IrrigaTon.Testes;

public class PrevisaoTestes
{
    private const string RespostaComChuva = """
        {"hourly":{"time":["2026-12-18T12:00","2026-12-18T13:00","2026-12-18T14:00"],
        "precipitation":[0.4,null,1.25],"precipitation_probability":[20,null,75]}}
        """;

    private readonly FakeTimeProvider relogio = new(new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero));
    private readonly OpenMeteoFalso openMeteo = new();

    [Fact]
    public async Task Soma_a_chuva_e_pega_a_maior_probabilidade_ignorando_horas_sem_dado()
    {
        openMeteo.Responder(HttpStatusCode.OK, RespostaComChuva);

        var previsao = await Cliente().ConsultarAsync(CancellationToken.None);

        Assert.Equal(3, previsao.Horas);
        Assert.Equal(1.65, previsao.ChuvaMm);
        Assert.Equal(75, previsao.ProbabilidadeMaxima);
        Assert.Equal(relogio.GetUtcNow().UtcDateTime, previsao.ConsultadaEm);
    }

    [Fact]
    public async Task Manda_coordenadas_com_ponto_decimal()
    {
        openMeteo.Responder(HttpStatusCode.OK, RespostaComChuva);

        await Cliente().ConsultarAsync(CancellationToken.None);

        var url = openMeteo.UltimaUrl!.ToString();
        Assert.Contains("latitude=-23.55&longitude=-46.63", url);
        Assert.Contains("cloud_cover,is_day&forecast_hours=36", url);
    }

    [Fact]
    public async Task A_regra_soma_so_as_horas_dela_mesmo_com_mais_horas_para_o_painel()
    {
        openMeteo.Responder(HttpStatusCode.OK, """
            {"hourly":{"time":["2026-12-18T12:00","2026-12-18T13:00","2026-12-18T14:00","2026-12-18T15:00",
            "2026-12-18T16:00","2026-12-18T17:00","2026-12-18T18:00","2026-12-18T19:00"],
            "precipitation":[0,0,0,0,0,1.5,8,8],"precipitation_probability":[0,0,0,0,0,40,90,95]}}
            """);

        var previsao = await Cliente().ConsultarAsync(CancellationToken.None);

        Assert.Equal((6, 1.5, 40), (previsao.Horas, previsao.ChuvaMm, previsao.ProbabilidadeMaxima));
        Assert.Equal(7, previsao.PorHora.Count);
    }

    [Fact]
    public async Task Cada_hora_traz_a_chuva_que_cai_nela_e_o_ceu_no_comeco_dela()
    {
        openMeteo.Responder(HttpStatusCode.OK, """
            {"hourly":{"time":["2026-12-18T20:00","2026-12-18T21:00","2026-12-18T22:00"],
            "precipitation":[0.3,0.9,null],"precipitation_probability":[20,45,null],
            "cloud_cover":[12,null,80],"is_day":[1,0,0]}}
            """);

        var previsao = await Cliente().ConsultarAsync(CancellationToken.None);

        // O 0,9 mm das 21:00 é o que choveu das 20:00 às 21:00
        Assert.Equal(
            [
                new HoraPrevista(new DateTime(2026, 12, 18, 20, 0, 0, DateTimeKind.Utc), 0.9, 45, 12, true),
                new HoraPrevista(new DateTime(2026, 12, 18, 21, 0, 0, DateTimeKind.Utc), null, null, null, false)
            ],
            previsao.PorHora);
        Assert.All(previsao.PorHora, h => Assert.Equal(DateTimeKind.Utc, h.Em.Kind));
    }

    [Fact]
    public async Task Sem_nuvens_nem_dia_na_resposta_a_previsao_de_chuva_continua_valendo()
    {
        openMeteo.Responder(HttpStatusCode.OK, RespostaComChuva);

        var previsao = await Cliente().ConsultarAsync(CancellationToken.None);

        Assert.Equal(1.65, previsao.ChuvaMm);
        Assert.All(previsao.PorHora, h => Assert.True(h.Nuvens is null && h.Dia is null));
    }

    [Fact]
    public async Task Erro_do_open_meteo_traz_o_motivo()
    {
        openMeteo.Responder(HttpStatusCode.BadRequest, """{"error":true,"reason":"Latitude must be in range"}""");

        var erro = await Assert.ThrowsAsync<HttpRequestException>(() => Cliente().ConsultarAsync(CancellationToken.None));

        Assert.Contains("Latitude must be in range", erro.Message);
    }

    [Fact]
    public async Task Resposta_sem_previsao_por_hora_e_rejeitada()
    {
        openMeteo.Responder(HttpStatusCode.OK, """{"latitude":-23.5}""");

        await Assert.ThrowsAsync<InvalidDataException>(() => Cliente().ConsultarAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Servico_reaproveita_a_previsao_ate_a_hora_de_atualizar()
    {
        openMeteo.Responder(HttpStatusCode.OK, RespostaComChuva);
        var servico = Servico();

        await servico.ObterAsync(CancellationToken.None);
        relogio.Advance(TimeSpan.FromMinutes(29));
        await servico.ObterAsync(CancellationToken.None);
        Assert.Equal(1, openMeteo.Chamadas);

        relogio.Advance(TimeSpan.FromMinutes(1));
        await servico.ObterAsync(CancellationToken.None);
        Assert.Equal(2, openMeteo.Chamadas);
    }

    [Fact]
    public async Task Servico_fora_do_ar_usa_a_ultima_previsao_enquanto_ela_vale()
    {
        openMeteo.Responder(HttpStatusCode.OK, RespostaComChuva);
        var servico = Servico();
        var primeira = await servico.ObterAsync(CancellationToken.None);

        openMeteo.Responder(HttpStatusCode.BadRequest, "{}");
        relogio.Advance(TimeSpan.FromHours(2));
        Assert.Same(primeira, await servico.ObterAsync(CancellationToken.None));

        relogio.Advance(TimeSpan.FromHours(1));
        Assert.Null(await servico.ObterAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Servico_espera_um_pouco_antes_de_tentar_de_novo_depois_de_falhar()
    {
        openMeteo.Responder(HttpStatusCode.BadRequest, "{}");
        var servico = Servico();

        await servico.ObterAsync(CancellationToken.None);
        await servico.ObterAsync(CancellationToken.None);
        Assert.Equal(1, openMeteo.Chamadas);

        relogio.Advance(TimeSpan.FromMinutes(1));
        await servico.ObterAsync(CancellationToken.None);
        Assert.Equal(2, openMeteo.Chamadas);
    }

    private ClienteOpenMeteo Cliente() => Provedor().GetRequiredService<ClienteOpenMeteo>();

    private ServicoDePrevisao Servico()
    {
        var provedor = Provedor();
        return new ServicoDePrevisao(
            provedor.GetRequiredService<IServiceScopeFactory>(),
            provedor.GetRequiredService<IOptions<OpcoesDePrevisao>>(),
            new CanalDeEventos(),
            relogio,
            NullLogger<ServicoDePrevisao>.Instance);
    }

    // Sem o handler de resiliência: aqui interessa a lógica, não as novas tentativas.
    private ServiceProvider Provedor()
    {
        var servicos = new ServiceCollection();
        servicos.AddSingleton<TimeProvider>(relogio);
        servicos.AddOptions<OpcoesDePrevisao>();
        servicos.AddHttpClient<ClienteOpenMeteo>(http => http.BaseAddress = new Uri(new OpcoesDePrevisao().Url))
            .ConfigurePrimaryHttpMessageHandler(() => openMeteo);
        return servicos.BuildServiceProvider();
    }

    private class OpenMeteoFalso : HttpMessageHandler
    {
        private HttpStatusCode status = HttpStatusCode.OK;
        private string corpo = "{}";

        public int Chamadas { get; private set; }
        public Uri? UltimaUrl { get; private set; }

        public void Responder(HttpStatusCode novoStatus, string novoCorpo) => (status, corpo) = (novoStatus, novoCorpo);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage pedido, CancellationToken ct)
        {
            Chamadas++;
            UltimaUrl = pedido.RequestUri;
            return Task.FromResult(new HttpResponseMessage(status)
            {
                Content = new StringContent(corpo, Encoding.UTF8, "application/json")
            });
        }

        // O HttpClientFactory descarta o handler ao trocá-lo; o teste reaproveita o mesmo
        protected override void Dispose(bool disposing) { }
    }
}
