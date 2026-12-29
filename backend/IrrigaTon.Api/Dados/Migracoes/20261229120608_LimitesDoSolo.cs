using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class LimitesDoSolo : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<double>(
                name: "PhMaximo",
                table: "solos",
                type: "double",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "PhMinimo",
                table: "solos",
                type: "double",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "UmidadeCritica",
                table: "solos",
                type: "double",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "UmidadeMaxima",
                table: "solos",
                type: "double",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "UmidadeMinima",
                table: "solos",
                type: "double",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PhMaximo",
                table: "solos");

            migrationBuilder.DropColumn(
                name: "PhMinimo",
                table: "solos");

            migrationBuilder.DropColumn(
                name: "UmidadeCritica",
                table: "solos");

            migrationBuilder.DropColumn(
                name: "UmidadeMaxima",
                table: "solos");

            migrationBuilder.DropColumn(
                name: "UmidadeMinima",
                table: "solos");
        }
    }
}
