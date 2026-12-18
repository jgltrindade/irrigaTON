using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class Comandos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "comandos",
                columns: table => new
                {
                    Id = table.Column<string>(type: "varchar(36)", maxLength: 36, nullable: false),
                    DispositivoId = table.Column<string>(type: "varchar(64)", maxLength: 64, nullable: false),
                    Acao = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false),
                    DuracaoSegundos = table.Column<int>(type: "int", nullable: true),
                    Origem = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false),
                    CriadoEm = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    DecisaoId = table.Column<long>(type: "bigint", nullable: true),
                    Estado = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false),
                    Tentativas = table.Column<int>(type: "int", nullable: false),
                    UltimoEnvioEm = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    RespondidoEm = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    Erro = table.Column<string>(type: "varchar(300)", maxLength: 300, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_comandos", x => x.Id);
                    table.ForeignKey(
                        name: "FK_comandos_decisoes_DecisaoId",
                        column: x => x.DecisaoId,
                        principalTable: "decisoes",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_comandos_dispositivos_DispositivoId",
                        column: x => x.DispositivoId,
                        principalTable: "dispositivos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_comandos_DecisaoId",
                table: "comandos",
                column: "DecisaoId");

            migrationBuilder.CreateIndex(
                name: "IX_comandos_DispositivoId_CriadoEm",
                table: "comandos",
                columns: new[] { "DispositivoId", "CriadoEm" });

            migrationBuilder.CreateIndex(
                name: "IX_comandos_Estado_CriadoEm",
                table: "comandos",
                columns: new[] { "Estado", "CriadoEm" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "comandos");
        }
    }
}
