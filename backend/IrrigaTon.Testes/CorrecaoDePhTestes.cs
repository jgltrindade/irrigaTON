using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Cadastro;
using IrrigaTon.Api.Comandos;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;

namespace IrrigaTon.Testes;

/// <summary>A correção de pH do banco até o comando. As regras em si estão em <see cref="MotorDeCorrecaoTestes"/>.</summary>
public class CorrecaoDePhTestes : IDisposable
{
    // 15:00 em São Paulo: o dia da fazenda começou às 03:00 UTC
    private readonly FakeTimeProvider relogio = new(new DateTimeOffset(2026, 12, 18, 18, 0, 0, TimeSpan.Zero));
    private readonly IrrigaTonDbContext db = Ajudantes.BancoEmMemoria();
    private readonly CanalDeEventos eventos = new();
    private readonly CorrecoesDePh correcoes;
    private readonly CancellationToken ct = CancellationToken.None;

    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    /// <summary>Estufa 1: pH 7,4, seca e com a correção ligada. Estufa 2: igual, com a correção desligada.</summary>
    public CorrecaoDePhTestes()
    {
        correcoes = Ajudantes.Correcoes(relogio);
        db.Setores.Add(new Setor { Id = 1, Nome = "Estufas" });
        for (var n = 1; n <= 2; n++)
        {
            db.Solos.Add(new Solo
            {
                Id = n, Nome = $"Estufa {n}", SetorId = 1,
                CorrecaoDePh = n == 1 ? new CorrecaoDePh { Tolerancia = 0.3, MaximoPorDia = 3 } : null
            });
            db.Irrigadores.Add(new Irrigador { Id = $"irrigador-{n}", SoloId = n, Online = true, CorretorDePh = CorretorDePh.Ambos });
            db.Sensores.Add(new Sensor { Id = $"ph-{n}", Mede = Grandeza.Ph, SoloId = n, Online = true, UltimoPh = 7.4, UltimaLeituraEm = Agora });
            db.Sensores.Add(new Sensor { Id = $"umidade-{n}", SoloId = n, Online = true, UltimaUmidade = 20, UltimaLeituraEm = Agora });
        }
        db.SaveChanges();
        db.ChangeTracker.Clear();
    }

    public void Dispose() => db.Dispose();

    private async Task<EstadoDaCorrecao?> Estado(int n = 1)
    {
        var irrigador = db.Irrigadores.AsNoTracking().Single(i => i.Id == $"irrigador-{n}");
        return (await correcoes.EstadosAsync(db, [irrigador], ct)).GetValueOrDefault(irrigador.Id);
    }

    private async Task<SituacaoDaCorrecao?> Situacao() => (await Estado())?.Situacao;

    private void Mudar<T>(string id, Action<T> mudanca) where T : Aparelho
    {
        mudanca(db.Set<T>().Single(a => a.Id == id));
        db.SaveChanges();
        db.ChangeTracker.Clear();
    }

    private void Mediu(double ph, double haMinutos, string sensor = "ph-1", string? invalida = null)
    {
        db.Leituras.Add(new Leitura { MessageId = Guid.NewGuid(), SensorId = sensor, MedidaEm = Agora.AddMinutes(-haMinutos), Ph = ph, MotivoInvalida = invalida });
        db.SaveChanges();
    }

    /// <summary>Uma rega de 10 s com corretor, já confirmada e terminada, a não ser que se diga outra coisa.</summary>
    private Comando Corrigiu(double haMinutos, Action<Comando>? resposta = null, string irrigador = "irrigador-1")
    {
        var em = Agora.AddMinutes(-haMinutos);
        var comando = Comando.Novo(db.Irrigadores.AsNoTracking().Single(i => i.Id == irrigador),
            AcaoDaBomba.Ligar, 10, OrigemDoComando.Regra, em, correcao: SentidoDoPh.Baixar);
        if (resposta is not null) resposta(comando);
        else
        {
            comando.MarcarEnviado(em);
            comando.ReceberResposta(true, null, em, SentidoDoPh.Baixar);
        }
        db.Comandos.Add(comando);
        db.SaveChanges();
        db.ChangeTracker.Clear();
        return comando;
    }

    private List<Comando> Comandos() => [.. db.Comandos.AsNoTracking().OrderBy(c => c.IrrigadorId)];

    // ---- Quem rega com corretor

    [Fact]
    public async Task Quem_nao_liga_a_correcao_rega_so_com_agua()
    {
        Assert.Null(await Estado(2));

        await EndpointsDeOperacao.ComandarIrrigador(
            "irrigador-2", new PedidoDeComando(AcaoDaBomba.Ligar, 30), db, correcoes, eventos, relogio, ct);

        Assert.Null(Assert.Single(Comandos()).CorrecaoDePh);
    }

    [Fact]
    public async Task O_pedido_manual_leva_corretor_e_o_seguinte_espera()
    {
        for (var i = 0; i < 2; i++)
        {
            await EndpointsDeOperacao.ComandarIrrigador(
                "irrigador-1", new PedidoDeComando(AcaoDaBomba.Ligar, 30), db, correcoes, eventos, relogio, ct);
            relogio.Advance(TimeSpan.FromSeconds(1));
        }

        Assert.Equal([SentidoDoPh.Baixar, null], db.Comandos.AsNoTracking().OrderBy(c => c.CriadoEm).Select(c => c.CorrecaoDePh));
    }

    [Fact]
    public async Task Regar_o_setor_corrige_so_o_solo_que_precisa()
    {
        await EndpointsDeOperacao.ComandarSetor(
            1, new PedidoDeComando(AcaoDaBomba.Ligar, 30), db, correcoes, eventos, relogio, ct);

        Assert.Equal([SentidoDoPh.Baixar, null], Comandos().Select(c => c.CorrecaoDePh));
    }

    private Task Avaliar() => new AvaliadorDeIrrigacao(
        null!, Ajudantes.PrevisaoIndisponivel(relogio), new OpcoesFixas<RegrasDeIrrigacao>(new()),
        new OpcoesFixas<OpcoesDeAgendamento>(new()), correcoes, relogio, eventos,
        NullLogger<AvaliadorDeIrrigacao>.Instance).AvaliarTodosAsync(db, ct);

    [Fact]
    public async Task A_regra_rega_com_corretor_e_conta_na_decisao()
    {
        await Avaliar();

        Assert.Equal([SentidoDoPh.Baixar, null], Comandos().Select(c => c.CorrecaoDePh));
        var decisoes = db.Decisoes.AsNoTracking().OrderBy(d => d.IrrigadorId).Select(d => d.Descricao).ToList();
        Assert.EndsWith("Vai com correção para baixar o pH, que está longe da faixa boa", decisoes[0]);
        Assert.DoesNotContain("correção", decisoes[1]);
    }

    [Fact]
    public async Task O_ph_nunca_faz_regar()
    {
        Mudar<Sensor>("umidade-1", s => s.UltimaUmidade = 60);
        Mudar<Sensor>("umidade-2", s => s.UltimaUmidade = 60);

        await Avaliar();

        Assert.Equal(SituacaoDaCorrecao.Pronta, await Situacao());
        Assert.Empty(Comandos());
    }

    [Fact]
    public async Task A_rega_agendada_tambem_leva_corretor()
    {
        db.Agendamentos.Add(new Agendamento
        {
            Nome = "Manhã", Tipo = TipoDeAgendamento.Horarios, Horarios = [new TimeOnly(6, 0)], DuracaoSegundos = 20,
            ProximaExecucaoEm = Agora, Setores = [db.Setores.Single()]
        });
        db.SaveChanges();

        await new ExecutorDeAgendamentos(
            null!, Ajudantes.PrevisaoIndisponivel(relogio), new OpcoesFixas<RegrasDeIrrigacao>(new()),
            new OpcoesFixas<OpcoesDeAgendamento>(new()), correcoes, relogio, eventos,
            NullLogger<ExecutorDeAgendamentos>.Instance).ExecutarVencidosAsync(db, ct);

        Assert.Equal([SentidoDoPh.Baixar, null], Comandos().Select(c => c.CorrecaoDePh));
        Assert.Contains("correção", db.Decisoes.AsNoTracking().Single(d => d.IrrigadorId == "irrigador-1").Descricao);
    }

    // ---- O pH usado

    [Fact]
    public async Task Um_pico_do_sensor_nao_faz_corrigir()
    {
        for (var i = 1; i <= 9; i++) Mediu(6.2, i);
        Mediu(7.4, 0); // a média fica em 6,3

        Assert.Equal(SituacaoDaCorrecao.NaFaixa, await Situacao());
    }

    [Fact]
    public async Task Leitura_invalida_ou_de_antes_da_janela_fica_fora_da_media()
    {
        Mediu(7.4, 1);
        Mediu(0.5, 2, invalida: "pH fora de 0 a 14");
        Mediu(4, 11);

        Assert.Equal(SituacaoDaCorrecao.Pronta, await Situacao());
    }

    [Fact]
    public async Task Cada_sensor_pesa_igual_na_media()
    {
        // ph-1 em 7,4 com uma leitura; o outro em 6 com três: a média é 6,7, e não 6,35
        db.Sensores.Add(new Sensor { Id = "ph-b", Mede = Grandeza.Ph, SoloId = 1, Online = true, UltimoPh = 6, UltimaLeituraEm = Agora });
        Mediu(7.4, 1);
        for (var i = 1; i <= 3; i++) Mediu(6, i, "ph-b");

        Assert.Equal(SituacaoDaCorrecao.PertoDaFaixa, await Situacao());
    }

    [Fact]
    public async Task So_o_que_foi_medido_depois_da_ultima_correcao_diz_se_precisa_de_outra()
    {
        var curta = new CorrecoesDePh(
            new OpcoesFixas<OpcoesDeCorrecao>(new() { EsperaMinutos = 5, MediaMinutos = 30 }), new OpcoesFixas<FaixaDePh>(new()),
            new OpcoesFixas<RegrasDeIrrigacao>(new()), new OpcoesFixas<OpcoesDeAgendamento>(new()), relogio);
        Corrigiu(6);
        for (var i = 7; i <= 29; i++) Mediu(7.6, i); // de antes, ainda dentro dos 30 min
        for (var i = 1; i <= 5; i++) Mediu(6.3, i);

        var irrigador = db.Irrigadores.AsNoTracking().Single(i => i.Id == "irrigador-1");
        Assert.Equal(SituacaoDaCorrecao.NaFaixa, (await curta.EstadosAsync(db, [irrigador], ct))[irrigador.Id].Situacao);
    }

    [Fact]
    public async Task Sensor_parado_ou_offline_trava_a_correcao()
    {
        Mudar<Sensor>("ph-1", s => s.Online = false);
        Assert.Equal(SituacaoDaCorrecao.SemLeitura, await Situacao());

        Mudar<Sensor>("ph-1", s => (s.Online, s.UltimaLeituraEm) = (true, Agora.AddMinutes(-3)));
        Assert.Equal(SituacaoDaCorrecao.SemLeitura, await Situacao());
    }

    [Fact]
    public async Task A_faixa_propria_do_solo_vale_no_lugar_do_padrao()
    {
        db.Solos.Single(s => s.Id == 1).FaixaDePh = new FaixaDePh { Minimo = 7, Maximo = 8 };
        db.SaveChanges();

        Assert.Equal(SituacaoDaCorrecao.NaFaixa, await Situacao());
    }

    // ---- As correções que já foram

    [Fact]
    public async Task O_limite_conta_so_as_de_hoje()
    {
        Corrigiu(16 * 60); // 23:00 de ontem
        Corrigiu(14 * 60);
        Corrigiu(8 * 60);
        Assert.Equal((SituacaoDaCorrecao.Pronta, 2), ((await Estado())!.Situacao, (await Estado())!.Hoje));

        Corrigiu(2 * 60);
        Assert.Equal((SituacaoDaCorrecao.LimiteDoDia, 3), ((await Estado())!.Situacao, (await Estado())!.Hoje));
    }

    [Fact]
    public async Task O_que_o_aparelho_recusou_ou_nem_recebeu_nao_conta()
    {
        Corrigiu(2, c => { c.MarcarEnviado(Agora); c.ReceberResposta(false, "sem energia", Agora); });
        Corrigiu(3, c => c.Desistir());

        Assert.Equal(new EstadoDaCorrecao(SituacaoDaCorrecao.Pronta, SentidoDoPh.Baixar, null, 0), await Estado());
    }

    [Fact]
    public async Task Sem_resposta_conta_porque_o_corretor_pode_ter_dosado()
    {
        Corrigiu(2, c => { c.MarcarEnviado(Agora); c.Desistir(); });

        Assert.Equal(new EstadoDaCorrecao(SituacaoDaCorrecao.SemConfirmacao, null, Agora.AddMinutes(58), 1), await Estado());
    }

    [Fact]
    public async Task Corrigindo_do_pedido_ate_a_agua_fechar()
    {
        var comando = Corrigiu(0, _ => { });
        Assert.Equal(new EstadoDaCorrecao(SituacaoDaCorrecao.Corrigindo, SentidoDoPh.Baixar, null, 1), await Estado());

        var gravado = db.Comandos.Single(c => c.Id == comando.Id);
        gravado.MarcarEnviado(Agora);
        gravado.ReceberResposta(true, null, Agora, SentidoDoPh.Baixar);
        Mudar<Irrigador>("irrigador-1", i => (i.Ligado, i.DesligaEm) = (true, Agora.AddSeconds(10)));
        Assert.Equal(SituacaoDaCorrecao.Corrigindo, await Situacao());

        Mudar<Irrigador>("irrigador-1", i => (i.Ligado, i.DesligaEm) = (false, null));
        Assert.Equal(SituacaoDaCorrecao.Esperando, await Situacao());
    }

    [Fact]
    public async Task Outra_rega_por_cima_encerra_a_correcao()
    {
        Corrigiu(1);
        Mudar<Irrigador>("irrigador-1", i => (i.Ligado, i.DesligaEm) = (true, Agora.AddSeconds(50)));
        Assert.Equal(SituacaoDaCorrecao.Corrigindo, await Situacao());

        var outra = Comando.Novo(new Irrigador { Id = "irrigador-1", SoloId = 1 }, AcaoDaBomba.Ligar, 60, OrigemDoComando.Manual, Agora);
        outra.MarcarEnviado(Agora);
        outra.ReceberResposta(true, null, Agora);
        db.Comandos.Add(outra);
        db.SaveChanges();

        Assert.Equal(SituacaoDaCorrecao.Esperando, await Situacao());
    }

    [Fact]
    public async Task O_aparelho_que_regou_sem_dosar_nao_aparece_como_corrigindo()
    {
        Corrigiu(0, c => { c.MarcarEnviado(Agora); c.ReceberResposta(true, null, Agora); });
        Mudar<Irrigador>("irrigador-1", i => (i.Ligado, i.DesligaEm) = (true, Agora.AddSeconds(10)));

        Assert.Equal(SituacaoDaCorrecao.SemConfirmacao, await Situacao());
    }

    [Fact]
    public async Task As_correcoes_sao_do_solo_mesmo_com_outro_irrigador()
    {
        Corrigiu(10);
        Mudar<Irrigador>("irrigador-1", i => i.SoloId = null);
        Mudar<Irrigador>("irrigador-2", i => i.SoloId = 1);

        Assert.Equal(SituacaoDaCorrecao.Esperando, (await Estado(2))!.Situacao);
        Assert.Null(await Estado(1));
    }

    // ---- A fazenda de exemplo

    [Fact]
    public async Task A_fazenda_de_exemplo_tem_corretor_no_cano_mas_nao_corrige_sozinha()
    {
        using var vazio = Ajudantes.BancoEmMemoria();
        await FazendaDeDemonstracao.SemearAsync(vazio, Agora, TimeZoneInfo.Utc, ct);

        // Os mesmos do simulador, que tem corretor nas áreas 4 e 5
        Assert.Equal(["irrigador-04", "irrigador-05"],
            vazio.Irrigadores.Where(i => i.CorretorDePh == CorretorDePh.Ambos).Select(i => i.Id).Order());
        Assert.All(vazio.Solos, s => Assert.Null(s.CorrecaoDePh));
    }

    // ---- O painel

    [Fact]
    public async Task A_fazenda_traz_a_correcao_de_quem_corrige()
    {
        var fazenda = (await EndpointsDeCadastro.Fazenda(db, correcoes, ct)).Value!;

        Assert.Equal([new CorrecaoDoIrrigador("irrigador-1", (await Estado())!)], fazenda.Correcoes);
    }

    [Fact]
    public async Task O_painel_so_e_avisado_quando_a_correcao_muda()
    {
        using var fim = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var painel = eventos.AssinarAsync(fim.Token).GetAsyncEnumerator();
        var proximo = painel.MoveNextAsync();
        var aviso = new AvisoDeCorrecoes(null!, correcoes, eventos, relogio, NullLogger<AvisoDeCorrecoes>.Instance);

        async Task<CorrecaoDoIrrigador> Receber()
        {
            Assert.True(await proximo);
            Assert.Equal(TipoDeEvento.Correcao, painel.Current.EventType);
            var dados = Assert.IsType<CorrecaoDoIrrigador>(painel.Current.Data);
            proximo = painel.MoveNextAsync();
            return dados;
        }

        await aviso.AvisarAsync(db, ct);
        Assert.Equal(SituacaoDaCorrecao.Pronta, (await Receber()).Correcao!.Situacao);

        await aviso.AvisarAsync(db, ct); // nada mudou
        Assert.False(proximo.IsCompleted);

        Corrigiu(1);
        await aviso.AvisarAsync(db, ct);
        Assert.Equal(SituacaoDaCorrecao.Esperando, (await Receber()).Correcao!.Situacao);

        db.Solos.Single(s => s.Id == 1).CorrecaoDePh = null;
        db.SaveChanges();
        await aviso.AvisarAsync(db, ct);
        Assert.Equal(new CorrecaoDoIrrigador("irrigador-1", null), await Receber());
    }
}
