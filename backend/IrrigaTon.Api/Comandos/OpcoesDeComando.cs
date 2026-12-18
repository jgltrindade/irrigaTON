namespace IrrigaTon.Api.Comandos;

public class OpcoesDeComando
{
    /// <summary>Sem confirmação depois deste tempo, o comando é enviado de novo.</summary>
    public int EsperaPorRespostaSegundos { get; init; } = 10;

    /// <summary>Quantas vezes enviar antes de desistir. O aparelho ignora repetições pelo comandoId.</summary>
    public int MaxTentativas { get; init; } = 3;

    /// <summary>Um comando mais velho que isto não é mais enviado: a situação do vaso já pode ser outra.</summary>
    public int ValidadeSegundos { get; init; } = 60;

    public int IntervaloDoDespachanteMs { get; init; } = 1000;
}
