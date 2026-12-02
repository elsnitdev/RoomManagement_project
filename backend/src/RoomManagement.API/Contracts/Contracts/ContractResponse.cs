using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;
using RoomManagement.Business.DTOs;

namespace RoomManagement.API.Contracts.Contracts;

public sealed record ContractResponse(
    Guid Id, string ContractCode, Guid RoomId, DateOnly StartDate, DateOnly? EndDate,
    decimal MonthlyRent, decimal DepositAmount, byte? PaymentDueDay,
    ContractStatus Status, string? Note, Guid? DepositInvoiceId = null, DateOnly? HandoverOn = null,
    ContractTenancyMode TenancyMode = ContractTenancyMode.CoTenancy,
    int OfferVersion = 0, string? OfferTermsHash = null, Guid? OfferRulesVersionId = null,
    DateTime? OfferSentAt = null, DateTime? TenantConfirmedAt = null, string? TenantConfirmedByUserId = null,
    DateTime? OperatorConfirmedAt = null, string? OperatorConfirmedByUserId = null,
    ContractWorkflow Workflow = ContractWorkflow.LegacyRules)
{
    public DateTime? OfferResponseDeadline { get; init; }
    public DateTime? OfferResponseTimedOutAt { get; init; }
    public DateTime? TenantRejectedAt { get; init; }
    public string? TenantRejectionReason { get; init; }

  public static ContractResponse From(Contract c, Guid? depositInvoiceId = null) => new(c.Id, c.ContractCode, c.RoomId,
      c.StartDate, c.EndDate, c.MonthlyRent, c.DepositAmount,
      c.PaymentDueDay, c.Status, c.Note, depositInvoiceId, c.HandoverOn, c.TenancyMode,
      c.OfferVersion, c.OfferTermsHash, c.OfferRulesVersionId, c.OfferSentAt,
      c.TenantConfirmedAt, c.TenantConfirmedByUserId, c.OperatorConfirmedAt, c.OperatorConfirmedByUserId, c.Workflow)
      { OfferResponseDeadline = c.OfferResponseDeadline is { } deadline ? DateTime.SpecifyKind(deadline, DateTimeKind.Utc) : null,
        OfferResponseTimedOutAt = c.OfferResponseTimedOutAt is { } timedOut ? DateTime.SpecifyKind(timedOut, DateTimeKind.Utc) : null,
        TenantRejectedAt = c.TenantRejectedAt, TenantRejectionReason = c.TenantRejectionReason };
}

public sealed record ContractTenantResponse(Guid Id, Guid ContractId, Guid TenantId, DateOnly JoinDate,
    DateOnly? LeaveDate, bool IsContactPerson, ContractTenantRole Role, DateTime? ResidenceApprovedAt,
    string? ResidenceApprovedByUserId, int? InvitationAcceptedOfferVersion = null,
    DateTime? InvitationAcceptedAt = null)
{
  public static ContractTenantResponse From(ContractTenant tenant) =>
      new(tenant.Id, tenant.ContractId, tenant.TenantId, tenant.JoinDate,
          tenant.LeaveDate, tenant.IsContactPerson, tenant.Role, tenant.ResidenceApprovedAt,
          tenant.ResidenceApprovedByUserId, tenant.InvitationAcceptedOfferVersion, tenant.InvitationAcceptedAt);
}

public sealed record ContractDetailResponse(Guid Id, string ContractCode, Guid RoomId, string RoomNumber,
    DateOnly StartDate, DateOnly? EndDate, DateOnly? ClosedOn, string? ClosureReason,
    decimal MonthlyRent, decimal DepositAmount, byte? PaymentDueDay, ContractStatus Status, string? Note,
    IReadOnlyList<ContractTenantInfo> Tenants, decimal OutstandingAmount, decimal DepositHeld, bool HasSettlement,
    bool HasDraftInvoices, int MemberCount, int CurrentOccupantCount,
    IReadOnlyList<MoveOutNoticeResponse> MoveOutNotices, DateOnly? HandoverOn,
    ContractTenancyMode TenancyMode,
    int OfferVersion = 0, string? OfferTermsHash = null, string? OfferSnapshotJson = null,
    Guid? OfferRulesVersionId = null, DateTime? OfferSentAt = null,
    DateTime? TenantConfirmedAt = null, string? TenantConfirmedByUserId = null,
    DateTime? OperatorConfirmedAt = null, string? OperatorConfirmedByUserId = null,
    ContractWorkflow Workflow = ContractWorkflow.LegacyRules)
{
    public DateTime? OfferResponseDeadline { get; init; }
    public DateTime? OfferResponseTimedOutAt { get; init; }
    public DateTime? TenantRejectedAt { get; init; }
    public string? TenantRejectionReason { get; init; }

    public IReadOnlyList<ContractMemberInfo> Members { get; init; } = [];
    public bool CanEditTerms { get; init; }
    public bool CanEditDepositAmount { get; init; } = true;

    public static ContractDetailResponse From(ContractDetail detail)
    {
        var c = detail.Contract;
        return new(c.Id, c.ContractCode, c.RoomId, detail.RoomNumber, c.StartDate, c.EndDate,
            c.ClosedOn, c.ClosureReason, c.MonthlyRent, c.DepositAmount, c.PaymentDueDay,
            c.Status, c.Note, detail.Tenants, detail.OutstandingAmount, detail.DepositHeld, detail.HasSettlement,
            detail.HasDraftInvoices,
            detail.Members.Count(t =>
                (t.LeaveDate == null || t.LeaveDate >= RoomManagement.Business.Services.VietnamDate.Today) &&
                (c.Workflow != ContractWorkflow.Invitation ||
                 c.Status == ContractStatus.Active && c.StartDate <= RoomManagement.Business.Services.VietnamDate.Today &&
                 t.JoinDate <= RoomManagement.Business.Services.VietnamDate.Today &&
                 t.InvitationAcceptedOfferVersion == c.OfferVersion)),
            c.Status == ContractStatus.Active && c.StartDate <= RoomManagement.Business.Services.VietnamDate.Today &&
            (c.EndDate == null || c.EndDate >= RoomManagement.Business.Services.VietnamDate.Today)
                ? (c.Workflow == ContractWorkflow.Invitation
                    ? detail.Members.Count(t => t.JoinDate <= RoomManagement.Business.Services.VietnamDate.Today &&
                        (t.LeaveDate == null || t.LeaveDate >= RoomManagement.Business.Services.VietnamDate.Today) &&
                        t.InvitationAcceptedOfferVersion == c.OfferVersion)
                    : detail.Tenants.Count(t => t.JoinDate <= RoomManagement.Business.Services.VietnamDate.Today &&
                    (t.LeaveDate == null || t.LeaveDate >= RoomManagement.Business.Services.VietnamDate.Today) &&
                    (t.Role == ContractTenantRole.AuthorizedOccupant && t.ResidenceApprovedAt != null ||
                     t.HasConfirmedCommitment ||
                     t.EvidenceStatus == CommitmentEvidenceStatus.LegacyPendingEvidence))) : 0,
            (detail.MoveOutNotices ?? []).Select(MoveOutNoticeResponse.From).ToList(), c.HandoverOn,
            c.TenancyMode,
            c.OfferVersion, c.OfferTermsHash, c.OfferSnapshotJson, c.OfferRulesVersionId, c.OfferSentAt,
            c.TenantConfirmedAt, c.TenantConfirmedByUserId, c.OperatorConfirmedAt, c.OperatorConfirmedByUserId,
            c.Workflow)
        { Members = detail.Members,
        CanEditTerms = detail.CanEditTerms,
        CanEditDepositAmount = detail.CanEditDepositAmount,
        OfferResponseDeadline = c.OfferResponseDeadline is { } deadline ? DateTime.SpecifyKind(deadline, DateTimeKind.Utc) : null,
        OfferResponseTimedOutAt = c.OfferResponseTimedOutAt is { } timedOut ? DateTime.SpecifyKind(timedOut, DateTimeKind.Utc) : null,
        TenantRejectedAt = c.TenantRejectedAt, TenantRejectionReason = c.TenantRejectionReason };
    }
}

public sealed record MemberCommitmentResponse(Guid Id, Guid ContractTenantId,
    CommitmentType CommitmentType, DateOnly? SignedOn, string? SignerName,
    Guid? SignerTenantProfileId, string? SignerRelation, string? TermsSnapshot,
    DateTime? ConfirmedAt, string? ConfirmedByUserId, CommitmentEvidenceStatus EvidenceStatus,
    DateTime? SupersededAt, DateTime CreatedAt)
{
    public static MemberCommitmentResponse From(MemberCommitment c) =>
        new(c.Id, c.ContractTenantId, c.CommitmentType, c.SignedOn, c.SignerName,
            c.SignerTenantProfileId, c.SignerRelation, c.TermsSnapshot,
            c.ConfirmedAt, c.ConfirmedByUserId, c.EvidenceStatus, c.SupersededAt, c.CreatedAt);
}

public sealed record MoveOutNoticeResponse(Guid Id, Guid ContractId, Guid RequestedByTenantId,
    TenantRequestCategory Category, string Title, string Description, TenantRequestStatus Status,
    DateTime RequestedAt, DateTime? ResolvedAt, string? ResolutionNote)
{
    public static MoveOutNoticeResponse From(TenantRequest request) =>
        new(request.Id, request.ContractId, request.RequestedByTenantId, request.Category,
            request.Title, request.Description, request.Status, request.RequestedAt,
            request.ResolvedAt, request.ResolutionNote);
}
