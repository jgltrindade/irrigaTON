using IrrigaTon.Api.Agendamentos;
using IrrigaTon.Api.Dados;
using IrrigaTon.Api.Eventos;
using IrrigaTon.Api.Irrigacao;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;

namespace IrrigaTon.Testes;

public class ExecutorDeAgendamentosTestes : IDisposable
{
    private readonly FakeTimeProvider relogio = new(new DateTimeOffset(2026, 12, 18, 9, 0, 0, TimeSpan.Zero)); // 06:00 em SP
    private readonly IrrigaTonDbContext db = Ajudantes.BancoEmMemoria();
    private readonly ExecutorDeAgendamentos executor;
    private readonly Setor norte = new() { Id = 1, Nome = "Norte" };
    private readonly Setor sul = new() { Id = 2, Nome = "Sul" };

    private DateTime Agora => relogio.GetUtcNow().UtcDateTime;

    public ExecutorDeAgendamentosTestes()
    {
        executor = new ExecutorDeAgendamentos(
            null!, // o escopo só é usado pelo laço de fundo, não por ExecutarVencidosAsync
            Ajudantes.PrevisaoIndisponivel(relogio),
            new OpcoesFixas<RegrasDeIrrigacao>(new RegrasDeIrrigacao()),
            new OpcoesFixas<OpcoesDeAgendamento>(new OpcoesDeAgendamento()),
            Ajudantes.Correcoes(relogio), relogio, new CanalDeEventos(), NullLogger<ExecutorDeAgendamentos>.Instance);

        db.Setores.AddRange(norte, sul);
        // O solo 1 tem o irrigador-01, e assim por diante
        Cadastrar(1, norte.Id);
        Cadastrar(2, norte.Id);
        Cadastrar(3, sul.Id);
        Cadastrar(4, sul.Id);
        db.SaveChanges();
    }

    public void Dispose() => db.Dispose();

    private void Cadastrar(int n, int setorId)
    {
        db.Solos.Add(new Solo { Id = n, Nome = $"Linha {n}", SetorId = setorId, CriadoEm = Agora });
        db.Irrigadores.Add(new Irrigador { Id = $"irrigador-{n:00}", SoloId = n, Online = true, CriadoEm = Agora });
    }

    private List<Solo> Solos(params int[] ids) => [.. db.Solos.ToList().Where(s => ids.Contains(s.Id))];

    private Agendamento Agendar(Action<Agendamento> ajustar)
    {
        var agendamento = new Agendamento
        {
            Nome = "Manhã",
            Tipo = TipoDeAgendamento.Horarios,
            Horarios = [new TimeOnly(6, 0), new TimeOnly(18, 0)],
            DuracaoSegundos = 20,
            PularSeNaoPrecisar = false,
            ProximaExecucaoEm = Agora,
            CriadoEm = Agora
        };
        ajustar(agendamento);
        db.Agendamentos.Add(agendamento);
        db.SaveChanges();
        return agendamento;
    }

    private async Task Executar()
    {
        await executor.ExecutarVencidosAsync(db, CancellationToken.None);
        db.ChangeTracker.Clear();
    }

    private List<string> Comandados() => [.. db.Comandos.AsNoTracking().Select(c => c.IrrigadorId).Order()];

    [Fact]
    public async Task Rega_os_solos_escolhidos_e_os_do_setor_sem_repetir()
    {
        var agendamento = Agendar(a =>
        {
            a.Setores = [norte];
            a.Solos = Solos(2, 3);
        });

        await Executar();

        Assert.Equal(["irrigador-01", "irrigador-02", "irrigador-03"], Comandados());
        Assert.All(db.Comandos.AsNoTracking(), c =>
        {
            Assert.Equal(OrigemDoComando.Agendamento, c.Origem);
            Assert.Equal(20, c.DuracaoSegundos);
        });
        Assert.All(db.Decisoes.AsNoTracking(), d =>
        {
            Assert.Equal(OrigemDaDecisao.Agendamento, d.Origem);
            Assert.Equal(agendamento.Id, d.AgendamentoId);
        });
    }

    [Fact]
    public async Task Depois_de_rodar_marca_a_proxima_execucao()
    {
        var agendamento = Agendar(a => a.Setores = [sul]);

        await Executar();

        var salvo = db.Agendamentos.AsNoTracking().Single(a => a.Id == agendamento.Id);
        Assert.Equal(Agora, salvo.UltimaExecucaoEm);
        Assert.Equal(Agora.AddHours(12), salvo.ProximaExecucaoEm); // 18:00 em SP
    }

    [Fact]
    public async Task Solo_que_entrou_no_setor_depois_ja_participa()
    {
        Agendar(a => a.Setores = [sul]);
        Cadastrar(5, sul.Id);
        db.SaveChanges();

        await Executar();

        Assert.Contains("irrigador-05", Comandados());
    }

    [Fact]
    public async Task Irrigador_removido_fica_de_fora()
    {
        Agendar(a => a.Setores = [norte]);
        db.Irrigadores.Single(i => i.Id == "irrigador-01").RemovidoEm = Agora;
        db.SaveChanges();

        await Executar();

        Assert.Equal(["irrigador-02"], Comandados());
    }

    [Fact]
    public async Task Solo_sem_irrigador_fica_de_fora_e_vale_o_irrigador_que_ele_tem_na_hora()
    {
        Agendar(a => a.Solos = Solos(1, 2));
        db.Irrigadores.Single(i => i.Id == "irrigador-01").SoloId = null;
        db.Irrigadores.Single(i => i.Id == "irrigador-02").SoloId = null;
        db.SaveChanges();
        db.Irrigadores.Single(i => i.Id == "irrigador-03").SoloId = 2; // mudou da Linha 3 para a 2
        db.SaveChanges();

        await Executar();

        Assert.Equal(["irrigador-03"], Comandados());
    }

    [Fact]
    public async Task Atrasado_alem_da_tolerancia_nao_rega_e_vai_para_o_proximo_horario()
    {
        var agendamento = Agendar(a =>
        {
            a.Setores = [norte];
            a.ProximaExecucaoEm = Agora.AddMinutes(-30); // a API ficou fora do ar
        });

        await Executar();

        Assert.Empty(db.Comandos);
        var salvo = db.Agendamentos.AsNoTracking().Single(a => a.Id == agendamento.Id);
        Assert.Null(salvo.UltimaExecucaoEm);
        Assert.Equal(Agora.AddHours(12), salvo.ProximaExecucaoEm);
    }

    [Fact]
    public async Task Com_pular_ligado_nao_rega_solo_umido()
    {
        Agendar(a =>
        {
            a.PularSeNaoPrecisar = true;
            a.Solos = Solos(1);
        });
        db.Sensores.Add(new Sensor
        {
            Id = "sensor-01", SoloId = 1, Online = true, CriadoEm = Agora,
            UltimaUmidade = 55, UltimaLeituraEm = Agora.AddSeconds(-5)
        });
        db.SaveChanges();

        await Executar();

        Assert.Empty(db.Comandos);
        var decisao = db.Decisoes.AsNoTracking().Single();
        Assert.Equal(MotivoDaDecisao.UmidadeAdequada, decisao.Motivo);
        Assert.Equal(55, decisao.UmidadeSolo);
    }

    [Fact]
    public async Task Dois_agendamentos_no_mesmo_horario_ligam_o_irrigador_uma_vez()
    {
        Agendar(a => a.Setores = [norte]);
        Agendar(a => a.Solos = Solos(1));

        await Executar();

        Assert.Equal(["irrigador-01", "irrigador-02"], Comandados());
        Assert.Contains(db.Decisoes.AsNoTracking(), d => d.Motivo == MotivoDaDecisao.IrrigadorLigado);
    }

    [Fact]
    public async Task Agendamento_que_ainda_nao_chegou_nao_roda()
    {
        Agendar(a =>
        {
            a.Setores = [norte];
            a.ProximaExecucaoEm = Agora.AddMinutes(1);
        });

        await Executar();

        Assert.Empty(db.Decisoes);
    }
}
