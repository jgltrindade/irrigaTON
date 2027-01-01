using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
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

    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    public RecebedorDeMensagensTestes()
    {
        db = new IrrigaTonDbContext(new DbContextOptionsBuilder<IrrigaTonDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        recebedor = new RecebedorDeMensagens(db, eventos, relogio, NullLogger<RecebedorDeMensagens>.Instance);

        comando = Comando.Novo(new Irrigador { Id = "irrigador-01" }, AcaoDaBomba.Ligar, 10, OrigemDoComando.Regra, Agora);
        comando.MarcarEnviado(Agora);
        db.Irrigadores.Add(new Irrigador { Id = "irrigador-01", Online = true, CriadoEm = Agora });
        db.Irrigadores.Add(new Irrigador { Id = "irrigador-02", Online = true, CriadoEm = Agora });
        db.Sensores.Add(new Sensor { Id = "sensor-01", Online = true, SoloId = 1, CriadoEm = Agora });
        db.Sensores.Add(new Sensor { Id = "sensor-velho", CriadoEm = Agora, RemovidoEm = Agora });
        db.Comandos.Add(comando);
        db.SaveChanges();
        db.ChangeTracker.Clear();
    }

    public void Dispose() => db.Dispose();

    [Theory]
    [InlineData(""","correcaoDePh":"BAIXAR" """, true)]
    [InlineData(""","correcaoDePh":"SUBIR" """, false)]
    [InlineData(""","correcaoDePh":"outra coisa" """, false)]
    [InlineData("", false)]
    public async Task A_resposta_diz_se_o_corretor_dosou(string campo, bool confirmada)
    {
        var correcao = Comando.Novo(new Irrigador { Id = "irrigador-01" }, AcaoDaBomba.Ligar, 10, OrigemDoComando.Regra, Agora,
            correcao: SentidoDoPh.Baixar);
        correcao.MarcarEnviado(Agora);
        db.Comandos.Add(correcao);
        db.SaveChanges();
        db.ChangeTracker.Clear();

        await Responder("irrigador-01", $$"""{"comandoId":"{{correcao.Id}}","sucesso":true,"erro":null{{campo}}}""");

        var depois = db.Comandos.AsNoTracking().Single(c => c.Id == correcao.Id);
        Assert.Equal((EstadoDoComando.Confirmado, confirmada), (depois.Estado, depois.CorrecaoConfirmada));
    }

    private Task Receber(string topico, string json) => recebedor.ReceberAsync(topico, json, CancellationToken.None);

    private Task Responder(string id, string json) => Receber($"irrigacao/irrigadores/{id}/comando/ack", json);

    private Task Telemetria(string id, double umidade, DateTime medidaEm) => Receber(
        $"irrigacao/sensores/{id}/telemetria",
        $$"""{"messageId":"{{Guid.NewGuid()}}","deviceId":"{{id}}","timestamp":"{{medidaEm:O}}","umidadeSolo":{{umidade.ToString(System.Globalization.CultureInfo.InvariantCulture)}},"temperatura":25}""");

    private Task TelemetriaDePh(string id, double ph, DateTime medidaEm) => Receber(
        $"irrigacao/sensores/{id}/telemetria",
        $$"""{"messageId":"{{Guid.NewGuid()}}","deviceId":"{{id}}","timestamp":"{{medidaEm:O}}","ph":{{ph.ToString(System.Globalization.CultureInfo.InvariantCulture)}},"temperatura":25}""");

    private Comando Recarregar() => db.Comandos.AsNoTracking().Single(c => c.Id == comando.Id);

    private Sensor Sensor(string id) => db.Sensores.AsNoTracking().Single(s => s.Id == id);

    // ---- Sensores

    [Fact]
    public async Task Telemetria_guarda_a_leitura_e_a_ultima_umidade_do_sensor()
    {
        await Telemetria("sensor-01", 33.5, Agora);

        Assert.Single(db.Leituras.AsNoTracking(), l => l.SensorId == "sensor-01" && l.UmidadeSolo == 33.5);
        var sensor = Sensor("sensor-01");
        Assert.Equal(33.5, sensor.UltimaUmidade);
        Assert.Equal(Agora, sensor.UltimaLeituraEm);
    }

    [Fact]
    public async Task Leitura_atrasada_nao_volta_a_ultima_umidade_para_tras()
    {
        await Telemetria("sensor-01", 40, Agora);
        await Telemetria("sensor-01", 20, Agora.AddMinutes(-3)); // guardada durante uma queda

        Assert.Equal(2, db.Leituras.Count());
        Assert.Equal(40, Sensor("sensor-01").UltimaUmidade);
    }

    [Fact]
    public async Task Leitura_absurda_e_gravada_mas_nao_vira_a_ultima_umidade()
    {
        await Telemetria("sensor-01", 999, Agora);

        Assert.NotNull(db.Leituras.AsNoTracking().Single().MotivoInvalida);
        Assert.Null(Sensor("sensor-01").UltimaUmidade);
    }

    [Fact]
    public async Task Aparelho_desconhecido_e_cadastrado_sozinho_sem_solo()
    {
        await Receber("irrigacao/sensores/sensor-novo/status", "online");

        var novo = Sensor("sensor-novo");
        Assert.True(novo.Online);
        Assert.Null(novo.SoloId);
    }

    [Fact]
    public async Task Aparelho_removido_e_ignorado()
    {
        await Telemetria("sensor-velho", 30, Agora);

        Assert.Empty(db.Leituras);
        Assert.NotNull(Sensor("sensor-velho").RemovidoEm); // continua removido: só volta se cadastrado de novo
    }

    [Fact]
    public async Task Irrigador_mandando_telemetria_de_sensor_e_ignorado()
    {
        await Telemetria("irrigador-01", 30, Agora);

        Assert.Empty(db.Leituras);
        Assert.Equal(TipoDeAparelho.Irrigador, db.Aparelhos.AsNoTracking().Single(a => a.Id == "irrigador-01").Tipo);
    }

    // ---- Sensores de pH

    [Fact]
    public async Task Sensor_novo_que_manda_ph_vira_sensor_de_ph()
    {
        // Como um aparelho de verdade: primeiro avisa que está online, sem dizer o que mede
        await Receber("irrigacao/sensores/ph-novo/status", "online");
        await TelemetriaDePh("ph-novo", 6.2, Agora);

        var sensor = Sensor("ph-novo");
        Assert.Equal(Grandeza.Ph, sensor.Mede);
        Assert.Equal(6.2, sensor.UltimoPh);
        Assert.Null(sensor.UltimaUmidade);
        Assert.Single(db.Leituras.AsNoTracking(), l => l.Ph == 6.2 && l.UmidadeSolo == null && l.MotivoInvalida == null);
    }

    [Fact]
    public async Task Sensor_de_umidade_que_passa_a_mandar_ph_tem_a_leitura_invalidada()
    {
        await Telemetria("sensor-01", 33.5, Agora);
        await TelemetriaDePh("sensor-01", 6.2, Agora.AddSeconds(5));

        var sensor = Sensor("sensor-01");
        Assert.Equal(Grandeza.Umidade, sensor.Mede);
        Assert.Equal(33.5, sensor.UltimaUmidade);
        Assert.Null(sensor.UltimoPh);
        Assert.Equal("leitura de pH num sensor de umidade",
            db.Leituras.AsNoTracking().Single(l => l.Ph != null).MotivoInvalida);
    }

    [Theory]
    [InlineData(-0.1)]
    [InlineData(14.1)]
    public async Task Ph_fora_da_escala_e_gravado_mas_nao_vira_o_ultimo(double ph)
    {
        await TelemetriaDePh("ph-novo", ph, Agora);

        Assert.Equal("pH fora de 0 a 14", db.Leituras.AsNoTracking().Single().MotivoInvalida);
        Assert.Null(Sensor("ph-novo").UltimoPh);
    }

    [Theory]
    [InlineData("""  "umidadeSolo":30,"ph":6,  """)] // cada sensor mede uma coisa só
    [InlineData("")]
    public async Task Telemetria_com_as_duas_grandezas_ou_nenhuma_e_ignorada(string campos)
    {
        await Receber("irrigacao/sensores/sensor-01/telemetria",
            $$"""{"messageId":"{{Guid.NewGuid()}}","deviceId":"sensor-01","timestamp":"{{Agora:O}}",{{campos}}"temperatura":25}""");

        Assert.Empty(db.Leituras);
    }

    // ---- Estado dos irrigadores

    [Fact]
    public async Task Estado_informado_pelo_irrigador_e_guardado()
    {
        var desligaEm = Agora.AddSeconds(30);

        await Receber("irrigacao/irrigadores/irrigador-01/estado",
            $$"""{"ligado":true,"desligaEm":"{{desligaEm:O}}","timestamp":"{{Agora:O}}"}""");

        var irrigador = db.Irrigadores.AsNoTracking().Single(i => i.Id == "irrigador-01");
        Assert.True(irrigador.Ligado);
        Assert.Equal(desligaEm, irrigador.DesligaEm);
        Assert.True(irrigador.LigadoEm(Agora));
        Assert.False(irrigador.LigadoEm(desligaEm)); // se o aviso de desligar se perder, o prazo vale
    }

    [Fact]
    public async Task Estado_mais_antigo_que_o_guardado_e_ignorado()
    {
        await Receber("irrigacao/irrigadores/irrigador-01/estado", $$"""{"ligado":false,"timestamp":"{{Agora:O}}"}""");
        // Retido no broker: chega de novo ao reconectar, depois do aviso mais novo
        await Receber("irrigacao/irrigadores/irrigador-01/estado",
            $$"""{"ligado":true,"timestamp":"{{Agora.AddMinutes(-1):O}}"}""");

        Assert.False(db.Irrigadores.AsNoTracking().Single(i => i.Id == "irrigador-01").Ligado);
    }

    // ---- Confirmação de comandos

    [Fact]
    public async Task Confirmacao_do_irrigador_marca_o_comando_como_confirmado()
    {
        relogio.Advance(TimeSpan.FromSeconds(1));

        await Responder("irrigador-01", $$"""{"comandoId":"{{comando.Id}}","sucesso":true,"erro":null}""");

        var salvo = Recarregar();
        Assert.Equal(EstadoDoComando.Confirmado, salvo.Estado);
        Assert.Equal(Agora, salvo.RespondidoEm);
    }

    [Fact]
    public async Task Recusa_do_irrigador_guarda_o_erro()
    {
        await Responder("irrigador-01", $$"""{"comandoId":"{{comando.Id}}","sucesso":false,"erro":"acao deve ser LIGAR ou DESLIGAR"}""");

        var salvo = Recarregar();
        Assert.Equal(EstadoDoComando.Recusado, salvo.Estado);
        Assert.Equal("acao deve ser LIGAR ou DESLIGAR", salvo.Erro);
    }

    [Fact]
    public async Task Outro_irrigador_nao_confirma_comando_alheio()
    {
        await Responder("irrigador-02", $$"""{"comandoId":"{{comando.Id}}","sucesso":true,"erro":null}""");

        Assert.Equal(EstadoDoComando.Enviado, Recarregar().Estado);
    }

    [Fact]
    public async Task Confirmacao_avisa_o_painel_depois_de_gravar()
    {
        using var cancelar = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        await using var painel = eventos.AssinarAsync(cancelar.Token).GetAsyncEnumerator(cancelar.Token);
        var proximo = painel.MoveNextAsync();

        await Responder("irrigador-01", $$"""{"comandoId":"{{comando.Id}}","sucesso":true,"erro":null}""");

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
        await Responder("irrigador-01", json);

        Assert.Equal(EstadoDoComando.Enviado, Recarregar().Estado);
    }
}
