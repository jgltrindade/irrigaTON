using IrrigaTon.Api.Eventos;

namespace IrrigaTon.Testes;

public class CanalDeEventosTestes
{
    private readonly CanalDeEventos canal = new();

    [Fact]
    public async Task Cada_painel_recebe_todos_os_eventos_na_ordem()
    {
        using var cancelar = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        await using var painel1 = canal.AssinarAsync(cancelar.Token).GetAsyncEnumerator(cancelar.Token);
        await using var painel2 = canal.AssinarAsync(cancelar.Token).GetAsyncEnumerator(cancelar.Token);
        var p1 = painel1.MoveNextAsync();
        var p2 = painel2.MoveNextAsync();
        Assert.Equal(2, canal.Assinantes);

        canal.Publicar(TipoDeEvento.Leitura, "a");
        canal.Publicar(TipoDeEvento.Comando, "b");

        Assert.True(await p1);
        Assert.Equal(("a", TipoDeEvento.Leitura), (painel1.Current.Data, painel1.Current.EventType));
        Assert.True(await painel1.MoveNextAsync());
        Assert.Equal("b", painel1.Current.Data);

        Assert.True(await p2);
        Assert.Equal("a", painel2.Current.Data);
    }

    [Fact]
    public async Task Painel_desconectado_sai_da_lista()
    {
        using var cancelar = new CancellationTokenSource();
        var painel = canal.AssinarAsync(cancelar.Token).GetAsyncEnumerator(cancelar.Token);
        var pendente = painel.MoveNextAsync();
        Assert.Equal(1, canal.Assinantes);

        await cancelar.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(async () => await pendente);
        await painel.DisposeAsync();

        Assert.Equal(0, canal.Assinantes);
    }

    [Fact]
    public async Task Painel_lento_perde_os_eventos_mais_antigos()
    {
        using var cancelar = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        await using var painel = canal.AssinarAsync(cancelar.Token).GetAsyncEnumerator(cancelar.Token);
        var primeiro = painel.MoveNextAsync(); // registra o painel
        canal.Publicar(TipoDeEvento.Leitura, 0);
        Assert.True(await primeiro);

        for (var i = 1; i <= 300; i++) canal.Publicar(TipoDeEvento.Leitura, i);

        Assert.True(await painel.MoveNextAsync());
        Assert.Equal(300 - 256 + 1, painel.Current.Data); // a fila guarda os 256 mais recentes
    }

    [Fact]
    public void Publicar_sem_paineis_nao_faz_nada()
    {
        canal.Publicar(TipoDeEvento.Previsao, "ninguém ouvindo");
        Assert.Equal(0, canal.Assinantes);
    }
}
