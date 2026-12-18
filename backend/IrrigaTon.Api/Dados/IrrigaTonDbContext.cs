using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace IrrigaTon.Api.Dados;

public class IrrigaTonDbContext(DbContextOptions<IrrigaTonDbContext> options) : DbContext(options)
{
    public DbSet<Dispositivo> Dispositivos => Set<Dispositivo>();
    public DbSet<Leitura> Leituras => Set<Leitura>();
    public DbSet<Decisao> Decisoes => Set<Decisao>();
    public DbSet<Comando> Comandos => Set<Comando>();

    protected override void ConfigureConventions(ModelConfigurationBuilder config)
    {
        // O MySQL não guarda o fuso. Tudo é gravado em UTC e volta marcado como UTC.
        config.Properties<DateTime>().HaveConversion<UtcConverter>();
    }

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<Dispositivo>(e =>
        {
            e.ToTable("dispositivos");
            e.Property(d => d.Id).HasMaxLength(64);
        });

        model.Entity<Leitura>(e =>
        {
            e.ToTable("leituras");
            e.Property(l => l.MessageId).HasConversion<string>().HasMaxLength(36);
            e.Property(l => l.DispositivoId).HasMaxLength(64);
            e.Property(l => l.MotivoInvalida).HasMaxLength(200);
            e.HasIndex(l => l.MessageId).IsUnique();
            e.HasIndex(l => new { l.DispositivoId, l.MedidaEm });
            e.HasOne<Dispositivo>().WithMany().HasForeignKey(l => l.DispositivoId);
        });

        model.Entity<Decisao>(e =>
        {
            e.ToTable("decisoes");
            e.Property(d => d.DispositivoId).HasMaxLength(64);
            e.Property(d => d.Motivo).HasConversion<string>().HasMaxLength(40);
            e.Property(d => d.Descricao).HasMaxLength(300);
            e.HasIndex(d => new { d.DispositivoId, d.DecididaEm });
            e.HasOne<Dispositivo>().WithMany().HasForeignKey(d => d.DispositivoId);
        });

        model.Entity<Comando>(e =>
        {
            e.ToTable("comandos");
            e.Property(c => c.Id).HasConversion<string>().HasMaxLength(36);
            e.Property(c => c.DispositivoId).HasMaxLength(64);
            e.Property(c => c.Acao).HasConversion<string>().HasMaxLength(20);
            e.Property(c => c.Origem).HasConversion<string>().HasMaxLength(20);
            e.Property(c => c.Erro).HasMaxLength(300);

            // A confirmação do aparelho e o despachante mexem no mesmo comando ao mesmo tempo.
            // Quem gravar por último com o estado velho recebe erro, em vez de sobrescrever.
            e.Property(c => c.Estado).HasConversion<string>().HasMaxLength(20).IsConcurrencyToken();

            e.HasIndex(c => new { c.Estado, c.CriadoEm });
            e.HasIndex(c => new { c.DispositivoId, c.CriadoEm });
            e.HasOne<Dispositivo>().WithMany().HasForeignKey(c => c.DispositivoId);
            e.HasOne(c => c.Decisao).WithMany().HasForeignKey(c => c.DecisaoId);
        });
    }

    private class UtcConverter() : ValueConverter<DateTime, DateTime>(
        d => d.ToUniversalTime(),
        d => DateTime.SpecifyKind(d, DateTimeKind.Utc));
}
