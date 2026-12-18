using System;
using Microsoft.EntityFrameworkCore.Migrations;
using MySql.EntityFrameworkCore.Metadata;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class Decisoes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "decisoes",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    DispositivoId = table.Column<string>(type: "varchar(64)", maxLength: 64, nullable: false),
                    DecididaEm = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    Regar = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    Motivo = table.Column<string>(type: "varchar(40)", maxLength: 40, nullable: false),
                    Descricao = table.Column<string>(type: "varchar(300)", maxLength: 300, nullable: false),
                    DuracaoSegundos = table.Column<int>(type: "int", nullable: true),
                    UmidadeSolo = table.Column<double>(type: "double", nullable: true),
                    ChuvaPrevistaMm = table.Column<double>(type: "double", nullable: true),
                    ProbabilidadeDeChuva = table.Column<int>(type: "int", nullable: true),
                    PrevisaoConsultadaEm = table.Column<DateTime>(type: "datetime(6)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_decisoes", x => x.Id);
                    table.ForeignKey(
                        name: "FK_decisoes_dispositivos_DispositivoId",
                        column: x => x.DispositivoId,
                        principalTable: "dispositivos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_decisoes_DispositivoId_DecididaEm",
                table: "decisoes",
                columns: new[] { "DispositivoId", "DecididaEm" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "decisoes");
        }
    }
}
