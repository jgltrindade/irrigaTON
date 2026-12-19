using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Irrigacao;
using IrrigaTon.Api.Previsao;

namespace IrrigaTon.Testes;

public class MotorDeDecisaoTestes
{
    private static readonly DateTime Agora = new(2026, 12, 18, 12, 0, 0, DateTimeKind.Utc);
    private static readonly RegrasDeIrrigacao Regras = new(); // mínima 30%, crítica 15%, chuva 2 mm com 60%

    private static readonly PrevisaoDoTempo SemChuva = new(Agora, 6, 0, 10);
    private static readonly PrevisaoDoTempo ComChuva = new(Agora, 6, 5, 80);

    private static Leitura Leitura(double umidade, bool bombaLigada = false, int segundosAtras = 10) => new()
    {
        DispositivoId = "vaso-01",
        MedidaEm = Agora.AddSeconds(-segundosAtras),
        RecebidaEm = Agora,
        UmidadeSolo = umidade,
        Temperatura = 25,
        BombaLigada = bombaLigada
    };

    private static Veredito Decidir(
        Leitura? leitura, PrevisaoDoTempo? previsao, bool online = true, DateTime? ultimaRegaEm = null) =>
        MotorDeDecisao.Decidir(new EstadoDoVaso(online, leitura, ultimaRegaEm), previsao, Regras, Agora);

    [Fact]
    public void Solo_seco_sem_chuva_prevista_rega()
    {
        var v = Decidir(Leitura(25), SemChuva);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.SoloSeco, v.Motivo);
        Assert.Equal(Regras.DuracaoDaRegaSegundos, v.DuracaoSegundos);
    }

    [Fact]
    public void Descricao_usa_virgula_decimal_como_o_painel()
    {
        var v = Decidir(Leitura(28.4), new PrevisaoDoTempo(Agora, 6, 2.5, 80));

        Assert.Equal("umidade de 28,4%, mas a previsão é de 2,5 mm de chuva nas próximas 6 h, com 80% de chance", v.Descricao);
    }

    [Fact]
    public void Solo_seco_com_chuva_prevista_adia()
    {
        var v = Decidir(Leitura(25), ComChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.ChuvaPrevista, v.Motivo);
        Assert.Null(v.DuracaoSegundos);
    }

    [Theory]
    [InlineData(1.9, 90)] // pouca chuva, mesmo que certa
    [InlineData(10, 59)]  // muita chuva, mas pouco provável
    public void Chuva_fraca_ou_improvavel_nao_adia(double chuvaMm, int probabilidade)
    {
        var v = Decidir(Leitura(25), new PrevisaoDoTempo(Agora, 6, chuvaMm, probabilidade));

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.SoloSeco, v.Motivo);
    }

    [Fact]
    public void Sem_probabilidade_na_previsao_vale_so_a_quantidade_de_chuva()
    {
        var v = Decidir(Leitura(25), new PrevisaoDoTempo(Agora, 6, 5, null));

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.ChuvaPrevista, v.Motivo);
        Assert.DoesNotContain("chance", v.Descricao);
    }

    [Fact]
    public void Umidade_critica_rega_mesmo_com_chuva_prevista()
    {
        var v = Decidir(Leitura(10), ComChuva);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.UmidadeCritica, v.Motivo);
    }

    [Fact]
    public void Sem_previsao_rega_por_seguranca()
    {
        var v = Decidir(Leitura(25), previsao: null);

        Assert.True(v.Regar);
        Assert.Equal(MotivoDaDecisao.SemPrevisao, v.Motivo);
    }

    [Theory]
    [InlineData(30)] // exatamente no limite já não rega
    [InlineData(70)]
    public void Umidade_adequada_nao_rega(double umidade)
    {
        var v = Decidir(Leitura(umidade), SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.UmidadeAdequada, v.Motivo);
    }

    [Fact]
    public void Aparelho_offline_nao_rega_nem_com_solo_critico()
    {
        var v = Decidir(Leitura(5), SemChuva, online: false);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.AparelhoOffline, v.Motivo);
    }

    [Fact]
    public void Sem_leitura_nao_rega()
    {
        var v = Decidir(leitura: null, SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.SemLeituraRecente, v.Motivo);
    }

    [Fact]
    public void Leitura_antiga_nao_serve_para_decidir()
    {
        var v = Decidir(Leitura(5, segundosAtras: Regras.LeituraValidaPorMinutos * 60 + 1), SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.SemLeituraRecente, v.Motivo);
    }

    [Fact]
    public void Bomba_ja_ligada_nao_rega_de_novo()
    {
        var v = Decidir(Leitura(5, bombaLigada: true), SemChuva);

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.BombaLigada, v.Motivo);
    }

    [Fact]
    public void Rega_recente_espera_o_intervalo()
    {
        var v = Decidir(Leitura(5), SemChuva, ultimaRegaEm: Agora.AddMinutes(-1));

        Assert.False(v.Regar);
        Assert.Equal(MotivoDaDecisao.AguardandoIntervalo, v.Motivo);
    }

    [Fact]
    public void Depois_do_intervalo_pode_regar_de_novo()
    {
        var v = Decidir(Leitura(25), SemChuva, ultimaRegaEm: Agora.AddMinutes(-Regras.EsperaEntreRegasMinutos));

        Assert.True(v.Regar);
    }
}
