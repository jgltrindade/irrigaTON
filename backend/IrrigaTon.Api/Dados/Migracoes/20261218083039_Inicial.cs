using System;
using Microsoft.EntityFrameworkCore.Migrations;
using MySql.EntityFrameworkCore.Metadata;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class Inicial : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterDatabase()
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "dispositivos",
                columns: table => new
                {
                    Id = table.Column<string>(type: "varchar(64)", maxLength: 64, nullable: false),
                    Online = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    CriadoEm = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    UltimaLeituraEm = table.Column<DateTime>(type: "datetime(6)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dispositivos", x => x.Id);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "leituras",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    MessageId = table.Column<string>(type: "varchar(36)", maxLength: 36, nullable: false),
                    DispositivoId = table.Column<string>(type: "varchar(64)", maxLength: 64, nullable: false),
                    MedidaEm = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    RecebidaEm = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    UmidadeSolo = table.Column<double>(type: "double", nullable: false),
                    Temperatura = table.Column<double>(type: "double", nullable: false),
                    BombaLigada = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    MotivoInvalida = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_leituras", x => x.Id);
                    table.ForeignKey(
                        name: "FK_leituras_dispositivos_DispositivoId",
                        column: x => x.DispositivoId,
                        principalTable: "dispositivos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_leituras_DispositivoId_MedidaEm",
                table: "leituras",
                columns: new[] { "DispositivoId", "MedidaEm" });

            migrationBuilder.CreateIndex(
                name: "IX_leituras_MessageId",
                table: "leituras",
                column: "MessageId",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "leituras");

            migrationBuilder.DropTable(
                name: "dispositivos");
        }
    }
}
