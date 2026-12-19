using System.Globalization;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Previsao;

namespace IrrigaTon.Api.Irrigacao;

public enum MotivoDaDecisao
{
    AparelhoOffline,
    SemLeituraRecente,
    BombaLigada,
    AguardandoIntervalo,
    UmidadeAdequada,
    UmidadeCritica,
    SemPrevisao,
    ChuvaPrevista,
    SoloSeco
}

/// <param name="UltimaLeitura">A leitura válida mais recente, ou nulo se não houver nenhuma.</param>
/// <param name="UltimaRegaEm">Quando foi criado o último comando de ligar que deu certo ou está a caminho.</param>
public record EstadoDoVaso(bool Online, Leitura? UltimaLeitura, DateTime? UltimaRegaEm);

public record Veredito(bool Regar, MotivoDaDecisao Motivo, string Descricao, int? DuracaoSegundos = null);

/// <summary>
/// A regra de irrigação. Não acessa banco, rede nem relógio: recebe tudo pronto,
/// então dá para testar cada caso isoladamente.
/// </summary>
public static class MotorDeDecisao
{
    public static Veredito Decidir(EstadoDoVaso vaso, PrevisaoDoTempo? previsao, RegrasDeIrrigacao regras, DateTime agora)
    {
        // Primeiro, o que impede qualquer decisão
        if (!vaso.Online)
            return Nao(MotivoDaDecisao.AparelhoOffline, "aparelho offline");

        if (vaso.UltimaLeitura is not { } leitura
            || agora - leitura.MedidaEm > TimeSpan.FromMinutes(regras.LeituraValidaPorMinutos))
            return Nao(MotivoDaDecisao.SemLeituraRecente,
                $"nenhuma leitura válida nos últimos {regras.LeituraValidaPorMinutos} min");

        if (leitura.BombaLigada)
            return Nao(MotivoDaDecisao.BombaLigada, "a bomba já está ligada");

        if (vaso.UltimaRegaEm is { } rega && agora - rega < TimeSpan.FromMinutes(regras.EsperaEntreRegasMinutos))
            return Nao(MotivoDaDecisao.AguardandoIntervalo,
                $"última rega há menos de {regras.EsperaEntreRegasMinutos} min");

        // Depois, a umidade e o tempo
        var umidade = Numero(leitura.UmidadeSolo);

        if (leitura.UmidadeSolo >= regras.UmidadeMinima)
            return Nao(MotivoDaDecisao.UmidadeAdequada,
                $"umidade de {umidade}% não está abaixo de {Numero(regras.UmidadeMinima)}%");

        if (leitura.UmidadeSolo < regras.UmidadeCritica)
            return Sim(MotivoDaDecisao.UmidadeCritica,
                $"umidade crítica de {umidade}%: rega sem olhar a previsão", regras);

        if (previsao is null)
            return Sim(MotivoDaDecisao.SemPrevisao,
                $"umidade de {umidade}% e previsão indisponível: rega por segurança", regras);

        // Sem a probabilidade (nem todo modelo calcula), vale só a quantidade de chuva
        if (previsao.ChuvaMm >= regras.ChuvaMinimaMm && (previsao.ProbabilidadeMaxima ?? 100) >= regras.ProbabilidadeMinima)
            return Nao(MotivoDaDecisao.ChuvaPrevista,
                $"umidade de {umidade}%, mas a previsão é de {Numero(previsao.ChuvaMm)} mm de chuva " +
                $"nas próximas {previsao.Horas} h" +
                (previsao.ProbabilidadeMaxima is { } chance ? $", com {chance}% de chance" : ""));

        return Sim(MotivoDaDecisao.SoloSeco, $"umidade de {umidade}% e sem chuva prevista", regras);
    }

    private static Veredito Nao(MotivoDaDecisao motivo, string descricao) => new(false, motivo, descricao);

    private static Veredito Sim(MotivoDaDecisao motivo, string descricao, RegrasDeIrrigacao regras) =>
        new(true, motivo, descricao, regras.DuracaoDaRegaSegundos);

    // Vírgula decimal, como o painel mostra; fixo aqui para não depender da cultura do servidor
    private static readonly NumberFormatInfo Virgula = new() { NumberDecimalSeparator = "," };

    private static string Numero(double valor) => valor.ToString("0.#", Virgula);
}
