using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Leituras;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;

namespace IrrigaTon.Testes;

public sealed class LimpezaDeLeiturasTestes : IDisposable
{
    private static readonly DateTime Antiga = new(2026, 12, 1, 10, 20, 0, DateTimeKind.Utc);

    private readonly FakeTimeProvider relogio = new(new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero));
    private readonly IrrigaTonDbContext db = Ajudantes.BancoEmMemoria();

    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    public LimpezaDeLeiturasTestes()
    {
        db.Sensores.AddRange(new Sensor { Id = "s1", CriadoEm = Antiga }, new Sensor { Id = "p1", CriadoEm = Antiga });
        db.SaveChanges();
    }

    public void Dispose() => db.Dispose();

    private void Ler(string sensor, DateTime medida, double? umidade = null, double? ph = null, DateTime? recebida = null, string? motivo = null)
    {
        db.Leituras.Add(new Leitura
        {
            MessageId = Guid.NewGuid(), SensorId = sensor, MedidaEm = medida, RecebidaEm = recebida ?? medida,
            UmidadeSolo = umidade, Ph = ph, MotivoInvalida = motivo
        });
        db.SaveChanges();
    }

    private async Task<int> Limpar(int dias = 7)
    {
        db.ChangeTracker.Clear();
        var limpeza = new LimpezaDeLeituras(null!, new OpcoesFixas<OpcoesDeLeituras>(new OpcoesDeLeituras { DiasDeDetalhe = dias }),
            relogio, NullLogger<LimpezaDeLeituras>.Instance);
        var limpas = await limpeza.LimparLoteAsync(db, CancellationToken.None);
        db.ChangeTracker.Clear();
        return limpas;
    }

    private List<MediaPorHora> Medias() => [.. db.MediasPorHora.AsNoTracking().OrderBy(m => m.SensorId).ThenBy(m => m.Hora)];

    [Fact]
    public async Task Antigas_viram_uma_media_por_hora_e_as_novas_ficam()
    {
        Ler("s1", Antiga, 20);
        Ler("s1", Antiga.AddMinutes(10), 40);
        Ler("s1", Antiga.AddHours(1), 50);
        Ler("p1", Antiga, ph: 6.2);
        Ler("s1", Agora.AddDays(-6), 33);

        Assert.Equal(4, await Limpar());

        Assert.Equal(33, Assert.Single(db.Leituras).UmidadeSolo);
        var medias = Medias();
        Assert.Equal(3, medias.Count);
        Assert.Equal((Grandeza.Ph, 6.2, 1), (medias[0].Mede, medias[0].Media, medias[0].Leituras));
        Assert.Equal((new DateTime(2026, 12, 1, 10, 0, 0), 30, 20, 40, 2),
            (medias[1].Hora, medias[1].Media, medias[1].Minimo, medias[1].Maximo, medias[1].Leituras));
        Assert.Equal(50, medias[2].Media);
    }

    [Fact]
    public async Task Leitura_que_chega_depois_entra_na_media_que_ja_existe()
    {
        Ler("s1", Antiga, 20);
        Ler("s1", Antiga, 40);
        await Limpar();
        Ler("s1", Antiga, 60, recebida: Antiga.AddDays(1));
        await Limpar();

        var media = Assert.Single(Medias());
        Assert.Equal((40, 20, 60, 3), (media.Media, media.Minimo, media.Maximo, media.Leituras));
    }

    [Fact]
    public async Task Leitura_atrasada_fica_pelo_prazo_inteiro_desde_que_chegou()
    {
        Ler("s1", Antiga, 20, recebida: Agora.AddDays(-1));

        Assert.Equal(0, await Limpar());
        Assert.Single(db.Leituras);
    }

    [Fact]
    public async Task Invalidas_saem_sem_entrar_na_media()
    {
        Ler("s1", Antiga, 999, motivo: "umidade fora da faixa");

        Assert.Equal(1, await Limpar());
        Assert.Empty(db.Leituras);
        Assert.Empty(Medias());
    }

    [Fact]
    public async Task Prazo_zero_guarda_tudo()
    {
        Ler("s1", Antiga, 20);

        Assert.Equal(0, await Limpar(dias: 0));
        Assert.Single(db.Leituras);
    }
}
