using ListList.Data.Models;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ListList.Data.Migrations;

[DbContext(typeof(ListListContext))]
[Migration("20261206000000_AddNodeChecklist")]
public partial class AddNodeChecklist : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<bool>(
            name: "Checklist",
            table: "Node",
            type: "bit",
            nullable: false,
            defaultValue: false);

        migrationBuilder.Sql(
            "UPDATE [Node] SET [Checklist] = [Partition].[Checklist] " +
            "FROM [Node] INNER JOIN [Partition] " +
            "ON [Node].[PartitionId] = [Partition].[Id];");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(
            name: "Checklist",
            table: "Node");
    }
}