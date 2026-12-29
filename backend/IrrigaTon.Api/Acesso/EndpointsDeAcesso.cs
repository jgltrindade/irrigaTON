using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Acesso;

public record PedidoDeEntrada(string? Usuario, string? Senha);

/// <summary>
/// A entrada no painel: um usuário e uma senha, e a sessão num cookie que o JavaScript não lê.
/// O cookie, e não um token, porque o EventSource do navegador não manda cabeçalhos.
/// </summary>
public static class EndpointsDeAcesso
{
    public const int TentativasPorMinuto = 10;
    private const string Marca = "marca";
    private const string LimiteDeTentativas = "entrar";

    public static void Configurar(WebApplicationBuilder builder)
    {
        var secao = builder.Configuration.GetSection("Acesso");
        builder.Services.AddOptions<OpcoesDeAcesso>().Bind(secao)
            .Validate(o => o.Usuario.Length > 0 && o.Senha.Length >= OpcoesDeAcesso.TamanhoMinimoDaSenha,
                $"Defina Acesso:Usuario e Acesso:Senha (pelo menos {OpcoesDeAcesso.TamanhoMinimoDaSenha} caracteres). Veja \"Como rodar\" no README.")
            .ValidateOnStart();

        var chaves = builder.Services.AddDataProtection().SetApplicationName("irrigaton");
        if (secao[nameof(OpcoesDeAcesso.PastaDasChaves)] is { Length: > 0 } pasta)
            chaves.PersistKeysToFileSystem(new DirectoryInfo(pasta));

        builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
        {
            o.Cookie.Name = "irrigaton";
            o.Cookie.HttpOnly = true;
            // Outro site não consegue usar a sessão: nenhum pedido que parta dele leva o cookie
            o.Cookie.SameSite = SameSiteMode.Strict;
            o.SlidingExpiration = true;

            // Uma API responde com o código, não com um desvio para uma página de login
            o.Events.OnRedirectToLogin = c => Responder(c.Response, StatusCodes.Status401Unauthorized);
            o.Events.OnRedirectToAccessDenied = c => Responder(c.Response, StatusCodes.Status403Forbidden);
            o.Events.OnValidatePrincipal = async c =>
            {
                var acesso = c.HttpContext.RequestServices.GetRequiredService<IOptionsMonitor<OpcoesDeAcesso>>().CurrentValue;
                if (c.Principal?.FindFirstValue(Marca) == acesso.Marca()) return;
                c.RejectPrincipal();
                await c.HttpContext.SignOutAsync();
            };
        });

        // Tudo pede sessão, a não ser o que disser o contrário: uma rota nova já nasce protegida
        builder.Services.AddAuthorizationBuilder()
            .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

        // Um limite só para todos: atrás do nginx e do Docker, todo pedido chega do mesmo endereço
        builder.Services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            o.AddFixedWindowLimiter(LimiteDeTentativas, l =>
            {
                l.PermitLimit = TentativasPorMinuto;
                l.Window = TimeSpan.FromMinutes(1);
                l.QueueProcessingOrder = QueueProcessingOrder.OldestFirst;
                l.QueueLimit = 0;
            });
            o.OnRejected = async (c, ct) => await Results.Problem("Muitas tentativas. Espere um minuto e tente de novo.",
                statusCode: StatusCodes.Status429TooManyRequests).ExecuteAsync(c.HttpContext);
        });
    }

    public static void Mapear(WebApplication app)
    {
        app.MapPost("/api/entrar", Entrar).AllowAnonymous().RequireRateLimiting(LimiteDeTentativas);

        app.MapPost("/api/sair", async (HttpContext http) =>
        {
            await http.SignOutAsync();
            return Results.NoContent();
        }).AllowAnonymous();

        // Para o painel saber, ao abrir, se mostra a fazenda ou a tela de entrada (401)
        app.MapGet("/api/acesso", (ClaimsPrincipal quem) => Results.Ok(new { Usuario = quem.Identity!.Name }));
    }

    private static async Task<IResult> Entrar(
        PedidoDeEntrada pedido, HttpContext http, IOptionsMonitor<OpcoesDeAcesso> opcoes, TimeProvider relogio,
        ILogger<OpcoesDeAcesso> log)
    {
        var acesso = opcoes.CurrentValue;
        if (!acesso.Confere(pedido.Usuario, pedido.Senha))
        {
            log.LogWarning("Tentativa de entrada recusada");
            return Results.Problem("Usuário ou senha incorretos.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var identidade = new ClaimsIdentity(
            [new Claim(ClaimTypes.Name, acesso.Usuario), new Claim(Marca, acesso.Marca())],
            CookieAuthenticationDefaults.AuthenticationScheme);
        await http.SignInAsync(new ClaimsPrincipal(identidade), new AuthenticationProperties
        {
            IsPersistent = true, // continua depois de fechar o navegador
            ExpiresUtc = relogio.GetUtcNow().AddDays(acesso.DiasDeSessao)
        });
        return Results.Ok(new { acesso.Usuario });
    }

    private static Task Responder(HttpResponse resposta, int codigo)
    {
        resposta.StatusCode = codigo;
        return Task.CompletedTask;
    }
}
