using System.Text.Json.Serialization;
using IrrigaTon.Api.Irrigacao;

namespace IrrigaTon.Api.Dados;

/// <summary>Um setor da fazenda (talhão, estufa...). Cada solo fica em no máximo um setor.</summary>
public class Setor
{
    public int Id { get; init; }
    public required string Nome { get; set; }
    public DateTime CriadoEm { get; init; }
}

/// <summary>
/// Um pedaço de terra que a fazenda acompanha: uma linha, um canteiro, um viveiro. Existe sem aparelho nenhum.
/// Pode ter um irrigador, sensores de umidade e sensores de pH, em qualquer combinação: a ligação fica
/// no aparelho (<see cref="Irrigador.SoloId"/> e <see cref="Sensor.SoloId"/>).
/// </summary>
public class Solo
{
    public int Id { get; init; }
    public required string Nome { get; set; }
    public int? SetorId { get; set; }

    /// <summary>Nulo quando o solo usa os limites padrão da fazenda (seção Irrigacao da configuração).</summary>
    public LimitesDeUmidade? LimitesDeUmidade { get; set; }

    /// <summary>Nula quando o solo usa a faixa padrão da fazenda (seção Ph da configuração).</summary>
    public FaixaDePh? FaixaDePh { get; set; }

    /// <summary>O que está plantado. Só informa: quem decide a rega são os limites.</summary>
    public string? Cultura { get; set; }

    /// <summary>Quanto a regra pode regar este solo por dia. Nulo quando usa o padrão da fazenda.</summary>
    public int? LimiteDiarioMinutos { get; set; }

    /// <summary>
    /// Se a chuva prevista adia a rega deste solo. Desligado para estufas, vasos e outros lugares aonde a chuva não chega.
    /// </summary>
    public bool ConsideraChuva { get; set; } = true;

    /// <summary>Beta. Nula quando o pH deste solo só avisa, sem corrigir nada.</summary>
    public CorrecaoDePh? CorrecaoDePh { get; set; }

    public DateTime CriadoEm { get; init; }
}

public enum TipoDeAparelho { Sensor, Irrigador }

/// <summary>
/// O que sensores e irrigadores têm em comum. Ficam na mesma tabela, separados pela coluna Tipo.
/// Um aparelho removido não é apagado, para não perder o histórico: só para de ser aceito.
/// </summary>
public abstract class Aparelho
{
    /// <summary>A identificação que o aparelho usa nos tópicos MQTT.</summary>
    public required string Id { get; init; }

    public TipoDeAparelho Tipo { get; private set; }

    /// <summary>Um nome amigável. Vazio quando ninguém deu nome: o painel mostra o Id.</summary>
    public string Nome { get; set; } = "";

    public bool Online { get; set; }
    public DateTime CriadoEm { get; init; }
    public DateTime? RemovidoEm { get; set; }
}

/// <summary>O que um sensor mede. Cada sensor mede uma coisa só, e um solo pode ter os dois tipos, um deles ou nenhum.</summary>
public enum Grandeza { Umidade, Ph }

public class Sensor : Aparelho
{
    /// <summary>Só os de umidade fazem regar. Os de pH informam e, no solo que corrige o pH, dizem se a rega leva corretor.</summary>
    public Grandeza Mede { get; set; }

    /// <summary>O solo que este sensor mede. Nulo quando não está associado a nenhum.</summary>
    public int? SoloId { get; set; }

    [JsonIgnore]
    public Solo? Solo { get; set; }

    // A última leitura válida, guardada aqui para a regra e o painel não consultarem as leituras toda hora
    public DateTime? UltimaLeituraEm { get; set; }

    /// <summary>Em %, só nos sensores de umidade.</summary>
    public double? UltimaUmidade { get; set; }

    /// <summary>De 0 a 14, só nos sensores de pH.</summary>
    public double? UltimoPh { get; set; }

    public double? UltimaTemperatura { get; set; }

    /// <summary>Passa a medir outra coisa: a última leitura era da grandeza antiga, e deixa de valer.</summary>
    public void PassarAMedir(Grandeza grandeza)
    {
        if (Mede == grandeza) return;
        Mede = grandeza;
        UltimaLeituraEm = null;
        UltimaUmidade = UltimoPh = UltimaTemperatura = null;
    }
}

public class Irrigador : Aparelho
{
    /// <summary>O solo que este irrigador molha: no máximo um, e cada solo tem no máximo um irrigador.</summary>
    public int? SoloId { get; set; }

    [JsonIgnore]
    public Solo? Solo { get; set; }

    /// <summary>Como o próprio irrigador informou pelo tópico estado.</summary>
    public bool Ligado { get; set; }

    /// <summary>Quando o irrigador disse que vai desligar sozinho.</summary>
    public DateTime? DesligaEm { get; set; }

    public DateTime? EstadoInformadoEm { get; set; }

    /// <summary>Desligada, o irrigador só rega por agendamento ou comando manual.</summary>
    public bool RegaAutomatica { get; set; } = true;

    /// <summary>Quanta água ele solta, para o consumo ser medido em litros. Nula quando ninguém informou.</summary>
    public double? VazaoLitrosPorMinuto { get; set; }

    /// <summary>Beta. O que o corretor de pH no cano dele sabe fazer. Nulo quando não há corretor.</summary>
    public CorretorDePh? CorretorDePh { get; set; }

    /// <summary>Ligado de verdade agora: o aviso de desligar pode ter se perdido.</summary>
    public bool LigadoEm(DateTime agora) => Ligado && (DesligaEm is null || DesligaEm > agora);
}

public class Leitura
{
    public long Id { get; init; }

    /// <summary>Identificador gerado pelo aparelho. Tem índice único, para barrar duplicatas.</summary>
    public Guid MessageId { get; init; }

    public required string SensorId { get; init; }

    /// <summary>Quando o sensor mediu. Pode ser bem antes de <see cref="RecebidaEm"/> se o aparelho ficou offline.</summary>
    public DateTime MedidaEm { get; init; }

    public DateTime RecebidaEm { get; init; }

    /// <summary>Em %. Nulo quando a leitura é de um sensor de pH.</summary>
    public double? UmidadeSolo { get; init; }

    /// <summary>De 0 a 14. Nulo quando a leitura é de um sensor de umidade.</summary>
    public double? Ph { get; init; }

    public double Temperatura { get; init; }

    /// <summary>Nulo quando a leitura é válida.</summary>
    public string? MotivoInvalida { get; init; }
}

/// <summary>O que sobra das leituras antigas: uma linha por sensor e hora. Só as leituras válidas entram.</summary>
public class MediaPorHora
{
    public required string SensorId { get; init; }
    public Grandeza Mede { get; init; }

    /// <summary>O começo da hora, em UTC, pelo horário em que o sensor mediu.</summary>
    public DateTime Hora { get; init; }

    public double Media { get; private set; }
    public double Minimo { get; private set; }
    public double Maximo { get; private set; }

    /// <summary>Quantas leituras estão na média.</summary>
    public int Leituras { get; private set; }

    public void Somar(double valor)
    {
        Minimo = Leituras == 0 ? valor : Math.Min(Minimo, valor);
        Maximo = Leituras == 0 ? valor : Math.Max(Maximo, valor);
        Leituras++;
        Media += (valor - Media) / Leituras;
    }
}

public enum OrigemDaDecisao { Regra, Agendamento }

/// <summary>
/// Uma decisão sobre regar um irrigador, com os dados usados nela.
/// As da regra automática só são gravadas quando muda o motivo ou quando decide regar;
/// as de agendamento, sempre.
/// </summary>
public class Decisao
{
    public long Id { get; init; }
    public required string IrrigadorId { get; init; }
    public DateTime DecididaEm { get; init; }
    public OrigemDaDecisao Origem { get; init; }

    /// <summary>Nulo para a regra automática, ou se o agendamento foi excluído depois.</summary>
    public int? AgendamentoId { get; init; }

    public bool Regar { get; init; }
    public MotivoDaDecisao Motivo { get; init; }
    public required string Descricao { get; init; }
    public int? DuracaoSegundos { get; init; }

    /// <summary>A média dos sensores usados, e quantos foram.</summary>
    public double? UmidadeSolo { get; init; }
    public int SensoresUsados { get; init; }

    public double? ChuvaPrevistaMm { get; init; }
    public int? ProbabilidadeDeChuva { get; init; }
    public DateTime? PrevisaoConsultadaEm { get; init; }
}
