using RoomManagement.Business.DTOs;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Business.Interfaces;

public interface IInvoiceStore
{
    Task<IReadOnlyList<MonthlyBillingCandidate>> ListMonthlyCandidatesAsync(
        Guid propertyId, string ownerId, short year, byte month, CancellationToken ct);
    /// <summary>Tìm hợp đồng trong khu trọ đang hoạt động của chủ trọ.</summary>
    Task<Contract?> GetOwnedContractAsync(Guid propertyId, Guid contractId, string ownerId, CancellationToken ct);
    /// <summary>Tìm hợp đồng thuộc chủ trọ theo mã hợp đồng.</summary>
    Task<Contract?> GetOwnedContractByIdAsync(Guid contractId, string ownerId, CancellationToken ct);
    Task<Invoice?> GetOwnedDepositAsync(Guid contractId, string ownerId, CancellationToken ct);
    Task<Invoice?> GetOwnedBySettlementKeyAsync(Guid contractId, string key, string ownerId, CancellationToken ct);
    Task<Invoice?> GetOwnedBySettlementFingerprintAsync(Guid contractId, string fingerprint, string ownerId, CancellationToken ct);
    Task<IReadOnlyList<InvoiceSummaryResult>> ListForContractAsync(Guid contractId, CancellationToken ct);
    /// <summary>Lấy danh sách hóa đơn của chủ trọ theo bộ lọc và phân trang.</summary>
    Task<(IReadOnlyList<InvoiceSummaryResult> Items, long Total)> ListOwnedAsync(
        Guid propertyId, string ownerId, InvoiceFilter filter, CancellationToken ct);
    /// <summary>Lấy danh sách hóa đơn được phát hành cho người thuê theo bộ lọc.</summary>
    Task<(IReadOnlyList<InvoiceSummaryResult> Items, long Total)> ListTenantAsync(
        string tenantUserId, InvoiceFilter filter, CancellationToken ct);
    /// <summary>Lấy chi tiết hóa đơn thuộc quyền sở hữu của chủ trọ.</summary>
    Task<InvoiceDetailResult?> GetOwnedDetailAsync(Guid invoiceId, string ownerId, CancellationToken ct);
    /// <summary>Lấy chi tiết hóa đơn mà người thuê được xem.</summary>
    Task<InvoiceDetailResult?> GetTenantDetailAsync(Guid invoiceId, string tenantUserId, CancellationToken ct);
    Task<Property?> GetTenantPaymentPropertyAsync(Guid invoiceId, string tenantUserId, CancellationToken ct);
    Task<bool> CanTenantDeclarePaymentAsync(Guid invoiceId, string tenantUserId, DateOnly today, CancellationToken ct);
    /// <summary>Tạo hóa đơn nháp cùng các dòng tiền sau khi kiểm tra dữ liệu.</summary>
    Task<Invoice> CreateDraftAsync(Invoice invoice, IReadOnlyList<InvoiceItem> items,
        string ownerId, CancellationToken ct);
    Task<Invoice> CreateMonthlyDraftAsync(Guid roomId, string ownerId,
        Func<Task<(Invoice Invoice, IReadOnlyList<InvoiceItem> Items)>> calculate, CancellationToken ct);
    /// <summary>Phát hành hóa đơn nháp sau khi kiểm tra điều kiện phát hành.</summary>
    Task<Invoice> IssueAsync(Guid invoiceId, string ownerId, CancellationToken ct, string? expectedVersion = null,
        Guid? monthlyPropertyId = null, short? year = null, byte? month = null);
    /// <summary>Hủy hóa đơn nếu chưa phát sinh giao dịch tài chính.</summary>
    Task<Invoice> CancelAsync(Guid invoiceId, string ownerId, CancellationToken ct);
    Task<InvoiceAttention> AttentionAsync(Guid propertyId, string ownerId, CancellationToken ct);
    Task<MonthlyRevenueResult> GetMonthlyRevenueAsync(Guid propertyId, string ownerId, short year, byte month, CancellationToken ct);
    Task<Invoice> ReplaceDraftItemsAsync(Guid invoiceId, string ownerId,
        IReadOnlyList<EditableInvoiceItem> items, CancellationToken ct);
    Task<InvoiceAdjustment> AddAdjustmentAsync(Guid invoiceId, string ownerId,
        InvoiceAdjustmentInput input, CancellationToken ct, string? actorUserId = null);
    Task<IReadOnlyList<InvoiceAdjustment>> ListAdjustmentsAsync(Guid invoiceId,
        string ownerId, CancellationToken ct);
}
