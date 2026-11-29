using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;

namespace RoomManagement.Data;

internal static class InvoiceAccessQueries
{
    internal const string SettlementSource = "EarlyExitSettlement";

    /// <summary>Hóa đơn thuộc khu trọ của chủ trọ.</summary>
    internal static IQueryable<Invoice> OwnedInvoices(RoomManagementDbContext db, string ownerId) =>
        from invoice in db.Invoices
        join room in db.Rooms on invoice.RoomId equals room.Id
        join property in db.Properties on room.PropertyId equals property.Id
        where property.OwnerUserId == ownerId
        select invoice;

    /// <summary>Hóa đơn đã phát hành thuộc hợp đồng mà tài khoản người thuê tham gia.</summary>
    internal static IQueryable<Invoice> TenantInvoices(RoomManagementDbContext db, string tenantUserId) =>
        db.Invoices.Where(invoice => invoice.Status == InvoiceStatus.Issued &&
            Recipients(db).Any(recipient => recipient.InvoiceId == invoice.Id && recipient.UserId == tenantUserId));

    internal static IQueryable<ContractTenant> CurrentDepositMembers(RoomManagementDbContext db,
        string tenantUserId, DateOnly today) =>
        from link in db.ContractTenants
        join contract in db.Contracts on link.ContractId equals contract.Id
        join profile in db.TenantProfiles on link.TenantId equals profile.Id
        where profile.UserId == tenantUserId &&
            (link.LeaveDate == null || link.LeaveDate >= today) &&
            contract.Status != ContractStatus.PendingTenantConfirmation &&
            contract.Status != ContractStatus.Cancelled &&
            (contract.Workflow != ContractWorkflow.Invitation ||
             (contract.OfferVersion > 0 && link.InvitationAcceptedOfferVersion == contract.OfferVersion))
        select link;

    internal static IQueryable<InvoiceRecipient> Recipients(RoomManagementDbContext db) =>
        from invoice in db.Invoices
        join contract in db.Contracts on invoice.ContractId equals contract.Id
        join link in db.ContractTenants on invoice.ContractId equals link.ContractId
        join profile in db.TenantProfiles on link.TenantId equals profile.Id
        let liabilityDate = invoice.CreationSource == SettlementSource &&
                            (invoice.InvoiceType == InvoiceType.Damage || invoice.InvoiceType == InvoiceType.Other)
            ? contract.HandoverOn ?? invoice.IssueDate
            : invoice.IssueDate
        where profile.UserId != null &&
            contract.Status != ContractStatus.PendingTenantConfirmation &&
            contract.Status != ContractStatus.Cancelled &&
            (contract.Workflow != ContractWorkflow.Invitation ||
             (contract.OfferVersion > 0 && link.InvitationAcceptedOfferVersion == contract.OfferVersion)) &&
            (invoice.InvoiceType == InvoiceType.Deposit ||
             (invoice.InvoiceType == InvoiceType.Monthly
                ? invoice.BillingYear != null && invoice.BillingMonth != null &&
                  (link.JoinDate.Year < invoice.BillingYear ||
                   link.JoinDate.Year == invoice.BillingYear && link.JoinDate.Month <= invoice.BillingMonth) &&
                  (link.LeaveDate == null || link.LeaveDate.Value.Year > invoice.BillingYear ||
                   link.LeaveDate.Value.Year == invoice.BillingYear && link.LeaveDate.Value.Month >= invoice.BillingMonth)
                : link.JoinDate <= liabilityDate && (link.LeaveDate == null || link.LeaveDate >= liabilityDate)))
        select new InvoiceRecipient { InvoiceId = invoice.Id, UserId = profile.UserId! };

    internal sealed class InvoiceRecipient
    {
        public Guid InvoiceId { get; init; }
        public required string UserId { get; init; }
    }
}
