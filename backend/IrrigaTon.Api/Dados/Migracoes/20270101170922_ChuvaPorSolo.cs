using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class ChuvaPorSolo : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Até aqui, a chuva adiava a rega de todos os solos: os que já existem continuam assim
            migrationBuilder.AddColumn<bool>(
                name: "ConsideraChuva",
                table: "solos",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ConsideraChuva",
                table: "solos");
        }
    }
}
