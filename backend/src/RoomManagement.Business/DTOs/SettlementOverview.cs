using RoomManagement.Domain.Enums;

namespace RoomManagement.Business.DTOs;

public sealed record SettlementOverview(Guid ContractId, ContractStatus ContractStatus,
    short? PeriodYear, byte? PeriodMonth, string Phase, Guid? FinalInvoiceId,
    IReadOnlyList<InvoiceSummaryResult> Invoices, decimal OutstandingAmount, decimal DepositHeld,
    bool HasDraftInvoices, bool HasSettlement, IReadOnlyList<string> AllowedActions,
    IReadOnlyList<string> MissingMonthlyPeriods, decimal CreditToRefund, int PendingPaymentCount,
    IReadOnlyList<SettlementInvoiceBlocker> FinancialBlockers);

public sealed record SettlementInvoiceBlocker(Guid InvoiceId, string InvoiceCode,
    decimal CreditToRefund, int PendingPaymentCount);
