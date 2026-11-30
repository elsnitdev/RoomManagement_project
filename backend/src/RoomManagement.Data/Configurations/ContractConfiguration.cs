using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Data.Configurations;

public sealed class ContractConfiguration : IEntityTypeConfiguration<Contract>
{
    public void Configure(EntityTypeBuilder<Contract> builder)
    {
        builder.ToTable("Contracts", "dbo", table =>
        {
            table.HasCheckConstraint("CK_Contracts_Status", @"(Status IN (N'Draft', N'PendingTenantConfirmation', N'PendingOperatorConfirmation', N'PendingStart', N'PendingCancelSettlement', N'Active', N'Expired', N'Terminated', N'Cancelled', N'PendingMoveOut', N'PendingSettlement'))");
            table.HasCheckConstraint("CK_Contracts_Workflow", @"(Workflow IN (N'LegacyRules', N'Invitation'))");
            table.HasCheckConstraint("CK_Contracts_Dates", @"(EndDate IS NULL OR EndDate >= StartDate)");
            table.HasCheckConstraint("CK_Contracts_Amounts", @"(MonthlyRent >= 0 AND DepositAmount >= 0)");
            table.HasCheckConstraint("CK_Contracts_DueDay", @"(PaymentDueDay IS NULL OR PaymentDueDay BETWEEN 1 AND 31)");
            table.HasCheckConstraint("CK_Contracts_TenancyMode", @"(TenancyMode IN (N'CoTenancy', N'PrimaryTenantWithFamily'))");
        });
        builder.HasKey(e => e.Id).HasName("PK_Contracts");
        builder.Property(e => e.Id).HasColumnType("uniqueidentifier").IsRequired().ValueGeneratedNever();
        builder.Property(e => e.ContractCode).HasColumnType("varchar(50)").IsRequired();
        builder.Property(e => e.RoomId).HasColumnType("uniqueidentifier").IsRequired();
        builder.Property(e => e.StartDate).HasColumnType("date").IsRequired();
        builder.Property(e => e.EndDate).HasColumnType("date");
        builder.Property(e => e.MonthlyRent).HasColumnType("decimal(18,2)").IsRequired();
        builder.Property(e => e.DepositAmount).HasColumnType("decimal(18,2)").IsRequired().HasDefaultValueSql(@"0", "DF_Contracts_Deposit");
        builder.Property(e => e.PaymentDueDay).HasColumnType("tinyint");
        builder.Property(e => e.Status).HasConversion<string>().HasColumnType("nvarchar(40)").IsRequired().HasDefaultValueSql(@"N'Draft'", "DF_Contracts_Status");
        builder.Property(e => e.Workflow).HasConversion<string>().HasColumnType("nvarchar(24)").IsRequired().HasDefaultValueSql(@"N'LegacyRules'", "DF_Contracts_Workflow");
        builder.Property(e => e.TenancyMode).HasConversion<string>().HasColumnType("nvarchar(32)").IsRequired().HasDefaultValueSql(@"N'CoTenancy'");
        builder.Property(e => e.HasContractServices).HasColumnType("bit").IsRequired().HasDefaultValue(false);
        builder.Property(e => e.Note).HasColumnType("nvarchar(1000)");
        builder.Property(e => e.ClosedOn).HasColumnType("date");
        builder.Property(e => e.HandoverOn).HasColumnType("date");
        builder.Property(e => e.ClosureReason).HasColumnType("nvarchar(1000)");
        builder.Property(e => e.ClosedAt).HasColumnType("datetime2(0)");
        builder.Property(e => e.ClosedByUserId).HasColumnType("nvarchar(450)");
        builder.Property(e => e.OfferVersion).HasColumnType("int").IsRequired().HasDefaultValueSql(@"0", "DF_Contracts_OfferVersion");
        builder.Property(e => e.OfferTermsHash).HasColumnType("varchar(128)");
        builder.Property(e => e.OfferSnapshotJson).HasColumnType("nvarchar(max)");
        builder.Property(e => e.OfferRulesVersionId).HasColumnType("uniqueidentifier");
        builder.Property(e => e.OfferSentAt).HasColumnType("datetime2(0)");
        builder.Property(e => e.OfferResponseDeadline).HasColumnType("datetime2");
        builder.Property(e => e.OfferResponseTimedOutAt).HasColumnType("datetime2");
        builder.Property(e => e.OfferSentByUserId).HasColumnType("nvarchar(450)");
        builder.Property(e => e.TenantConfirmedAt).HasColumnType("datetime2(0)");
        builder.Property(e => e.TenantConfirmedByUserId).HasColumnType("nvarchar(450)");
        builder.Property(e => e.TenantConfirmedOfferVersion).HasColumnType("int");
        builder.Property(e => e.TenantConfirmedTermsHash).HasColumnType("varchar(128)");
        builder.Property(e => e.TenantConfirmedRulesVersionId).HasColumnType("uniqueidentifier");
        builder.Property(e => e.TenantRejectedAt).HasColumnType("datetime2(0)");
        builder.Property(e => e.TenantRejectedByUserId).HasColumnType("nvarchar(450)");
        builder.Property(e => e.TenantRejectionReason).HasColumnType("nvarchar(1000)");
        builder.Property(e => e.OperatorConfirmedAt).HasColumnType("datetime2(0)");
        builder.Property(e => e.OperatorConfirmedByUserId).HasColumnType("nvarchar(450)");
        builder.Property(e => e.CreatedAt).HasColumnType("datetime2(0)").IsRequired().HasDefaultValueSql(@"SYSUTCDATETIME()", "DF_Contracts_CreatedAt");
        builder.Property(e => e.UpdatedAt).HasColumnType("datetime2(0)");
        builder.HasOne<Room>().WithMany().HasForeignKey(e => e.RoomId).OnDelete(DeleteBehavior.NoAction).HasConstraintName("FK_Contracts_Rooms");
        builder.HasAlternateKey(e => new { e.Id, e.RoomId }).HasName("UQ_Contracts_Id_Room");
        builder.HasIndex(e => e.ContractCode).HasDatabaseName("UX_Contracts_Code").IsUnique();
        builder.HasIndex(e => e.RoomId).HasDatabaseName("IX_Contracts_ActiveRoom").HasFilter(@"Status = N'Active'");
        builder.HasIndex(e => new { e.RoomId, e.StartDate, e.EndDate }).HasDatabaseName("IX_Contracts_Room_Dates");
    }
}
