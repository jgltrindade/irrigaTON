namespace IrrigaTon.Api.Irrigacao;

/// <summary>Para que lado a água com corretor leva o pH.</summary>
public enum SentidoDoPh { Baixar, Subir }

/// <summary>O que o corretor no cano de um irrigador sabe fazer.</summary>
public enum CorretorDePh { Baixar, Subir, Ambos }

/// <summary>
/// Beta. Quando a rega de um solo vai com corretor de pH. O pH nunca faz regar: a correção pega carona
/// na próxima rega, de quem for. Quem não define nada segue como antes, e o pH só avisa.
/// </summary>
public class CorrecaoDePh
{
    /// <summary>Quanto o pH precisa passar da faixa boa. Mais perto do que isso, o painel só avisa.</summary>
    public double Tolerancia { get; init; }

    /// <summary>Um sensor de pH com defeito não pode mandar corretor o dia inteiro.</summary>
    public int MaximoPorDia { get; init; }
}

/// <summary>
/// O ritmo das correções, igual para a fazenda toda. Os padrões combinam com o simulador, onde a terra
/// reage em minutos. Numa fazenda de verdade, os dois são de horas.
/// </summary>
public record OpcoesDeCorrecao
{
    /// <summary>Entre uma correção e outra, para a anterior fazer efeito antes de medir de novo.</summary>
    public int EsperaMinutos { get; init; } = 5;

    /// <summary>O pH usado é a média deste tempo, e não a última leitura: um pico não faz corrigir.</summary>
    public int MediaMinutos { get; init; } = 5;
}
