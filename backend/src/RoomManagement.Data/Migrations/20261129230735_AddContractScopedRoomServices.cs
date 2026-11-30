using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RoomManagement.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddContractScopedRoomServices : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "UX_RoomServices_Open",
                schema: "dbo",
                table: "RoomServices");

            migrationBuilder.DropIndex(
                name: "UX_RoomServices_Start",
                schema: "dbo",
                table: "RoomServices");

            migrationBuilder.AddColumn<Guid>(
                name: "ContractId",
                schema: "dbo",
                table: "RoomServices",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "HasContractServices",
                schema: "dbo",
                table: "Contracts",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "IX_RoomServices_ContractId",
                schema: "dbo",
                table: "RoomServices",
                column: "ContractId");

            migrationBuilder.CreateIndex(
                name: "IX_RoomServices_ContractId_RoomId",
                schema: "dbo",
                table: "RoomServices",
                columns: new[] { "ContractId", "RoomId" });

            migrationBuilder.CreateIndex(
                name: "UX_RoomServices_Open",
                schema: "dbo",
                table: "RoomServices",
                columns: new[] { "RoomId", "ContractId", "ServiceId" },
                unique: true,
                filter: "EndDate IS NULL");

            migrationBuilder.CreateIndex(
                name: "UX_RoomServices_Start",
                schema: "dbo",
                table: "RoomServices",
                columns: new[] { "RoomId", "ContractId", "ServiceId", "StartDate" },
                unique: true,
                filter: "[ContractId] IS NOT NULL");

            migrationBuilder.AddForeignKey(
                name: "FK_RoomServices_ContractRoom",
                schema: "dbo",
                table: "RoomServices",
                columns: new[] { "ContractId", "RoomId" },
                principalSchema: "dbo",
                principalTable: "Contracts",
                principalColumns: new[] { "Id", "RoomId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_RoomServices_ContractRoom",
                schema: "dbo",
                table: "RoomServices");

            migrationBuilder.DropIndex(
                name: "IX_RoomServices_ContractId",
                schema: "dbo",
                table: "RoomServices");

            migrationBuilder.DropIndex(
                name: "IX_RoomServices_ContractId_RoomId",
                schema: "dbo",
                table: "RoomServices");

            migrationBuilder.DropIndex(
                name: "UX_RoomServices_Open",
                schema: "dbo",
                table: "RoomServices");

            migrationBuilder.DropIndex(
                name: "UX_RoomServices_Start",
                schema: "dbo",
                table: "RoomServices");

            migrationBuilder.DropColumn(
                name: "ContractId",
                schema: "dbo",
                table: "RoomServices");

            migrationBuilder.DropColumn(
                name: "HasContractServices",
                schema: "dbo",
                table: "Contracts");

            migrationBuilder.CreateIndex(
                name: "UX_RoomServices_Open",
                schema: "dbo",
                table: "RoomServices",
                columns: new[] { "RoomId", "ServiceId" },
                unique: true,
                filter: "EndDate IS NULL");

            migrationBuilder.CreateIndex(
                name: "UX_RoomServices_Start",
                schema: "dbo",
                table: "RoomServices",
                columns: new[] { "RoomId", "ServiceId", "StartDate" },
                unique: true);
        }
    }
}
