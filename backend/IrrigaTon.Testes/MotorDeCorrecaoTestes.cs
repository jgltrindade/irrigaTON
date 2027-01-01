using IrrigaTon.Api.Irrigacao;

namespace IrrigaTon.Testes;

public class MotorDeCorrecaoTestes
{
    private static readonly DateTime Agora = new(2026, 12, 18, 12, 0, 0, DateTimeKind.Utc);
    private static readonly OpcoesDeCorrecao Opcoes = new() { EsperaMinutos = 60 };

    /// <summary>Um solo com faixa boa de 5,5 a 6,5, que corrige a 0,3 dela, até 4 vezes por dia.</summary>
    private static EstadoDaCorrecao Avaliar(
        double? ph, CorretorDePh? corretor = CorretorDePh.Ambos, UltimaCorrecao? ultima = null, int hoje = 0) =>
        MotorDeCorrecao.Avaliar(new DadosDaCorrecao(
            new CorrecaoDePh { Tolerancia = 0.3, MaximoPorDia = 4 }, new FaixaDePh(), corretor, ph, ultima, hoje), Opcoes, Agora);

    private static UltimaCorrecao Ha(int minutos, bool emAndamento = false, bool confirmada = true) =>
        new(Agora.AddMinutes(-minutos), SentidoDoPh.Baixar, emAndamento, confirmada);

    [Theory]
    [InlineData(5.5)]
    [InlineData(6)]
    [InlineData(6.5)]
    public void Na_faixa_boa_nao_corrige(double ph)
    {
        var estado = Avaliar(ph);

        Assert.Equal(SituacaoDaCorrecao.NaFaixa, estado.Situacao);
        Assert.Null(estado.Sentido);
    }

    [Theory]
    [InlineData(6.79)]
    [InlineData(5.21)]
    public void Perto_da_faixa_so_avisa(double ph) =>
        Assert.Equal(SituacaoDaCorrecao.PertoDaFaixa, Avaliar(ph).Situacao);

    [Theory]
    [InlineData(6.8, SentidoDoPh.Baixar)] // a distância exata já corrige, sem tropeçar no arredondamento
    [InlineData(7.4, SentidoDoPh.Baixar)]
    [InlineData(5.2, SentidoDoPh.Subir)]
    [InlineData(4.9, SentidoDoPh.Subir)]
    public void Longe_da_faixa_a_proxima_rega_corrige_para_o_lado_certo(double ph, SentidoDoPh sentido)
    {
        var estado = Avaliar(ph);

        Assert.Equal(SituacaoDaCorrecao.Pronta, estado.Situacao);
        Assert.Equal(sentido, estado.Sentido);
    }

    [Theory]
    [InlineData(7.4, CorretorDePh.Subir)]
    [InlineData(4.9, CorretorDePh.Baixar)]
    [InlineData(7.4, null)]
    public void O_corretor_do_cano_precisa_saber_ir_para_aquele_lado(double ph, CorretorDePh? corretor) =>
        Assert.Equal(SituacaoDaCorrecao.SemCorretor, Avaliar(ph, corretor).Situacao);

    [Fact]
    public void Sem_leitura_de_ph_nao_corrige() =>
        Assert.Equal(SituacaoDaCorrecao.SemLeitura, Avaliar(null).Situacao);

    [Fact]
    public void Espera_a_ultima_fazer_efeito_e_diz_ate_quando()
    {
        var estado = Avaliar(7.4, ultima: Ha(59), hoje: 1);

        Assert.Equal(new EstadoDaCorrecao(SituacaoDaCorrecao.Esperando, null, Agora.AddMinutes(1), 1), estado);
        Assert.Equal(SituacaoDaCorrecao.Pronta, Avaliar(7.4, ultima: Ha(60), hoje: 1).Situacao);
    }

    [Fact]
    public void No_limite_do_dia_para_mesmo_depois_da_espera()
    {
        Assert.Equal(SituacaoDaCorrecao.Pronta, Avaliar(7.4, ultima: Ha(90), hoje: 3).Situacao);
        Assert.Equal(new EstadoDaCorrecao(SituacaoDaCorrecao.LimiteDoDia, null, null, 4), Avaliar(7.4, ultima: Ha(90), hoje: 4));
    }

    [Fact]
    public void Enquanto_a_rega_leva_corretor_esta_corrigindo_mesmo_sem_leitura()
    {
        var estado = Avaliar(null, ultima: Ha(1, emAndamento: true), hoje: 1);

        Assert.Equal(new EstadoDaCorrecao(SituacaoDaCorrecao.Corrigindo, SentidoDoPh.Baixar, null, 1), estado);
    }

    [Fact]
    public void Uma_correcao_que_o_aparelho_nao_confirmou_avisa_e_espera_do_mesmo_jeito()
    {
        // O corretor pode ter dosado: repetir na hora poderia dar uma dose em cima da outra
        var estado = Avaliar(7.4, ultima: Ha(10, confirmada: false), hoje: 1);

        Assert.Equal(new EstadoDaCorrecao(SituacaoDaCorrecao.SemConfirmacao, null, Agora.AddMinutes(50), 1), estado);
        Assert.Equal(SituacaoDaCorrecao.Pronta, Avaliar(7.4, ultima: Ha(60, confirmada: false), hoje: 1).Situacao);
    }

    [Fact]
    public void O_texto_da_decisao_conta_que_a_rega_corrige()
    {
        var rega = new Veredito(true, MotivoDaDecisao.SoloSeco, "umidade de 25%: 10 s", 10, 25, 1);

        Assert.Equal("umidade de 25%: 10 s. Vai com correção para baixar o pH, que está longe da faixa boa",
            MotorDeCorrecao.Anotar(rega, SentidoDoPh.Baixar).Descricao);
        Assert.Equal("umidade de 25%: 10 s. Vai com correção para subir o pH, que está longe da faixa boa",
            MotorDeCorrecao.Anotar(rega, SentidoDoPh.Subir).Descricao);
        Assert.Equal(rega, MotorDeCorrecao.Anotar(rega, null));
    }
}
