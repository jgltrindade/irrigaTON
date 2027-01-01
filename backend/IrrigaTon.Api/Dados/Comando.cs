using System.Text.Json;
using System.Text.Json.Serialization;
using IrrigaTon.Api.Comandos;
using IrrigaTon.Api.Irrigacao;

namespace IrrigaTon.Api.Dados;

public enum AcaoDaBomba { Ligar, Desligar }

public enum OrigemDoComando { Regra, Manual, Agendamento }

public enum EstadoDoComando
{
    /// <summary>Gravado, ainda não publicado no broker.</summary>
    Pendente,
    /// <summary>Publicado, esperando a confirmação do aparelho.</summary>
    Enviado,
    Confirmado,
    Recusado,
    /// <summary>O aparelho não confirmou a tempo, ou o broker estava fora do ar.</summary>
    SemResposta
}

public enum ProximoPasso { Aguardar, Enviar, Desistir }

/// <summary>
/// Um comando para um irrigador. É gravado antes de ser publicado (outbox):
/// se a API cair no meio, o comando continua no banco e o despachante retoma.
/// </summary>
public class Comando
{
    public const int DuracaoMaximaSegundos = 300; // o mesmo limite do aparelho

    public Guid Id { get; private init; }
    public required string IrrigadorId { get; init; }

    /// <summary>O solo em que o irrigador estava. Fica no comando porque o irrigador pode mudar de solo depois.</summary>
    public int? SoloId { get; private init; }

    /// <summary>A vazão do irrigador na hora, para o consumo antigo não mudar se ela for corrigida.</summary>
    public double? VazaoLitrosPorMinuto { get; private init; }

    public AcaoDaBomba Acao { get; private init; }
    public int? DuracaoSegundos { get; private init; }
    public OrigemDoComando Origem { get; private init; }

    /// <summary>Para que lado a água desta rega leva o pH. Nulo quando a rega é só de água.</summary>
    public SentidoDoPh? CorrecaoDePh { get; private init; }

    /// <summary>Se o aparelho disse que dosou o corretor. Nulo enquanto ele não responde, ou se não havia o que dosar.</summary>
    public bool? CorrecaoConfirmada { get; private set; }

    public DateTime CriadoEm { get; private init; }

    /// <summary>A decisão (da regra ou de um agendamento) que gerou o comando. Nulo quando foi manual.</summary>
    public long? DecisaoId { get; private set; }

    [JsonIgnore]
    public Decisao? Decisao { get; private init; }

    public EstadoDoComando Estado { get; private set; }
    public int Tentativas { get; private set; }
    public DateTime? UltimoEnvioEm { get; private set; }
    public DateTime? RespondidoEm { get; private set; }
    public string? Erro { get; private set; }

    public static Comando Novo(
        Irrigador irrigador, AcaoDaBomba acao, int? duracaoSegundos, OrigemDoComando origem, DateTime agora,
        Decisao? decisao = null, SentidoDoPh? correcao = null) => new()
    {
        Id = Guid.NewGuid(),
        IrrigadorId = irrigador.Id,
        SoloId = irrigador.SoloId,
        VazaoLitrosPorMinuto = irrigador.VazaoLitrosPorMinuto,
        Acao = acao,
        DuracaoSegundos = acao == AcaoDaBomba.Ligar ? duracaoSegundos : null,
        Origem = origem,
        CorrecaoDePh = acao == AcaoDaBomba.Ligar ? correcao : null,
        CriadoEm = agora,
        Decisao = decisao,
        Estado = EstadoDoComando.Pendente
    };

    public ProximoPasso Avaliar(DateTime agora, OpcoesDeComando opcoes)
    {
        switch (Estado)
        {
            case EstadoDoComando.Pendente:
                return agora - CriadoEm < TimeSpan.FromSeconds(opcoes.ValidadeSegundos)
                    ? ProximoPasso.Enviar
                    : ProximoPasso.Desistir;

            case EstadoDoComando.Enviado:
                if (agora - UltimoEnvioEm < TimeSpan.FromSeconds(opcoes.EsperaPorRespostaSegundos))
                    return ProximoPasso.Aguardar;
                return Tentativas < opcoes.MaxTentativas && agora - CriadoEm < TimeSpan.FromSeconds(opcoes.ValidadeSegundos)
                    ? ProximoPasso.Enviar
                    : ProximoPasso.Desistir;

            default:
                return ProximoPasso.Aguardar;
        }
    }

    public void MarcarEnviado(DateTime agora)
    {
        Estado = EstadoDoComando.Enviado;
        Tentativas++;
        UltimoEnvioEm = agora;
    }

    public void Desistir()
    {
        Estado = EstadoDoComando.SemResposta;
        Erro = Tentativas == 0
            ? "não foi enviado: o broker ficou fora do ar"
            : $"o aparelho não confirmou depois de {Tentativas} envio(s)";
    }

    /// <summary>
    /// Registra a resposta do aparelho. Aceita também uma resposta atrasada, depois de desistir:
    /// o que vale é o que de fato aconteceu com a bomba.
    /// </summary>
    /// <param name="correcao">O que o aparelho disse que fez com o pH. Quem não conhece o campo não diz nada.</param>
    /// <returns>Falso se o comando já tinha resposta (uma confirmação repetida, por exemplo).</returns>
    public bool ReceberResposta(bool sucesso, string? erro, DateTime agora, SentidoDoPh? correcao = null)
    {
        if (Estado is EstadoDoComando.Confirmado or EstadoDoComando.Recusado) return false;

        Estado = sucesso ? EstadoDoComando.Confirmado : EstadoDoComando.Recusado;
        Erro = sucesso ? null : erro ?? "recusado sem motivo";
        RespondidoEm = agora;
        CorrecaoConfirmada = sucesso && CorrecaoDePh is not null ? correcao == CorrecaoDePh : null;
        return true;
    }

    /// <summary>A mensagem para o tópico irrigacao/irrigadores/{id}/comando, no formato que o aparelho espera.</summary>
    public string ParaMqtt() => JsonSerializer.Serialize(new
    {
        comandoId = Id,
        acao = Acao == AcaoDaBomba.Ligar ? "LIGAR" : "DESLIGAR",
        duracaoSegundos = DuracaoSegundos ?? 0,
        correcaoDePh = CorrecaoDePh?.ToString().ToUpperInvariant()
    }, SemNulos);

    // Só a rega com correção traz o campo
    private static readonly JsonSerializerOptions SemNulos = new() { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };
}
