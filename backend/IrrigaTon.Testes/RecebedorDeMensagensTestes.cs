using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Mqtt;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;

namespace IrrigaTon.Testes;

public class RecebedorDeMensagensTestes : IDisposable
{
    private readonly FakeTimeProvider relogio = new(new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero));
    private readonly CanalDeEventos eventos = new();
    private readonly IrrigaTonDbContext db;
    private readonly RecebedorDeMensagens recebedor;
    private readonly Comando comando;

    public RecebedorDeMensagensTestes()
    {
        db = new IrrigaTonDbContext(new DbContextOptionsBuilder<IrrigaTonDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        recebedor = new RecebedorDeMensagens(db, eventos, relogio, NullLogger<RecebedorDeMensagens>.Instance);

        var agora = relogio.GetUtcNow().UtcDateTime;
        comando = Comando.Novo("vaso-01", AcaoDaBomba.Ligar, 10, OrigemDoComando.Regra, agora);
        comando.MarcarEnviado(agora);
        db.Dispositivos.Add(new Dispositivo { Id = "vaso-01", Online = true, CriadoEm = agora });
        db.Dispositivos.Add(new Dispositivo { Id = "vaso-02", Online = true, CriadoEm = agora });
        db.Comandos.Add(comando);
        db.SaveChanges();
        db.ChangeTracker.Clear();
    }

    public void Dispose() => db.Dispose();

    private Task Responder(string id, string json) =>
        recebedor.ReceberAsync($"irrigacao/{id}/comando/ack", json, CancellationToken.None);

    private Comando Recarregar() => db.Comandos.AsNoTracking().Single(c => c.Id == comando.Id);

    [Fact]
    public async Task Confirmacao_do_aparelho_marca_o_comando_como_confirmado()
    {
        relogio.Advance(TimeSpan.FromSeconds(1));

        await Responder("vaso-01", $$"""{"comandoId":"{{comando.Id}}","sucesso":true,"erro":null}""");

        var salvo = Recarregar();
        Assert.Equal(EstadoDoComando.Confirmado, salvo.Estado);
        Assert.Equal(relogio.GetUtcNow().UtcDateTime, salvo.RespondidoEm);
    }

    [Fact]
    public async Task Recusa_do_aparelho_guarda_o_erro()
    {
        await Responder("vaso-01", $$"""{"comandoId":"{{comando.Id}}","sucesso":false,"erro":"acao deve ser LIGAR ou DESLIGAR"}""");

        var salvo = Recarregar();
        Assert.Equal(EstadoDoComando.Recusado, salvo.Estado);
        Assert.Equal("acao deve ser LIGAR ou DESLIGAR", salvo.Erro);
    }

    [Fact]
    public async Task Outro_aparelho_nao_confirma_comando_alheio()
    {
        await Responder("vaso-02", $$"""{"comandoId":"{{comando.Id}}","sucesso":true,"erro":null}""");

        Assert.Equal(EstadoDoComando.Enviado, Recarregar().Estado);
    }

    [Fact]
    public async Task Confirmacao_avisa_o_painel_depois_de_gravar()
    {
        using var cancelar = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        await using var painel = eventos.AssinarAsync(cancelar.Token).GetAsyncEnumerator(cancelar.Token);
        var proximo = painel.MoveNextAsync();

        await Responder("vaso-01", $$"""{"comandoId":"{{comando.Id}}","sucesso":true,"erro":null}""");

        Assert.True(await proximo);
        Assert.Equal(TipoDeEvento.Comando, painel.Current.EventType);
        var publicado = Assert.IsType<Comando>(painel.Current.Data);
        Assert.Equal(EstadoDoComando.Confirmado, publicado.Estado);
    }

    [Theory]
    [InlineData("""{"comandoId":"nao-e-guid","sucesso":true}""")]
    [InlineData("""{"sucesso":true}""")]
    [InlineData("isto não é json")]
    public async Task Resposta_invalida_e_ignorada_sem_erro(string json)
    {
        await Responder("vaso-01", json);

        Assert.Equal(EstadoDoComando.Enviado, Recarregar().Estado);
    }
}
