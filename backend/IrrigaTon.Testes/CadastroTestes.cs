using Microsoft.AspNetCore.Http;
using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Cadastro;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Time.Testing;

namespace IrrigaTon.Testes;

public class CadastroTestes : IDisposable
{
    private readonly FakeTimeProvider relogio = new(new DateTimeOffset(2026, 12, 18, 12, 0, 0, TimeSpan.Zero));
    private readonly IrrigaTonDbContext db = Ajudantes.BancoEmMemoria();
    private readonly CanalDeEventos eventos = new();
    private readonly CancellationToken ct = CancellationToken.None;

    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    public CadastroTestes()
    {
        db.Setores.AddRange(new Setor { Id = 1, Nome = "Norte" }, new Setor { Id = 2, Nome = "Sul" });
        db.Irrigadores.AddRange(
            new Irrigador { Id = "irrigador-01", SetorId = 1, CriadoEm = Agora },
            new Irrigador { Id = "irrigador-02", SetorId = 2, CriadoEm = Agora });
        db.Sensores.AddRange(
            new Sensor { Id = "sensor-01", SetorId = 1, IrrigadorId = "irrigador-01", CriadoEm = Agora },
            new Sensor { Id = "sensor-02", CriadoEm = Agora });
        db.SaveChanges();
        db.ChangeTracker.Clear();
    }

    public void Dispose() => db.Dispose();

    private Sensor Sensor(string id) => db.Sensores.AsNoTracking().Single(s => s.Id == id);

    private Task<IResult> Associar(string sensor, string? irrigador, int? setor = null) =>
        EndpointsDeCadastro.AtualizarSensor(sensor, new PedidoDeSensor(null, "", setor, irrigador), db, eventos, ct);

    [Fact]
    public async Task Associar_sensor_leva_ele_para_o_setor_do_irrigador()
    {
        var resultado = await Associar("sensor-02", "irrigador-02", setor: 1); // o setor pedido não vale

        Assert.Equal(200, Ajudantes.Status(resultado));
        var sensor = Sensor("sensor-02");
        Assert.Equal("irrigador-02", sensor.IrrigadorId);
        Assert.Equal(2, sensor.SetorId);
    }

    [Fact]
    public async Task Desassociar_sensor_mantem_o_setor_escolhido()
    {
        await Associar("sensor-01", null, setor: 1);

        var sensor = Sensor("sensor-01");
        Assert.Null(sensor.IrrigadorId);
        Assert.Equal(1, sensor.SetorId);
    }

    [Fact]
    public async Task Associar_a_irrigador_que_nao_existe_e_recusado()
    {
        Assert.Equal(400, Ajudantes.Status(await Associar("sensor-02", "irrigador-99")));
        Assert.Null(Sensor("sensor-02").IrrigadorId);
    }

    [Fact]
    public async Task Irrigador_que_muda_de_setor_leva_os_sensores_junto()
    {
        await EndpointsDeCadastro.AtualizarIrrigador(
            "irrigador-01", new PedidoDeIrrigador(null, "Linha 1", 2, true), db, eventos, ct);

        Assert.Equal(2, Sensor("sensor-01").SetorId);
    }

    [Fact]
    public async Task Remover_irrigador_desassocia_os_sensores_e_tira_dos_agendamentos()
    {
        db.Agendamentos.Add(new Agendamento
        {
            Nome = "Manhã", DuracaoSegundos = 10, CriadoEm = Agora,
            Irrigadores = [db.Irrigadores.Single(i => i.Id == "irrigador-01")]
        });
        db.SaveChanges();
        db.ChangeTracker.Clear();

        await EndpointsDeCadastro.RemoverIrrigador("irrigador-01", db, eventos, relogio, ct);

        Assert.NotNull(db.Irrigadores.AsNoTracking().Single(i => i.Id == "irrigador-01").RemovidoEm);
        Assert.Null(Sensor("sensor-01").IrrigadorId);
        Assert.Empty(db.Agendamentos.AsNoTracking().Include(a => a.Irrigadores).Single().Irrigadores);
    }

    [Fact]
    public async Task Cadastrar_de_novo_um_aparelho_removido_traz_ele_de_volta()
    {
        await EndpointsDeCadastro.RemoverSensor("sensor-02", db, eventos, relogio, ct);

        var resultado = await EndpointsDeCadastro.CadastrarSensor(
            new PedidoDeSensor("sensor-02", "De volta", 1, null), db, eventos, relogio, ct);

        Assert.Equal(201, Ajudantes.Status(resultado));
        var sensor = Sensor("sensor-02");
        Assert.Null(sensor.RemovidoEm);
        Assert.Equal("De volta", sensor.Nome);
    }

    [Theory]
    [InlineData("sensor-01")]    // já cadastrado
    [InlineData("irrigador-01")] // é um irrigador
    public async Task Id_em_uso_e_conflito(string id)
    {
        var resultado = await EndpointsDeCadastro.CadastrarSensor(
            new PedidoDeSensor(id, null, null, null), db, eventos, relogio, ct);

        Assert.Equal(409, Ajudantes.Status(resultado));
    }

    [Theory]
    [InlineData("sensor/01")] // quebraria o tópico MQTT
    [InlineData("sensor+01")]
    [InlineData("")]
    public async Task Id_que_nao_cabe_num_topico_e_recusado(string id)
    {
        var resultado = await EndpointsDeCadastro.CadastrarIrrigador(
            new PedidoDeIrrigador(id, null, null, null), db, eventos, relogio, ct);

        Assert.Equal(400, Ajudantes.Status(resultado));
    }

    [Fact]
    public async Task Excluir_setor_deixa_os_aparelhos_sem_setor()
    {
        await EndpointsDeCadastro.ExcluirSetor(1, db, eventos, ct);

        Assert.Null(db.Irrigadores.AsNoTracking().Single(i => i.Id == "irrigador-01").SetorId);
        Assert.Null(Sensor("sensor-01").SetorId);
        Assert.Equal("irrigador-01", Sensor("sensor-01").IrrigadorId); // a associação continua
    }

    [Fact]
    public async Task Nome_de_setor_repetido_e_conflito()
    {
        var resultado = await EndpointsDeCadastro.CriarSetor(new PedidoDeSetor(" Sul "), db, eventos, relogio, ct);

        Assert.Equal(409, Ajudantes.Status(resultado));
    }

    // ---- Validação de agendamentos

    private static PedidoDeAgendamento Pedido(
        TipoDeAgendamento tipo = TipoDeAgendamento.Horarios, List<string>? horarios = null, int? intervalo = null,
        string? inicio = null, string? fim = null, List<string>? irrigadores = null, List<int>? setores = null) =>
        new("Rega", tipo, horarios ?? ["06:00"], intervalo, inicio, fim, [1, 2, 3, 4, 5], 30,
            irrigadores ?? ["irrigador-01"], setores);

    [Fact]
    public void Agendamento_valido_nao_tem_erros()
    {
        Assert.Empty(Pedido().Validar());
        Assert.Empty(Pedido(TipoDeAgendamento.Intervalo, intervalo: 60, inicio: "06:00", fim: "18:00").Validar());
    }

    [Theory]
    [InlineData("6h")]
    [InlineData("25:00")]
    public void Horario_fora_do_formato_e_recusado(string horario)
    {
        Assert.Contains("horarios", Pedido(horarios: [horario]).Validar().Keys);
    }

    [Fact]
    public void Janela_que_termina_antes_de_comecar_e_recusada()
    {
        var erros = Pedido(TipoDeAgendamento.Intervalo, intervalo: 60, inicio: "18:00", fim: "06:00").Validar();

        Assert.Contains("janelaFim", erros.Keys);
    }

    [Fact]
    public void Intervalo_curto_demais_e_recusado()
    {
        Assert.Contains("intervaloMinutos", Pedido(TipoDeAgendamento.Intervalo, intervalo: 1).Validar().Keys);
    }

    [Fact]
    public void Agendamento_sem_alvo_e_recusado()
    {
        Assert.Contains("alvos", Pedido(irrigadores: []).Validar().Keys);
    }

    // ---- Série de umidade do irrigador

    [Fact]
    public void Serie_usa_a_ultima_leitura_de_cada_sensor_enquanto_valida()
    {
        Leitura L(string sensor, int segundos, double umidade) => new()
        {
            SensorId = sensor, MedidaEm = Agora.AddSeconds(segundos), UmidadeSolo = umidade
        };

        var serie = SerieDeUmidade.Calcular(
            [L("a", 0, 40), L("b", 5, 20), L("a", 10, 30), L("b", 200, 10)],
            desde: Agora, validade: TimeSpan.FromMinutes(2));

        Assert.Equal([40, 30, 25, 10], serie.Select(p => p.Umidade));
        Assert.Equal([1, 2, 2, 1], serie.Select(p => p.Sensores)); // aos 200 s, a leitura do "a" já venceu
    }
}
