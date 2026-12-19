using IrrigaTon.Api.Dados;

namespace IrrigaTon.Api.Irrigacao;

/// <param name="Umidade">A média dos sensores com leitura recente naquele momento.</param>
/// <param name="Sensores">Quantos sensores entraram na média.</param>
public record PontoDeUmidade(DateTime Em, double Umidade, int Sensores);

/// <summary>
/// A umidade de um irrigador ao longo do tempo, com a mesma conta da regra:
/// a cada leitura, a média da última leitura de cada sensor, se ainda estiver dentro da validade.
/// </summary>
public static class SerieDeUmidade
{
    /// <param name="leituras">Leituras válidas dos sensores, de um pouco antes de <paramref name="desde"/> em diante.</param>
    public static List<PontoDeUmidade> Calcular(IEnumerable<Leitura> leituras, DateTime desde, TimeSpan validade)
    {
        var ultimas = new Dictionary<string, Leitura>();
        var pontos = new List<PontoDeUmidade>();

        foreach (var leitura in leituras.OrderBy(l => l.MedidaEm))
        {
            ultimas[leitura.SensorId] = leitura;
            if (leitura.MedidaEm < desde) continue;

            var recentes = ultimas.Values.Where(l => leitura.MedidaEm - l.MedidaEm <= validade).ToList();
            pontos.Add(new PontoDeUmidade(
                leitura.MedidaEm, Math.Round(recentes.Average(l => l.UmidadeSolo), 1), recentes.Count));
        }

        return pontos;
    }
}
