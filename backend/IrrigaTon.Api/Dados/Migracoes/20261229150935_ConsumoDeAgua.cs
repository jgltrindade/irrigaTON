using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class ConsumoDeAgua : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Cultura",
                table: "solos",
                type: "varchar(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "LimiteDiarioMinutos",
                table: "solos",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "SoloId",
                table: "comandos",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "VazaoLitrosPorMinuto",
                table: "comandos",
                type: "double",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "VazaoLitrosPorMinuto",
                table: "aparelhos",
                type: "double",
                nullable: true);

            // Os comandos de antes ficam com o solo em que o irrigador está hoje, a melhor informação que existe
            migrationBuilder.Sql(
                """
                UPDATE comandos c JOIN aparelhos a ON a.Id = c.IrrigadorId
                SET c.SoloId = a.IrrigadorSoloId;
                """);

            migrationBuilder.CreateIndex(
                name: "IX_comandos_SoloId",
                table: "comandos",
                column: "SoloId");

            migrationBuilder.AddForeignKey(
                name: "FK_comandos_solos_SoloId",
                table: "comandos",
                column: "SoloId",
                principalTable: "solos",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_comandos_solos_SoloId",
                table: "comandos");

            migrationBuilder.DropIndex(
                name: "IX_comandos_SoloId",
                table: "comandos");

            migrationBuilder.DropColumn(
                name: "Cultura",
                table: "solos");

            migrationBuilder.DropColumn(
                name: "LimiteDiarioMinutos",
                table: "solos");

            migrationBuilder.DropColumn(
                name: "SoloId",
                table: "comandos");

            migrationBuilder.DropColumn(
                name: "VazaoLitrosPorMinuto",
                table: "comandos");

            migrationBuilder.DropColumn(
                name: "VazaoLitrosPorMinuto",
                table: "aparelhos");
        }
    }
}
