using System;
using Microsoft.EntityFrameworkCore.Migrations;
using MySql.EntityFrameworkCore.Metadata;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class Fazenda : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // O modelo antigo tinha um "vaso" que era sensor e bomba ao mesmo tempo; o novo separa os dois.
            // As leituras, decisões e comandos antigos não têm para onde ir, então são descartados
            // (eram dados do simulador). Os aparelhos novos se cadastram sozinhos quando se conectam.
            migrationBuilder.Sql("DELETE FROM comandos; DELETE FROM decisoes; DELETE FROM leituras;");

            migrationBuilder.DropForeignKey(
                name: "FK_comandos_dispositivos_DispositivoId",
                table: "comandos");

            migrationBuilder.DropForeignKey(
                name: "FK_decisoes_dispositivos_DispositivoId",
                table: "decisoes");

            migrationBuilder.DropForeignKey(
                name: "FK_leituras_dispositivos_DispositivoId",
                table: "leituras");

            migrationBuilder.DropTable(
                name: "dispositivos");

            migrationBuilder.DropColumn(
                name: "BombaLigada",
                table: "leituras");

            migrationBuilder.RenameColumn(
                name: "DispositivoId",
                table: "leituras",
                newName: "SensorId");

            migrationBuilder.RenameIndex(
                name: "IX_leituras_DispositivoId_MedidaEm",
                table: "leituras",
                newName: "IX_leituras_SensorId_MedidaEm");

            migrationBuilder.RenameColumn(
                name: "DispositivoId",
                table: "decisoes",
                newName: "IrrigadorId");

            migrationBuilder.RenameIndex(
                name: "IX_decisoes_DispositivoId_DecididaEm",
                table: "decisoes",
                newName: "IX_decisoes_IrrigadorId_DecididaEm");

            migrationBuilder.RenameColumn(
                name: "DispositivoId",
                table: "comandos",
                newName: "IrrigadorId");

            migrationBuilder.RenameIndex(
                name: "IX_comandos_DispositivoId_CriadoEm",
                table: "comandos",
                newName: "IX_comandos_IrrigadorId_CriadoEm");

            migrationBuilder.AddColumn<int>(
                name: "AgendamentoId",
                table: "decisoes",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Origem",
                table: "decisoes",
                type: "varchar(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<int>(
                name: "SensoresUsados",
                table: "decisoes",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.CreateTable(
                name: "agendamentos",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    Nome = table.Column<string>(type: "varchar(80)", maxLength: 80, nullable: false),
                    Ativo = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    Tipo = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false),
                    Horarios = table.Column<string>(type: "varchar(400)", maxLength: 400, nullable: false),
                    IntervaloMinutos = table.Column<int>(type: "int", nullable: true),
                    JanelaInicio = table.Column<string>(type: "varchar(5)", maxLength: 5, nullable: true),
                    JanelaFim = table.Column<string>(type: "varchar(5)", maxLength: 5, nullable: true),
                    Dias = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false),
                    DuracaoSegundos = table.Column<int>(type: "int", nullable: false),
                    PularSeNaoPrecisar = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    CriadoEm = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    UltimaExecucaoEm = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    ProximaExecucaoEm = table.Column<DateTime>(type: "datetime(6)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_agendamentos", x => x.Id);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "setores",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySQL:ValueGenerationStrategy", MySQLValueGenerationStrategy.IdentityColumn),
                    Nome = table.Column<string>(type: "varchar(80)", maxLength: 80, nullable: false),
                    CriadoEm = table.Column<DateTime>(type: "datetime(6)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_setores", x => x.Id);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "agendamento_setores",
                columns: table => new
                {
                    AgendamentoId = table.Column<int>(type: "int", nullable: false),
                    SetoresId = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_agendamento_setores", x => new { x.AgendamentoId, x.SetoresId });
                    table.ForeignKey(
                        name: "FK_agendamento_setores_agendamentos_AgendamentoId",
                        column: x => x.AgendamentoId,
                        principalTable: "agendamentos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_agendamento_setores_setores_SetoresId",
                        column: x => x.SetoresId,
                        principalTable: "setores",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "aparelhos",
                columns: table => new
                {
                    Id = table.Column<string>(type: "varchar(64)", maxLength: 64, nullable: false),
                    Tipo = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false),
                    Nome = table.Column<string>(type: "varchar(80)", maxLength: 80, nullable: false),
                    SetorId = table.Column<int>(type: "int", nullable: true),
                    Online = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    CriadoEm = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    RemovidoEm = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    Ligado = table.Column<bool>(type: "tinyint(1)", nullable: true),
                    DesligaEm = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    EstadoInformadoEm = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    RegaAutomatica = table.Column<bool>(type: "tinyint(1)", nullable: true),
                    IrrigadorId = table.Column<string>(type: "varchar(64)", nullable: true),
                    UltimaLeituraEm = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    UltimaUmidade = table.Column<double>(type: "double", nullable: true),
                    UltimaTemperatura = table.Column<double>(type: "double", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_aparelhos", x => x.Id);
                    table.ForeignKey(
                        name: "FK_aparelhos_aparelhos_IrrigadorId",
                        column: x => x.IrrigadorId,
                        principalTable: "aparelhos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_aparelhos_setores_SetorId",
                        column: x => x.SetorId,
                        principalTable: "setores",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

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

            migrationBuilder.CreateIndex(
                name: "IX_decisoes_AgendamentoId",
                table: "decisoes",
                column: "AgendamentoId");

            migrationBuilder.CreateIndex(
                name: "IX_decisoes_DecididaEm",
                table: "decisoes",
                column: "DecididaEm");

            migrationBuilder.CreateIndex(
                name: "IX_comandos_CriadoEm",
                table: "comandos",
                column: "CriadoEm");

            migrationBuilder.CreateIndex(
                name: "IX_agendamento_irrigadores_IrrigadoresId",
                table: "agendamento_irrigadores",
                column: "IrrigadoresId");

            migrationBuilder.CreateIndex(
                name: "IX_agendamento_setores_SetoresId",
                table: "agendamento_setores",
                column: "SetoresId");

            migrationBuilder.CreateIndex(
                name: "IX_agendamentos_Ativo_ProximaExecucaoEm",
                table: "agendamentos",
                columns: new[] { "Ativo", "ProximaExecucaoEm" });

            migrationBuilder.CreateIndex(
                name: "IX_aparelhos_IrrigadorId",
                table: "aparelhos",
                column: "IrrigadorId");

            migrationBuilder.CreateIndex(
                name: "IX_aparelhos_SetorId",
                table: "aparelhos",
                column: "SetorId");

            migrationBuilder.CreateIndex(
                name: "IX_setores_Nome",
                table: "setores",
                column: "Nome",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_comandos_aparelhos_IrrigadorId",
                table: "comandos",
                column: "IrrigadorId",
                principalTable: "aparelhos",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_decisoes_agendamentos_AgendamentoId",
                table: "decisoes",
                column: "AgendamentoId",
                principalTable: "agendamentos",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_decisoes_aparelhos_IrrigadorId",
                table: "decisoes",
                column: "IrrigadorId",
                principalTable: "aparelhos",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_leituras_aparelhos_SensorId",
                table: "leituras",
                column: "SensorId",
                principalTable: "aparelhos",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_comandos_aparelhos_IrrigadorId",
                table: "comandos");

            migrationBuilder.DropForeignKey(
                name: "FK_decisoes_agendamentos_AgendamentoId",
                table: "decisoes");

            migrationBuilder.DropForeignKey(
                name: "FK_decisoes_aparelhos_IrrigadorId",
                table: "decisoes");

            migrationBuilder.DropForeignKey(
                name: "FK_leituras_aparelhos_SensorId",
                table: "leituras");

            migrationBuilder.DropTable(
                name: "agendamento_irrigadores");

            migrationBuilder.DropTable(
                name: "agendamento_setores");

            migrationBuilder.DropTable(
                name: "aparelhos");

            migrationBuilder.DropTable(
                name: "agendamentos");

            migrationBuilder.DropTable(
                name: "setores");

            migrationBuilder.DropIndex(
                name: "IX_decisoes_AgendamentoId",
                table: "decisoes");

            migrationBuilder.DropIndex(
                name: "IX_decisoes_DecididaEm",
                table: "decisoes");

            migrationBuilder.DropIndex(
                name: "IX_comandos_CriadoEm",
                table: "comandos");

            migrationBuilder.DropColumn(
                name: "AgendamentoId",
                table: "decisoes");

            migrationBuilder.DropColumn(
                name: "Origem",
                table: "decisoes");

            migrationBuilder.DropColumn(
                name: "SensoresUsados",
                table: "decisoes");

            migrationBuilder.RenameColumn(
                name: "SensorId",
                table: "leituras",
                newName: "DispositivoId");

            migrationBuilder.RenameIndex(
                name: "IX_leituras_SensorId_MedidaEm",
                table: "leituras",
                newName: "IX_leituras_DispositivoId_MedidaEm");

            migrationBuilder.RenameColumn(
                name: "IrrigadorId",
                table: "decisoes",
                newName: "DispositivoId");

            migrationBuilder.RenameIndex(
                name: "IX_decisoes_IrrigadorId_DecididaEm",
                table: "decisoes",
                newName: "IX_decisoes_DispositivoId_DecididaEm");

            migrationBuilder.RenameColumn(
                name: "IrrigadorId",
                table: "comandos",
                newName: "DispositivoId");

            migrationBuilder.RenameIndex(
                name: "IX_comandos_IrrigadorId_CriadoEm",
                table: "comandos",
                newName: "IX_comandos_DispositivoId_CriadoEm");

            migrationBuilder.AddColumn<bool>(
                name: "BombaLigada",
                table: "leituras",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "dispositivos",
                columns: table => new
                {
                    Id = table.Column<string>(type: "varchar(64)", maxLength: 64, nullable: false),
                    CriadoEm = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    Online = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    UltimaLeituraEm = table.Column<DateTime>(type: "datetime(6)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dispositivos", x => x.Id);
                })
                .Annotation("MySQL:Charset", "utf8mb4");

            migrationBuilder.AddForeignKey(
                name: "FK_comandos_dispositivos_DispositivoId",
                table: "comandos",
                column: "DispositivoId",
                principalTable: "dispositivos",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_decisoes_dispositivos_DispositivoId",
                table: "decisoes",
                column: "DispositivoId",
                principalTable: "dispositivos",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_leituras_dispositivos_DispositivoId",
                table: "leituras",
                column: "DispositivoId",
                principalTable: "dispositivos",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
