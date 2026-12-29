using System;
using Microsoft.EntityFrameworkCore.Migrations;
using MySql.EntityFrameworkCore.Metadata;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class Solos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "solos",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    Nome = table.Column<string>(type: "varchar(80)", maxLength: 80, nullable: false),
                    SetorId = table.Column<int>(type: "int", nullable: true),
                    CriadoEm = table.Column<DateTime>(type: "datetime(6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_solos", x => x.Id);
                    table.ForeignKey(
                        name: "FK_solos_setores_SetorId",
                        column: x => x.SetorId,
                        principalTable: "setores",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "agendamento_solos",
                columns: table => new
                {
                    AgendamentoId = table.Column<int>(type: "int", nullable: false),
                    SolosId = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_agendamento_solos", x => new { x.AgendamentoId, x.SolosId });
                    table.ForeignKey(
                        name: "FK_agendamento_solos_agendamentos_AgendamentoId",
                        column: x => x.AgendamentoId,
                        principalTable: "agendamentos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_agendamento_solos_solos_SolosId",
                        column: x => x.SolosId,
                        principalTable: "solos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.AddColumn<int>(
                name: "SoloId",
                table: "aparelhos",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "IrrigadorSoloId",
                table: "aparelhos",
                type: "int",
                nullable: true);

            // Só durante a migração: de qual irrigador cada solo veio. Em SQL, porque o provedor não cria
            // colunas de texto que não estão no modelo
            migrationBuilder.Sql("ALTER TABLE solos ADD COLUMN IrrigadorId varchar(64) NULL;");

            // Até aqui, o solo era a área de um irrigador: cada irrigador cadastrado vira um solo com o nome e o setor dele
            migrationBuilder.Sql(
                """
                INSERT INTO solos (Nome, SetorId, IrrigadorId, CriadoEm)
                SELECT IF(Nome = '', Id, Nome), SetorId, Id, CriadoEm
                FROM aparelhos WHERE Tipo = 'Irrigador' AND RemovidoEm IS NULL ORDER BY Id;
                """);

            // O irrigador e os sensores dele passam para esse solo. Um sensor sem irrigador fica sem solo
            migrationBuilder.Sql(
                """
                UPDATE aparelhos a JOIN solos s ON s.IrrigadorId = a.Id SET a.IrrigadorSoloId = s.Id;
                """);

            migrationBuilder.Sql(
                """
                UPDATE aparelhos a JOIN solos s ON s.IrrigadorId = a.IrrigadorId SET a.SoloId = s.Id
                WHERE a.Tipo = 'Sensor' AND a.RemovidoEm IS NULL;
                """);

            // E os agendamentos, que miravam irrigadores, passam a mirar os solos deles
            migrationBuilder.Sql(
                """
                INSERT INTO agendamento_solos (AgendamentoId, SolosId)
                SELECT ai.AgendamentoId, s.Id
                FROM agendamento_irrigadores ai JOIN solos s ON s.IrrigadorId = ai.IrrigadoresId;
                """);

            migrationBuilder.DropColumn(
                name: "IrrigadorId",
                table: "solos");

            migrationBuilder.DropTable(
                name: "agendamento_irrigadores");

            migrationBuilder.DropForeignKey(
                name: "FK_aparelhos_aparelhos_IrrigadorId",
                table: "aparelhos");

            migrationBuilder.DropForeignKey(
                name: "FK_aparelhos_setores_SetorId",
                table: "aparelhos");

            migrationBuilder.DropIndex(
                name: "IX_aparelhos_IrrigadorId",
                table: "aparelhos");

            migrationBuilder.DropIndex(
                name: "IX_aparelhos_SetorId",
                table: "aparelhos");

            migrationBuilder.DropColumn(
                name: "IrrigadorId",
                table: "aparelhos");

            migrationBuilder.DropColumn(
                name: "SetorId",
                table: "aparelhos");

            migrationBuilder.CreateIndex(
                name: "IX_aparelhos_SoloId",
                table: "aparelhos",
                column: "SoloId");

            migrationBuilder.CreateIndex(
                name: "IX_aparelhos_IrrigadorSoloId",
                table: "aparelhos",
                column: "IrrigadorSoloId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_agendamento_solos_SolosId",
                table: "agendamento_solos",
                column: "SolosId");

            migrationBuilder.CreateIndex(
                name: "IX_solos_SetorId",
                table: "solos",
                column: "SetorId");

            migrationBuilder.AddForeignKey(
                name: "FK_aparelhos_solos_IrrigadorSoloId",
                table: "aparelhos",
                column: "IrrigadorSoloId",
                principalTable: "solos",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_aparelhos_solos_SoloId",
                table: "aparelhos",
                column: "SoloId",
                principalTable: "solos",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "agendamento_irrigadores",
                columns: table => new
                {
                    AgendamentoId = table.Column<int>(type: "int", nullable: false),
                    IrrigadoresId = table.Column<string>(type: "varchar(64)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_agendamento_irrigadores", x => new { x.AgendamentoId, x.IrrigadoresId });
                    table.ForeignKey(
                        name: "FK_agendamento_irrigadores_agendamentos_AgendamentoId",
                        column: x => x.AgendamentoId,
                        principalTable: "agendamentos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_agendamento_irrigadores_aparelhos_IrrigadoresId",
                        column: x => x.IrrigadoresId,
                        principalTable: "aparelhos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.AddColumn<int>(
                name: "SetorId",
                table: "aparelhos",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "IrrigadorId",
                table: "aparelhos",
                type: "varchar(64)",
                nullable: true);

            // O setor do solo volta para os aparelhos dele, e os sensores voltam para o irrigador do solo, se houver um
            migrationBuilder.Sql(
                """
                UPDATE aparelhos a JOIN solos s ON s.Id = COALESCE(a.SoloId, a.IrrigadorSoloId) SET a.SetorId = s.SetorId;
                """);

            migrationBuilder.Sql(
                """
                UPDATE aparelhos a JOIN aparelhos i ON i.IrrigadorSoloId = a.SoloId SET a.IrrigadorId = i.Id;
                """);

            migrationBuilder.Sql(
                """
                INSERT INTO agendamento_irrigadores (AgendamentoId, IrrigadoresId)
                SELECT ags.AgendamentoId, i.Id
                FROM agendamento_solos ags JOIN aparelhos i ON i.IrrigadorSoloId = ags.SolosId;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_aparelhos_solos_IrrigadorSoloId",
                table: "aparelhos");

            migrationBuilder.DropForeignKey(
                name: "FK_aparelhos_solos_SoloId",
                table: "aparelhos");

            migrationBuilder.DropTable(
                name: "agendamento_solos");

            migrationBuilder.DropTable(
                name: "solos");

            migrationBuilder.DropIndex(
                name: "IX_aparelhos_IrrigadorSoloId",
                table: "aparelhos");

            migrationBuilder.DropIndex(
                name: "IX_aparelhos_SoloId",
                table: "aparelhos");

            migrationBuilder.DropColumn(
                name: "IrrigadorSoloId",
                table: "aparelhos");

            migrationBuilder.DropColumn(
                name: "SoloId",
                table: "aparelhos");

            migrationBuilder.CreateIndex(
                name: "IX_aparelhos_SetorId",
                table: "aparelhos",
                column: "SetorId");

            migrationBuilder.CreateIndex(
                name: "IX_aparelhos_IrrigadorId",
                table: "aparelhos",
                column: "IrrigadorId");

            migrationBuilder.CreateIndex(
                name: "IX_agendamento_irrigadores_IrrigadoresId",
                table: "agendamento_irrigadores",
                column: "IrrigadoresId");

            migrationBuilder.AddForeignKey(
                name: "FK_aparelhos_aparelhos_IrrigadorId",
                table: "aparelhos",
                column: "IrrigadorId",
                principalTable: "aparelhos",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_aparelhos_setores_SetorId",
                table: "aparelhos",
                column: "SetorId",
                principalTable: "setores",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }
    }
}
