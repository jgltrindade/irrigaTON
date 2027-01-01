using System.Text.Json;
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
        db.Solos.AddRange(
            new Solo { Id = 1, Nome = "Linha 1", SetorId = 1, CriadoEm = Agora },
            new Solo { Id = 2, Nome = "Linha 2", SetorId = 2, CriadoEm = Agora });
        db.Irrigadores.AddRange(
            new Irrigador { Id = "irrigador-01", SoloId = 1, CriadoEm = Agora },
            new Irrigador { Id = "irrigador-02", SoloId = 2, CriadoEm = Agora },
            new Irrigador { Id = "irrigador-livre", CriadoEm = Agora });
        db.Sensores.AddRange(
            new Sensor { Id = "sensor-01", SoloId = 1, CriadoEm = Agora },
            new Sensor { Id = "sensor-02", CriadoEm = Agora });
        db.SaveChanges();
        db.ChangeTracker.Clear();
    }

    public void Dispose() => db.Dispose();

    private Sensor Sensor(string id) => db.Sensores.AsNoTracking().Single(s => s.Id == id);

    private Irrigador Irrigador(string id) => db.Irrigadores.AsNoTracking().Single(i => i.Id == id);

    private Task<IResult> Salvar(int id, string nome, int? setor, string? irrigador, params List<string> sensores) =>
        EndpointsDeCadastro.AtualizarSolo(id, new PedidoDeSolo(nome, setor, irrigador, sensores), db, eventos, ct);

    // ---- Solos

    [Fact]
    public async Task Solo_pode_ser_cadastrado_sem_nenhum_aparelho()
    {
        var resultado = await EndpointsDeCadastro.CriarSolo(new PedidoDeSolo(" Viveiro ", null), db, eventos, relogio, ct);

        Assert.Equal(201, Ajudantes.Status(resultado));
        var solo = db.Solos.AsNoTracking().Single(s => s.Nome == "Viveiro");
        Assert.Null(solo.SetorId);
        Assert.DoesNotContain(db.Irrigadores.AsNoTracking(), i => i.SoloId == solo.Id);
    }

    [Fact]
    public async Task Solo_novo_ja_nasce_com_os_aparelhos_escolhidos()
    {
        await EndpointsDeCadastro.CriarSolo(
            new PedidoDeSolo("Estufa", 1, "irrigador-livre", ["sensor-01", "sensor-02"]), db, eventos, relogio, ct);

        var solo = db.Solos.AsNoTracking().Single(s => s.Nome == "Estufa");
        Assert.Equal(solo.Id, Irrigador("irrigador-livre").SoloId);
        Assert.Equal(solo.Id, Sensor("sensor-01").SoloId); // veio da Linha 1
        Assert.Equal(solo.Id, Sensor("sensor-02").SoloId);
        Assert.Equal(1, Irrigador("irrigador-01").SoloId); // a Linha 1 segue com o irrigador dela
    }

    [Fact]
    public async Task Salvar_o_solo_troca_as_associacoes_inteiras()
    {
        Assert.Equal(200, Ajudantes.Status(await Salvar(1, "Linha 1", 1, "irrigador-02", "sensor-02")));

        Assert.Equal(1, Irrigador("irrigador-02").SoloId); // mudou da Linha 2 para cá
        Assert.Null(Irrigador("irrigador-01").SoloId);     // e o que estava aqui ficou livre
        Assert.Equal(1, Sensor("sensor-02").SoloId);
        Assert.Null(Sensor("sensor-01").SoloId);           // não veio no pedido
    }

    [Fact]
    public async Task Solo_pode_ficar_sem_irrigador_e_seguir_com_os_sensores()
    {
        await Salvar(1, "Linha 1", 1, null, "sensor-01");

        Assert.Null(Irrigador("irrigador-01").SoloId);
        Assert.Equal(1, Sensor("sensor-01").SoloId);
    }

    [Theory]
    [InlineData("", 1, "irrigador-01", "sensor-01")]
    [InlineData("Linha 1", 99, "irrigador-01", "sensor-01")]
    [InlineData("Linha 1", 1, "sensor-01", "sensor-01")]       // não é um irrigador
    [InlineData("Linha 1", 1, "irrigador-01", "irrigador-02")] // não é um sensor
    public async Task Solo_com_algo_que_nao_existe_e_recusado_sem_mudar_nada(string nome, int setor, string irrigador, string sensor)
    {
        Assert.Equal(400, Ajudantes.Status(await Salvar(1, nome, setor, irrigador, sensor)));
        db.SaveChanges();

        Assert.Equal("Linha 1", db.Solos.AsNoTracking().Single(s => s.Id == 1).Nome);
        Assert.Equal(1, Sensor("sensor-01").SoloId);
    }

    // ---- Limites do solo

    private Task<IResult> SalvarLimites(PedidoDeLimitesDeUmidade? umidade, PedidoDeFaixaDePh? ph) =>
        EndpointsDeCadastro.AtualizarSolo(1,
            new PedidoDeSolo("Linha 1", 1, "irrigador-01", ["sensor-01"], umidade, ph), db, eventos, ct);

    private Solo Solo(int id) => db.Solos.AsNoTracking().Single(s => s.Id == id);

    [Fact]
    public async Task Solo_sem_limites_proprios_usa_os_padroes()
    {
        await Salvar(1, "Linha 1", 1, "irrigador-01", "sensor-01");

        Assert.Null(Solo(1).LimitesDeUmidade);
        Assert.Null(Solo(1).FaixaDePh);
    }

    [Fact]
    public async Task Solo_define_os_limites_e_depois_volta_aos_padroes()
    {
        Assert.Equal(200, Ajudantes.Status(await SalvarLimites(new(40, 22.5, 70), new(6, 7))));

        var solo = Solo(1);
        Assert.Equal((40, 22.5, 70), (solo.LimitesDeUmidade!.Minima, solo.LimitesDeUmidade.Critica, solo.LimitesDeUmidade.Maxima));
        Assert.Equal((6, 7), (solo.FaixaDePh!.Minimo, solo.FaixaDePh.Maximo));

        // Troca só a umidade, sem máxima, e o pH volta ao padrão
        db.ChangeTracker.Clear();
        await SalvarLimites(new(35, 20), null);
        Assert.Equal(35, Solo(1).LimitesDeUmidade!.Minima);
        Assert.Null(Solo(1).LimitesDeUmidade!.Maxima);
        Assert.Null(Solo(1).FaixaDePh);

        db.ChangeTracker.Clear();
        await SalvarLimites(null, null);
        Assert.Null(Solo(1).LimitesDeUmidade);
    }

    [Theory]
    [InlineData(null, 15.0, null)] // falta a mínima
    [InlineData(30.0, null, null)] // falta a crítica
    [InlineData(30.0, 30.0, null)] // crítica igual à mínima
    [InlineData(30.0, -1.0, null)]
    [InlineData(101.0, 15.0, null)]
    [InlineData(30.0, 15.0, 30.0)] // máxima igual à mínima
    [InlineData(30.0, 15.0, 101.0)]
    public async Task Limites_de_umidade_que_nao_fazem_sentido_sao_recusados(double? minima, double? critica, double? maxima)
    {
        Assert.Equal(400, Ajudantes.Status(await SalvarLimites(new(minima, critica, maxima), null)));
        Assert.Null(Solo(1).LimitesDeUmidade);
    }

    [Theory]
    [InlineData(null, 6.5)]
    [InlineData(5.5, null)]
    [InlineData(7.0, 6.0)]
    [InlineData(-0.1, 6.0)]
    [InlineData(5.5, 14.1)]
    public async Task Faixa_de_ph_que_nao_faz_sentido_e_recusada(double? minimo, double? maximo)
    {
        Assert.Equal(400, Ajudantes.Status(await SalvarLimites(null, new(minimo, maximo))));
        Assert.Null(Solo(1).FaixaDePh);
    }

    [Fact]
    public async Task Solo_guarda_a_cultura_e_o_limite_diario_e_volta_ao_padrao_sem_eles()
    {
        await EndpointsDeCadastro.AtualizarSolo(
            1, new PedidoDeSolo("Linha 1", null, Cultura: " Tomate ", LimiteDiarioMinutos: 45), db, eventos, ct);
        Assert.Equal(("Tomate", 45), (Solo(1).Cultura, Solo(1).LimiteDiarioMinutos));

        await EndpointsDeCadastro.AtualizarSolo(1, new PedidoDeSolo("Linha 1", null, Cultura: " "), db, eventos, ct);
        Assert.Null(Solo(1).Cultura);
        Assert.Null(Solo(1).LimiteDiarioMinutos);
    }

    [Fact]
    public async Task Solo_considera_a_chuva_ate_alguem_desligar()
    {
        Assert.True(Solo(1).ConsideraChuva);

        await EndpointsDeCadastro.AtualizarSolo(
            1, new PedidoDeSolo("Linha 1", null, ConsideraChuva: false), db, eventos, ct);
        Assert.False(Solo(1).ConsideraChuva);

        // Um pedido de antes desta opção não traz o campo, e vale o padrão
        var antigo = JsonSerializer.Deserialize<PedidoDeSolo>("""{ "nome": "Linha 1" }""", JsonSerializerOptions.Web)!;
        await EndpointsDeCadastro.AtualizarSolo(1, antigo, db, eventos, ct);
        Assert.True(Solo(1).ConsideraChuva);
    }

    // ---- Correção de pH

    private Task<IResult> SalvarCorrecao(PedidoDeCorrecaoDePh? correcao) =>
        EndpointsDeCadastro.AtualizarSolo(1, new PedidoDeSolo("Linha 1", null, "irrigador-01", CorrecaoDePh: correcao), db, eventos, ct);

    [Fact]
    public async Task Solo_so_corrige_o_ph_se_alguem_ligar_e_da_para_desligar()
    {
        Assert.Null(Solo(1).CorrecaoDePh);

        Assert.Equal(200, Ajudantes.Status(await SalvarCorrecao(new(0.3, 4))));
        Assert.Equal((0.3, 4), (Solo(1).CorrecaoDePh!.Tolerancia, Solo(1).CorrecaoDePh!.MaximoPorDia));

        // Trocar os números de quem já corrige
        Assert.Equal(200, Ajudantes.Status(await SalvarCorrecao(new(0.5, 2))));
        Assert.Equal((0.5, 2), (Solo(1).CorrecaoDePh!.Tolerancia, Solo(1).CorrecaoDePh!.MaximoPorDia));

        var antigo = JsonSerializer.Deserialize<PedidoDeSolo>("""{ "nome": "Linha 1" }""", JsonSerializerOptions.Web)!;
        await EndpointsDeCadastro.AtualizarSolo(1, antigo, db, eventos, ct);
        Assert.Null(Solo(1).CorrecaoDePh);
    }

    [Theory]
    [InlineData(null, 4)]
    [InlineData(0.3, null)]
    [InlineData(0.0, 4)]
    [InlineData(3.1, 4)]
    [InlineData(0.3, 0)]
    [InlineData(0.3, 25)]
    public async Task Correcao_que_nao_faz_sentido_e_recusada(double? tolerancia, int? maximoPorDia)
    {
        Assert.Equal(400, Ajudantes.Status(await SalvarCorrecao(new(tolerancia, maximoPorDia))));
        Assert.Null(Solo(1).CorrecaoDePh);
    }

    [Fact]
    public async Task Irrigador_guarda_o_corretor_e_nao_perde_ao_mudar_de_solo()
    {
        Assert.Null(Irrigador("irrigador-livre").CorretorDePh);

        await EndpointsDeCadastro.AtualizarIrrigador("irrigador-livre",
            new PedidoDeIrrigador(null, "Gotejo", null, true, 12, CorretorDePh.Ambos), db, eventos, ct);
        await EndpointsDeCadastro.ExcluirSolo(2, db, eventos, ct);
        db.Solos.Add(new Solo { Id = 3, Nome = "Linha 3", CriadoEm = Agora });
        await db.SaveChangesAsync(ct);
        await EndpointsDeCadastro.MudarIrrigadorDeSolo("irrigador-livre", new PedidoDeAssociacao(3), db, eventos, ct);

        var irrigador = Irrigador("irrigador-livre");
        Assert.Equal((3, CorretorDePh.Ambos, 12d), (irrigador.SoloId, irrigador.CorretorDePh, irrigador.VazaoLitrosPorMinuto));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1441)]
    public async Task Limite_diario_fora_do_dia_e_recusado(int minutos)
    {
        Assert.Equal(400, Ajudantes.Status(await EndpointsDeCadastro.AtualizarSolo(
            1, new PedidoDeSolo("Linha 1", null, LimiteDiarioMinutos: minutos), db, eventos, ct)));
    }

    [Theory]
    [InlineData(0, 400)]
    [InlineData(-3, 400)]
    [InlineData(10_001, 400)]
    [InlineData(12.5, 200)]
    public async Task A_vazao_do_irrigador_precisa_fazer_sentido(double vazao, int status)
    {
        Assert.Equal(status, Ajudantes.Status(await EndpointsDeCadastro.AtualizarIrrigador(
            "irrigador-01", new PedidoDeIrrigador(null, "", 1, true, vazao), db, eventos, ct)));
        Assert.Equal(status == 200 ? vazao : null, db.Irrigadores.AsNoTracking().Single(i => i.Id == "irrigador-01").VazaoLitrosPorMinuto);
    }

    [Fact]
    public async Task A_regra_recebe_os_limites_do_solo_de_cada_irrigador()
    {
        await SalvarLimites(new(40, 20), null);
        db.ChangeTracker.Clear();

        var estados = await EstadoDosIrrigadores.CarregarAsync(db, db.Irrigadores.AsNoTracking().ToList(), Agora, Agora.Date, ct);

        Assert.Equal(40, estados["irrigador-01"].Limites!.Minima);
        Assert.Null(estados["irrigador-02"].Limites);
        Assert.Null(estados["irrigador-livre"].Limites);
    }

    [Fact]
    public async Task Excluir_solo_libera_os_aparelhos_e_tira_dos_agendamentos()
    {
        db.Agendamentos.Add(new Agendamento
        {
            Nome = "Manhã", DuracaoSegundos = 10, CriadoEm = Agora, Solos = [db.Solos.Single(s => s.Id == 1)]
        });
        db.SaveChanges();
        db.ChangeTracker.Clear();

        await EndpointsDeCadastro.ExcluirSolo(1, db, eventos, ct);

        Assert.DoesNotContain(db.Solos.AsNoTracking(), s => s.Id == 1);
        Assert.Null(Irrigador("irrigador-01").RemovidoEm); // o aparelho continua cadastrado
        Assert.Null(Irrigador("irrigador-01").SoloId);
        Assert.Null(Sensor("sensor-01").SoloId);
        Assert.Empty(db.Agendamentos.AsNoTracking().Include(a => a.Solos).Single().Solos);
    }

    // ---- Associação pelo lado do aparelho

    [Fact]
    public async Task Sensor_e_associado_a_um_solo_que_existe()
    {
        Assert.Equal(400, Ajudantes.Status(await EndpointsDeCadastro.AtualizarSensor(
            "sensor-02", new PedidoDeSensor(null, "", 99), db, eventos, ct)));
        Assert.Null(Sensor("sensor-02").SoloId);

        Assert.Equal(200, Ajudantes.Status(await EndpointsDeCadastro.AtualizarSensor(
            "sensor-02", new PedidoDeSensor(null, "", 1), db, eventos, ct)));
        Assert.Equal(1, Sensor("sensor-02").SoloId); // junto com o sensor-01: um solo tem quantos sensores quiser
        Assert.Equal(1, Sensor("sensor-01").SoloId);
    }

    [Fact]
    public async Task Solo_que_ja_tem_irrigador_nao_recebe_outro()
    {
        var resultado = await EndpointsDeCadastro.AtualizarIrrigador(
            "irrigador-livre", new PedidoDeIrrigador(null, "", 1, true), db, eventos, ct);

        Assert.Equal(409, Ajudantes.Status(resultado));
        Assert.Null(Irrigador("irrigador-livre").SoloId);

        // Salvar de novo no solo em que ele já está não é conflito
        Assert.Equal(200, Ajudantes.Status(await EndpointsDeCadastro.AtualizarIrrigador(
            "irrigador-01", new PedidoDeIrrigador(null, "Bomba", 1, true), db, eventos, ct)));
    }

    [Fact]
    public async Task Remover_irrigador_deixa_o_solo_com_os_sensores()
    {
        await EndpointsDeCadastro.RemoverIrrigador("irrigador-01", db, eventos, relogio, ct);

        Assert.NotNull(Irrigador("irrigador-01").RemovidoEm);
        Assert.Null(Irrigador("irrigador-01").SoloId);
        Assert.Contains(db.Solos.AsNoTracking(), s => s.Id == 1);
        Assert.Equal(1, Sensor("sensor-01").SoloId);
    }

    // ---- Aparelhos

    [Fact]
    public async Task Cadastrar_de_novo_um_aparelho_removido_traz_ele_de_volta()
    {
        await EndpointsDeCadastro.RemoverSensor("sensor-02", db, eventos, relogio, ct);

        var resultado = await EndpointsDeCadastro.CadastrarSensor(
            new PedidoDeSensor("sensor-02", "De volta", 1), db, eventos, relogio, ct);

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
            new PedidoDeSensor(id, null, null), db, eventos, relogio, ct);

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
    public async Task Excluir_setor_deixa_os_solos_sem_setor_e_com_os_aparelhos()
    {
        await EndpointsDeCadastro.ExcluirSetor(1, db, eventos, ct);

        Assert.Null(db.Solos.AsNoTracking().Single(s => s.Id == 1).SetorId);
        Assert.Equal(1, Irrigador("irrigador-01").SoloId);
        Assert.Equal(1, Sensor("sensor-01").SoloId);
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
            new PedidoDeSensor("ph-01", "pH 1", 1, Grandeza.Ph), db, eventos, relogio, ct);

        Assert.Equal(201, Ajudantes.Status(resultado));
        Assert.Equal(Grandeza.Ph, Sensor("ph-01").Mede);
        Assert.Equal(1, Sensor("ph-01").SoloId);
        Assert.Equal(1, Sensor("sensor-01").SoloId); // o de umidade segue no mesmo solo
    }

    [Fact]
    public async Task O_que_um_sensor_mede_nao_muda_depois_do_cadastro()
    {
        var resultado = await EndpointsDeCadastro.AtualizarSensor(
            "sensor-01", new PedidoDeSensor(null, "", 1, Grandeza.Ph), db, eventos, ct);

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
            new PedidoDeSensor("sensor-02", "", null, Grandeza.Ph), db, eventos, relogio, ct);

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
            new Sensor { Id = "ph-01", Mede = Grandeza.Ph, SoloId = 1, UltimoPh = 5, UltimaLeituraEm = Agora, Online = true },
            new Sensor { Id = "ph-02", Mede = Grandeza.Ph, SoloId = 2, UltimoPh = 7, UltimaLeituraEm = Agora, Online = true });
        db.SaveChanges();

        var estados = await EstadoDosIrrigadores.CarregarAsync(db, db.Irrigadores.ToList(), Agora, Agora.Date, ct);

        Assert.Equal(40, Assert.Single(estados["irrigador-01"].Sensores)!.Umidade);
        Assert.Empty(estados["irrigador-02"].Sensores); // só com pH: a regra não rega
        Assert.Empty(estados["irrigador-livre"].Sensores); // sem solo: também não
    }

    // ---- Validação de agendamentos

    private static PedidoDeAgendamento Pedido(
        TipoDeAgendamento tipo = TipoDeAgendamento.Horarios, List<string>? horarios = null, int? intervalo = null,
        string? inicio = null, string? fim = null, List<int>? solos = null, List<int>? setores = null) =>
        new("Rega", tipo, horarios ?? ["06:00"], intervalo, inicio, fim, [1, 2, 3, 4, 5], 30,
            solos ?? [1], setores);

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
        Assert.Contains("alvos", Pedido(solos: []).Validar().Keys);
    }

    // ---- Série de umidade do solo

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
