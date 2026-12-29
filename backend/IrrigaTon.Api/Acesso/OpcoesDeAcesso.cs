using System.Security.Cryptography;
using System.Text;

namespace IrrigaTon.Api.Acesso;

/// <summary>Quem pode entrar no painel. A senha vem do ambiente ou do user-secrets, nunca do appsettings.</summary>
public class OpcoesDeAcesso
{
    public const int TamanhoMinimoDaSenha = 8;

    public string Usuario { get; init; } = "fazenda";
    public string Senha { get; init; } = "";

    /// <summary>
    /// Onde ficam as chaves que cifram a sessão. No Docker é um volume: sem ele, recriar o container
    /// faria todo mundo entrar de novo. Vazia, vale o lugar padrão do ASP.NET.
    /// </summary>
    public string? PastaDasChaves { get; init; }

    public int DiasDeSessao { get; init; } = 14;

    /// <summary>Compara em tempo constante, para a demora da resposta não dar pistas da senha.</summary>
    public bool Confere(string? usuario, string? senha) =>
        Iguais(usuario, Usuario) & Iguais(senha, Senha);

    /// <summary>Muda quando o usuário ou a senha mudam. Vai na sessão, para uma troca derrubar as antigas.</summary>
    public string Marca() => Convert.ToHexString(Resumo($"{Usuario}\n{Senha}"));

    private static bool Iguais(string? a, string b) => CryptographicOperations.FixedTimeEquals(Resumo(a ?? ""), Resumo(b));

    private static byte[] Resumo(string texto) => SHA256.HashData(Encoding.UTF8.GetBytes(texto));
}
