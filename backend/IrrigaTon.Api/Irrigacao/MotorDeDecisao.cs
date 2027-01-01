using System.Globalization;
using IrrigaTon.Api.Previsao;

namespace IrrigaTon.Api.Irrigacao;

public enum MotivoDaDecisao
{
    AparelhoOffline,
    IrrigadorLigado,
    SemSensores,
    SemLeituraRecente,
    AguardandoIntervalo,
    UmidadeAdequada,
    /// <summary>O solo já recebeu toda a rega que pode num dia.</summary>
    LimiteDiario,
    UmidadeCritica,
    SemPrevisao,
    ChuvaPrevista,
    SoloSeco,
    /// <summary>Um agendamento regou no horário.</summary>
    Agendado
}

/// <summary>A última leitura válida de um sensor de umidade associado ao irrigador.</summary>
public record LeituraDoSensor(string SensorId, bool Online, double Umidade, DateTime MedidaEm);

/// <param name="Online">Se o irrigador está online.</param>
/// <param name="Ligado">Se o irrigador está regando agora.</param>
/// <param name="Sensores">Um item por sensor de umidade associado, com a última leitura válida dele (nulo se não houver).</param>
/// <param name="UltimaRegaEm">Quando foi criado o último comando de ligar que deu certo ou está a caminho.</param>
/// <param name="Limites">Os limites de umidade do solo dele. Nulo quando o solo usa os padrões.</param>
/// <param name="LimiteDiarioMinutos">O limite diário de rega do solo dele. Nulo quando o solo usa o padrão.</param>
/// <param name="RegadoHojeSegundos">Quanto o solo dele já foi regado hoje, pela regra, por agendamento ou à mão.</param>
/// <param name="ConsideraChuva">Se a chuva prevista adia a rega do solo dele.</param>
public record EstadoDoIrrigador(
    bool Online, bool Ligado, IReadOnlyList<LeituraDoSensor?> Sensores, DateTime? UltimaRegaEm,
    LimitesDeUmidade? Limites = null, int? LimiteDiarioMinutos = null, double RegadoHojeSegundos = 0,
    bool ConsideraChuva = true);

/// <param name="UmidadeMedia">A média dos sensores usados, ou nula se nenhum serviu.</param>
public record Veredito(
    bool Regar, MotivoDaDecisao Motivo, string Descricao, int? DuracaoSegundos, double? UmidadeMedia, int SensoresUsados);

/// <summary>
/// A regra de irrigação. Não acessa banco, rede nem relógio: recebe tudo pronto,
/// então dá para testar cada caso isoladamente.
/// </summary>
public static class MotorDeDecisao
{
    /// <summary>A regra automática, avaliada de tempos em tempos para cada irrigador.</summary>
    public static Veredito Decidir(
        EstadoDoIrrigador irrigador, PrevisaoDoTempo? previsao, RegrasDeIrrigacao padrao, DateTime agora)
    {
        var regras = padrao.Para(irrigador.Limites, irrigador.LimiteDiarioMinutos);

        // Primeiro, o que impede qualquer decisão
        if (!irrigador.Online)
            return Nao(MotivoDaDecisao.AparelhoOffline, "irrigador offline");

        if (irrigador.Ligado)
            return Nao(MotivoDaDecisao.IrrigadorLigado, "o irrigador já está regando");

        if (irrigador.Sensores.Count == 0)
            return Nao(MotivoDaDecisao.SemSensores, "nenhum sensor de umidade associado: só rega por agendamento ou comando manual");

        var umidade = Media(irrigador, regras, agora);
        if (umidade is null)
            return Nao(MotivoDaDecisao.SemLeituraRecente,
                $"{Sensores(irrigador.Sensores.Count)}, nenhum com leitura válida nos últimos " +
                $"{regras.LeituraValidaPorMinutos} min");

        if (irrigador.UltimaRegaEm is { } rega && agora - rega < TimeSpan.FromMinutes(regras.EsperaEntreRegasMinutos))
            return Nao(MotivoDaDecisao.AguardandoIntervalo,
                $"última rega há menos de {regras.EsperaEntreRegasMinutos} min", umidade);

        // Depois, a umidade e o tempo
        var texto = umidade.Texto;

        if (umidade.Valor >= regras.UmidadeMinima)
            return Nao(MotivoDaDecisao.UmidadeAdequada,
                $"{texto} não está abaixo de {Numero(regras.UmidadeMinima)}%", umidade);

        // Vale até para a umidade crítica: um sensor preso no zero pediria água o dia inteiro
        var restante = regras.LimiteDiarioMinutos is > 0 and var limite
            ? (int)Math.Floor(limite * 60 - irrigador.RegadoHojeSegundos)
            : int.MaxValue;
        if (restante < 1)
            return Nao(MotivoDaDecisao.LimiteDiario,
                $"{texto}, mas o solo chegou ao limite de {regras.LimiteDiarioMinutos} min de rega por dia", umidade);

        var (duracao, tempo) = Tempo(umidade.Valor, regras, restante);

        if (umidade.Valor < regras.UmidadeCritica)
            return Sim(MotivoDaDecisao.UmidadeCritica,
                $"{texto} é crítica, sem olhar a previsão: {tempo}", duracao, umidade);

        if (!irrigador.ConsideraChuva)
            return Sim(MotivoDaDecisao.SoloSeco, $"{texto}, {SemOlharAChuva}: {tempo}", duracao, umidade);

        if (previsao is null)
            return Sim(MotivoDaDecisao.SemPrevisao,
                $"{texto} e previsão indisponível, rega por segurança: {tempo}", duracao, umidade);

        if (ChuvaPrevista(previsao, regras))
            return Nao(MotivoDaDecisao.ChuvaPrevista, $"{texto}, mas {TextoDaChuva(previsao)}", umidade);

        return Sim(MotivoDaDecisao.SoloSeco, $"{texto} e sem chuva prevista: {tempo}", duracao, umidade);
    }

    /// <summary>Quanto regar e por quê: até o alvo, o máximo de uma vez ou o que resta do dia, o que for menor.</summary>
    private static (int Segundos, string Texto) Tempo(double umidade, RegrasDeIrrigacao regras, int restante)
    {
        var segundos = regras.DuracaoPara(umidade);
        if (restante < segundos) return (restante, $"{restante} s, o que resta do limite do dia");

        var chega = umidade + segundos * regras.UmidadePorSegundo >= regras.Alvo();
        return (segundos, chega
            ? $"{segundos} s para chegar a {Numero(regras.Alvo())}%"
            : $"{segundos} s, o máximo de uma vez");
    }

    /// <summary>
    /// Um agendamento chegou no horário. Com <paramref name="pularSeNaoPrecisar"/>, não rega se o solo já
    /// estiver úmido ou se houver chuva prevista; sem leitura dos sensores, rega, porque foi agendado.
    /// </summary>
    public static Veredito DecidirAgendado(
        EstadoDoIrrigador irrigador, PrevisaoDoTempo? previsao, RegrasDeIrrigacao padrao, DateTime agora,
        int duracaoSegundos, bool pularSeNaoPrecisar)
    {
        var regras = padrao.Para(irrigador.Limites);

        if (!irrigador.Online)
            return Nao(MotivoDaDecisao.AparelhoOffline, "irrigador offline: a rega agendada não aconteceu");

        if (irrigador.Ligado)
            return Nao(MotivoDaDecisao.IrrigadorLigado, "o irrigador já estava regando");

        var umidade = Media(irrigador, regras, agora);

        if (!pularSeNaoPrecisar)
            return Sim(MotivoDaDecisao.Agendado, "rega agendada, sem consultar a regra", duracaoSegundos, umidade);

        if (umidade is null)
            return Sim(MotivoDaDecisao.Agendado,
                "rega agendada: sem leitura recente de umidade para dizer que não precisa", duracaoSegundos, null);

        if (umidade.Valor >= regras.UmidadeMinima)
            return Nao(MotivoDaDecisao.UmidadeAdequada,
                $"rega agendada pulada: {umidade.Texto} não está abaixo de {Numero(regras.UmidadeMinima)}%", umidade);

        if (umidade.Valor >= regras.UmidadeCritica && !irrigador.ConsideraChuva)
            return Sim(MotivoDaDecisao.Agendado,
                $"rega agendada: {umidade.Texto}, {SemOlharAChuva}", duracaoSegundos, umidade);

        if (umidade.Valor >= regras.UmidadeCritica && previsao is not null && ChuvaPrevista(previsao, regras))
            return Nao(MotivoDaDecisao.ChuvaPrevista,
                $"rega agendada pulada: {umidade.Texto}, mas {TextoDaChuva(previsao)}", umidade);

        return Sim(MotivoDaDecisao.Agendado, $"rega agendada: {umidade.Texto}", duracaoSegundos, umidade);
    }

    /// <summary>A média dos sensores online com leitura recente.</summary>
    private static Umidade? Media(EstadoDoIrrigador irrigador, RegrasDeIrrigacao regras, DateTime agora)
    {
        var validade = TimeSpan.FromMinutes(regras.LeituraValidaPorMinutos);
        var validas = irrigador.Sensores
            .Where(s => s is { Online: true } && agora - s.MedidaEm <= validade)
            .Select(s => s!.Umidade)
            .ToList();

        return validas.Count == 0 ? null : new Umidade(Math.Round(validas.Average(), 1), validas.Count);
    }

    // Sem a probabilidade (nem todo modelo calcula), vale só a quantidade de chuva
    private static bool ChuvaPrevista(PrevisaoDoTempo previsao, RegrasDeIrrigacao regras) =>
        previsao.ChuvaMm >= regras.ChuvaMinimaMm && (previsao.ProbabilidadeMaxima ?? 100) >= regras.ProbabilidadeMinima;

    private const string SemOlharAChuva = "e este solo não considera a previsão de chuva";

    private static string TextoDaChuva(PrevisaoDoTempo previsao) =>
        $"a previsão é de {Numero(previsao.ChuvaMm)} mm de chuva nas próximas {previsao.Horas} h" +
        (previsao.ProbabilidadeMaxima is { } chance ? $", com {chance}% de chance" : "");

    private static Veredito Nao(MotivoDaDecisao motivo, string descricao, Umidade? umidade = null) =>
        new(false, motivo, descricao, null, umidade?.Valor, umidade?.Sensores ?? 0);

    private static Veredito Sim(MotivoDaDecisao motivo, string descricao, int duracao, Umidade? umidade) =>
        new(true, motivo, descricao, duracao, umidade?.Valor, umidade?.Sensores ?? 0);

    private static string Sensores(int quantos) => quantos == 1 ? "1 sensor de umidade associado" : $"{quantos} sensores de umidade associados";

    // Vírgula decimal, como o painel mostra; fixo aqui para não depender da cultura do servidor
    private static readonly NumberFormatInfo Virgula = new() { NumberDecimalSeparator = "," };

    private static string Numero(double valor) => valor.ToString("0.#", Virgula);

    private record Umidade(double Valor, int Sensores)
    {
        /// <summary>"umidade de 28,4%" com um sensor; "umidade média de 28,4% em 3 sensores" com mais.</summary>
        public string Texto => Sensores == 1
            ? $"umidade de {Numero(Valor)}%"
            : $"umidade média de {Numero(Valor)}% em {Sensores} sensores";
    }
}
