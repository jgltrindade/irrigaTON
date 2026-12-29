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

    // ---- O que cada sensor mede

    [Fact]
    public async Task Sensor_de_ph_e_cadastrado_e_associado_como_qualquer_outro()
    {
        var resultado = await EndpointsDeCadastro.CadastrarSensor(
            new PedidoDeSensor("ph-01", "pH 1", null, "irrigador-01", Grandeza.Ph), db, eventos, relogio, ct);

        Assert.Equal(201, Ajudantes.Status(resultado));
        Assert.Equal(Grandeza.Ph, Sensor("ph-01").Mede);
        Assert.Equal("irrigador-01", Sensor("ph-01").IrrigadorId);
        Assert.Equal(Grandeza.Umidade, Sensor("sensor-01").Mede); // o de umidade segue no mesmo irrigador
    }

    [Fact]
    public async Task O_que_um_sensor_mede_nao_muda_depois_do_cadastro()
    {
        var resultado = await EndpointsDeCadastro.AtualizarSensor(
            "sensor-01", new PedidoDeSensor(null, "", 1, "irrigador-01", Grandeza.Ph), db, eventos, ct);

        Assert.Equal(400, Ajudantes.Status(resultado));
        Assert.Equal(Grandeza.Umidade, Sensor("sensor-01").Mede);
    }

    [Fact]
    public async Task Removido_que_volta_medindo_outra_coisa_nao_traz_a_leitura_antiga()
    {
        var antigo = db.Sensores.Single(s => s.Id == "sensor-02");
        antigo.UltimaUmidade = 40;
        antigo.UltimaLeituraEm = Agora;
        antigo.RemovidoEm = Agora;
        db.SaveChanges();
        db.ChangeTracker.Clear();

        await EndpointsDeCadastro.CadastrarSensor(
            new PedidoDeSensor("sensor-02", "", null, null, Grandeza.Ph), db, eventos, relogio, ct);

        var sensor = Sensor("sensor-02");
        Assert.Equal(Grandeza.Ph, sensor.Mede);
        Assert.Null(sensor.UltimaUmidade);
        Assert.Null(sensor.UltimaLeituraEm);
    }

    [Fact]
    public async Task A_regra_so_enxerga_os_sensores_de_umidade()
    {
        var sensor = db.Sensores.Single(s => s.Id == "sensor-01");
        (sensor.UltimaUmidade, sensor.UltimaLeituraEm, sensor.Online) = (40, Agora, true);
        db.Sensores.AddRange(
            new Sensor { Id = "ph-01", Mede = Grandeza.Ph, IrrigadorId = "irrigador-01", UltimoPh = 5, UltimaLeituraEm = Agora, Online = true },
            new Sensor { Id = "ph-02", Mede = Grandeza.Ph, IrrigadorId = "irrigador-02", UltimoPh = 7, UltimaLeituraEm = Agora, Online = true });
        db.SaveChanges();

        var estados = await EstadoDosIrrigadores.CarregarAsync(db, db.Irrigadores.ToList(), Agora, ct);

        Assert.Equal(40, Assert.Single(estados["irrigador-01"].Sensores)!.Umidade);
        Assert.Empty(estados["irrigador-02"].Sensores); // só com pH: a regra não rega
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

        var serie = SerieDoSolo.DeUmidade(
            [L("a", 0, 40), L("b", 5, 20), L("a", 10, 30), L("b", 200, 10)],
            desde: Agora, validade: TimeSpan.FromMinutes(2));

        Assert.Equal([40, 30, 25, 10], serie.Select(p => p.Umidade));
        Assert.Equal([1, 2, 2, 1], serie.Select(p => p.Sensores)); // aos 200 s, a leitura do "a" já venceu
    }

    [Fact]
    public void Cada_serie_so_usa_as_leituras_da_sua_grandeza()
    {
        Leitura[] leituras =
        [
            new() { SensorId = "a", MedidaEm = Agora, UmidadeSolo = 40 },
            new() { SensorId = "ph-1", MedidaEm = Agora.AddSeconds(5), Ph = 6 },
            new() { SensorId = "ph-2", MedidaEm = Agora.AddSeconds(8), Ph = 5.25 }
        ];

        var umidade = SerieDoSolo.DeUmidade(leituras, desde: Agora, validade: TimeSpan.FromMinutes(2));
        var ph = SerieDoSolo.DePh(leituras, desde: Agora, validade: TimeSpan.FromMinutes(2));

        Assert.Equal([40], umidade.Select(p => p.Umidade));
        Assert.Equal([6, 5.62], ph.Select(p => p.Ph));
        Assert.Equal([1, 2], ph.Select(p => p.Sensores));
    }
}
