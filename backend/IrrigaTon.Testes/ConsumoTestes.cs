using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Cadastro;
using IrrigaTon.Api.Consumo;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using IrrigaTon.Api.Previsao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;

namespace IrrigaTon.Testes;

public class ConsumoTestes : IDisposable
{
    // 15:00 em São Paulo: o dia da fazenda começou às 03:00 UTC
    private static readonly DateTime Agora = new(2026, 12, 18, 18, 0, 0, DateTimeKind.Utc);
    private static readonly DateTime Meianoite = new(2026, 12, 18, 3, 0, 0, DateTimeKind.Utc);

    private readonly FakeTimeProvider relogio = new(new DateTimeOffset(Agora));
    private readonly IrrigaTonDbContext db = Ajudantes.BancoEmMemoria();
    private readonly CancellationToken ct = CancellationToken.None;
    private readonly Irrigador irrigador = new() { Id = "irrigador-01", SoloId = 1, Online = true, VazaoLitrosPorMinuto = 30 };

    public ConsumoTestes()
    {
        db.Solos.AddRange(new Solo { Id = 1, Nome = "Linha 1" }, new Solo { Id = 2, Nome = "Linha 2" });
        db.Irrigadores.Add(irrigador);
        db.SaveChanges();
    }

    public void Dispose() => db.Dispose();

    // ---- O cálculo das regas

    private static ComandoConfirmado Ligar(int em, int segundos, double? vazao = 60, string id = "a") =>
        new(id, 1, AcaoDaBomba.Ligar, Agora.AddSeconds(em), segundos, vazao);

    private static ComandoConfirmado Desligar(int em, string id = "a") =>
        new(id, 1, AcaoDaBomba.Desligar, Agora.AddSeconds(em), 0, 60);

    [Fact]
    public void Uma_rega_completa_gasta_a_vazao_vezes_o_tempo()
    {
        var rega = Assert.Single(Regas.Calcular([Ligar(-100, 20)], Agora));

        Assert.Equal(20, rega.Segundos);
        Assert.Equal(20, rega.Litros);
    }

    [Fact]
    public void Parar_antes_corta_a_rega_e_ligar_de_novo_nao_conta_duas_vezes()
    {
        Assert.Equal(5, Regas.Calcular([Ligar(-100, 20), Desligar(-95)], Agora).Sum(r => r.Segundos));
        // Religado aos 10 s por mais 20 s: 30 s ao todo, e não 40
        Assert.Equal(30, Regas.Calcular([Ligar(-90, 20), Ligar(-100, 20)], Agora).Sum(r => r.Segundos));
    }

    [Fact]
    public void O_comando_de_um_irrigador_nao_corta_a_rega_de_outro()
    {
        Assert.Equal(20, Regas.Calcular([Ligar(-100, 20), Desligar(-95, "b")], Agora).Sum(r => r.Segundos));
    }

    [Fact]
    public void Rega_em_andamento_conta_ate_agora()
    {
        Assert.Equal(8, Assert.Single(Regas.Calcular([Ligar(-8, 60)], Agora)).Segundos);
    }

    [Fact]
    public void Sem_vazao_sobra_so_o_tempo()
    {
        var rega = Assert.Single(Regas.Calcular([Ligar(-100, 20, vazao: null)], Agora));

        Assert.Equal(20, rega.Segundos);
        Assert.Null(rega.Litros);
    }

    // ---- O endpoint

    private void Regou(DateTime em, int segundos, bool confirmado = true)
    {
        var comando = Comando.Novo(irrigador, AcaoDaBomba.Ligar, segundos, OrigemDoComando.Regra, em);
        comando.MarcarEnviado(em);
        comando.ReceberResposta(confirmado, null, em);
        db.Comandos.Add(comando);
        db.SaveChanges();
    }

    private async Task<EndpointsDeConsumo.ConsumoResposta> Consumo(int dias = 7) =>
        (await EndpointsDeConsumo.Consumo(db, new OpcoesFixas<OpcoesDeAgendamento>(new()), relogio, ct, dias)).Value!;

    [Fact]
    public async Task Os_dias_sao_os_da_fazenda_e_nao_os_de_utc()
    {
        Regou(Meianoite.AddMinutes(-1), 60); // 23:59 de ontem na fazenda, já dia 18 em UTC
        Regou(Meianoite.AddMinutes(1), 120);

        var consumo = await Consumo(dias: 2);

        Assert.Equal([new DateOnly(2026, 12, 17), new DateOnly(2026, 12, 18)], consumo.Dias);
        Assert.Equal([30, 60], consumo.Solos.Single(s => s.SoloId == 1).Dias.Select(d => d.Litros));
    }

    [Fact]
    public async Task Comando_recusado_nao_gastou_agua_e_solo_parado_aparece_zerado()
    {
        Regou(Agora.AddHours(-1), 60, confirmado: false);

        var consumo = await Consumo();

        Assert.Equal(2, consumo.Solos.Count);
        Assert.All(consumo.Solos, s =>
        {
            Assert.Equal(7, s.Dias.Count);
            Assert.All(s.Dias, d => Assert.Equal(0, d.Segundos));
        });
    }

    [Fact]
    public async Task Trocar_o_irrigador_de_solo_ou_a_vazao_nao_muda_o_que_ja_foi_gasto()
    {
        Regou(Agora.AddHours(-1), 60);
        irrigador.SoloId = 2;
        irrigador.VazaoLitrosPorMinuto = 90;
        db.SaveChanges();
        Regou(Agora.AddMinutes(-30), 60);

        var consumo = await Consumo(dias: 1);

        Assert.Equal(30, consumo.Solos.Single(s => s.SoloId == 1).Dias[0].Litros);
        Assert.Equal(90, consumo.Solos.Single(s => s.SoloId == 2).Dias[0].Litros);
    }

    [Fact]
    public async Task Vazao_informada_depois_vale_para_o_que_regou_sem_ela()
    {
        irrigador.VazaoLitrosPorMinuto = null;
        db.SaveChanges();
        Regou(Agora.AddHours(-1), 60);

        var antes = (await Consumo(dias: 1)).Solos[0].Dias[0];
        Assert.Equal((60, 0, 60), (antes.Segundos, antes.Litros, antes.SegundosSemVazao));

        irrigador.VazaoLitrosPorMinuto = 12;
        db.SaveChanges();

        var depois = (await Consumo(dias: 1)).Solos[0].Dias[0];
        Assert.Equal((60, 12, 0), (depois.Segundos, depois.Litros, depois.SegundosSemVazao));
    }

    // ---- O limite diário, do banco até o comando

    [Theory]
    [InlineData(5, false)]
    [InlineData(6, true)]
    public async Task Um_sensor_preso_no_seco_para_de_pedir_agua_no_limite_do_dia(int limiteMinutos, bool rega)
    {
        db.Solos.Single(s => s.Id == 1).LimiteDiarioMinutos = limiteMinutos;
        db.Sensores.Add(new Sensor { Id = "sensor-01", SoloId = 1, Online = true, UltimaUmidade = 4, UltimaLeituraEm = Agora });
        db.SaveChanges();
        Regou(Meianoite.AddMinutes(-20), 300); // de ontem: não conta
        Regou(Agora.AddMinutes(-20), 180);
        Regou(Agora.AddMinutes(-10), 120);

        await new AvaliadorDeIrrigacao(
            null!, Ajudantes.PrevisaoIndisponivel(relogio), new OpcoesFixas<RegrasDeIrrigacao>(new()),
            new OpcoesFixas<OpcoesDeAgendamento>(new()), Ajudantes.Correcoes(relogio), relogio, new CanalDeEventos(),
            NullLogger<AvaliadorDeIrrigacao>.Instance).AvaliarTodosAsync(db, ct);

        var decisao = db.Decisoes.AsNoTracking().Single();
        Assert.Equal(rega, decisao.Regar);
        Assert.Equal(rega ? MotivoDaDecisao.UmidadeCritica : MotivoDaDecisao.LimiteDiario, decisao.Motivo);
        Assert.Equal(rega ? 4 : 3, db.Comandos.Count());
    }

    // ---- A chuva, do cadastro do solo até o comando

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task A_chuva_so_adia_a_rega_do_solo_que_a_considera(bool considera)
    {
        db.Solos.Single(s => s.Id == 1).ConsideraChuva = considera;
        db.Sensores.Add(new Sensor { Id = "sensor-01", SoloId = 1, Online = true, UltimaUmidade = 25, UltimaLeituraEm = Agora });
        db.SaveChanges();

        var irrigador = db.Irrigadores.AsNoTracking().Single();
        var estado = (await EstadoDosIrrigadores.CarregarAsync(db, [irrigador], Agora, Meianoite, ct))[irrigador.Id];
        var veredito = MotorDeDecisao.Decidir(estado, new PrevisaoDoTempo(Agora, 6, 5, 80), new RegrasDeIrrigacao(), Agora);

        Assert.Equal(considera ? MotivoDaDecisao.ChuvaPrevista : MotivoDaDecisao.SoloSeco, veredito.Motivo);
    }

    [Fact]
    public void O_dia_comeca_a_uma_hora_quando_o_horario_de_verao_pula_a_meia_noite()
    {
        // Em 04/11/2018, em São Paulo, os relógios foram de 00:00 direto para 01:00
        var fuso = new OpcoesDeAgendamento().Fuso();

        Assert.Equal(new DateTime(2018, 11, 4, 3, 0, 0, DateTimeKind.Utc),
            Calendario.InicioDoDia(new DateOnly(2018, 11, 4), fuso));
    }

    // ---- Culturas prontas

    [Fact]
    public void As_culturas_prontas_passam_na_validacao_do_cadastro()
    {
        var culturas = new ConfigurationBuilder()
            .AddJsonFile(Path.Combine(AppContext.BaseDirectory, "appsettings.json")).Build()
            .GetSection("Culturas").Get<List<Cultura>>()!;

        Assert.Contains(culturas, c => c.Nome == "Tomate");
        Assert.Contains(culturas, c => c.Nome == "Alface");
        Assert.Equal(culturas.Count, culturas.Select(c => c.Nome).Distinct().Count());
        Assert.All(culturas, c =>
        {
            Assert.Null(Validacao.Cultura(c.Nome));
            Assert.Null(new PedidoDeLimitesDeUmidade(c.Umidade.Minima, c.Umidade.Critica, c.Umidade.Maxima).Erro());
            Assert.Null(new PedidoDeFaixaDePh(c.Ph.Minimo, c.Ph.Maximo).Erro());
        });
    }
}
