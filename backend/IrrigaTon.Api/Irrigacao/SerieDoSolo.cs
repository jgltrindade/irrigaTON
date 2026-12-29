using IrrigaTon.Api.Dados;

namespace IrrigaTon.Api.Irrigacao;

/// <param name="Umidade">A média dos sensores com leitura recente naquele momento.</param>
/// <param name="Sensores">Quantos sensores entraram na média.</param>
public record PontoDeUmidade(DateTime Em, double Umidade, int Sensores);

/// <inheritdoc cref="PontoDeUmidade"/>
public record PontoDePh(DateTime Em, double Ph, int Sensores);

/// <summary>
/// A umidade ou o pH de um irrigador ao longo do tempo, com a mesma conta da regra:
/// a cada leitura, a média da última leitura de cada sensor, se ainda estiver dentro da validade.
/// Cada série só olha as leituras da sua grandeza.
/// </summary>
public static class SerieDoSolo
{
    /// <param name="leituras">Leituras válidas dos sensores, de um pouco antes de <paramref name="desde"/> em diante.</param>
    public static List<PontoDeUmidade> DeUmidade(IEnumerable<Leitura> leituras, DateTime desde, TimeSpan validade) =>
        [.. Medias(leituras, l => l.UmidadeSolo, desde, validade)
            .Select(p => new PontoDeUmidade(p.Em, Math.Round(p.Media, 1), p.Sensores))];

    /// <inheritdoc cref="DeUmidade"/>
    public static List<PontoDePh> DePh(IEnumerable<Leitura> leituras, DateTime desde, TimeSpan validade) =>
        [.. Medias(leituras, l => l.Ph, desde, validade)
            .Select(p => new PontoDePh(p.Em, Math.Round(p.Media, 2), p.Sensores))];

    private static IEnumerable<(DateTime Em, double Media, int Sensores)> Medias(
        IEnumerable<Leitura> leituras, Func<Leitura, double?> medida, DateTime desde, TimeSpan validade)
    {
        var ultimas = new Dictionary<string, (DateTime Em, double Valor)>();

        foreach (var leitura in leituras.OrderBy(l => l.MedidaEm))
        {
            if (medida(leitura) is not { } valor) continue;

            ultimas[leitura.SensorId] = (leitura.MedidaEm, valor);
            if (leitura.MedidaEm < desde) continue;

            var recentes = ultimas.Values.Where(u => leitura.MedidaEm - u.Em <= validade).ToList();
            yield return (leitura.MedidaEm, recentes.Average(u => u.Valor), recentes.Count);
        }
    }
}
