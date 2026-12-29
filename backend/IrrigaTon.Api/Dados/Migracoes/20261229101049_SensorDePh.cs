using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class SensorDePh : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterColumn<double>(
                name: "UmidadeSolo",
                table: "leituras",
                type: "double",
                nullable: true,
                oldClrType: typeof(double),
                oldType: "double");

            migrationBuilder.AddColumn<double>(
                name: "Ph",
                table: "leituras",
                type: "double",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Mede",
                table: "aparelhos",
                type: "varchar(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "UltimoPh",
                table: "aparelhos",
                type: "double",
                nullable: true);

            // Até aqui, todo sensor era de umidade
            migrationBuilder.Sql("UPDATE aparelhos SET Mede = 'Umidade' WHERE Tipo = 'Sensor';");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Sem a coluna Ph, as leituras de pH não têm mais o que guardar, e a umidade delas não pode virar zero
            migrationBuilder.Sql("DELETE FROM leituras WHERE UmidadeSolo IS NULL;");

            migrationBuilder.DropColumn(
                name: "Ph",
                table: "leituras");

            migrationBuilder.DropColumn(
                name: "Mede",
                table: "aparelhos");

            migrationBuilder.DropColumn(
                name: "UltimoPh",
                table: "aparelhos");

            migrationBuilder.AlterColumn<double>(
                name: "UmidadeSolo",
                table: "leituras",
                type: "double",
                nullable: false,
                defaultValue: 0.0,
                oldClrType: typeof(double),
                oldType: "double",
                oldNullable: true);
        }
    }
}
