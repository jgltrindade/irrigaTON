using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IrrigaTon.Api.Dados.Migracoes
{
    /// <inheritdoc />
    public partial class MediasPorHora : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "medias_por_hora",
                columns: table => new
                {
                    SensorId = table.Column<string>(type: "varchar(64)", maxLength: 64, nullable: false),
                    Mede = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false),
                    Hora = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    Media = table.Column<double>(type: "double", nullable: false),
                    Minimo = table.Column<double>(type: "double", nullable: false),
                    Maximo = table.Column<double>(type: "double", nullable: false),
                    Leituras = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_medias_por_hora", x => new { x.SensorId, x.Mede, x.Hora });
                    table.ForeignKey(
                        name: "FK_medias_por_hora_aparelhos_SensorId",
                        column: x => x.SensorId,
                        principalTable: "aparelhos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySQL:Charset", "utf8mb4");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "medias_por_hora");
        }
    }
}
