using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace RoomManagement.Data.Migrations;

[DbContext(typeof(RoomManagementDbContext))]
[Migration("20261129090000_RemoveOfferSilenceApproval")]
public sealed class RemoveOfferSilenceApproval : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            UPDATE dbo.Contracts
            SET Status = N'PendingTenantConfirmation',
                OfferResponseDeadline = NULL,
                OfferResponseTimedOutAt = NULL,
                UpdatedAt = SYSUTCDATETIME()
            WHERE Status = N'PendingOperatorConfirmation'
              AND OfferResponseTimedOutAt IS NOT NULL
              AND (TenantConfirmedAt IS NULL OR TenantConfirmedOfferVersion IS NULL
                   OR TenantConfirmedOfferVersion <> OfferVersion OR TenantConfirmedTermsHash IS NULL
                   OR TenantConfirmedTermsHash <> OfferTermsHash);

            UPDATE dbo.Contracts
            SET OfferResponseDeadline = NULL
            WHERE Status IN (N'PendingTenantConfirmation', N'PendingOperatorConfirmation')
              AND OfferResponseDeadline IS NOT NULL;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Historical offer events are retained. A rollback cannot safely infer a new response deadline.
    }
}
