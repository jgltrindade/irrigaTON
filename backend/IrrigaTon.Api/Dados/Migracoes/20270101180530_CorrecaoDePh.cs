using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class CorrecaoDePh : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CorrecaoDePhMaximoPorDia",
                table: "solos",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "CorrecaoDePhTolerancia",
                table: "solos",
                type: "double",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "CorrecaoConfirmada",
                table: "comandos",
                type: "tinyint(1)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CorrecaoDePh",
                table: "comandos",
                type: "varchar(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CorretorDePh",
                table: "aparelhos",
                type: "varchar(20)",
                maxLength: 20,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CorrecaoDePhMaximoPorDia",
                table: "solos");

            migrationBuilder.DropColumn(
                name: "CorrecaoDePhTolerancia",
                table: "solos");

            migrationBuilder.DropColumn(
                name: "CorrecaoConfirmada",
                table: "comandos");

            migrationBuilder.DropColumn(
                name: "CorrecaoDePh",
                table: "comandos");

            migrationBuilder.DropColumn(
                name: "CorretorDePh",
                table: "aparelhos");
        }
    }
}
