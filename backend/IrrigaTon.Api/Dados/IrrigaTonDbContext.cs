using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace IrrigaTon.Api.Dados;

public class IrrigaTonDbContext(DbContextOptions<IrrigaTonDbContext> options) : DbContext(options)
{
    public DbSet<Setor> Setores => Set<Setor>();
    public DbSet<Solo> Solos => Set<Solo>();
    public DbSet<Aparelho> Aparelhos => Set<Aparelho>();
    public DbSet<Sensor> Sensores => Set<Sensor>();
    public DbSet<Irrigador> Irrigadores => Set<Irrigador>();
    public DbSet<Leitura> Leituras => Set<Leitura>();
    public DbSet<MediaPorHora> MediasPorHora => Set<MediaPorHora>();
    public DbSet<Decisao> Decisoes => Set<Decisao>();
    public DbSet<Comando> Comandos => Set<Comando>();
    public DbSet<Agendamento> Agendamentos => Set<Agendamento>();

    protected override void ConfigureConventions(ModelConfigurationBuilder config)
    {
        // O MySQL não guarda o fuso. Tudo é gravado em UTC e volta marcado como UTC.
        config.Properties<DateTime>().HaveConversion<UtcConverter>();
    }

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<Setor>(e =>
        {
            e.ToTable("setores");
            e.Property(s => s.Nome).HasMaxLength(80);
            e.HasIndex(s => s.Nome).IsUnique();
        });

        model.Entity<Solo>(e =>
        {
            e.ToTable("solos");
            e.Property(s => s.Nome).HasMaxLength(80);
            e.Property(s => s.Cultura).HasMaxLength(40);
            // Excluir um setor deixa os solos dele sem setor
            e.HasOne<Setor>().WithMany().HasForeignKey(s => s.SetorId).OnDelete(DeleteBehavior.SetNull);

            // Na própria tabela. Tudo nulo quer dizer que o solo usa os padrões
            e.OwnsOne(s => s.LimitesDeUmidade, l =>
            {
                l.Property(x => x.Minima).HasColumnName("UmidadeMinima");
                l.Property(x => x.Critica).HasColumnName("UmidadeCritica");
                l.Property(x => x.Maxima).HasColumnName("UmidadeMaxima");
            });
            e.OwnsOne(s => s.FaixaDePh, f =>
            {
                f.Property(x => x.Minimo).HasColumnName("PhMinimo");
                f.Property(x => x.Maximo).HasColumnName("PhMaximo");
            });
            e.OwnsOne(s => s.CorrecaoDePh, c =>
            {
                c.Property(x => x.Tolerancia).HasColumnName("CorrecaoDePhTolerancia");
                c.Property(x => x.MaximoPorDia).HasColumnName("CorrecaoDePhMaximoPorDia");
            });
        });

        // Sensores e irrigadores na mesma tabela, separados pela coluna Tipo
        model.Entity<Aparelho>(e =>
        {
            e.ToTable("aparelhos");
            e.Property(a => a.Id).HasMaxLength(64);
            e.Property(a => a.Nome).HasMaxLength(80);
            e.Property(a => a.Tipo).HasConversion<string>().HasMaxLength(20);
            e.HasDiscriminator(a => a.Tipo)
                .HasValue<Sensor>(TipoDeAparelho.Sensor)
                .HasValue<Irrigador>(TipoDeAparelho.Irrigador);
        });

        model.Entity<Sensor>(e =>
        {
            e.Property(s => s.Mede).HasConversion<string>().HasMaxLength(20);
            // Excluir um solo só solta os aparelhos dele
            e.Property(s => s.SoloId).HasColumnName("SoloId");
            e.HasOne(s => s.Solo).WithMany().HasForeignKey(s => s.SoloId).OnDelete(DeleteBehavior.SetNull);
        });

        model.Entity<Irrigador>(e =>
        {
            // Uma coluna separada da dos sensores, para o índice único valer só entre os irrigadores
            e.Property(i => i.SoloId).HasColumnName("IrrigadorSoloId");
            e.HasIndex(i => i.SoloId).IsUnique();
            e.Property(i => i.CorretorDePh).HasConversion<string>().HasMaxLength(20);
            e.HasOne(i => i.Solo).WithOne().HasForeignKey<Irrigador>(i => i.SoloId).OnDelete(DeleteBehavior.SetNull);
        });

        model.Entity<Leitura>(e =>
        {
            e.ToTable("leituras");
            e.Property(l => l.MessageId).HasConversion<string>().HasMaxLength(36);
            e.Property(l => l.SensorId).HasMaxLength(64);
            e.Property(l => l.MotivoInvalida).HasMaxLength(200);
            e.HasIndex(l => l.MessageId).IsUnique();
            e.HasIndex(l => new { l.SensorId, l.MedidaEm });
            e.HasOne<Sensor>().WithMany().HasForeignKey(l => l.SensorId);
        });

        model.Entity<MediaPorHora>(e =>
        {
            e.ToTable("medias_por_hora");
            e.HasKey(m => new { m.SensorId, m.Mede, m.Hora });
            e.Property(m => m.SensorId).HasMaxLength(64);
            e.Property(m => m.Mede).HasConversion<string>().HasMaxLength(20);
            e.HasOne<Sensor>().WithMany().HasForeignKey(m => m.SensorId);
        });

        model.Entity<Decisao>(e =>
        {
            e.ToTable("decisoes");
            e.Property(d => d.IrrigadorId).HasMaxLength(64);
            e.Property(d => d.Origem).HasConversion<string>().HasMaxLength(20);
            e.Property(d => d.Motivo).HasConversion<string>().HasMaxLength(40);
            e.Property(d => d.Descricao).HasMaxLength(300);
            e.HasIndex(d => new { d.IrrigadorId, d.DecididaEm });
            e.HasIndex(d => d.DecididaEm);
            e.HasOne<Irrigador>().WithMany().HasForeignKey(d => d.IrrigadorId);
            e.HasOne<Agendamento>().WithMany().HasForeignKey(d => d.AgendamentoId).OnDelete(DeleteBehavior.SetNull);
        });

        model.Entity<Comando>(e =>
        {
            e.ToTable("comandos");
            e.Property(c => c.Id).HasConversion<string>().HasMaxLength(36);
            e.Property(c => c.IrrigadorId).HasMaxLength(64);
            e.Property(c => c.Acao).HasConversion<string>().HasMaxLength(20);
            e.Property(c => c.Origem).HasConversion<string>().HasMaxLength(20);
            e.Property(c => c.CorrecaoDePh).HasConversion<string>().HasMaxLength(20);
            e.Property(c => c.Erro).HasMaxLength(300);

            // A confirmação do aparelho e o despachante mexem no mesmo comando ao mesmo tempo.
            // Quem gravar por último com o estado velho recebe erro, em vez de sobrescrever.
            e.Property(c => c.Estado).HasConversion<string>().HasMaxLength(20).IsConcurrencyToken();

            e.HasIndex(c => new { c.Estado, c.CriadoEm });
            e.HasIndex(c => new { c.IrrigadorId, c.CriadoEm });
            e.HasIndex(c => c.CriadoEm);
            e.HasOne<Irrigador>().WithMany().HasForeignKey(c => c.IrrigadorId);
            e.HasOne<Solo>().WithMany().HasForeignKey(c => c.SoloId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne(c => c.Decisao).WithMany().HasForeignKey(c => c.DecisaoId);
        });

        model.Entity<Agendamento>(e =>
        {
            e.ToTable("agendamentos");
            e.Property(a => a.Nome).HasMaxLength(80);
            e.Property(a => a.Tipo).HasConversion<string>().HasMaxLength(20);

            // Listas curtas, guardadas como texto: "06:00,18:30" e "1,2,3,4,5"
            e.Property(a => a.Horarios).HasMaxLength(400).HasConversion(
                new ValueConverter<List<TimeOnly>, string>(
                    l => string.Join(",", l.Select(h => h.ToString("HH:mm", CultureInfo.InvariantCulture))),
                    s => s.Split(',', StringSplitOptions.RemoveEmptyEntries)
                        .Select(h => TimeOnly.ParseExact(h, "HH:mm", CultureInfo.InvariantCulture)).ToList()),
                Comparador<TimeOnly>());
            e.Property(a => a.Dias).HasMaxLength(20).HasConversion(
                new ValueConverter<List<DayOfWeek>, string>(
                    l => string.Join(",", l.Select(d => (int)d)),
                    s => s.Split(',', StringSplitOptions.RemoveEmptyEntries)
                        .Select(d => (DayOfWeek)int.Parse(d, CultureInfo.InvariantCulture)).ToList()),
                Comparador<DayOfWeek>());
            e.Property(a => a.JanelaInicio).HasMaxLength(5).HasConversion(HoraComoTexto);
            e.Property(a => a.JanelaFim).HasMaxLength(5).HasConversion(HoraComoTexto);
            e.HasIndex(a => new { a.Ativo, a.ProximaExecucaoEm });

            e.HasMany(a => a.Solos).WithMany().UsingEntity("agendamento_solos");
            e.HasMany(a => a.Setores).WithMany().UsingEntity("agendamento_setores");
        });
    }

    private static readonly ValueConverter<TimeOnly, string> HoraComoTexto = new(
        h => h.ToString("HH:mm", CultureInfo.InvariantCulture),
        s => TimeOnly.ParseExact(s, "HH:mm", CultureInfo.InvariantCulture));

    private static ValueComparer<List<T>> Comparador<T>() => new(
        (a, b) => a!.SequenceEqual(b!),
        l => l.Aggregate(0, (hash, item) => HashCode.Combine(hash, item!.GetHashCode())),
        l => l.ToList());

    private class UtcConverter() : ValueConverter<DateTime, DateTime>(
        d => d.ToUniversalTime(),
        d => DateTime.SpecifyKind(d, DateTimeKind.Utc));
}
