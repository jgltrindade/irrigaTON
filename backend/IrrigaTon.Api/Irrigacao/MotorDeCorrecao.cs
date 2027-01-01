namespace IrrigaTon.Api.Irrigacao;

public enum SituacaoDaCorrecao
{
    NaFaixa,
    /// <summary>Fora da faixa boa, mas a menos da distância que o solo pede para corrigir.</summary>
    PertoDaFaixa,
    /// <summary>A próxima rega leva corretor.</summary>
    Pronta,
    Corrigindo,
    /// <summary>A última ainda está fazendo efeito.</summary>
    Esperando,
    /// <summary>A última rega foi com correção, mas o aparelho não disse que dosou.</summary>
    SemConfirmacao,
    LimiteDoDia,
    SemLeitura,
    /// <summary>O irrigador não tem corretor para o lado de que o solo precisa.</summary>
    SemCorretor
}

/// <param name="Sentido">Só quando a rega de agora ou a próxima leva corretor.</param>
/// <param name="Ate">Até quando espera a última fazer efeito.</param>
/// <param name="Hoje">Quantas correções já foram hoje.</param>
public record EstadoDaCorrecao(SituacaoDaCorrecao Situacao, SentidoDoPh? Sentido, DateTime? Ate, int Hoje)
{
    /// <summary>O que a próxima rega leva no cano. Nulo quando ela vai só com água, como enquanto a de agora ainda corrige.</summary>
    public SentidoDoPh? DaProximaRega() => Situacao == SituacaoDaCorrecao.Pronta ? Sentido : null;
}

/// <param name="Em">Quando a rega com corretor foi pedida.</param>
/// <param name="EmAndamento">Se ela está a caminho do aparelho ou regando agora.</param>
/// <param name="Confirmada">Se o aparelho disse que dosou.</param>
public record UltimaCorrecao(DateTime Em, SentidoDoPh Sentido, bool EmAndamento, bool Confirmada);

/// <param name="Ph">A média recente dos sensores do solo. Nula sem leitura válida.</param>
/// <param name="Hoje">Quantas correções já foram hoje.</param>
public record DadosDaCorrecao(
    CorrecaoDePh Correcao, FaixaDePh Faixa, CorretorDePh? Corretor, double? Ph, UltimaCorrecao? Ultima, int Hoje);

/// <summary>
/// Decide se a próxima rega de um solo leva corretor de pH. Como o <see cref="MotorDeDecisao"/>,
/// não acessa banco, rede nem relógio.
/// </summary>
public static class MotorDeCorrecao
{
    public static EstadoDaCorrecao Avaliar(DadosDaCorrecao dados, OpcoesDeCorrecao opcoes, DateTime agora)
    {
        var (correcao, faixa, corretor, ph, ultima, hoje) = dados;

        if (ultima is { EmAndamento: true })
            return new(SituacaoDaCorrecao.Corrigindo, ultima.Sentido, null, hoje);

        // Sem saber o pH, qualquer dose é um chute
        if (ph is not { } valor) return Parada(SituacaoDaCorrecao.SemLeitura);
        if (valor >= faixa.Minimo && valor <= faixa.Maximo) return Parada(SituacaoDaCorrecao.NaFaixa);

        var sentido = valor > faixa.Maximo ? SentidoDoPh.Baixar : SentidoDoPh.Subir;
        if (!SabeIr(corretor, sentido)) return Parada(SituacaoDaCorrecao.SemCorretor);

        // Duas casas, porque 6,8 - 6,5 dá 0,2999... e não chegaria a 0,3
        var distancia = Math.Round(sentido == SentidoDoPh.Baixar ? valor - faixa.Maximo : faixa.Minimo - valor, 2);
        if (distancia < correcao.Tolerancia) return Parada(SituacaoDaCorrecao.PertoDaFaixa);
        if (hoje >= correcao.MaximoPorDia) return Parada(SituacaoDaCorrecao.LimiteDoDia);

        if (ultima is not null && ultima.Em.AddMinutes(opcoes.EsperaMinutos) is var ate && ate > agora)
            return new(ultima.Confirmada ? SituacaoDaCorrecao.Esperando : SituacaoDaCorrecao.SemConfirmacao, null, ate, hoje);

        return new(SituacaoDaCorrecao.Pronta, sentido, null, hoje);

        EstadoDaCorrecao Parada(SituacaoDaCorrecao situacao) => new(situacao, null, null, hoje);
    }

    /// <summary>O porquê de uma rega conta também que ela vai com corretor.</summary>
    public static Veredito Anotar(Veredito veredito, SentidoDoPh? correcao) => correcao is null ? veredito : veredito with
    {
        Descricao = $"{veredito.Descricao}. Vai com correção para {(correcao == SentidoDoPh.Baixar ? "baixar" : "subir")} " +
            "o pH, que está longe da faixa boa"
    };

    private static bool SabeIr(CorretorDePh? corretor, SentidoDoPh sentido) => corretor == CorretorDePh.Ambos
        || corretor == (sentido == SentidoDoPh.Baixar ? CorretorDePh.Baixar : CorretorDePh.Subir);
}
