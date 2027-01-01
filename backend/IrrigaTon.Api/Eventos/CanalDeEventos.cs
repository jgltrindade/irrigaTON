using System.Net.ServerSentEvents;
using System.Runtime.CompilerServices;
using System.Threading.Channels;

namespace IrrigaTon.Api.Eventos;

/// <summary>Tipos de evento enviados ao painel. O nome vira o "event:" do Server-Sent Events.</summary>
public static class TipoDeEvento
{
    public const string Leitura = "leitura";
    public const string Sensor = "sensor";
    public const string Irrigador = "irrigador";
    public const string Decisao = "decisao";
    public const string Comando = "comando";
    public const string Previsao = "previsao";
    public const string Agendamento = "agendamento";

    /// <summary>A correção de pH de um irrigador mudou de situação. Vem separada do irrigador, porque muda por outros motivos.</summary>
    public const string Correcao = "correcao";

    /// <summary>Setores, aparelhos ou agendamentos foram criados, mudados ou removidos: o painel recarrega a lista.</summary>
    public const string Cadastro = "cadastro";
}

/// <summary>
/// Distribui o que acontece na API para cada painel conectado.
/// Cada painel tem a própria fila: um navegador lento perde os eventos mais antigos, sem atrasar os outros.
/// </summary>
public class CanalDeEventos
{
    private const int TamanhoDaFila = 256;

    private readonly Lock trava = new();
    private readonly List<Channel<SseItem<object>>> assinantes = [];

    public int Assinantes
    {
        get { lock (trava) return assinantes.Count; }
    }

    /// <summary>Publica depois de gravar no banco: o painel nunca vê algo que não foi salvo.</summary>
    public void Publicar(string tipo, object dados)
    {
        var evento = new SseItem<object>(dados, tipo);
        lock (trava)
        {
            foreach (var fila in assinantes) fila.Writer.TryWrite(evento);
        }
    }

    public async IAsyncEnumerable<SseItem<object>> AssinarAsync([EnumeratorCancellation] CancellationToken ct)
    {
        var fila = Channel.CreateBounded<SseItem<object>>(new BoundedChannelOptions(TamanhoDaFila)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true
        });

        lock (trava) assinantes.Add(fila);
        try
        {
            await foreach (var evento in fila.Reader.ReadAllAsync(ct))
                yield return evento;
        }
        finally
        {
            lock (trava) assinantes.Remove(fila);
        }
    }
}
