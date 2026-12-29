using IrrigaTon.Api.Dados;
using Microsoft.EntityFrameworkCore;

namespace IrrigaTon.Api.Irrigacao;

/// <summary>Monta o que a regra precisa saber de cada irrigador, com poucas consultas para a fazenda toda.</summary>
public static class EstadoDosIrrigadores
{
    public static async Task<Dictionary<string, EstadoDoIrrigador>> CarregarAsync(
        IrrigaTonDbContext db, IEnumerable<Irrigador> irrigadores, DateTime agora, CancellationToken ct)
    {
        // Só os de umidade decidem a rega; um solo só com sensores de pH fica sem sensores para a regra
        var sensores = (await db.Sensores.AsNoTracking()
                .Where(s => s.RemovidoEm == null && s.SoloId != null && s.Mede == Grandeza.Umidade)
                .ToListAsync(ct))
            .ToLookup(s => s.SoloId!.Value);

        // Só os solos que não seguem os padrões
        var limites = (await db.Solos.AsNoTracking().ToListAsync(ct))
            .Where(s => s.LimitesDeUmidade is not null)
            .ToDictionary(s => s.Id, s => s.LimitesDeUmidade);

        // Conta como rega o comando de ligar que deu certo ou ainda está a caminho.
        // Se o aparelho recusou ou não respondeu, a regra pode tentar de novo na próxima rodada.
        var ultimasRegas = await db.Comandos.AsNoTracking()
            .Where(c => c.Acao == AcaoDaBomba.Ligar
                && (c.Estado == EstadoDoComando.Pendente
                    || c.Estado == EstadoDoComando.Enviado
                    || c.Estado == EstadoDoComando.Confirmado))
            .GroupBy(c => c.IrrigadorId)
            .Select(g => new { IrrigadorId = g.Key, Em = g.Max(c => c.CriadoEm) })
            .ToDictionaryAsync(r => r.IrrigadorId, r => r.Em, ct);

        return irrigadores.ToDictionary(i => i.Id, i => new EstadoDoIrrigador(
            i.Online,
            i.LigadoEm(agora),
            (i.SoloId is { } solo ? sensores[solo] : [])
                .Select(s => s is { UltimaLeituraEm: { } em, UltimaUmidade: { } umidade }
                    ? new LeituraDoSensor(s.Id, s.Online, umidade, em)
                    : null)
                .ToList(),
            ultimasRegas.TryGetValue(i.Id, out var rega) ? rega : null,
            i.SoloId is { } id ? limites.GetValueOrDefault(id) : null));
    }

    /// <summary>A decisão gravada a partir de um veredito, com a previsão usada.</summary>
    public static Decisao Registrar(
        string irrigadorId, Veredito veredito, Previsao.PrevisaoDoTempo? previsao, DateTime agora,
        OrigemDaDecisao origem = OrigemDaDecisao.Regra, int? agendamentoId = null) => new()
    {
        IrrigadorId = irrigadorId,
        DecididaEm = agora,
        Origem = origem,
        AgendamentoId = agendamentoId,
        Regar = veredito.Regar,
        Motivo = veredito.Motivo,
        Descricao = veredito.Descricao,
        DuracaoSegundos = veredito.DuracaoSegundos,
        UmidadeSolo = veredito.UmidadeMedia,
        SensoresUsados = veredito.SensoresUsados,
        ChuvaPrevistaMm = previsao?.ChuvaMm,
        ProbabilidadeDeChuva = previsao?.ProbabilidadeMaxima,
        PrevisaoConsultadaEm = previsao?.ConsultadaEm
    };
}
