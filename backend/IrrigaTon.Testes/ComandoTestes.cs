using System.Text.Json;
using IrrigaTon.Api.Comandos;
using IrrigaTon.Api.Dados;

namespace IrrigaTon.Testes;

public class ComandoTestes
{
    private static readonly DateTime Criado = new(2026, 12, 18, 12, 0, 0, DateTimeKind.Utc);
    private static readonly OpcoesDeComando Opcoes = new(); // resposta em 10 s, 3 tentativas, validade de 60 s

    private static Comando Ligar() => Comando.Novo(new Irrigador { Id = "vaso-01" }, AcaoDaBomba.Ligar, 10, OrigemDoComando.Regra, Criado);

    [Fact]
    public void Comando_novo_esta_pendente_e_deve_ser_enviado()
    {
        var c = Ligar();

        Assert.Equal(EstadoDoComando.Pendente, c.Estado);
        Assert.Equal(ProximoPasso.Enviar, c.Avaliar(Criado, Opcoes));
    }

    [Fact]
    public void Pendente_alem_da_validade_desiste_sem_ter_enviado()
    {
        var c = Ligar();

        Assert.Equal(ProximoPasso.Desistir, c.Avaliar(Criado.AddSeconds(Opcoes.ValidadeSegundos), Opcoes));

        c.Desistir();
        Assert.Equal(EstadoDoComando.SemResposta, c.Estado);
        Assert.Contains("broker", c.Erro);
    }

    [Fact]
    public void Enviado_espera_a_resposta_e_depois_reenvia()
    {
        var c = Ligar();
        c.MarcarEnviado(Criado);

        Assert.Equal(ProximoPasso.Aguardar, c.Avaliar(Criado.AddSeconds(9), Opcoes));
        Assert.Equal(ProximoPasso.Enviar, c.Avaliar(Criado.AddSeconds(10), Opcoes));
    }

    [Fact]
    public void Desiste_depois_da_ultima_tentativa()
    {
        var c = Ligar();
        for (var i = 0; i < Opcoes.MaxTentativas; i++)
            c.MarcarEnviado(Criado.AddSeconds(i * Opcoes.EsperaPorRespostaSegundos));

        var depoisDaUltimaEspera = Criado.AddSeconds(Opcoes.MaxTentativas * Opcoes.EsperaPorRespostaSegundos);
        Assert.Equal(ProximoPasso.Desistir, c.Avaliar(depoisDaUltimaEspera, Opcoes));

        c.Desistir();
        Assert.Equal($"o aparelho não confirmou depois de {Opcoes.MaxTentativas} envio(s)", c.Erro);
    }

    [Fact]
    public void Nao_reenvia_comando_vencido_mesmo_com_tentativas_sobrando()
    {
        var c = Ligar();
        c.MarcarEnviado(Criado.AddSeconds(55)); // o broker voltou só no fim da validade

        Assert.Equal(ProximoPasso.Desistir, c.Avaliar(Criado.AddSeconds(65), Opcoes));
    }

    [Fact]
    public void Confirmacao_encerra_o_comando()
    {
        var c = Ligar();
        c.MarcarEnviado(Criado);

        Assert.True(c.ReceberResposta(true, null, Criado.AddSeconds(1)));
        Assert.Equal(EstadoDoComando.Confirmado, c.Estado);
        Assert.Equal(Criado.AddSeconds(1), c.RespondidoEm);
        Assert.Equal(ProximoPasso.Aguardar, c.Avaliar(Criado.AddMinutes(5), Opcoes));
    }

    [Fact]
    public void Recusa_guarda_o_motivo_do_aparelho()
    {
        var c = Ligar();
        c.MarcarEnviado(Criado);

        c.ReceberResposta(false, "duracaoSegundos deve ficar entre 1 e 300", Criado);

        Assert.Equal(EstadoDoComando.Recusado, c.Estado);
        Assert.Equal("duracaoSegundos deve ficar entre 1 e 300", c.Erro);
    }

    [Fact]
    public void Resposta_repetida_e_ignorada()
    {
        var c = Ligar();
        c.MarcarEnviado(Criado);
        c.ReceberResposta(true, null, Criado.AddSeconds(1));

        Assert.False(c.ReceberResposta(false, "outra coisa", Criado.AddSeconds(2)));
        Assert.Equal(EstadoDoComando.Confirmado, c.Estado);
        Assert.Equal(Criado.AddSeconds(1), c.RespondidoEm);
    }

    [Fact]
    public void Resposta_atrasada_vale_mesmo_depois_de_desistir()
    {
        var c = Ligar();
        c.MarcarEnviado(Criado);
        c.Desistir();

        Assert.True(c.ReceberResposta(true, null, Criado.AddMinutes(2)));
        Assert.Equal(EstadoDoComando.Confirmado, c.Estado);
        Assert.Null(c.Erro);
    }

    [Fact]
    public void Mensagem_mqtt_tem_o_formato_que_o_aparelho_espera()
    {
        var c = Ligar();

        using var json = JsonDocument.Parse(c.ParaMqtt());
        var raiz = json.RootElement;

        Assert.Equal(c.Id, raiz.GetProperty("comandoId").GetGuid());
        Assert.Equal("LIGAR", raiz.GetProperty("acao").GetString());
        Assert.Equal(10, raiz.GetProperty("duracaoSegundos").GetInt32());
    }

    [Fact]
    public void Desligar_nao_tem_duracao_mas_manda_zero_ao_aparelho()
    {
        var c = Comando.Novo(new Irrigador { Id = "vaso-01" }, AcaoDaBomba.Desligar, 30, OrigemDoComando.Manual, Criado);

        Assert.Null(c.DuracaoSegundos);
        using var json = JsonDocument.Parse(c.ParaMqtt());
        Assert.Equal("DESLIGAR", json.RootElement.GetProperty("acao").GetString());
        Assert.Equal(0, json.RootElement.GetProperty("duracaoSegundos").GetInt32());
    }
}
