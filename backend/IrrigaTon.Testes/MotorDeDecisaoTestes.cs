using IrrigaTon.Api.Irrigacao;
using IrrigaTon.Api.Previsao;

namespace IrrigaTon.Testes;

public class MotorDeDecisaoTestes
{
    private static readonly DateTime Agora = new(2026, 12, 18, 12, 0, 0, DateTimeKind.Utc);
    private static readonly RegrasDeIrrigacao Regras = new(); // mínima 30%, crítica 15%, chuva 2 mm com 60%

    private static readonly PrevisaoDoTempo SemChuva = new(Agora, 6, 0, 10);
    private static readonly PrevisaoDoTempo ComChuva = new(Agora, 6, 5, 80);

    private static LeituraDoSensor Sensor(double umidade, int segundosAtras = 10, bool online = true, string id = "s1") =>
        new(id, online, umidade, Agora.AddSeconds(-segundosAtras));

    private static EstadoDoIrrigador Irrigador(params LeituraDoSensor?[] sensores) =>
        new(Online: true, Ligado: false, sensores, UltimaRegaEm: null);

    private static Veredito Decidir(EstadoDoIrrigador irrigador, PrevisaoDoTempo? previsao) =>
        MotorDeDecisao.Decidir(irrigador, previsao, Regras, Agora);

    private static Veredito Agendado(EstadoDoIrrigador irrigador, PrevisaoDoTempo? previsao, bool pular = true) =>
        MotorDeDecisao.DecidirAgendado(irrigador, previsao, Regras, Agora, duracaoSegundos: 45, pular);

    // ---- Limites do próprio solo

    private static EstadoDoIrrigador ComLimites(double umidade, double minima, double critica) =>
        Irrigador(Sensor(umidade)) with { Limites = new LimitesDeUmidade { Minima = minima, Critica = critica } };

    [Fact]
    public void Solo_com_limites_proprios_rega_pelos_dele()
    {
        // 35% é adequado no padrão (30%), mas este solo pede 40%
        Assert.False(Decidir(Irrigador(Sensor(35)), SemChuva).Regar);

        var v = Decidir(ComLimites(35, minima: 40, critica: 20), SemChuva);
        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.SoloSeco, v.Motivo);
    }

    [Fact]
    public void Limites_proprios_mais_baixos_seguram_a_rega_e_aparecem_na_explicacao()
    {
        var v = Decidir(ComLimites(25, minima: 20.5, critica: 10), SemChuva);

        Assert.False(v.Regar);
        Assert.Equal("umidade de 25% não está abaixo de 20,5%", v.Descricao);
    }

    [Fact]
    public void Critica_do_solo_rega_mesmo_com_chuva()
    {
        Assert.Equal(MotivoDaDecisao.ChuvaPrevista, Decidir(Irrigador(Sensor(20)), ComChuva).Motivo);
        Assert.Equal(MotivoDaDecisao.UmidadeCritica, Decidir(ComLimites(20, minima: 40, critica: 25), ComChuva).Motivo);
    }

    [Fact]
    public void Agendamento_que_pula_usa_os_limites_do_solo()
    {
        Assert.False(Agendado(Irrigador(Sensor(35)), SemChuva).Regar);
        Assert.True(Agendado(ComLimites(35, minima: 40, critica: 20), SemChuva).Regar);
    }

    // ---- Regra automática, um sensor

    [Fact]
    public void Solo_seco_sem_chuva_prevista_rega()
    {
        var v = Decidir(Irrigador(Sensor(25)), SemChuva);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.SoloSeco, v.Motivo);
        Assert.Equal(10, v.DuracaoSegundos); // de 25% a 40%, a 1,5 ponto por segundo
        Assert.Equal("umidade de 25% e sem chuva prevista: 10 s para chegar a 40%", v.Descricao);
    }

    [Fact]
    public void Descricao_usa_virgula_decimal_como_o_painel()
    {
        var v = Decidir(Irrigador(Sensor(28.4)), new PrevisaoDoTempo(Agora, 6, 2.5, 80));

        Assert.Equal("umidade de 28,4%, mas a previsão é de 2,5 mm de chuva nas próximas 6 h, com 80% de chance", v.Descricao);
    }

    [Fact]
    public void Solo_seco_com_chuva_prevista_adia()
    {
        var v = Decidir(Irrigador(Sensor(25)), ComChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.ChuvaPrevista, v.Motivo);
        Assert.Null(v.DuracaoSegundos);
    }

    [Theory]
    [InlineData(1.9, 90)] // pouca chuva, mesmo que certa
    [InlineData(10, 59)]  // muita chuva, mas pouco provável
    public void Chuva_fraca_ou_improvavel_nao_adia(double chuvaMm, int probabilidade)
    {
        var v = Decidir(Irrigador(Sensor(25)), new PrevisaoDoTempo(Agora, 6, chuvaMm, probabilidade));

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.SoloSeco, v.Motivo);
    }

    [Fact]
    public void Sem_probabilidade_na_previsao_vale_so_a_quantidade_de_chuva()
    {
        var v = Decidir(Irrigador(Sensor(25)), new PrevisaoDoTempo(Agora, 6, 5, null));

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.ChuvaPrevista, v.Motivo);
        Assert.DoesNotContain("chance", v.Descricao);
    }

    [Fact]
    public void Solo_que_nao_considera_a_chuva_rega_mesmo_com_ela_prevista_e_diz_por_que()
    {
        var v = Decidir(Irrigador(Sensor(25)) with { ConsideraChuva = false }, ComChuva);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.SoloSeco, v.Motivo);
        Assert.Equal("umidade de 25%, e este solo não considera a previsão de chuva: 10 s para chegar a 40%", v.Descricao);
    }

    [Fact]
    public void Solo_que_nao_considera_a_chuva_nao_depende_de_haver_previsao()
    {
        var v = Decidir(Irrigador(Sensor(25)) with { ConsideraChuva = false }, null);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.SoloSeco, v.Motivo);
    }

    [Fact]
    public void Nao_considerar_a_chuva_nao_muda_o_resto_da_regra()
    {
        var umido = Irrigador(Sensor(35)) with { ConsideraChuva = false };
        Assert.Equal(MotivoDaDecisao.UmidadeAdequada, Decidir(umido, ComChuva).Motivo);

        var noLimite = Irrigador(Sensor(25)) with { ConsideraChuva = false, RegadoHojeSegundos = 120 * 60 };
        Assert.Equal(MotivoDaDecisao.LimiteDiario, Decidir(noLimite, ComChuva).Motivo);
    }

    [Fact]
    public void Umidade_critica_rega_mesmo_com_chuva_prevista()
    {
        var v = Decidir(Irrigador(Sensor(10)), ComChuva);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.UmidadeCritica, v.Motivo);
    }

    [Fact]
    public void Sem_previsao_rega_por_seguranca()
    {
        var v = Decidir(Irrigador(Sensor(25)), previsao: null);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.SemPrevisao, v.Motivo);
    }

    [Theory]
    [InlineData(30)] // exatamente no limite já não rega
    [InlineData(70)]
    public void Umidade_adequada_nao_rega(double umidade)
    {
        var v = Decidir(Irrigador(Sensor(umidade)), SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.UmidadeAdequada, v.Motivo);
    }

    [Fact]
    public void Irrigador_offline_nao_rega_nem_com_solo_critico()
    {
        var v = Decidir(Irrigador(Sensor(5)) with { Online = false }, SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.AparelhoOffline, v.Motivo);
    }

    [Fact]
    public void Irrigador_ja_regando_nao_rega_de_novo()
    {
        var v = Decidir(Irrigador(Sensor(5)) with { Ligado = true }, SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.IrrigadorLigado, v.Motivo);
    }

    [Fact]
    public void Rega_recente_espera_o_intervalo()
    {
        var v = Decidir(Irrigador(Sensor(5)) with { UltimaRegaEm = Agora.AddMinutes(-1) }, SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.AguardandoIntervalo, v.Motivo);
        Assert.Equal(5, v.UmidadeMedia); // a decisão guarda a umidade, mesmo sem regar
    }

    [Fact]
    public void Depois_do_intervalo_pode_regar_de_novo()
    {
        var irrigador = Irrigador(Sensor(25)) with { UltimaRegaEm = Agora.AddMinutes(-Regras.EsperaEntreRegasMinutos) };

        Assert.True(Decidir(irrigador, SemChuva).Regar);
    }

    // ---- Duração conforme a necessidade

    [Theory]
    [InlineData(29.9, 7)]  // quase na mínima: rega pouco
    [InlineData(20, 14)]
    [InlineData(10, 20)]   // crítica: rega o dobro
    [InlineData(0, 27)]
    public void Quanto_mais_seco_o_solo_mais_tempo_de_rega(double umidade, int segundos)
    {
        Assert.Equal(segundos, Decidir(Irrigador(Sensor(umidade)), SemChuva).DuracaoSegundos);
    }

    [Fact]
    public void A_rega_nao_busca_passar_da_maxima_do_solo()
    {
        var regras = Regras.Para(new LimitesDeUmidade { Minima = 30, Critica = 15, Maxima = 33 });

        Assert.Equal(33, regras.Alvo());
        Assert.Equal(6, regras.DuracaoPara(24));
    }

    [Fact]
    public void A_duracao_fica_entre_a_minima_e_a_maxima_de_uma_rega()
    {
        var lento = Regras with { UmidadePorSegundo = 0.1 };
        var rapido = Regras with { UmidadePorSegundo = 50 };

        Assert.Equal(60, lento.DuracaoPara(25));
        Assert.Equal(5, rapido.DuracaoPara(25));
        Assert.Equal("umidade de 25% e sem chuva prevista: 60 s, o máximo de uma vez",
            MotorDeDecisao.Decidir(Irrigador(Sensor(25)), SemChuva, lento, Agora).Descricao);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void Ganho_mal_configurado_rega_o_maximo_de_uma_vez_em_vez_de_quebrar(double ganho)
    {
        Assert.Equal(60, (Regras with { UmidadePorSegundo = ganho }).DuracaoPara(25));
    }

    [Fact]
    public void Nenhuma_configuracao_passa_do_que_o_aparelho_aceita()
    {
        Assert.Equal(300, (Regras with { UmidadePorSegundo = 0.01, RegaMaximaSegundos = 900 }).DuracaoPara(10));
    }

    // ---- Limite diário

    [Theory]
    [InlineData(25)]
    [InlineData(3)] // um sensor preso perto do zero é justamente o caso a segurar
    public void Solo_que_chegou_ao_limite_do_dia_nao_rega(double umidade)
    {
        var v = Decidir(Irrigador(Sensor(umidade)) with { RegadoHojeSegundos = 120 * 60 }, SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.LimiteDiario, v.Motivo);
        Assert.EndsWith("mas o solo chegou ao limite de 120 min de rega por dia", v.Descricao);
    }

    [Fact]
    public void O_solo_pode_ter_o_proprio_limite()
    {
        var irrigador = Irrigador(Sensor(25)) with { RegadoHojeSegundos = 300 };

        Assert.True(Decidir(irrigador, SemChuva).Regar);
        Assert.Equal(MotivoDaDecisao.LimiteDiario, Decidir(irrigador with { LimiteDiarioMinutos = 5 }, SemChuva).Motivo);
    }

    [Fact]
    public void A_ultima_rega_do_dia_so_usa_o_que_resta()
    {
        var v = Decidir(Irrigador(Sensor(25)) with { LimiteDiarioMinutos = 5, RegadoHojeSegundos = 296 }, SemChuva);

        Assert.Equal(4, v.DuracaoSegundos);
        Assert.EndsWith("4 s, o que resta do limite do dia", v.Descricao);
    }

    [Fact]
    public void Solo_umido_continua_adequado_mesmo_no_limite()
    {
        var v = Decidir(Irrigador(Sensor(45)) with { RegadoHojeSegundos = 9999 }, SemChuva);

        Assert.Equal(MotivoDaDecisao.UmidadeAdequada, v.Motivo);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    public void Sem_limite_na_configuracao_a_regra_nao_para(int? limite)
    {
        var regras = Regras with { LimiteDiarioMinutos = limite };

        Assert.True(MotorDeDecisao.Decidir(
            Irrigador(Sensor(25)) with { RegadoHojeSegundos = 80_000 }, SemChuva, regras, Agora).Regar);
    }

    [Fact]
    public void O_limite_e_da_regra_e_o_agendamento_segue()
    {
        Assert.True(Agendado(Irrigador(Sensor(25)) with { RegadoHojeSegundos = 9999 }, SemChuva).Regar);
    }

    // ---- Vários sensores

    [Fact]
    public void Sem_sensor_associado_a_regra_automatica_nao_rega()
    {
        var v = Decidir(Irrigador(), SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.SemSensores, v.Motivo);
    }

    [Fact]
    public void Usa_a_media_dos_sensores()
    {
        var v = Decidir(Irrigador(Sensor(20, id: "s1"), Sensor(36, id: "s2"), Sensor(29, id: "s3")), SemChuva);

        Assert.True(v.Regar); // média 28,3: abaixo de 30, mesmo com um sensor acima
        Assert.Equal(28.3, v.UmidadeMedia);
        Assert.Equal(3, v.SensoresUsados);
        Assert.Equal("umidade média de 28,3% em 3 sensores e sem chuva prevista: 8 s para chegar a 40%", v.Descricao);
    }

    [Fact]
    public void Sensor_offline_fica_fora_da_media()
    {
        var v = Decidir(Irrigador(Sensor(25, id: "s1"), Sensor(80, online: false, id: "s2")), SemChuva);

        Assert.True(v.Regar);
        Assert.Equal(25, v.UmidadeMedia);
        Assert.Equal(1, v.SensoresUsados);
    }

    [Fact]
    public void Sensor_com_leitura_antiga_fica_fora_da_media()
    {
        var antiga = Sensor(80, segundosAtras: Regras.LeituraValidaPorMinutos * 60 + 1, id: "s2");

        var v = Decidir(Irrigador(Sensor(25, id: "s1"), antiga), SemChuva);

        Assert.Equal(25, v.UmidadeMedia);
    }

    [Fact]
    public void Nenhum_sensor_com_leitura_valida_nao_rega()
    {
        var antiga = Sensor(5, segundosAtras: Regras.LeituraValidaPorMinutos * 60 + 1);

        var v = Decidir(Irrigador(antiga, null), SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.SemLeituraRecente, v.Motivo);
        Assert.StartsWith("2 sensores de umidade associados, nenhum", v.Descricao);
    }

    // ---- Agendamentos

    [Fact]
    public void Agendamento_sem_pular_rega_mesmo_com_solo_umido_e_chuva()
    {
        var v = Agendado(Irrigador(Sensor(70)), ComChuva, pular: false);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.Agendado, v.Motivo);
        Assert.Equal(45, v.DuracaoSegundos); // a duração é a do agendamento, não a da regra
    }

    [Fact]
    public void Agendamento_pula_se_o_solo_ja_estiver_umido()
    {
        var v = Agendado(Irrigador(Sensor(45)), SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.UmidadeAdequada, v.Motivo);
        Assert.StartsWith("rega agendada pulada", v.Descricao);
    }

    [Fact]
    public void Agendamento_pula_se_houver_chuva_prevista()
    {
        var v = Agendado(Irrigador(Sensor(25)), ComChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.ChuvaPrevista, v.Motivo);
    }

    [Fact]
    public void Agendamento_nao_pula_por_chuva_num_solo_que_nao_a_considera()
    {
        var v = Agendado(Irrigador(Sensor(25)) with { ConsideraChuva = false }, ComChuva);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.Agendado, v.Motivo);
        Assert.Equal("rega agendada: umidade de 25%, e este solo não considera a previsão de chuva", v.Descricao);

        // Úmido, continua pulando
        Assert.False(Agendado(Irrigador(Sensor(45)) with { ConsideraChuva = false }, ComChuva).Regar);
    }

    [Fact]
    public void Agendamento_com_solo_critico_rega_mesmo_com_chuva()
    {
        Assert.True(Agendado(Irrigador(Sensor(10)), ComChuva).Regar);
    }

    [Fact]
    public void Agendamento_sem_leitura_dos_sensores_rega_no_horario()
    {
        var v = Agendado(Irrigador(), SemChuva);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.Agendado, v.Motivo);
    }

    [Fact]
    public void Agendamento_nao_espera_o_intervalo_da_regra()
    {
        var v = Agendado(Irrigador(Sensor(25)) with { UltimaRegaEm = Agora.AddMinutes(-1) }, SemChuva);

        Assert.True(v.Regar);
    }

    [Fact]
    public void Agendamento_nao_rega_irrigador_offline_nem_ja_ligado()
    {
        Assert.Equal(MotivoDaDecisao.AparelhoOffline,
            Agendado(Irrigador(Sensor(10)) with { Online = false }, SemChuva, pular: false).Motivo);
        Assert.Equal(MotivoDaDecisao.IrrigadorLigado,
            Agendado(Irrigador(Sensor(10)) with { Ligado = true }, SemChuva, pular: false).Motivo);
    }
}
