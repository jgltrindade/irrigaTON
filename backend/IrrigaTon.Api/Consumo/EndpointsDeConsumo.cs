using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Dados;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace IrrigaTon.Api.Consumo;

/// <summary>Quanta água cada solo recebeu, dia a dia.</summary>
public static class EndpointsDeConsumo
{
    public const int MaximoDeDias = 31;

    public static void Mapear(IEndpointRouteBuilder app) => app.MapGet("/api/consumo", Consumo);

    /// <param name="Dias">Do mais antigo até hoje, no fuso da fazenda.</param>
    /// <param name="Solos">Todos os solos, também os que não regaram, cada um com um item por dia.</param>
    public record ConsumoResposta(List<DateOnly> Dias, List<ConsumoDoSolo> Solos);

    public record ConsumoDoSolo(int SoloId, List<ConsumoDoDia> Dias);

    /// <param name="Litros">Só das regas com vazão conhecida.</param>
    /// <param name="SegundosSemVazao">A parte do tempo que não deu para converter em litros.</param>
    public record ConsumoDoDia(DateOnly Dia, int Segundos, double Litros, int SegundosSemVazao);

    public static async Task<Ok<ConsumoResposta>> Consumo(
        IrrigaTonDbContext db, IOptionsMonitor<OpcoesDeAgendamento> opcoes, TimeProvider relogio, CancellationToken ct,
        int dias = 7)
    {
        var fuso = opcoes.CurrentValue.Fuso();
        var agora = relogio.GetUtcNow().UtcDateTime;
        var hoje = Calendario.DiaDe(agora, fuso);
        var quantos = Math.Clamp(dias, 1, MaximoDeDias);
        var lista = Enumerable.Range(0, quantos).Select(n => hoje.AddDays(n + 1 - quantos)).ToList();

        var regas = (await Regas.CarregarAsync(db, Calendario.InicioDoDia(lista[0], fuso), agora, ct))
            .ToLookup(r => (r.SoloId, Dia: Calendario.DiaDe(r.Inicio, fuso)));
        var solos = await db.Solos.AsNoTracking().OrderBy(s => s.Nome).Select(s => s.Id).ToListAsync(ct);

        return TypedResults.Ok(new ConsumoResposta(lista,
        [
            .. solos.Select(solo => new ConsumoDoSolo(solo,
            [
                .. lista.Select(dia => Somar(dia, regas[(solo, dia)]))
            ]))
        ]));
    }

    private static ConsumoDoDia Somar(DateOnly dia, IEnumerable<Rega> regas)
    {
        var todas = regas.ToList();
        return new ConsumoDoDia(dia,
            (int)Math.Round(todas.Sum(r => r.Segundos)),
            Math.Round(todas.Sum(r => r.Litros ?? 0), 1),
            (int)Math.Round(todas.Where(r => r.Litros is null).Sum(r => r.Segundos)));
    }
}
