using System.Net;
using System.Net.Http.Json;
using IrrigaTon.Api.Acesso;
using IrrigaTon.Api.Dados;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;

namespace IrrigaTon.Testes;

/// <summary>A API de verdade, com o banco em memória e sem os serviços de fundo.</summary>
public class ApiDeTeste : WebApplicationFactory<Program>
{
    public const string Senha = "senha-de-teste";
    private readonly string banco = Guid.NewGuid().ToString();

    public string SenhaAtual { get; init; } = Senha;
    public string Chaves { get; init; } = Path.Combine(Path.GetTempPath(), $"irrigaton-{Guid.NewGuid()}");

    protected override void ConfigureWebHost(IWebHostBuilder host)
    {
        host.UseEnvironment("Teste");
        host.UseSetting("ConnectionStrings:MySql", "Server=nenhum");
        host.UseSetting("Acesso:Senha", SenhaAtual);
        host.UseSetting("Acesso:PastaDasChaves", Chaves);
        host.ConfigureServices(s =>
        {
            s.RemoveAll<IHostedService>();
            s.RemoveAll<DbContextOptions<IrrigaTonDbContext>>();
            s.RemoveAll<IDbContextOptionsConfiguration<IrrigaTonDbContext>>();
            s.AddDbContext<IrrigaTonDbContext>(o => o.UseInMemoryDatabase(banco));
        });
    }

    public static Task<HttpResponseMessage> Entrar(HttpClient cliente, string usuario = "fazenda", string senha = Senha) =>
        cliente.PostAsJsonAsync("/api/entrar", new PedidoDeEntrada(usuario, senha));
}

public sealed class AcessoTestes : IDisposable
{
    private readonly ApiDeTeste api = new();

    public void Dispose()
    {
        api.Dispose();
        if (Directory.Exists(api.Chaves)) Directory.Delete(api.Chaves, recursive: true);
    }

    [Fact]
    public async Task Sem_entrar_nenhuma_rota_responde_alem_da_entrada_e_da_saida()
    {
        var cliente = api.CreateClient();
        var rotas = api.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .SelectMany(e => e.Metadata.GetRequiredMetadata<HttpMethodMetadata>().HttpMethods
                .Select(metodo => (Metodo: metodo, Caminho: e.RoutePattern.RawText!)))
            .ToList();
        Assert.True(rotas.Count > 30);

        var abertas = new List<string>();
        foreach (var (metodo, caminho) in rotas)
        {
            var url = System.Text.RegularExpressions.Regex.Replace(caminho, @"\{[^}]+\}", c =>
                c.Value.Contains("guid") ? Guid.Empty.ToString() : "1");
            var resposta = await cliente.SendAsync(new HttpRequestMessage(new HttpMethod(metodo), url), HttpCompletionOption.ResponseHeadersRead);
            if (resposta.StatusCode != HttpStatusCode.Unauthorized) abertas.Add($"{metodo} {caminho}");
        }

        Assert.Equal(["POST /api/entrar", "POST /api/sair"], abertas.Order());
    }

    [Fact]
    public async Task Quem_entra_usa_a_api_ate_sair()
    {
        var cliente = api.CreateClient();
        var entrada = await ApiDeTeste.Entrar(cliente);

        Assert.Equal(HttpStatusCode.OK, entrada.StatusCode);
        var cookie = Assert.Single(entrada.Headers.GetValues("Set-Cookie"));
        Assert.Contains("httponly", cookie);
        Assert.Contains("samesite=strict", cookie);
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/api/solos")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await cliente.PostAsync("/api/sair", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await cliente.GetAsync("/api/solos")).StatusCode);
    }

    [Theory]
    [InlineData("fazenda", "errada")]
    [InlineData("outro", ApiDeTeste.Senha)]
    [InlineData("", "")]
    public async Task Usuario_ou_senha_errados_nao_entram_e_a_resposta_nao_diz_qual(string usuario, string senha)
    {
        var resposta = await ApiDeTeste.Entrar(api.CreateClient(), usuario, senha);

        Assert.Equal(HttpStatusCode.Unauthorized, resposta.StatusCode);
        Assert.False(resposta.Headers.Contains("Set-Cookie"));
        Assert.Contains("Usuário ou senha incorretos.", System.Text.RegularExpressions.Regex.Unescape(await resposta.Content.ReadAsStringAsync()));
    }

    [Fact]
    public async Task Tentativas_demais_sao_barradas_mesmo_com_a_senha_certa()
    {
        var cliente = api.CreateClient();
        for (var i = 0; i < EndpointsDeAcesso.TentativasPorMinuto; i++) await ApiDeTeste.Entrar(cliente, senha: "chute");

        Assert.Equal(HttpStatusCode.TooManyRequests, (await ApiDeTeste.Entrar(cliente)).StatusCode);
    }

    [Fact]
    public async Task Trocar_a_senha_derruba_as_sessoes_antigas_e_reiniciar_nao()
    {
        var entrada = await ApiDeTeste.Entrar(api.CreateClient());
        var cookie = entrada.Headers.GetValues("Set-Cookie").Single().Split(';')[0];

        async Task<HttpStatusCode> Com(string senha)
        {
            using var outra = new ApiDeTeste { SenhaAtual = senha, Chaves = api.Chaves };
            var pedido = new HttpRequestMessage(HttpMethod.Get, "/api/acesso");
            pedido.Headers.Add("Cookie", cookie);
            return (await outra.CreateClient().SendAsync(pedido)).StatusCode;
        }

        Assert.Equal(HttpStatusCode.OK, await Com(ApiDeTeste.Senha));
        Assert.Equal(HttpStatusCode.Unauthorized, await Com("outra-senha-boa"));
    }

    [Theory]
    [InlineData("")]
    [InlineData("curta")]
    public void Sem_uma_senha_de_verdade_a_api_nao_sobe(string senha)
    {
        using var semSenha = new ApiDeTeste { SenhaAtual = senha };
        Assert.ThrowsAny<Exception>(() => semSenha.CreateClient());
    }
}
