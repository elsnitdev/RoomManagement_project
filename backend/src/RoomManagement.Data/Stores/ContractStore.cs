using Microsoft.Data.SqlClient;
using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Business.DTOs;
using RoomManagement.Domain;
using RoomManagement.Domain.Constants;
using RoomManagement.Business.Errors;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;
using RoomManagement.Business.Services;

namespace RoomManagement.Data;

public sealed class ContractStore : IContractStore
{
  private readonly RoomManagementDbContext _db;
  public ContractStore(RoomManagementDbContext db)
  {
    _db = db;
  }
  // các query thuộc contract thuộc landlord sẽ đi qua phần này 
  //Owned – Lọc các hợp đồng thuộc quyền sở hữu của chủ trọ.
  /// <summary>Tạo truy vấn hợp đồng thuộc khu trọ của chủ trọ.</summary>
  private IQueryable<Contract> Owned(Guid propertyId, string ownerId)
  {
    return
    from contract in _db.Contracts
    join room in _db.Rooms on contract.RoomId equals room.Id
    join property in _db.Properties on room.PropertyId equals property.Id
    where property.Id == propertyId && property.OwnerUserId == ownerId
    select contract;
  }
  // RoomOwnedAsync – Kiểm tra quyền sở hữu phòng trọ.
  /// <inheritdoc />
  public Task<bool> RoomOwnedAsync(Guid propertyId, Guid roomId, string ownerId, CancellationToken ct)
  {
    return
        _db.Rooms.AnyAsync(room => room.Id == roomId && room.PropertyId == propertyId &&
            _db.Properties.Any(property => property.Id == propertyId &&
                property.OwnerUserId == ownerId && property.IsActive), ct);
  }
  //GetOwnedAsync – Lấy hợp đồng theo ID thuộc chủ trọ.
  /// <inheritdoc />
  public Task<Contract?> GetOwnedAsync(Guid propertyId, Guid contractId, string ownerId, CancellationToken ct) =>
        Owned(propertyId, ownerId).SingleOrDefaultAsync(c => c.Id == contractId, ct);

  //ListOwnedAsync – Lấy danh sách hợp đồng của chủ trọ, hỗ trợ lọc và phân trang.
  /// <inheritdoc />
  public async Task<(IReadOnlyList<Contract> Items, long Total)> ListOwnedAsync(
      Guid propertyId, string ownerId, Guid? roomId, ContractStatus? status,
      int skip, int take, CancellationToken ct)
  {
    var query = Owned(propertyId, ownerId).AsNoTracking();
    if (roomId.HasValue) query = query.Where(c => c.RoomId == roomId.Value);
    if (status.HasValue) query = query.Where(c => c.Status == status.Value);
    var total = await query.LongCountAsync(ct);
    var items = await query.OrderByDescending(c => c.CreatedAt).ThenBy(c => c.Id)
        .Skip(skip).Take(take).ToListAsync(ct);
    return (items, total);
  }

  // TenantProfileOwnedAsync – Kiểm tra hồ sơ người thuê có do chủ trọ tạo hay không.
  /// <inheritdoc />
  public Task<bool> TenantProfileOwnedAsync(Guid tenantId, string ownerId, CancellationToken ct)
  {
    return _db.TenantProfiles.AnyAsync(t => t.Id == tenantId &&
        (t.OwnerLandlordUserId == ownerId ||
         (t.OwnerLandlordUserId == null && t.UserId != null &&
          _db.Users.Any(u => u.Id == t.UserId && u.Role == UserRoles.Tenant && u.IsActive && u.DeletedAt == null))), ct);
  }

  //HasCurrentTenantAsync – Kiểm tra hợp đồng có người thuê chưa rời đi hay không.
  /// <inheritdoc />
  public Task<bool> HasCurrentTenantAsync(Guid contractId, CancellationToken ct)
  {
    return _db.ContractTenants.AnyAsync(t => t.ContractId == contractId && t.LeaveDate == null, ct);
  }

  //TenantAlreadyCurrentAsync – Kiểm tra người thuê đã có trong hợp đồng và chưa rời đi hay chưa.
  /// <inheritdoc />
  public Task<bool> TenantAlreadyCurrentAsync(Guid contractId, Guid tenantId, CancellationToken ct)
  {
    return _db.ContractTenants.AnyAsync(t => t.ContractId == contractId &&
            t.TenantId == tenantId && t.LeaveDate == null, ct);
  }

  //GetRoomAsync – Lấy thông tin phòng theo ID.
  /// <inheritdoc />
  public Task<Room?> GetRoomAsync(Guid roomId, CancellationToken ct) =>
      _db.Rooms.AsNoTracking().SingleOrDefaultAsync(r => r.Id == roomId, ct);

  //HasOverlappingContractAsync – Kiểm tra phòng có hợp đồng (trừ đã hủy) bị trùng thời gian hay không.
  /// <inheritdoc />
  private IQueryable<Contract> OverlappingContracts(Contract contract) =>
      _db.Contracts.AsNoTracking().Where(c => c.Id != contract.Id && c.RoomId == contract.RoomId &&
          c.StartDate <= (contract.EndDate ?? DateOnly.MaxValue) &&
          c.Status != ContractStatus.Cancelled &&
          c.Status != ContractStatus.PendingCancelSettlement &&
          (c.Status == ContractStatus.PendingSettlement && c.HandoverOn != null
              ? c.HandoverOn > contract.StartDate
              : (c.Status == ContractStatus.Expired ||
                 c.Status == ContractStatus.Terminated) && c.HandoverOn != null
                  ? c.HandoverOn >= contract.StartDate
                  : c.EndDate == null || c.EndDate >= contract.StartDate));

  public Task<bool> HasOverlappingContractAsync(Contract contract, CancellationToken ct) =>
      OverlappingContracts(contract).AnyAsync(ct);

  private async Task ThrowIfPeriodOverlapsAsync(Contract contract, CancellationToken ct)
  {
    var conflict = await OverlappingContracts(contract)
        .OrderBy(c => c.StartDate).ThenBy(c => c.ContractCode)
        .Select(c => new ContractConflictInfo(c.Id, c.ContractCode, c.StartDate,
            (c.Status == ContractStatus.PendingSettlement ||
             c.Status == ContractStatus.Expired ||
             c.Status == ContractStatus.Terminated) && c.HandoverOn != null
                ? c.HandoverOn
                : c.EndDate))
        .FirstOrDefaultAsync(ct);
    if (conflict is not null)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_PERIOD_OVERLAP",
          $"Thời gian thuê trùng với hợp đồng {conflict.Code}.",
          conflictingContract: conflict);
  }

  private async Task ThrowIfBackdatedRatesMissingAsync(Guid propertyId, DateOnly startDate, CancellationToken ct)
  {
    var today = RoomManagement.Business.Services.VietnamDate.Today;
    var currentMonth = new DateOnly(today.Year, today.Month, 1);
    var startMonth = new DateOnly(startDate.Year, startDate.Month, 1);
    if (startMonth >= currentMonth) return;

    var hasElectricity = await _db.UtilityRates.AsNoTracking().AnyAsync(r =>
        r.PropertyId == propertyId && r.UtilityType == UtilityType.Electricity &&
        r.EffectiveFrom <= startMonth && (r.EffectiveTo == null || r.EffectiveTo >= startMonth), ct);
    var hasWater = await _db.UtilityRates.AsNoTracking().AnyAsync(r =>
        r.PropertyId == propertyId && r.UtilityType == UtilityType.Water &&
        r.EffectiveFrom <= startMonth && (r.EffectiveTo == null || r.EffectiveTo >= startMonth), ct);

    if (hasElectricity && hasWater) return;

    var missing = new List<string>();
    if (!hasElectricity) missing.Add("điện");
    if (!hasWater) missing.Add("nước");
    throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_UTILITY_RATE_MISSING",
        $"Không thể đặt ngày bắt đầu ở kỳ {startMonth:MM/yyyy} vì khu trọ chưa có đơn giá {string.Join(" và ", missing)} có hiệu lực từ ngày {startMonth:dd/MM/yyyy}. Hãy cấu hình đơn giá trước hoặc chọn ngày bắt đầu từ tháng hiện tại.");
  }

  private async Task ThrowIfRoomUnavailableAsync(Contract contract, RoomStatus roomStatus, CancellationToken ct)
  {
    await ThrowIfPeriodOverlapsAsync(contract, ct);
    if (roomStatus != RoomStatus.Available)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ROOM_UNAVAILABLE",
          "Phòng không khả dụng để gửi đề nghị hợp đồng.");
  }

  //DetailAsync – Tổng hợp chi tiết hợp đồng, người thuê, công nợ, tiền cọc và trạng thái thanh toán.
  /// <summary>Ghép hợp đồng với phòng, người thuê, công nợ và tiền cọc.</summary>
  private async Task<ContractDetail> DetailAsync(Contract contract, CancellationToken ct, string? tenantUserId = null)
  {
    var roomNumber = await _db.Rooms.Where(r => r.Id == contract.RoomId).Select(r => r.RoomNumber).SingleAsync(ct);

    var members = await (from link in _db.ContractTenants.AsNoTracking()
                         join profile in _db.TenantProfiles.AsNoTracking() on link.TenantId equals profile.Id
                         where link.ContractId == contract.Id
                         orderby link.JoinDate, link.Id
                         select new ContractMemberInfo(link.Id, profile.FullName, link.JoinDate,
                             link.LeaveDate, link.IsContactPerson, link.Role)
                         {
                           InvitationAcceptedOfferVersion = link.InvitationAcceptedOfferVersion,
                           InvitationAcceptedAt = link.InvitationAcceptedAt
                         }).ToListAsync(ct);

    var tenantRows = await (from link in _db.ContractTenants.AsNoTracking()
                            join profile in _db.TenantProfiles.AsNoTracking() on link.TenantId equals profile.Id
                            where link.ContractId == contract.Id &&
                                (tenantUserId == null || profile.UserId == tenantUserId)
                            orderby link.JoinDate, link.Id
                            select new ContractTenantInfo(link.Id, profile.Id, profile.UserId, profile.FullName,
                                profile.PhoneNumber, profile.Email, link.JoinDate, link.LeaveDate, link.IsContactPerson)
                            {
                              Role = link.Role,
                              ResidenceApprovedAt = link.ResidenceApprovedAt,
                              ResidenceApprovedByUserId = link.ResidenceApprovedByUserId,
                              InvitationAcceptedOfferVersion = link.InvitationAcceptedOfferVersion,
                              InvitationAcceptedAt = link.InvitationAcceptedAt
                            }).ToListAsync(ct);
    var linkIds = tenantRows.Select(x => x.Id).ToArray();
    var currentCommitments = await _db.MemberCommitments.AsNoTracking()
        .Where(x => linkIds.Contains(x.ContractTenantId) && x.SupersededAt == null &&
            x.CommitmentType == CommitmentType.RoomRulesAgreement)
        .ToDictionaryAsync(x => x.ContractTenantId, ct);
    var propertyId = await _db.Rooms.AsNoTracking().Where(x => x.Id == contract.RoomId).Select(x => x.PropertyId).SingleAsync(ct);
    Guid? latestRulesId = contract.Workflow == ContractWorkflow.LegacyRules
        ? await _db.ContractRulesVersions.AsNoTracking().Where(x => x.PropertyId == propertyId && x.IsActive)
            .OrderByDescending(x => x.VersionNumber).Select(x => (Guid?)x.Id).FirstOrDefaultAsync(ct)
        : null;
    var onlineAcceptances = await _db.ContractRulesAcceptances.AsNoTracking()
        .Where(x => linkIds.Contains(x.ContractTenantId)).ToListAsync(ct);
    var onlineRequired = await _db.ContractTenants.AsNoTracking().Where(x => linkIds.Contains(x.Id) && x.OnlineRulesRequired)
        .Select(x => x.Id).ToListAsync(ct);
    var eligibleRepresentativeIds = contract.Status == ContractStatus.Active && tenantUserId is null
        ? await RepresentativeCandidates(contract.Id, contract.Workflow, contract.OfferVersion)
            .Select(x => x.Id).ToListAsync(ct)
        : [];
    var tenants = new List<ContractTenantInfo>();
    foreach (var tenant in tenantRows)
    {
      currentCommitments.TryGetValue(tenant.Id, out var commitment);
      var periods = await ListTenurePeriodsAsync(tenant.TenantId, contract.RoomId,
          RoomManagement.Business.Services.VietnamDate.Today, ct);
      tenants.Add(tenant with
      {
        CurrentCommitmentId = commitment?.Id,
        CommitmentSignedOn = commitment?.SignedOn,
        CommitmentConfirmedAt = commitment?.ConfirmedAt,
        EvidenceStatus = commitment?.EvidenceStatus,
        HasConfirmedCommitment = onlineAcceptances.Any(x => x.ContractTenantId == tenant.Id) ||
            (!onlineRequired.Contains(tenant.Id) && commitment?.ConfirmedAt != null),
        CurrentRulesVersionId = latestRulesId,
        HasAcceptedCurrentRules = latestRulesId.HasValue && onlineAcceptances.Any(x =>
            x.ContractTenantId == tenant.Id && x.RulesVersionId == latestRulesId && x.AcceptedByUserId == tenant.UserId),
        CanRepresent = eligibleRepresentativeIds.Contains(tenant.Id),
        TenureSpans = RoomManagement.Business.Services.ContractTenureCalculator.Calculate(periods)
      });
    }
    var visibleTenantIds = tenants.Select(x => x.TenantId).ToArray();
    var moveOutNotices = await _db.TenantRequests.AsNoTracking()
        .Where(x => x.ContractId == contract.Id && x.Category == TenantRequestCategory.MoveOutNotice &&
            (tenantUserId == null || visibleTenantIds.Contains(x.RequestedByTenantId)))
        .OrderByDescending(x => x.RequestedAt).ThenBy(x => x.Id).ToListAsync(ct);

    var outstanding = await _db.InvoiceBalances.Where(x => x.ContractId == contract.Id &&
            x.Status == "Issued" && x.RemainingAmount > 0)
        .SumAsync(x => (decimal?)x.RemainingAmount, ct) ?? 0;

    var deposit = await _db.ContractDepositBalances.Where(x => x.ContractId == contract.Id)
        .SumAsync(x => (decimal?)x.DepositHeld, ct) ?? 0;
    var settled = await _db.ContractSettlements.AnyAsync(x => x.ContractId == contract.Id, ct);

    var drafts = await _db.Invoices.AnyAsync(x => x.ContractId == contract.Id && x.Status == InvoiceStatus.Draft, ct);

    var hasPaidOrPartialInvoice = await _db.InvoiceBalances.AsNoTracking()
        .AnyAsync(x => x.ContractId == contract.Id && x.Status != "Cancelled" && x.TotalPaid > 0, ct);
    var hasTenantApproved = contract.TenantConfirmedAt is not null ||
        (contract.Workflow == ContractWorkflow.Invitation && contract.OfferVersion > 0 &&
         members.Any(m => m.LeaveDate == null && m.InvitationAcceptedOfferVersion == contract.OfferVersion));
    var canEditTerms = contract.Status is (ContractStatus.Draft or ContractStatus.PendingTenantConfirmation) &&
        !hasPaidOrPartialInvoice && !hasTenantApproved;
    var canEditDepositAmount = canEditTerms;
    if (canEditTerms && tenantUserId is null)
    {
      var activeDeposit = await _db.Invoices.AsNoTracking()
          .Where(x => x.ContractId == contract.Id && x.InvoiceType == InvoiceType.Deposit &&
              x.Status != InvoiceStatus.Cancelled)
          .SingleOrDefaultAsync(ct);
      if (activeDeposit is not null)
        canEditDepositAmount = !await InvoiceFinancialActivity.ExistsAsync(_db, activeDeposit, ct);
    }

    return new ContractDetail(contract, roomNumber, tenants, outstanding, deposit, settled, drafts,
        moveOutNotices)
    {
      Members = members,
      CanEditTerms = canEditTerms,
      CanEditDepositAmount = canEditDepositAmount
    };
  }

  //GetDetailOwnedAsync – Lấy chi tiết hợp đồng thuộc quyền sở hữu của chủ trọ.
  /// <inheritdoc />
  public async Task<ContractDetail?> GetDetailOwnedAsync(Guid propertyId, Guid contractId, string ownerId, CancellationToken ct)
  {
    var contract = await Owned(propertyId, ownerId).AsNoTracking().SingleOrDefaultAsync(x => x.Id == contractId, ct);
    return contract is null ? null : await DetailAsync(contract, ct);
  }

  //Mine – Lọc các hợp đồng liên quan đến tài khoản người thuê.
  /// <summary>Tạo truy vấn hợp đồng liên quan đến tài khoản người thuê.</summary>
  private IQueryable<Contract> Mine(string userId) => _db.Contracts.Where(c =>
      c.Status != ContractStatus.Draft && c.Status != ContractStatus.Cancelled &&
      (
          (c.Workflow == ContractWorkflow.Invitation &&
           _db.ContractTenants.Any(link => link.ContractId == c.Id &&
               (link.LeaveDate == null || link.InvitationAcceptedOfferVersion == c.OfferVersion) &&
               _db.TenantProfiles.Any(p => p.Id == link.TenantId && p.UserId == userId)))
          ||
          (c.Workflow == ContractWorkflow.LegacyRules && c.Status == ContractStatus.PendingTenantConfirmation &&
           _db.ContractTenants.Any(link => link.ContractId == c.Id && link.LeaveDate == null &&
               link.IsContactPerson && link.Role == ContractTenantRole.ContractParty &&
               _db.TenantProfiles.Any(p => p.Id == link.TenantId && p.UserId == userId)))
          ||
          (c.Workflow == ContractWorkflow.LegacyRules && c.Status != ContractStatus.PendingTenantConfirmation &&
           (c.Status == ContractStatus.PendingOperatorConfirmation || c.StartDate <= RoomManagement.Business.Services.VietnamDate.Today) &&
           _db.ContractTenants.Any(link => link.ContractId == c.Id &&
               _db.TenantProfiles.Any(p => p.Id == link.TenantId && p.UserId == userId)))
      ));

  //GetDetailMineAsync – Lấy chi tiết hợp đồng của người thuê.
  /// <inheritdoc />
  public async Task<ContractDetail?> GetDetailMineAsync(Guid contractId, string userId, CancellationToken ct)
  {
    var contract = await Mine(userId).AsNoTracking().SingleOrDefaultAsync(c => c.Id == contractId, ct);
    return contract is null ? null : await DetailAsync(contract, ct, userId);
  }

  //ListMineAsync – Lấy danh sách hợp đồng của người thuê, hỗ trợ phân trang.
  /// <inheritdoc />
  public async Task<(IReadOnlyList<ContractDetail> Items, long Total)> ListMineAsync(string userId, int skip, int take, CancellationToken ct)
  {
    var query = Mine(userId).AsNoTracking();
    var total = await query.LongCountAsync(ct);
    var contracts = await query.OrderByDescending(x => x.StartDate).ThenBy(x => x.Id).Skip(skip).Take(take).ToListAsync(ct);
    var details = new List<ContractDetail>();
    foreach (var contract in contracts) details.Add(await DetailAsync(contract, ct, userId));
    return (details, total);
  }

  //GetTenantAsync – Lấy thông tin liên kết người thuê trong hợp đồng.
  /// <inheritdoc />
  public Task<ContractTenant?> GetTenantAsync(Guid contractId, Guid linkId, CancellationToken ct) =>
      _db.ContractTenants.SingleOrDefaultAsync(x => x.ContractId == contractId && x.Id == linkId, ct);

  /// <summary>Khóa phòng và lưu ngày rời để hai thao tác rời hoặc đổi liên hệ không làm sai trạng thái hợp đồng.</summary>
  public async Task<ContractTenant> LeaveSafelyAsync(Contract contract, Guid linkId,
      DateOnly leaveDate, CancellationToken ct, Guid? replacementLinkId = null)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var current = await _db.Contracts.AsNoTracking().Where(x => x.Id == contract.Id)
        .Select(x => new { x.Status, x.EndDate, x.Workflow, x.OfferVersion }).SingleOrDefaultAsync(ct);
    if (current?.Status != ContractStatus.Active)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng không còn hiệu lực.");
    var link = await _db.ContractTenants.SingleOrDefaultAsync(x => x.ContractId == contract.Id && x.Id == linkId, ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_TENANT_NOT_FOUND", "Không tìm thấy người thuê.");
    if (link.LeaveDate != null || leaveDate < link.JoinDate ||
        (current.EndDate is { } end && leaveDate > end))
      throw new BusinessException(BusinessErrorType.Validation, "LEAVE_DATE_INVALID", "Ngày rời hợp đồng không hợp lệ.");
    if (replacementLinkId.HasValue && !link.IsContactPerson)
      throw new BusinessException(BusinessErrorType.Validation, "REPLACEMENT_NOT_APPLICABLE",
          "Chỉ chọn người thay thế khi người đại diện hiện tại rời hợp đồng.");
    var nextDay = leaveDate == DateOnly.MaxValue ? leaveDate : leaveDate.AddDays(1);
    if ((link.IsContactPerson || current.EndDate != leaveDate) &&
        !await _db.ContractTenants.AnyAsync(x => x.ContractId == contract.Id && x.Id != link.Id &&
            x.JoinDate <= nextDay && (x.LeaveDate == null || x.LeaveDate >= nextDay), ct))
      throw new BusinessException(BusinessErrorType.InvalidOperation, "LAST_TENANT_CANNOT_LEAVE",
          "Hãy kết thúc hợp đồng khi người thuê cuối cùng rời phòng.");
    ContractTenant? replacement = null;
    if (link.IsContactPerson)
    {
      var candidates = RepresentativeCandidates(contract.Id, current.Workflow, current.OfferVersion)
          .Where(x => x.Id != link.Id && x.JoinDate <= nextDay);
      if (replacementLinkId is { } selectedId)
      {
        replacement = await candidates.SingleOrDefaultAsync(x => x.Id == selectedId, ct)
            ?? throw new BusinessException(BusinessErrorType.Validation, "REPLACEMENT_NOT_ELIGIBLE",
                "Người được chọn không đủ điều kiện làm đại diện hợp đồng.");
      }
      else
      {
        // Follow the same order as the contract detail, wrapping to the start when necessary.
        var ordered = await _db.ContractTenants.Where(x => x.ContractId == contract.Id && x.LeaveDate == null)
            .OrderBy(x => x.JoinDate).ThenBy(x => x.Id)
            .Select(x => new { Tenant = x, Eligible = candidates.Any(c => c.Id == x.Id) }).ToListAsync(ct);
        var currentIndex = ordered.FindIndex(x => x.Tenant.Id == link.Id);
        replacement = ordered.Skip(currentIndex + 1).Concat(ordered.Take(currentIndex))
            .FirstOrDefault(x => x.Eligible)?.Tenant
            ?? throw new BusinessException(BusinessErrorType.InvalidOperation, "REPLACEMENT_REQUIRED",
                "Hợp đồng chưa có người đứng tên nào đủ điều kiện thay người đại diện.");
      }
      link.IsContactPerson = false;
    }
    link.LeaveDate = leaveDate;
    // Release the unique active contact slot before assigning the replacement.
    await SaveAsync(ct);
    if (replacement is not null)
    {
      replacement.IsContactPerson = true;
      await SaveAsync(ct);
    }
    await transaction.CommitAsync(ct);
    return link;
  }

  /// <summary>Xóa người thuê khi hợp đồng chưa kích hoạt hoặc hủy lời mời chờ trên hợp đồng đang hiệu lực.</summary>
  public async Task RemovePendingTenantSafelyAsync(Contract contract, Guid linkId, string actorUserId, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var room = await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var tracked = await _db.Contracts.FromSqlInterpolated($"SELECT * FROM dbo.Contracts WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.Id}")
        .SingleOrDefaultAsync(ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");
    await _db.Entry(tracked).ReloadAsync(ct);

    var originalStatus = tracked.Status;
    var isPreActive = originalStatus is ContractStatus.Draft
        or ContractStatus.PendingTenantConfirmation
        or ContractStatus.PendingOperatorConfirmation
        or ContractStatus.PendingStart;

    if (!isPreActive && !(originalStatus == ContractStatus.Active && tracked.Workflow == ContractWorkflow.Invitation))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED",
          "Chỉ có thể xóa người thuê khi hợp đồng chưa kích hoạt hoặc hủy lời mời chờ trên hợp đồng lời mời đang hiệu lực.");

    var link = await _db.ContractTenants.SingleOrDefaultAsync(x => x.ContractId == contract.Id && x.Id == linkId, ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_TENANT_NOT_FOUND",
            "Không tìm thấy người thuê trong hợp đồng.");
    if (link.LeaveDate != null)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_TENANT_ALREADY_LEFT",
          "Người thuê đã có ngày rời hợp đồng.");

    if (originalStatus == ContractStatus.Active && link.InvitationAcceptedOfferVersion == tracked.OfferVersion)
      throw new BusinessException(BusinessErrorType.InvalidOperation, "INVITATION_ALREADY_ACCEPTED",
          "Người thuê đã xác nhận tham gia hợp đồng, không thể hủy lời mời. Hãy dùng chức năng ghi ngày rời.");

    var remainingMembers = await (from member in _db.ContractTenants
                                  join profile in _db.TenantProfiles on member.TenantId equals profile.Id
                                  where member.ContractId == contract.Id && member.Id != link.Id && member.LeaveDate == null
                                  orderby member.JoinDate, member.Id
                                  select new
                                  {
                                    Link = member,
                                    profile.UserId,
                                    HasContactInfo = !string.IsNullOrWhiteSpace(profile.PhoneNumber) || !string.IsNullOrWhiteSpace(profile.Email)
                                  }).ToListAsync(ct);

    ContractTenant? replacementContact = null;
    if (link.IsContactPerson)
    {
      replacementContact = remainingMembers
          .Where(x => x.Link.Role == ContractTenantRole.ContractParty && x.HasContactInfo &&
              (originalStatus != ContractStatus.Active ||
               x.Link.InvitationAcceptedOfferVersion == tracked.OfferVersion))
          .OrderByDescending(x => tracked.Workflow == ContractWorkflow.Invitation &&
              x.Link.InvitationAcceptedOfferVersion == tracked.OfferVersion)
          .Select(x => x.Link)
          .FirstOrDefault();

      if (originalStatus == ContractStatus.Active && replacementContact is null)
        throw new BusinessException(BusinessErrorType.InvalidOperation, "CONTACT_CANNOT_BE_REMOVED",
            "Không thể hủy lời mời của người đại diện đang hiệu lực khi chưa có người đứng tên đủ điều kiện thay thế.");
    }

    var tenantUserId = await _db.TenantProfiles.AsNoTracking()
        .Where(p => p.Id == link.TenantId).Select(p => p.UserId).SingleOrDefaultAsync(ct);

    var now = DateTime.UtcNow;
    _db.ContractTenants.Remove(link);
    // Release the unique active contact slot before promoting a replacement contact.
    await SaveAsync(ct);

    if (replacementContact is not null)
      replacementContact.IsContactPerson = true;

    if (isPreActive)
    {
      tracked.UpdatedAt = now;
      if (originalStatus != ContractStatus.Draft)
      {
        var hasContact = replacementContact is not null ||
            remainingMembers.Any(x => x.Link.IsContactPerson && x.Link.Role == ContractTenantRole.ContractParty);
        var validFamilyParty = tracked.TenancyMode != ContractTenancyMode.PrimaryTenantWithFamily ||
            remainingMembers.Count(x => x.Link.Role == ContractTenantRole.ContractParty) == 1;
        var canKeepOfferState = remainingMembers.Count > 0 && hasContact && validFamilyParty;

        if (!canKeepOfferState)
        {
          tracked.Status = ContractStatus.Draft;
          tracked.OfferResponseDeadline = null;
          tracked.OfferResponseTimedOutAt = null;
          tracked.TenantConfirmedAt = null;
          tracked.TenantConfirmedByUserId = null;
          tracked.TenantConfirmedOfferVersion = null;
          tracked.TenantConfirmedTermsHash = null;
          tracked.TenantConfirmedRulesVersionId = null;
          _db.ContractOfferEvents.Add(new ContractOfferEvent
          {
            Id = Guid.NewGuid(),
            ContractId = tracked.Id,
            OfferVersion = tracked.OfferVersion,
            Action = "Reset",
            TermsHash = tracked.OfferTermsHash ?? string.Empty,
            RulesVersionId = tracked.OfferRulesVersionId ?? Guid.Empty,
            SnapshotJson = tracked.OfferSnapshotJson ?? "{}",
            ActorUserId = actorUserId,
            Note = "Danh sách người thuê không còn đủ điều kiện đề nghị sau khi xóa thành viên, hợp đồng quay về bản nháp.",
            CreatedAt = now
          });
        }
        else if (originalStatus is ContractStatus.PendingStart or ContractStatus.PendingOperatorConfirmation)
        {
          if (tracked.Workflow == ContractWorkflow.Invitation)
          {
            var remainingAccepted = remainingMembers
                .FirstOrDefault(x => x.Link.InvitationAcceptedOfferVersion == tracked.OfferVersion);
            if (remainingAccepted is null)
            {
              tracked.Status = ContractStatus.PendingTenantConfirmation;
              tracked.TenantConfirmedAt = null;
              tracked.TenantConfirmedByUserId = null;
              tracked.TenantConfirmedOfferVersion = null;
              tracked.TenantConfirmedTermsHash = null;
              tracked.TenantConfirmedRulesVersionId = null;
            }
            else if (tracked.TenantConfirmedByUserId == tenantUserId)
            {
              tracked.TenantConfirmedByUserId = remainingAccepted.UserId;
              tracked.TenantConfirmedAt = remainingAccepted.Link.InvitationAcceptedAt ?? tracked.TenantConfirmedAt;
            }
          }
          else if (tracked.TenantConfirmedByUserId == tenantUserId)
          {
            tracked.Status = ContractStatus.Draft;
            tracked.OfferResponseDeadline = null;
            tracked.OfferResponseTimedOutAt = null;
            tracked.TenantConfirmedAt = null;
            tracked.TenantConfirmedByUserId = null;
            tracked.TenantConfirmedOfferVersion = null;
            tracked.TenantConfirmedTermsHash = null;
            tracked.TenantConfirmedRulesVersionId = null;
          }
        }
      }
    }

    if (originalStatus != ContractStatus.Draft && !string.IsNullOrWhiteSpace(tenantUserId))
    {
      _db.UserNotifications.Add(new UserNotification
      {
        Id = Guid.NewGuid(),
        UserId = tenantUserId,
        Type = "ContractInvitationCancelled",
        Title = $"Bạn đã được xóa khỏi hợp đồng {tracked.ContractCode}",
        Message = originalStatus == ContractStatus.Active
            ? "Chủ trọ hoặc quản lý đã hủy lời mời tham gia hợp đồng này."
            : "Chủ trọ hoặc quản lý đã xóa bạn khỏi hợp đồng trước khi hợp đồng có hiệu lực.",
        ContractId = contract.Id,
        PropertyId = room.PropertyId,
        ActorUserId = actorUserId,
        EventKey = $"contract-member-invitation-cancelled:{contract.Id}:{link.Id}",
        CreatedAt = now
      });
    }

    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
  }

  private IQueryable<ContractTenant> RepresentativeCandidates(Guid contractId, ContractWorkflow workflow, int offerVersion)
  {
    var today = RoomManagement.Business.Services.VietnamDate.Today;
    var members = from link in _db.ContractTenants
                  join profile in _db.TenantProfiles on link.TenantId equals profile.Id
                  where link.ContractId == contractId && link.LeaveDate == null && link.JoinDate <= today &&
                      link.Role == ContractTenantRole.ContractParty &&
                      (!string.IsNullOrWhiteSpace(profile.PhoneNumber) || !string.IsNullOrWhiteSpace(profile.Email))
                  select link;

    return workflow == ContractWorkflow.Invitation
        ? members.Where(link => link.InvitationAcceptedOfferVersion == offerVersion)
        : members.Where(link => _db.ContractRulesAcceptances.Any(x => x.ContractTenantId == link.Id) ||
            !link.OnlineRulesRequired && _db.MemberCommitments.Any(x => x.ContractTenantId == link.Id &&
                x.CommitmentType == CommitmentType.RoomRulesAgreement && x.SupersededAt == null &&
                (x.ConfirmedAt != null || x.EvidenceStatus == CommitmentEvidenceStatus.LegacyPendingEvidence)));
  }

  /// <summary>Chốt EndDate của hợp đồng cũ trong giao dịch, không cắt mất người thuê hoặc hóa đơn đã ghi.</summary>
  public async Task<Contract> SetLegacyEndDateAsync(Contract contract, DateOnly endDate,
      DateOnly today, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var current = await _db.Contracts.AsNoTracking().Where(x => x.Id == contract.Id)
        .Select(x => new { x.Status, x.StartDate, x.EndDate }).SingleAsync(ct);
    if (current.EndDate is not null || current.Status is not (ContractStatus.Draft or ContractStatus.Active))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_END_DATE_ALREADY_SET",
          "Hợp đồng đã có ngày kết thúc hoặc đã đổi trạng thái.");
    if (endDate < current.StartDate || endDate.Day != DateTime.DaysInMonth(endDate.Year, endDate.Month) ||
        endDate < today)
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_END_DATE_INVALID",
          "Ngày kết thúc hợp đồng không hợp lệ.");
    if (await _db.ContractTenants.AnyAsync(x => x.ContractId == contract.Id &&
        (x.JoinDate > endDate || x.LeaveDate != null && x.LeaveDate > endDate), ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_MEMBER_AFTER_END_DATE",
          "Có thành viên tham gia hoặc rời sau ngày kết thúc dự kiến.");
    if (await _db.Invoices.AnyAsync(x => x.ContractId == contract.Id &&
        x.InvoiceType == InvoiceType.Monthly && x.Status != InvoiceStatus.Cancelled &&
        x.BillingYear != null && x.BillingMonth != null &&
        (x.BillingYear > endDate.Year || x.BillingYear == endDate.Year && x.BillingMonth > endDate.Month), ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_INVOICE_AFTER_END_DATE",
          "Hợp đồng đã có hóa đơn tháng sau ngày kết thúc dự kiến.");
    if (await _db.Contracts.AnyAsync(x => x.Id != contract.Id && x.RoomId == contract.RoomId &&
        x.StartDate <= endDate &&
        (x.Status == ContractStatus.PendingStart || x.Status == ContractStatus.PendingMoveOut ||
         x.Status == ContractStatus.Active && (x.EndDate == null || x.EndDate >= current.StartDate) ||
         x.Status == ContractStatus.PendingSettlement && x.HandoverOn != null &&
             x.HandoverOn >= current.StartDate), ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ROOM_CONFLICT",
          "Phòng có hợp đồng đang hiệu lực bị chồng kỳ.");
    contract.EndDate = endDate;
    contract.UpdatedAt = DateTime.UtcNow;
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return contract;
  }


  //AddUserAsync – Thêm người thuê bằng email vào hợp đồng, kiểm tra sức chứa và xung đột.
  /// <inheritdoc />
  public async Task<ContractTenant> AddUserAsync(Contract contract, string email, DateOnly joinDate, CancellationToken ct)
  {
    var normalized = email.Trim().ToUpperInvariant();
    var user = await _db.Users.SingleOrDefaultAsync(u => u.NormalizedEmail == normalized &&
        u.Role == UserRoles.Tenant && u.IsActive && u.ApprovalStatus == ApprovalStatuses.Approved, ct);
    if (user is null)
      throw new BusinessException(BusinessErrorType.NotFound, "TENANT_ACCOUNT_NOT_FOUND", "Không tìm thấy tài khoản người thuê đang hoạt động.");
    var profile = await _db.TenantProfiles.SingleOrDefaultAsync(p => p.UserId == user.Id, ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "TENANT_PROFILE_NOT_FOUND",
            "Người thuê cần có hồ sơ trước khi được thêm vào hợp đồng.");
    var hasContact = await _db.ContractTenants.AnyAsync(x => x.ContractId == contract.Id &&
        x.IsContactPerson && x.LeaveDate == null, ct);
    return await AddProfileCoreAsync(contract, profile.Id, joinDate, !hasContact,
        ContractTenantRole.ContractParty, null, ct);
  }

  /// <summary>Thêm một profile do chủ trọ quản lý vào hợp đồng sau khi kiểm tra sức chứa.</summary>
  public Task<ContractTenant> AddProfileAsync(Contract contract, Guid tenantId, string ownerId,
      DateOnly joinDate, bool isContactPerson, CancellationToken ct) =>
      AddProfileAsync(contract, tenantId, ownerId, joinDate, isContactPerson,
          ContractTenantRole.ContractParty, ct);

  public async Task<ContractTenant> AddProfileAsync(Contract contract, Guid tenantId, string ownerId,
      DateOnly joinDate, bool isContactPerson, ContractTenantRole role, CancellationToken ct)
  {
    if (!await TenantProfileOwnedAsync(tenantId, ownerId, ct))
      throw new BusinessException(BusinessErrorType.NotFound, "TENANT_PROFILE_NOT_FOUND",
          "Không tìm thấy hồ sơ người thuê thuộc chủ trọ.");
    return await AddProfileCoreAsync(contract, tenantId, joinDate, isContactPerson, role, ownerId, ct);
  }

  /// <summary>Khóa phòng và tạo liên kết thành viên, chặn trùng người hoặc vượt sức chứa.</summary>
  private async Task<ContractTenant> AddProfileCoreAsync(Contract contract, Guid tenantId,
      DateOnly joinDate, bool isContactPerson, ContractTenantRole role, string? approvingLandlordId, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var room = await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .SingleAsync(ct);
    var currentContract = await _db.Contracts.AsNoTracking().Where(c => c.Id == contract.Id)
        .Select(c => new { c.Status, c.TenancyMode, c.Workflow }).SingleAsync(ct);
    var currentStatus = currentContract.Status;
    if (currentStatus is not (ContractStatus.Draft or ContractStatus.Active or ContractStatus.PendingTenantConfirmation or ContractStatus.PendingOperatorConfirmation))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng đã thay đổi trạng thái.");
    if (currentContract.Workflow == ContractWorkflow.Invitation &&
        currentStatus is not (ContractStatus.Draft or ContractStatus.Active))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED",
          "Không thể đổi danh sách người được mời khi đang chờ xác nhận.");
    if (!Enum.IsDefined(role) ||
        currentContract.TenancyMode == ContractTenancyMode.CoTenancy && role != ContractTenantRole.ContractParty ||
        currentContract.TenancyMode == ContractTenancyMode.PrimaryTenantWithFamily &&
        role == ContractTenantRole.ContractParty &&
        await _db.ContractTenants.AnyAsync(x => x.ContractId == contract.Id &&
            x.Role == ContractTenantRole.ContractParty && x.LeaveDate == null, ct) ||
        role == ContractTenantRole.AuthorizedOccupant && isContactPerson)
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_TENANT_ROLE_INVALID",
          "Vai trò người ở không phù hợp với chế độ hợp đồng.");
    var profile = await _db.TenantProfiles.AsNoTracking().SingleAsync(p => p.Id == tenantId, ct);
    if (currentContract.Workflow == ContractWorkflow.Invitation && string.IsNullOrWhiteSpace(profile.UserId))
      throw new BusinessException(BusinessErrorType.Validation, "INVITATION_ACCOUNT_REQUIRED",
          "Người được mời cần có tài khoản để tự xác nhận tham gia.");
    if (string.IsNullOrWhiteSpace(profile.FullName))
      throw new BusinessException(BusinessErrorType.Validation, "TENANT_PROFILE_INCOMPLETE", "Hồ sơ người thuê cần có họ tên.");
    if (isContactPerson && string.IsNullOrWhiteSpace(profile.PhoneNumber) && string.IsNullOrWhiteSpace(profile.Email))
      throw new BusinessException(BusinessErrorType.Validation, "CONTACT_DETAILS_REQUIRED", "Người liên hệ cần có số điện thoại hoặc email.");
    if (isContactPerson && await _db.ContractTenants.AnyAsync(x => x.ContractId == contract.Id &&
        x.IsContactPerson && x.LeaveDate == null, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTACT_ALREADY_SET", "Hợp đồng đã có người liên hệ.");
    var count = await _db.ContractTenants.CountAsync(x => x.ContractId == contract.Id &&
        (x.LeaveDate == null || x.LeaveDate >= joinDate), ct);
    if (count >= room.MaxOccupants)
      throw new BusinessException(BusinessErrorType.Conflict, "TENANT_OCCUPANCY_CONFLICT", "Phòng đã đủ người theo sức chứa.");
    if (await _db.ContractTenants.AnyAsync(x => x.ContractId == contract.Id && x.TenantId == tenantId &&
        (x.LeaveDate == null || x.LeaveDate >= joinDate), ct))
      throw new BusinessException(BusinessErrorType.Conflict, "TENANT_ALREADY_ADDED", "Người thuê đã thuộc hợp đồng.");
    var row = new ContractTenant
    {
      Id = Guid.NewGuid(),
      OnlineRulesRequired = currentContract.Workflow == ContractWorkflow.LegacyRules &&
          role == ContractTenantRole.ContractParty,
      Role = role,
      ResidenceApprovedAt = role == ContractTenantRole.AuthorizedOccupant ? DateTime.UtcNow : null,
      ResidenceApprovedByUserId = role == ContractTenantRole.AuthorizedOccupant ? approvingLandlordId : null,
      ContractId = contract.Id,
      TenantId = tenantId,
      JoinDate = joinDate,
      IsContactPerson = isContactPerson,
      CreatedAt = DateTime.UtcNow
    };
    _db.ContractTenants.Add(row);
    if (currentStatus == ContractStatus.Draft)
      await _db.Contracts.Where(c => c.Id == contract.Id && c.Status == ContractStatus.Draft)
          .ExecuteUpdateAsync(s => s.SetProperty(c => c.UpdatedAt, DateTime.UtcNow), ct);
    if (currentContract.Workflow == ContractWorkflow.Invitation && currentStatus == ContractStatus.Active)
    {
      _db.UserNotifications.Add(new UserNotification
      {
        Id = Guid.NewGuid(),
        UserId = profile.UserId!,
        Type = "ContractInvitation",
        Title = $"Lời mời tham gia hợp đồng {contract.ContractCode}",
        Message = "Bạn được thêm vào hợp đồng. Hãy xác nhận lời mời để được tính là thành viên phòng.",
        ContractId = contract.Id,
        PropertyId = room.PropertyId,
        ActorUserId = approvingLandlordId,
        EventKey = $"contract-member-invitation:{contract.Id}:{row.Id}",
        CreatedAt = DateTime.UtcNow
      });
    }
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return row;
  }

  /// <summary>Chuyển đầu mối liên hệ ưu tiên sang thành viên đủ điều kiện trong cùng hợp đồng.</summary>
  public async Task<ContractTenant> SetContactAsync(Contract contract, Guid linkId, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var currentStatus = await _db.Contracts.Where(x => x.Id == contract.Id)
        .Select(x => x.Status).SingleAsync(ct);
    if (currentStatus is not (ContractStatus.Draft or ContractStatus.Active))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED",
          "Hợp đồng không còn cho phép đổi người liên hệ.");
    var today = RoomManagement.Business.Services.VietnamDate.Today;
    var link = await _db.ContractTenants.SingleOrDefaultAsync(x => x.ContractId == contract.Id &&
        x.Id == linkId && x.LeaveDate == null &&
        (currentStatus != ContractStatus.Active || x.JoinDate <= today), ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_TENANT_NOT_FOUND", "Không tìm thấy thành viên đang thuộc hợp đồng.");
    if (contract.TenancyMode == ContractTenancyMode.PrimaryTenantWithFamily &&
        link.Role != ContractTenantRole.ContractParty)
      throw new BusinessException(BusinessErrorType.Validation, "CONTACT_ROLE_INVALID",
          "Người liên hệ của hợp đồng gia đình phải là người đứng tên.");
    if (currentStatus == ContractStatus.Active &&
        !await _db.ContractRulesAcceptances.AnyAsync(x => x.ContractTenantId == linkId, ct) &&
        (link.OnlineRulesRequired || !await _db.MemberCommitments.AnyAsync(x => x.ContractTenantId == linkId &&
            x.CommitmentType == CommitmentType.RoomRulesAgreement && x.SupersededAt == null &&
            (x.ConfirmedAt != null || x.EvidenceStatus == CommitmentEvidenceStatus.LegacyPendingEvidence), ct)))
      throw new BusinessException(BusinessErrorType.InvalidOperation, "COMMITMENT_REQUIRED",
          "Người liên hệ cần có cam kết đã xác nhận.");
    var contact = await _db.TenantProfiles.AsNoTracking().SingleAsync(x => x.Id == link.TenantId, ct);
    if (string.IsNullOrWhiteSpace(contact.PhoneNumber) && string.IsNullOrWhiteSpace(contact.Email))
      throw new BusinessException(BusinessErrorType.Validation, "CONTACT_DETAILS_REQUIRED", "Người liên hệ cần có số điện thoại hoặc email.");
    var previous = await _db.ContractTenants.Where(x => x.ContractId == contract.Id && x.IsContactPerson &&
        x.LeaveDate == null && x.Id != linkId).ToListAsync(ct);
    foreach (var old in previous) old.IsContactPerson = false;
    await SaveAsync(ct);
    link.IsContactPerson = true;
    await SaveAsync(ct);
    if (currentStatus == ContractStatus.Draft)
      await _db.Contracts.Where(c => c.Id == contract.Id && c.Status == ContractStatus.Draft)
          .ExecuteUpdateAsync(s => s.SetProperty(c => c.UpdatedAt, DateTime.UtcNow), ct);
    await transaction.CommitAsync(ct);
    return link;
  }

  //ExpireDueAsync – Tự động cập nhật các hợp đồng quá hạn: chuyển Expired nếu đã sạch hóa đơn/công nợ/cọc, ngược lại chuyển PendingSettlement.
  /// <inheritdoc />
  public async Task ExpireDueAsync(DateOnly today, CancellationToken ct)
  {
    var now = DateTime.UtcNow;
    await _db.Contracts.Where(c => c.Status == ContractStatus.PendingStart && c.StartDate <= today &&
        (c.EndDate == null || c.EndDate >= today) &&
        _db.Rooms.Any(r => r.Id == c.RoomId && r.Status == RoomStatus.Available))
        .ExecuteUpdateAsync(setters => setters.SetProperty(c => c.Status, ContractStatus.Active)
            .SetProperty(c => c.UpdatedAt, now), ct);
    await _db.Contracts.Where(c => c.Status == ContractStatus.PendingStart && c.EndDate != null && c.EndDate < today)
        .ExecuteUpdateAsync(setters => setters.SetProperty(c => c.Status, ContractStatus.Expired)
            .SetProperty(c => c.UpdatedAt, now), ct);

    var dueContracts = await _db.Contracts.AsNoTracking()
        .Where(c => c.Status == ContractStatus.Active && c.EndDate != null && c.EndDate < today)
        .Select(c => new { c.Id, c.StartDate, EndDate = c.EndDate!.Value })
        .ToListAsync(ct);
    if (dueContracts.Count == 0) return;

    var dueIds = dueContracts.Select(c => c.Id).ToArray();
    var issuedMonthly = await _db.Invoices.AsNoTracking()
        .Where(x => dueIds.Contains(x.ContractId) &&
            x.InvoiceType == InvoiceType.Monthly &&
            x.Status == InvoiceStatus.Issued &&
            x.BillingYear != null && x.BillingMonth != null)
        .Select(x => new { x.ContractId, Year = x.BillingYear!.Value, Month = x.BillingMonth!.Value })
        .ToListAsync(ct);
    var issuedByContract = issuedMonthly
        .GroupBy(x => x.ContractId)
        .ToDictionary(g => g.Key, g => g.Select(x => (x.Year, x.Month)).ToHashSet());

    var contractsWithDrafts = (await _db.Invoices.AsNoTracking()
        .Where(x => dueIds.Contains(x.ContractId) && x.Status == InvoiceStatus.Draft)
        .Select(x => x.ContractId)
        .Distinct()
        .ToListAsync(ct)).ToHashSet();

    var contractsWithOpenBalances = (await _db.InvoiceBalances.AsNoTracking()
        .Where(x => dueIds.Contains(x.ContractId) && x.Status == "Issued" && x.RemainingAmount != 0)
        .Select(x => x.ContractId)
        .Distinct()
        .ToListAsync(ct)).ToHashSet();

    var contractsWithPendingPayments = (await (from p in _db.Payments.AsNoTracking()
                                               join i in _db.Invoices.AsNoTracking() on p.InvoiceId equals i.Id
                                               where dueIds.Contains(i.ContractId) && i.Status == InvoiceStatus.Issued && p.Status == PaymentStatus.Pending
                                               select i.ContractId).Distinct().ToListAsync(ct)).ToHashSet();

    var depositHeldByContract = await _db.ContractDepositBalances.AsNoTracking()
        .Where(x => dueIds.Contains(x.ContractId))
        .GroupBy(x => x.ContractId)
        .Select(g => new { ContractId = g.Key, Held = g.Sum(x => (decimal?)x.DepositHeld) ?? 0m })
        .ToDictionaryAsync(x => x.ContractId, x => x.Held, ct);

    var toExpireIds = new List<Guid>();
    var toPendingSettlement = new List<(Guid Id, DateOnly EndDate)>();

    foreach (var item in dueContracts)
    {
      var billedPeriods = issuedByContract.TryGetValue(item.Id, out var periods) ? periods : null;
      var allPeriodsIssued = billedPeriods is not null;
      if (allPeriodsIssued)
      {
        for (var period = new DateOnly(item.StartDate.Year, item.StartDate.Month, 1);
             period <= item.EndDate; period = period.AddMonths(1))
        {
          if (!billedPeriods!.Contains(((short)period.Year, (byte)period.Month)))
          {
            allPeriodsIssued = false;
            break;
          }
        }
      }

      var depositHeld = depositHeldByContract.GetValueOrDefault(item.Id, 0m);
      var isCleanlySettled = allPeriodsIssued &&
          !contractsWithDrafts.Contains(item.Id) &&
          !contractsWithOpenBalances.Contains(item.Id) &&
          !contractsWithPendingPayments.Contains(item.Id) &&
          depositHeld == 0m;

      if (isCleanlySettled)
        toExpireIds.Add(item.Id);
      else
        toPendingSettlement.Add((item.Id, item.EndDate));
    }

    if (toExpireIds.Count > 0)
    {
      await _db.Contracts
          .Where(c => toExpireIds.Contains(c.Id) && c.Status == ContractStatus.Active && c.EndDate != null && c.EndDate < today)
          .ExecuteUpdateAsync(setters => setters.SetProperty(c => c.Status, ContractStatus.Expired)
              .SetProperty(c => c.UpdatedAt, now), ct);
    }

    foreach (var (contractId, endDate) in toPendingSettlement)
    {
      var updated = await _db.Contracts
          .Where(c => c.Id == contractId && c.Status == ContractStatus.Active && c.EndDate != null && c.EndDate < today)
          .ExecuteUpdateAsync(setters => setters
              .SetProperty(c => c.Status, ContractStatus.PendingSettlement)
              .SetProperty(c => c.HandoverOn, c => c.HandoverOn ?? endDate)
              .SetProperty(c => c.UpdatedAt, now), ct);
      if (updated > 0)
      {
        await _db.ContractTenants
            .Where(t => t.ContractId == contractId && t.LeaveDate == null && t.JoinDate <= endDate)
            .ExecuteUpdateAsync(setters => setters.SetProperty(t => t.LeaveDate, endDate), ct);
      }
    }
  }

  //ActivateSafelyAsync – Kích hoạt hợp đồng an toàn, kiểm tra trạng thái phòng, người thuê và trùng lịch.
  /// <inheritdoc />
  public Task ActivateSafelyAsync(Contract contract, CancellationToken ct) =>
      ActivateSafelyAsync(contract, "system", ct);

  public async Task ActivateSafelyAsync(Contract contract, string actorUserId, CancellationToken ct)
  {
    var propertyId = await _db.Rooms.AsNoTracking().Where(x => x.Id == contract.RoomId).Select(x => x.PropertyId).SingleAsync(ct);
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Properties.FromSqlInterpolated($"SELECT * FROM dbo.Properties WITH (UPDLOCK, HOLDLOCK) WHERE Id = {propertyId}").AsNoTracking().SingleAsync(ct);
    var room = await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .SingleAsync(ct);
    var trackedContract = await _db.Contracts.FromSqlInterpolated($"SELECT * FROM dbo.Contracts WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.Id}")
        .SingleAsync(ct);
    await _db.Entry(trackedContract).ReloadAsync(ct);
    if (trackedContract.Status != ContractStatus.PendingOperatorConfirmation)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng phải ở trạng thái chờ chủ trọ/quản lý đối ký.");

    if (trackedContract.EndDate is { } end && end < RoomManagement.Business.Services.VietnamDate.Today)
      throw new BusinessException(BusinessErrorType.InvalidOperation,
          "CONTRACT_ALREADY_EXPIRED", "Hợp đồng đã quá ngày kết thúc.");

    if (room.Status != RoomStatus.Available || await HasOverlappingContractAsync(trackedContract, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ROOM_CONFLICT", "Phòng đã có hợp đồng trùng thời gian hoặc không khả dụng.");

    var invitation = trackedContract.Workflow == ContractWorkflow.Invitation;
    if (invitation)
    {
      if (trackedContract.OfferVersion <= 1 || trackedContract.TenantConfirmedAt is null ||
          trackedContract.TenantConfirmedOfferVersion != trackedContract.OfferVersion ||
          trackedContract.TenantConfirmedTermsHash != trackedContract.OfferTermsHash)
        throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED",
            "Phiên bản lời mời chưa đủ điều kiện duyệt.");
      await ValidateInvitationMembersAsync(trackedContract, room.MaxOccupants, ct);
    }
    else
    {
      var tenants = await _db.ContractTenants.Where(x => x.ContractId == trackedContract.Id && x.LeaveDate == null)
          .Select(x => x.TenantId).ToListAsync(ct);
      var partyCount = await _db.ContractTenants.CountAsync(x => x.ContractId == trackedContract.Id &&
          x.LeaveDate == null && x.Role == ContractTenantRole.ContractParty, ct);
      if (partyCount == 0 || trackedContract.TenancyMode == ContractTenancyMode.PrimaryTenantWithFamily && partyCount != 1 ||
          trackedContract.TenancyMode == ContractTenancyMode.CoTenancy && partyCount != tenants.Count)
        throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_PARTIES_INVALID",
            "Số người đứng tên không phù hợp với chế độ hợp đồng.");

      var contactCount = await (from link in _db.ContractTenants
                                join profile in _db.TenantProfiles on link.TenantId equals profile.Id
                                where link.ContractId == trackedContract.Id && link.IsContactPerson &&
                                    link.Role == ContractTenantRole.ContractParty &&
                                    link.LeaveDate == null && link.JoinDate <= trackedContract.StartDate &&
                                    (profile.PhoneNumber != null && profile.PhoneNumber != "" ||
                                     profile.Email != null && profile.Email != "")
                                select link.Id).CountAsync(ct);

      if (tenants.Count == 0 || tenants.Count > room.MaxOccupants || contactCount != 1 ||
          !await _db.ContractTenants.AnyAsync(x => x.ContractId == trackedContract.Id &&
              x.JoinDate <= trackedContract.StartDate && x.LeaveDate == null, ct))
        throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_TENANT_CONFLICT", "Phòng vượt sức chứa hoặc thiếu người liên hệ hợp lệ.");

      var currentRulesId = await _db.ContractRulesVersions.AsNoTracking().Where(x => x.PropertyId == propertyId && x.IsActive)
          .OrderByDescending(x => x.VersionNumber).Select(x => (Guid?)x.Id).FirstOrDefaultAsync(ct);
      if (currentRulesId is null)
        throw new BusinessException(BusinessErrorType.InvalidOperation, "RULES_REQUIRED", "Chủ trọ cần lưu nội quy trước khi kích hoạt.");

      if (trackedContract.OfferRulesVersionId != currentRulesId)
        throw new BusinessException(BusinessErrorType.InvalidOperation, "RULES_VERSION_CHANGED",
            "Nội quy khu trọ đã thay đổi sau khi gửi đề nghị. Vui lòng gửi lại đề nghị để người thuê xác nhận.");

      var representativeUserId = await (from link in _db.ContractTenants
                                        join profile in _db.TenantProfiles on link.TenantId equals profile.Id
                                        where link.ContractId == trackedContract.Id &&
                                              link.LeaveDate == null &&
                                              link.IsContactPerson &&
                                              link.Role == ContractTenantRole.ContractParty
                                        select profile.UserId).SingleOrDefaultAsync(ct);

      var representativeConfirmed = trackedContract.TenantConfirmedAt is not null &&
          trackedContract.TenantConfirmedByUserId == representativeUserId &&
          trackedContract.TenantConfirmedOfferVersion == trackedContract.OfferVersion &&
          trackedContract.TenantConfirmedTermsHash == trackedContract.OfferTermsHash &&
          trackedContract.TenantConfirmedRulesVersionId == trackedContract.OfferRulesVersionId;
      if (string.IsNullOrWhiteSpace(representativeUserId) || !representativeConfirmed)
      {
        throw new BusinessException(BusinessErrorType.InvalidOperation, "REPRESENTATIVE_CONFIRMATION_REQUIRED",
            "Người thuê đại diện chưa xác nhận phiên bản đề nghị hợp đồng và nội quy hiện tại.");
      }
    }

    var now = DateTime.UtcNow;
    trackedContract.Status = invitation && trackedContract.StartDate > VietnamDate.Today
        ? ContractStatus.PendingStart : ContractStatus.Active;
    trackedContract.OperatorConfirmedAt = now;
    trackedContract.OperatorConfirmedByUserId = actorUserId;
    trackedContract.UpdatedAt = now;

    _db.ContractOfferEvents.Add(new ContractOfferEvent
    {
      Id = Guid.NewGuid(),
      ContractId = trackedContract.Id,
      OfferVersion = trackedContract.OfferVersion,
      Action = "OperatorCountersigned",
      TermsHash = trackedContract.OfferTermsHash ?? string.Empty,
      RulesVersionId = trackedContract.OfferRulesVersionId ?? Guid.Empty,
      SnapshotJson = trackedContract.OfferSnapshotJson ?? "{}",
      ActorUserId = actorUserId,
      CreatedAt = now
    });

    if (trackedContract.OfferVersion > 1)
    {
      var effective = trackedContract.Status == ContractStatus.PendingStart
          ? $"Hợp đồng sẽ có hiệu lực từ {trackedContract.StartDate:dd/MM/yyyy}."
          : "Hợp đồng đã có hiệu lực.";
      await NotifyOfferOutcomeAsync(trackedContract, "ContractOfferApproved", "Chủ trọ đã duyệt hợp đồng",
          $"Chủ trọ đã duyệt phiên bản {trackedContract.OfferVersion} của hợp đồng {trackedContract.ContractCode}. {effective}",
          actorUserId, ct);
    }
    else
      await NotifyContractTenantsAsync(trackedContract.Id, "ContractActivated",
          "Hợp đồng đã được kích hoạt",
          $"Hợp đồng {trackedContract.ContractCode} đã được phía chủ trọ đối ký và có hiệu lực.",
          actorUserId, ct);
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);

    contract.Status = trackedContract.Status;
    contract.OperatorConfirmedAt = trackedContract.OperatorConfirmedAt;
    contract.OperatorConfirmedByUserId = trackedContract.OperatorConfirmedByUserId;
    contract.UpdatedAt = trackedContract.UpdatedAt;

  }

  //CloseSafelyAsync – Đóng hợp đồng an toàn, cập nhật trạng thái, ngày đóng và lý do.
  /// <inheritdoc />
  public async Task CloseSafelyAsync(Contract contract, ContractStatus expectedStatus,
    ContractStatus newStatus, DateOnly closedOn, string? reason, CancellationToken ct, string? actorUserId = null)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var currentStatus = await _db.Contracts.AsNoTracking().Where(c => c.Id == contract.Id)
        .Select(c => c.Status).SingleAsync(ct);
    if (currentStatus != expectedStatus)
      throw new BusinessException(BusinessErrorType.Conflict,
          "CONTRACT_ALREADY_CHANGED", "Hợp đồng đã thay đổi trạng thái.");
    if (newStatus == ContractStatus.Cancelled &&
        expectedStatus is ContractStatus.Draft or ContractStatus.PendingTenantConfirmation
            or ContractStatus.PendingOperatorConfirmation or ContractStatus.PendingStart)
    {
      var depositId = await _db.Invoices.AsNoTracking()
          .Where(x => x.ContractId == contract.Id && x.InvoiceType == InvoiceType.Deposit &&
              x.Status != InvoiceStatus.Cancelled)
          .Select(x => (Guid?)x.Id).SingleOrDefaultAsync(ct);
      if (depositId is { } invoiceId)
      {
        await InvoiceTransactionLock.AcquireAsync(_db, invoiceId, ct);
        var deposit = await _db.Invoices.SingleAsync(x => x.Id == invoiceId, ct);
        if (await InvoiceFinancialActivity.ExistsAsync(_db, deposit, ct))
          throw new BusinessException(BusinessErrorType.Conflict,
              "CONTRACT_DEPOSIT_HAS_FINANCIAL_ACTIVITY",
              "Hóa đơn cọc đã có giao dịch. Vui lòng dùng quy trình hủy hợp đồng có cọc.");
        deposit.Status = InvoiceStatus.Cancelled;
      }
    }
    contract.Status = newStatus;
    contract.ClosedOn = closedOn;
    contract.ClosureReason = reason;
    contract.UpdatedAt = DateTime.UtcNow;
    if ((contract.OfferVersion > 0 || expectedStatus != ContractStatus.Draft) && newStatus == ContractStatus.Cancelled)
      await NotifyOfferOutcomeAsync(contract, "ContractCancelled", "Đề nghị hợp đồng đã bị hủy",
          $"Đề nghị hợp đồng {contract.ContractCode} đã bị phía chủ trọ hủy.", actorUserId, ct);
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
  }

  public async Task<Contract> RequestCancelWithDepositAsync(Contract contract, ContractStatus expectedStatus,
      string reason, string actorUserId, CancellationToken ct)
  {
    await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var tracked = await _db.Contracts.SingleAsync(x => x.Id == contract.Id, ct);
    if (tracked.Status != expectedStatus ||
        expectedStatus is not (ContractStatus.Draft or ContractStatus.PendingTenantConfirmation
            or ContractStatus.PendingOperatorConfirmation or ContractStatus.PendingStart))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng đã thay đổi trạng thái.");
    var depositId = await _db.Invoices.AsNoTracking()
        .Where(x => x.ContractId == contract.Id && x.InvoiceType == InvoiceType.Deposit &&
            x.Status != InvoiceStatus.Cancelled)
        .Select(x => (Guid?)x.Id).SingleOrDefaultAsync(ct);
    if (depositId is { } invoiceId)
    {
      await InvoiceTransactionLock.AcquireAsync(_db, invoiceId, ct);
      if (await _db.Payments.AnyAsync(p => p.InvoiceId == invoiceId && p.Status == PaymentStatus.Pending, ct))
        throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_DEPOSIT_PENDING_PAYMENT",
            "Hóa đơn cọc đang có giao dịch chờ duyệt. Vui lòng duyệt hoặc từ chối trước khi hủy hợp đồng.");
    }
    var held = await _db.ContractDepositBalances.AsNoTracking()
        .Where(x => x.ContractId == contract.Id)
        .SumAsync(x => (decimal?)x.DepositHeld, ct) ?? 0;
    if (held <= 0)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_NO_DEPOSIT_TO_SETTLE",
          "Hợp đồng chưa có tiền cọc đang giữ. Vui lòng dùng thao tác hủy thông thường.");
    tracked.Status = ContractStatus.PendingCancelSettlement;
    tracked.ClosureReason = reason;
    tracked.UpdatedAt = DateTime.UtcNow;
    await NotifyOfferOutcomeAsync(tracked, "ContractOfferCancelRequested", "Yêu cầu hủy hợp đồng đang xử lý cọc",
        $"Hợp đồng {contract.ContractCode} đang được làm thủ tục hủy và đối soát khoản cọc. Lý do: {reason}.",
        actorUserId, ct);
    await SaveAsync(ct);
    await tx.CommitAsync(ct);
    return tracked;
  }

  public async Task<Contract> CompleteCancelWithDepositAsync(Contract contract, string disposition,
      decimal refundAmount, decimal forfeitedAmount, string? note, string actorUserId, CancellationToken ct)
  {
    await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var tracked = await _db.Contracts.SingleAsync(x => x.Id == contract.Id, ct);
    if (tracked.Status != ContractStatus.PendingCancelSettlement)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng đã thay đổi trạng thái.");
    if (await _db.ContractSettlements.AnyAsync(x => x.ContractId == contract.Id, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_SETTLED", "Hợp đồng đã có bản ghi tất toán.");
    var depositId = await _db.Invoices.AsNoTracking()
        .Where(x => x.ContractId == contract.Id && x.InvoiceType == InvoiceType.Deposit &&
            x.Status == InvoiceStatus.Issued)
        .Select(x => (Guid?)x.Id).SingleOrDefaultAsync(ct);
    if (depositId is { } invoiceId)
    {
      await InvoiceTransactionLock.AcquireAsync(_db, invoiceId, ct);
      if (await _db.Payments.AnyAsync(p => p.InvoiceId == invoiceId && p.Status == PaymentStatus.Pending, ct))
        throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_DEPOSIT_PENDING_PAYMENT",
            "Hóa đơn cọc đang có giao dịch chờ duyệt. Vui lòng duyệt hoặc từ chối trước khi hoàn tất hủy.");
      var remaining = await _db.InvoiceBalances.AsNoTracking()
          .Where(x => x.InvoiceId == invoiceId)
          .Select(x => x.RemainingAmount).SingleOrDefaultAsync(ct);
      if (remaining > 0)
      {
        var writeOffKey = $"cancel-deposit-writeoff:{contract.Id:N}";
        if (!await _db.InvoiceAdjustments.AnyAsync(x => x.IdempotencyKey == writeOffKey, ct))
        {
          _db.InvoiceAdjustments.Add(new InvoiceAdjustment
          {
            Id = Guid.NewGuid(),
            InvoiceId = invoiceId,
            AdjustmentType = InvoiceAdjustmentType.WriteOff,
            Amount = remaining,
            Reason = "Đóng phần tiền cọc chưa thu khi hủy hợp đồng.",
            IdempotencyKey = writeOffKey,
            CreatedByUserId = actorUserId,
            CreatedAt = DateTime.UtcNow
          });
        }
      }
    }
    var held = await _db.ContractDepositBalances.AsNoTracking()
        .Where(x => x.ContractId == contract.Id)
        .SumAsync(x => (decimal?)x.DepositHeld, ct) ?? 0;
    if (held <= 0 || refundAmount + forfeitedAmount != held)
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_DEPOSIT_UNRESOLVED",
          "Tổng số tiền hoàn và số tiền giữ lại phải bằng đúng số cọc đang giữ.");
    var validDisposition = disposition switch
    {
      "CancelRefunded" => refundAmount == held && forfeitedAmount == 0,
      "CancelPartialRefund" => refundAmount > 0 && forfeitedAmount > 0,
      "CancelForfeited" => refundAmount == 0 && forfeitedAmount == held,
      _ => false
    };
    if (!validDisposition)
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_CANCEL_SETTLEMENT_INVALID",
          "Phương án xử lý cọc không khớp với số tiền hoàn và giữ lại.");
    _db.ContractSettlements.Add(new ContractSettlement
    {
      Id = Guid.NewGuid(),
      ContractId = contract.Id,
      SettlementDate = VietnamDate.Today,
      DepositAmount = held,
      OutstandingAmount = 0,
      DamageFee = 0,
      OtherFee = 0,
      RefundAmount = refundAmount,
      ForfeitedAmount = forfeitedAmount,
      DepositDisposition = disposition,
      Note = note,
      CreatedAt = DateTime.UtcNow
    });
    tracked.Status = ContractStatus.Cancelled;
    tracked.ClosedOn = VietnamDate.Today;
    tracked.UpdatedAt = DateTime.UtcNow;
    await NotifyOfferOutcomeAsync(tracked, "ContractCancelled", "Hoàn tất hủy hợp đồng và xử lý cọc",
        $"Hợp đồng {contract.ContractCode} đã hoàn tất hủy. Hoàn cọc: {refundAmount:N0} đ, giữ lại: {forfeitedAmount:N0} đ.",
        actorUserId, ct);
    await SaveAsync(ct);
    await tx.CommitAsync(ct);
    return tracked;
  }

  public async Task StartEarlyExitAsync(Contract contract, string reason, CancellationToken ct, string? actorUserId = null)
  {
    await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    if (!await _db.Contracts.AnyAsync(x => x.Id == contract.Id && x.Status == ContractStatus.Active, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng đã đổi trạng thái.");
    contract.Status = ContractStatus.PendingMoveOut;
    contract.ClosureReason = reason;
    contract.UpdatedAt = DateTime.UtcNow;
    await NotifyContractTenantsAsync(contract.Id, "ContractTerminated", "Thông báo kết thúc hợp đồng",
        $"Hợp đồng {contract.ContractCode} đã được ghi nhận kết thúc/trả phòng. Lý do: {reason}.", actorUserId, ct);
    await SaveAsync(ct);
    await tx.CommitAsync(ct);
  }

  public async Task HandoverAsync(Contract contract, DateOnly handoverOn, CancellationToken ct, string? actorUserId = null)
  {
    await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    if (!await _db.Contracts.AnyAsync(x => x.Id == contract.Id && x.Status == ContractStatus.PendingMoveOut, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng đã đổi trạng thái.");
    var current = await _db.Contracts.AsNoTracking().SingleAsync(x => x.Id == contract.Id, ct);
    var prerequisites = await GetReadingPrerequisitesAsync(current, (short)handoverOn.Year, (byte)handoverOn.Month, ct);
    EnsurePreviousPeriodsComplete(prerequisites);
    var finalReadings = await _db.MeterReadings.Where(x => x.ContractId == contract.Id &&
        x.Year == handoverOn.Year && x.Month == handoverOn.Month).ToListAsync(ct);
    foreach (var reading in finalReadings)
      EnsureReadingContinuity(prerequisites, reading.MeterType, reading.PreviousValue);
    var readingCount = await _db.MeterReadings.CountAsync(x => x.ContractId == contract.Id &&
        x.Year == handoverOn.Year && x.Month == handoverOn.Month &&
        (x.MeterType == UtilityType.Electricity || x.MeterType == UtilityType.Water), ct);
    if (readingCount != 2)
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_FINAL_READINGS_MISSING", "Cần nhập đủ chỉ số điện và nước cuối trước khi bàn giao.");
    if (await _db.Invoices.AnyAsync(x => x.ContractId == contract.Id && x.InvoiceType == InvoiceType.Monthly &&
        x.BillingYear == handoverOn.Year && x.BillingMonth == handoverOn.Month &&
        x.Status != InvoiceStatus.Cancelled, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_FINAL_INVOICE_EXISTS",
          "Tháng bàn giao đã có hóa đơn. Cần xử lý chứng từ này trước khi bàn giao.");
    if (await _db.Invoices.AnyAsync(x => x.ContractId == contract.Id && x.InvoiceType == InvoiceType.Monthly &&
        x.Status != InvoiceStatus.Cancelled &&
        (x.BillingYear > handoverOn.Year || x.BillingYear == handoverOn.Year && x.BillingMonth > handoverOn.Month), ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_FUTURE_INVOICE_EXISTS", "Cần xử lý hóa đơn sau ngày bàn giao trước.");
    var links = await _db.ContractTenants.Where(x => x.ContractId == contract.Id && x.LeaveDate == null).ToListAsync(ct);
    if (links.Count == 0 || links.Any(x => x.JoinDate > handoverOn))
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_HANDOVER_INVALID", "Ngày bàn giao trước ngày có người vào ở.");
    foreach (var link in links) link.LeaveDate = handoverOn;
    contract.HandoverOn = handoverOn;
    contract.Status = ContractStatus.PendingSettlement;
    contract.UpdatedAt = DateTime.UtcNow;
    await NotifyContractTenantsAsync(contract.Id, "ContractMoveOut", "Xác nhận bàn giao trả phòng",
        $"Hợp đồng {contract.ContractCode} đã hoàn tất bàn giao phòng ngày {handoverOn:yyyy-MM-dd}.", actorUserId, ct);
    await SaveAsync(ct);
    await tx.CommitAsync(ct);
  }

  public async Task<MeterReading> RecordContractReadingAsync(Contract contract, UtilityType type,
      short year, byte month, decimal previousValue, decimal currentValue, CancellationToken ct, string? expectedVersion = null)
  {
    await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var current = await _db.Contracts.AsNoTracking().SingleAsync(x => x.Id == contract.Id, ct);
    if (current.Status is not (ContractStatus.Active or ContractStatus.PendingMoveOut or ContractStatus.PendingSettlement))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng đã đổi trạng thái.");
    var periodStart = new DateOnly(year, month, 1);
    var periodEnd = periodStart.AddMonths(1).AddDays(-1);
    if (periodEnd < current.StartDate || periodStart > (current.HandoverOn ?? current.EndDate ?? DateOnly.MaxValue))
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_READING_PERIOD_INVALID", "Kỳ chỉ số không thuộc hợp đồng.");
    var prerequisites = await GetReadingPrerequisitesAsync(current, year, month, ct);
    if (expectedVersion is not null && expectedVersion != prerequisites.Version)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_READINGS_CHANGED",
          "Chỉ số đã được người khác cập nhật. Dữ liệu mới nhất sẽ được tải lại.");
    EnsurePreviousPeriodsComplete(prerequisites);
    EnsureReadingContinuity(prerequisites, type, previousValue);
    if ((type == UtilityType.Electricity ? prerequisites.ElectricityReading : prerequisites.WaterReading) is not null)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_READING_EXISTS",
          "Chỉ số kỳ này đã được nhập. Vui lòng tải lại dữ liệu mới nhất.");
    var nextPeriod = periodStart.AddMonths(1);
    var nextReading = await new BillingInputStore(_db).ReadingForContractAsync(current, type,
        (short)nextPeriod.Year, (byte)nextPeriod.Month, ct);
    if (nextReading is not null && nextReading.PreviousValue != currentValue)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_READING_NEXT_MISMATCH",
          "Chỉ số cuối không khớp chỉ số đầu kỳ sau đã lưu. Vui lòng kiểm tra lại dữ liệu.");
    if (await _db.Invoices.AnyAsync(x => x.ContractId == contract.Id && x.InvoiceType == InvoiceType.Monthly &&
        x.BillingYear == year && x.BillingMonth == month && x.Status != InvoiceStatus.Cancelled, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_INVOICE_EXISTS", "Kỳ này đã có hóa đơn.");
    if (await _db.MeterReadings.AnyAsync(x => x.ContractId == contract.Id && x.MeterType == type && x.Year == year && x.Month == month, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_READING_EXISTS", "Chỉ số kỳ này đã được nhập.");
    var priorHandover = await _db.Contracts.AsNoTracking().Where(x => x.Id != contract.Id && x.RoomId == contract.RoomId &&
        x.HandoverOn != null && x.HandoverOn < current.StartDate)
        .OrderByDescending(x => x.HandoverOn).Select(x => new { x.Id, x.HandoverOn }).FirstOrDefaultAsync(ct);
    if (priorHandover is not null)
    {
      var priorValue = await _db.MeterReadings.AsNoTracking().Where(x => x.ContractId == priorHandover.Id &&
          x.MeterType == type && x.Year == priorHandover.HandoverOn!.Value.Year &&
          x.Month == priorHandover.HandoverOn.Value.Month).Select(x => (decimal?)x.CurrentValue).SingleOrDefaultAsync(ct);
      if (priorValue is { } value && previousValue != value &&
          year == current.StartDate.Year && month == current.StartDate.Month)
        throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_READING_HANDOVER_GAP", "Chỉ số đầu của người thuê mới phải bằng chỉ số bàn giao trước.");
    }
    var reading = new MeterReading
    {
      Id = Guid.NewGuid(),
      ContractId = contract.Id,
      RoomId = contract.RoomId,
      MeterType = type,
      Year = year,
      Month = month,
      PreviousValue = previousValue,
      CurrentValue = currentValue,
      RecordedAt = DateTime.UtcNow
    };
    _db.MeterReadings.Add(reading);
    await SaveAsync(ct);
    await tx.CommitAsync(ct);
    return reading;
  }

  public async Task<IReadOnlyList<MeterReading>> ListContractReadingsAsync(Guid contractId, CancellationToken ct) =>
      await _db.MeterReadings.AsNoTracking().Where(x => x.ContractId == contractId)
          .OrderByDescending(x => x.Year).ThenByDescending(x => x.Month).ThenBy(x => x.MeterType)
          .ToListAsync(ct);

  public async Task<ContractReadingPrerequisites> GetReadingPrerequisitesAsync(Contract contract,
      short year, byte month, CancellationToken ct)
  {
    var target = new DateOnly(year, month, 1);
    var missing = new List<MissingContractMeterPeriod>();
    var inputs = new BillingInputStore(_db);
    decimal? electricity = null;
    decimal? water = null;
    MeterReading? targetElectricity = null;
    MeterReading? targetWater = null;
    var readings = new List<MeterReading>();
    var firstPeriod = new DateOnly(contract.StartDate.Year, contract.StartDate.Month, 1);
    for (var period = firstPeriod;
         period <= target; period = period.AddMonths(1))
    {
      var electricReading = await inputs.ReadingForContractAsync(contract, UtilityType.Electricity,
          (short)period.Year, (byte)period.Month, ct);
      var waterReading = await inputs.ReadingForContractAsync(contract, UtilityType.Water,
          (short)period.Year, (byte)period.Month, ct);
      if (electricReading is not null) readings.Add(electricReading);
      if (waterReading is not null) readings.Add(waterReading);
      if (period == target)
      {
        targetElectricity = electricReading;
        targetWater = waterReading;
        break;
      }
      var missingTypes = new List<UtilityType>();
      if (electricReading is null) missingTypes.Add(UtilityType.Electricity);
      if (waterReading is null) missingTypes.Add(UtilityType.Water);
      if (missingTypes.Count > 0)
        missing.Add(new((short)period.Year, (byte)period.Month, missingTypes));
      electricity = electricReading?.CurrentValue;
      water = waterReading?.CurrentValue;
    }
    if (target == firstPeriod)
    {
      var predecessor = await _db.Contracts.AsNoTracking()
          .Where(x => x.RoomId == contract.RoomId && x.Id != contract.Id &&
              (x.Status == ContractStatus.Terminated || x.Status == ContractStatus.Expired ||
               x.Status == ContractStatus.PendingSettlement || x.Status == ContractStatus.PendingMoveOut ||
               x.Status == ContractStatus.Active) &&
              x.StartDate <= contract.StartDate &&
              (x.HandoverOn != null && x.HandoverOn <= contract.StartDate ||
               x.HandoverOn == null && x.ClosedOn != null && x.ClosedOn <= contract.StartDate ||
               x.HandoverOn == null && x.ClosedOn == null && x.EndDate != null && x.EndDate <= contract.StartDate))
          .OrderByDescending(x => x.HandoverOn ?? x.ClosedOn ?? x.EndDate)
          .ThenByDescending(x => x.StartDate)
          .ThenByDescending(x => x.CreatedAt)
          .FirstOrDefaultAsync(ct);

      if (predecessor is not null)
      {
        var refDate = (predecessor.HandoverOn ?? predecessor.ClosedOn ?? predecessor.EndDate)!.Value;
        var prevReadings = await _db.MeterReadings.AsNoTracking()
            .Where(x => x.RoomId == contract.RoomId &&
                x.Year == refDate.Year && x.Month == refDate.Month &&
                (x.ContractId == predecessor.Id || x.ContractId == null))
            .OrderByDescending(x => x.ContractId != null)
            .ThenByDescending(x => x.RecordedAt)
            .ToListAsync(ct);
        electricity = prevReadings.FirstOrDefault(x => x.MeterType == UtilityType.Electricity)?.CurrentValue;
        water = prevReadings.FirstOrDefault(x => x.MeterType == UtilityType.Water)?.CurrentValue;
      }
      else
      {
        var prevMonth = firstPeriod.AddMonths(-1);
        var prevReadings = await _db.MeterReadings.AsNoTracking()
            .Where(x => x.RoomId == contract.RoomId &&
                x.Year == prevMonth.Year && x.Month == prevMonth.Month &&
                x.ContractId == null)
            .OrderByDescending(x => x.RecordedAt)
            .ToListAsync(ct);
        electricity = prevReadings.FirstOrDefault(x => x.MeterType == UtilityType.Electricity)?.CurrentValue;
        water = prevReadings.FirstOrDefault(x => x.MeterType == UtilityType.Water)?.CurrentValue;
      }

      if (electricity is null || water is null)
      {
        var opening = await _db.Rooms.AsNoTracking().Where(x => x.Id == contract.RoomId)
            .Select(x => new { x.OpeningElectricity, x.OpeningWater }).SingleAsync(ct);
        if (opening.OpeningElectricity is not null || opening.OpeningWater is not null)
        {
          var history = await _db.MeterReadings.AsNoTracking().Where(x => x.RoomId == contract.RoomId)
              .Select(x => x.MeterType).Distinct().ToListAsync(ct);
          if (electricity is null && !history.Contains(UtilityType.Electricity)) electricity = opening.OpeningElectricity;
          if (water is null && !history.Contains(UtilityType.Water)) water = opening.OpeningWater;
        }
      }
    }
    var snapshot = JsonSerializer.Serialize(new
    {
      contract.Id,
      contract.Status,
      contract.StartDate,
      contract.EndDate,
      contract.HandoverOn,
      target,
      readings,
      electricity,
      water
    });
    return new(missing, electricity, water)
    {
      Version = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot))),
      ElectricityReading = targetElectricity is null ? null : new(targetElectricity.Id, targetElectricity.PreviousValue, targetElectricity.CurrentValue),
      WaterReading = targetWater is null ? null : new(targetWater.Id, targetWater.PreviousValue, targetWater.CurrentValue)
    };
  }

  private static void EnsurePreviousPeriodsComplete(ContractReadingPrerequisites prerequisites)
  {
    if (prerequisites.MissingPeriods.Count == 0) return;
    var periods = string.Join(", ", prerequisites.MissingPeriods.Select(x =>
        $"{x.Month:D2}/{x.Year} ({string.Join(" và ", x.MissingTypes.Select(t => t == UtilityType.Electricity ? "điện" : "nước"))})"));
    throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_PREVIOUS_READINGS_MISSING",
        $"Cần nhập đủ chỉ số các tháng đã qua trước khi ghi chỉ số bàn giao. Còn thiếu: {periods}.");
  }

  private static void EnsureReadingContinuity(ContractReadingPrerequisites prerequisites,
      UtilityType type, decimal previousValue)
  {
    var expected = type == UtilityType.Electricity
        ? prerequisites.ElectricityPreviousValue : prerequisites.WaterPreviousValue;
    if (expected.HasValue && previousValue != expected.Value)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_READING_PREVIOUS_MISMATCH",
          $"Chỉ số đầu phải bằng chỉ số cuối tháng trước đã lưu ({expected.Value}).");
  }

  public async Task CompleteSettlementAsync(Contract contract, string disposition, decimal refundAmount,
      string? note, CancellationToken ct, string? actorUserId = null, bool allowUnpaidClose = false)
  {
    await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    if (!await _db.Contracts.AnyAsync(x => x.Id == contract.Id && x.Status == ContractStatus.PendingSettlement, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng đã đổi trạng thái.");
    var handoverOn = contract.HandoverOn ?? throw new BusinessException(BusinessErrorType.Conflict,
        "CONTRACT_HANDOVER_MISSING", "Chưa ghi nhận bàn giao phòng.");
    var issuedMonths = await _db.Invoices.AsNoTracking().Where(x => x.ContractId == contract.Id &&
        x.InvoiceType == InvoiceType.Monthly && x.Status == InvoiceStatus.Issued &&
        x.BillingYear != null && x.BillingMonth != null)
        .Select(x => new { x.BillingYear, x.BillingMonth }).ToListAsync(ct);
    var billedPeriods = issuedMonths.Select(x => (x.BillingYear!.Value, x.BillingMonth!.Value)).ToHashSet();
    for (var period = new DateOnly(contract.StartDate.Year, contract.StartDate.Month, 1);
         period <= handoverOn; period = period.AddMonths(1))
    {
      if (!billedPeriods.Contains(((short)period.Year, (byte)period.Month)))
        throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_MONTHLY_INVOICE_MISSING",
            "Còn tháng thuê chưa có hóa đơn đã phát hành.");
    }
    // validate kiểm tra điều kiện hợp đồng 
    var finalIssued = await _db.Invoices.AnyAsync(x => x.ContractId == contract.Id && x.InvoiceType == InvoiceType.Monthly &&
    x.BillingYear == handoverOn.Year && x.BillingMonth == handoverOn.Month && x.Status == InvoiceStatus.Issued, ct);
    var hasDraftInvoices = await _db.Invoices.AnyAsync(x => x.ContractId == contract.Id && x.Status == InvoiceStatus.Draft, ct);
    var balances = await _db.InvoiceBalances.AsNoTracking()
      .Where(x => x.ContractId == contract.Id && x.Status == "Issued")
      .Select(x => x.RemainingAmount).ToListAsync(ct);
    if (balances.Any(amount => amount < 0))
      throw BusinessException.Conflict("Còn tiền thu dư phải hoàn trước khi đóng hợp đồng.", "CONTRACT_CREDIT_TO_REFUND");
    if (await _db.Payments.AnyAsync(payment => payment.Status == PaymentStatus.Pending &&
        _db.Invoices.Any(invoice => invoice.Id == payment.InvoiceId && invoice.ContractId == contract.Id &&
            invoice.Status == InvoiceStatus.Issued), ct))
      throw BusinessException.Conflict("Còn khoản thanh toán chờ duyệt trước khi đóng hợp đồng.", "CONTRACT_PAYMENTS_PENDING");
    var outstandingAmount = balances.Where(amount => amount > 0).Sum();

    if (!finalIssued || hasDraftInvoices || (outstandingAmount > 0 && !allowUnpaidClose))
    { throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_FINANCIALS_OPEN", "Hóa đơn cuối hoặc công nợ chưa tất toán."); }
    if (allowUnpaidClose && outstandingAmount > 0 && string.IsNullOrWhiteSpace(note))
    {
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_SETTLEMENT_INVALID",
          "Cần nhập lý do khi đóng hợp đồng còn công nợ treo.");
    }

    var held = await _db.ContractDepositBalances.Where(x => x.ContractId == contract.Id)
        .SumAsync(x => (decimal?)x.DepositHeld, ct) ?? 0;
    if (disposition == "NoDeposit" && (held != 0 || refundAmount != 0) ||
        disposition == "Refunded" && (held <= 0 || refundAmount != held) ||
        disposition == "PartialRefund" && (refundAmount <= 0 || refundAmount >= held) ||
        disposition == "Forfeited" && (held <= 0 || refundAmount != 0) ||
        disposition == "Offset" && (held != 0 || refundAmount != 0) ||
        disposition is "PartialRefund" or "Forfeited" && string.IsNullOrWhiteSpace(note))
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_DEPOSIT_UNRESOLVED",
          "Số tiền hoàn và phương án xử lý cọc không khớp với số cọc đang giữ hoặc thiếu lý do giữ cọc.");
    if (await _db.ContractSettlements.AnyAsync(x => x.ContractId == contract.Id, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_SETTLED", "Hợp đồng đã có bản ghi tất toán.");
    _db.ContractSettlements.Add(new ContractSettlement
    {
      Id = Guid.NewGuid(),
      ContractId = contract.Id,
      SettlementDate = VietnamDate.Today,
      DepositAmount = held,
      OutstandingAmount = outstandingAmount,
      DamageFee = 0,
      OtherFee = 0,
      RefundAmount = refundAmount,
      ForfeitedAmount = disposition is "PartialRefund" or "Forfeited" ? held - refundAmount : 0,
      DepositDisposition = disposition,
      Note = note,
      CreatedAt = DateTime.UtcNow
    });
    var isNaturalExpiry = contract.EndDate is { } endDate &&
        handoverOn >= endDate &&
        string.IsNullOrWhiteSpace(contract.ClosureReason);
    contract.Status = isNaturalExpiry ? ContractStatus.Expired : ContractStatus.Terminated;
    contract.ClosedOn = VietnamDate.Today;
    contract.UpdatedAt = DateTime.UtcNow;

    var settledMessage = outstandingAmount > 0
    ? $"Hợp đồng {contract.ContractCode} đã kết thúc chờ hoàn tất thanh toán ({disposition}). Công nợ còn lại cần thanh toán: {outstandingAmount:N0} ₫."
    : $"Hợp đồng {contract.ContractCode} đã hoàn tất tất toán tiền cọc ({disposition}).";

    await NotifyContractTenantsAsync(contract.Id, "ContractSettled", "Hoàn tất tất toán hợp đồng", settledMessage, actorUserId, ct);
    await SaveAsync(ct);
    await tx.CommitAsync(ct);
  }

  public Task<ContractSettlement?> GetSettlementAsync(Guid contractId, CancellationToken ct) =>
      _db.ContractSettlements.AsNoTracking().SingleOrDefaultAsync(x => x.ContractId == contractId, ct);

  public async Task<ContractSettlement> SaveRefundEvidenceAsync(Guid contractId, Guid imageId, string blobName,
      string fileName, string contentType, long sizeBytes, string sha256, DateTime uploadedAt, CancellationToken ct)
  {
    await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var settlement = await _db.ContractSettlements.SingleOrDefaultAsync(x => x.ContractId == contractId, ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "SETTLEMENT_NOT_FOUND", "Chưa có bản ghi tất toán.");
    if (settlement.RefundAmount <= 0 ||
        settlement.DepositDisposition is not ("Refunded" or "PartialRefund" or "CancelRefunded" or "CancelPartialRefund"))
      throw new BusinessException(BusinessErrorType.Conflict, "SETTLEMENT_NO_REFUND", "Bản tất toán không có khoản hoàn cọc.");
    if (settlement.RefundEvidenceId is not null)
    {
      if (settlement.RefundEvidenceId == imageId && settlement.RefundEvidenceSha256 == sha256)
        return settlement;
      throw new BusinessException(BusinessErrorType.Conflict, "SETTLEMENT_EVIDENCE_EXISTS", "Khoản hoàn cọc đã có ảnh bằng chứng.");
    }
    settlement.RefundEvidenceId = imageId;
    settlement.RefundEvidenceBlobName = blobName;
    settlement.RefundEvidenceFileName = fileName;
    settlement.RefundEvidenceContentType = contentType;
    settlement.RefundEvidenceSizeBytes = sizeBytes;
    settlement.RefundEvidenceSha256 = sha256;
    settlement.RefundEvidenceUploadedAt = uploadedAt;
    await _db.SaveChangesAsync(ct);
    await tx.CommitAsync(ct);
    return settlement;
  }

  public async Task<DepositApplication> ApplyDepositAsync(Contract contract, Guid invoiceId, decimal amount,
      string reason, string idempotencyKey, string ownerId, CancellationToken ct)
  {
    await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var prior = await _db.DepositApplications.AsNoTracking().SingleOrDefaultAsync(x => x.IdempotencyKey == idempotencyKey, ct);
    if (prior is not null)
    {
      if (prior.ContractId != contract.Id || prior.TargetInvoiceId != invoiceId || prior.Amount != amount ||
          prior.Reason != reason || prior.AppliedByUserId != ownerId)
        throw new BusinessException(BusinessErrorType.Conflict, "DEPOSIT_IDEMPOTENCY_CONFLICT", "Mã yêu cầu đã được dùng cho khoản cấn trừ khác.");
      return prior;
    }
    if (!await _db.Contracts.AnyAsync(x => x.Id == contract.Id && x.Status == ContractStatus.PendingSettlement, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng đã đổi trạng thái.");
    await InvoiceTransactionLock.AcquireAsync(_db, invoiceId, ct);
    var invoice = await _db.Invoices.AsNoTracking().SingleOrDefaultAsync(x => x.Id == invoiceId &&
        x.ContractId == contract.Id &&
        (x.InvoiceType == InvoiceType.Monthly || x.InvoiceType == InvoiceType.Damage || x.InvoiceType == InvoiceType.Other) &&
        x.Status == InvoiceStatus.Issued, ct);
    if (invoice is null)
      throw new BusinessException(BusinessErrorType.NotFound, "INVOICE_NOT_FOUND", "Không tìm thấy hóa đơn công nợ đã phát hành của hợp đồng.");
    var balance = await _db.InvoiceBalances.SingleAsync(x => x.InvoiceId == invoiceId, ct);
    var depositHeld = await _db.ContractDepositBalances.Where(x => x.ContractId == contract.Id)
        .SumAsync(x => (decimal?)x.DepositHeld, ct) ?? 0;
    if (amount > balance.RemainingAmount || amount > depositHeld)
      throw new BusinessException(BusinessErrorType.Conflict, "DEPOSIT_AMOUNT_EXCEEDS_BALANCE", "Khoản cấn trừ vượt công nợ hoặc tiền cọc đang giữ.");
    var application = new DepositApplication
    {
      Id = Guid.NewGuid(),
      ContractId = contract.Id,
      TargetInvoiceId = invoiceId,
      Amount = amount,
      Reason = reason,
      IdempotencyKey = idempotencyKey,
      AppliedByUserId = ownerId,
      AppliedAt = DateTime.UtcNow
    };
    _db.DepositApplications.Add(application);
    await SaveAsync(ct);
    await tx.CommitAsync(ct);
    return application;
  }

  // CreateWithDepositAsync – Lưu hợp đồng và toàn bộ chứng từ cọc cùng lúc.
  /// <inheritdoc />
  public async Task CreateWithDepositAsync(Guid propertyId, string ownerId,
      ContractCreation creation, CancellationToken ct)
  {
    var contract = creation.Contract;
    if ((contract.DepositAmount > 0) != (creation.DepositInvoice is not null) ||
        (creation.DepositInvoice is null) != (creation.DepositItem is null) ||
        (creation.InitialPayment is null) != (creation.InitialPaymentReview is null) ||
        creation.InitialPayment is not null && creation.DepositInvoice is null)
      throw new ArgumentException("Bộ chứng từ tạo hợp đồng không đầy đủ.", nameof(creation));

    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var room = await _db.Rooms.FromSqlInterpolated(
        $"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleOrDefaultAsync(ct);
    if (room is null || room.PropertyId != propertyId ||
        !await _db.Properties.AnyAsync(p => p.Id == propertyId && p.OwnerUserId == ownerId && p.IsActive, ct))
      throw new BusinessException(BusinessErrorType.NotFound,
          "ROOM_NOT_FOUND", "Không tìm thấy phòng trong khu trọ.");

    await ThrowIfPeriodOverlapsAsync(contract, ct);
    await ThrowIfBackdatedRatesMissingAsync(propertyId, contract.StartDate, ct);

    var members = creation.Members;
    if (members is not null)
    {
      if (members.Count == 0 || members.Count > room.MaxOccupants ||
          members.Count(m => m.IsContactPerson && m.Role == ContractTenantRole.ContractParty) != 1 ||
          members.Any(m => string.IsNullOrWhiteSpace(m.UserId) || !Enum.IsDefined(m.Role) ||
              contract.TenancyMode == ContractTenancyMode.CoTenancy && m.Role != ContractTenantRole.ContractParty) ||
          members.Select(m => m.UserId.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Count() != members.Count ||
          contract.TenancyMode == ContractTenancyMode.PrimaryTenantWithFamily &&
              members.Count(m => m.Role == ContractTenantRole.ContractParty) != 1)
        throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_MEMBERS_INVALID",
            "Danh sách người tham gia hợp đồng không hợp lệ.");

      foreach (var member in members)
      {
        var userId = member.UserId.Trim();
        var user = await _db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == userId &&
            u.Role == UserRoles.Tenant && u.IsActive && u.DeletedAt == null, ct)
            ?? throw new BusinessException(BusinessErrorType.NotFound, "TENANT_NOT_FOUND",
                "Không tìm thấy tài khoản người thuê.");
        var profile = await _db.TenantProfiles
            .OrderBy(p => p.OwnerLandlordUserId == null ? 0 : 1)
            .FirstOrDefaultAsync(p => p.UserId == userId, ct);
        if (profile is null)
        {
          profile = new TenantProfile
          {
            Id = Guid.NewGuid(),
            UserId = userId,
            OwnerLandlordUserId = null,
            CreatedByUserId = userId,
            FullName = user.FullName ?? user.UserName,
            PhoneNumber = user.PhoneNumber,
            Email = user.Email,
            CitizenId = user.CitizenId,
            DateOfBirth = user.DateOfBirth,
            PermanentAddress = user.Address,
            CreatedAt = DateTime.UtcNow
          };
          _db.TenantProfiles.Add(profile);
        }
        if (string.IsNullOrWhiteSpace(profile.FullName) ||
            member.IsContactPerson && string.IsNullOrWhiteSpace(profile.PhoneNumber) &&
                string.IsNullOrWhiteSpace(profile.Email))
          throw new BusinessException(BusinessErrorType.Validation, "TENANT_PROFILE_INCOMPLETE",
              "Người đại diện cần có họ tên và số điện thoại hoặc email.");
        _db.ContractTenants.Add(new ContractTenant
        {
          Id = Guid.NewGuid(),
          ContractId = contract.Id,
          TenantId = profile.Id,
          JoinDate = contract.StartDate,
          IsContactPerson = member.IsContactPerson,
          Role = member.Role,
          OnlineRulesRequired = false,
          ResidenceApprovedAt = member.Role == ContractTenantRole.AuthorizedOccupant ? DateTime.UtcNow : null,
          ResidenceApprovedByUserId = member.Role == ContractTenantRole.AuthorizedOccupant ? ownerId : null,
          CreatedAt = DateTime.UtcNow
        });
      }
    }

    if (creation.RoomServices is { } requestedServices)
    {
      // The initial month's service is charged in full, even when the contract starts mid-month.
      var effective = new DateOnly(contract.StartDate.Year, contract.StartDate.Month, 1);
      var desiredIds = requestedServices.Select(x => x.ServiceId).ToArray();
      var catalog = await _db.Services.AsNoTracking().Where(x => desiredIds.Contains(x.Id) &&
          x.PropertyId == propertyId && x.IsActive).ToDictionaryAsync(x => x.Id, ct);
      if (catalog.Count != desiredIds.Length || requestedServices.Any(x => x.Quantity <= 0 ||
          x.CustomPrice is < 0 || x.CustomPrice is { } p && p != decimal.Round(p, 2) ||
          x.CustomPrice is null && catalog[x.ServiceId].DefaultPrice is null))
        throw new BusinessException(BusinessErrorType.Validation, "ROOM_SERVICE_INVALID",
            "Dịch vụ hoặc giá dịch vụ không hợp lệ.");
      contract.HasContractServices = true;
      foreach (var wanted in requestedServices)
      {
        var price = wanted.CustomPrice ?? catalog[wanted.ServiceId].DefaultPrice;
        _db.RoomServices.Add(new RoomManagement.Domain.Entities.RoomService
        {
          Id = Guid.NewGuid(),
          RoomId = room.Id,
          ContractId = contract.Id,
          ServiceId = wanted.ServiceId,
          Quantity = wanted.Quantity,
          CustomPrice = price,
          StartDate = effective,
          CreatedAt = DateTime.UtcNow
        });
      }
    }

    _db.Contracts.Add(contract);
    if (creation.DepositInvoice is { } invoice)
    {
      _db.Invoices.Add(invoice);
      _db.InvoiceItems.Add(creation.DepositItem!);
    }
    if (creation.InitialPayment is { } payment)
    {
      _db.Payments.Add(payment);
      _db.PaymentReviewEvents.Add(creation.InitialPaymentReview!);
    }
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
  }
  // SaveAsync – Lưu thay đổi vào database và xử lý lỗi trùng dữ liệu.
  /// <inheritdoc />
  public async Task SaveAsync(CancellationToken ct)
  {
    try { await _db.SaveChangesAsync(ct); }
    catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
    {
      throw new BusinessException(BusinessErrorType.Conflict,
          "CONTRACT_CONFLICT", "Mã hợp đồng, phòng đang thuê hoặc liên kết người thuê bị trùng.", ex);
    }
  }

  /// <summary>Ghi nhận cam kết đã ký ngoài hệ thống và xác nhận bởi chủ trọ; giữ phiên bản cũ khi ký lại.</summary>
  public async Task<MemberCommitment> ConfirmCommitmentAsync(Contract contract, Guid linkId,
      ConfirmMemberCommitmentInput input, string ownerId, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var status = await _db.Contracts.Where(x => x.Id == contract.Id).Select(x => x.Status).SingleAsync(ct);
    if (status is not (ContractStatus.Draft or ContractStatus.Active))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED", "Hợp đồng không còn nhận cam kết.");
    var link = await _db.ContractTenants.SingleOrDefaultAsync(x => x.Id == linkId && x.ContractId == contract.Id, ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_TENANT_NOT_FOUND", "Không tìm thấy thành viên trong hợp đồng.");
    if (link.LeaveDate is not null)
      throw new BusinessException(BusinessErrorType.InvalidOperation, "TENANT_ALREADY_LEFT", "Người thuê đã rời hợp đồng.");
    var member = await _db.TenantProfiles.AsNoTracking().SingleAsync(x => x.Id == link.TenantId, ct);
    if (member.DateOfBirth is not { } birthday || birthday > input.SignedOn)
      throw new BusinessException(BusinessErrorType.Validation, "TENANT_DOB_REQUIRED",
          "Hồ sơ người thuê cần ngày sinh hợp lệ trước khi xác nhận cam kết.");
    var signer = input.SignerTenantProfileId is { } signerId
        ? await _db.TenantProfiles.AsNoTracking().SingleOrDefaultAsync(x => x.Id == signerId &&
            x.OwnerLandlordUserId == ownerId, ct) : null;
    if (input.SignerTenantProfileId.HasValue && signer is null)
      throw new BusinessException(BusinessErrorType.NotFound, "SIGNER_PROFILE_NOT_FOUND", "Không tìm thấy hồ sơ người ký thay.");
    if (birthday.AddYears(18) > input.SignedOn &&
        (signer is null || signer.Id == member.Id || signer.DateOfBirth is not { } signerBirthday ||
         signerBirthday.AddYears(18) > input.SignedOn || string.IsNullOrWhiteSpace(input.SignerRelation)))
      throw new BusinessException(BusinessErrorType.Validation, "MINOR_SIGNER_REQUIRED",
          "Người thuê chưa đủ tuổi cần người trưởng thành ký thay và ghi rõ quan hệ.");

    var now = DateTime.UtcNow;
    var old = await _db.MemberCommitments.SingleOrDefaultAsync(x => x.ContractTenantId == linkId &&
        x.CommitmentType == input.CommitmentType && x.SupersededAt == null, ct);
    if (old is not null)
    {
      old.SupersededAt = now;
      await SaveAsync(ct);
    }
    var commitment = new MemberCommitment
    {
      Id = Guid.NewGuid(),
      ContractTenantId = linkId,
      CommitmentType = input.CommitmentType,
      SignedOn = input.SignedOn,
      SignerName = input.SignerName.Trim(),
      SignerTenantProfileId = input.SignerTenantProfileId,
      SignerRelation = input.SignerRelation?.Trim(),
      TermsSnapshot = input.TermsSnapshot.Trim(),
      ConfirmedAt = now,
      ConfirmedByUserId = ownerId,
      EvidenceStatus = CommitmentEvidenceStatus.PendingUpload,
      CreatedAt = now
    };
    _db.MemberCommitments.Add(commitment);
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return commitment;
  }

  /// <summary>Đọc toàn bộ phiên bản cam kết của một thành viên để giữ dấu vết khi ký bổ sung.</summary>
  public async Task<IReadOnlyList<MemberCommitment>> ListCommitmentsAsync(Guid contractId, Guid linkId, CancellationToken ct) =>
      await (from commitment in _db.MemberCommitments.AsNoTracking()
             join link in _db.ContractTenants.AsNoTracking() on commitment.ContractTenantId equals link.Id
             where link.ContractId == contractId && link.Id == linkId
             orderby commitment.CreatedAt descending, commitment.Id
             select commitment).ToListAsync(ct);

  /// <summary>Tạo thông báo rời trọ trong bảng yêu cầu hiện có, chỉ dùng thời điểm máy chủ.</summary>
  public async Task<TenantRequest> CreateMoveOutNoticeAsync(Contract contract,
      CreateMoveOutNoticeInput input, string ownerId, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    if (!await _db.Contracts.AnyAsync(x => x.Id == contract.Id && x.Status == ContractStatus.Active, ct) ||
        !await _db.ContractTenants.AnyAsync(x => x.ContractId == contract.Id && x.TenantId == input.TenantId &&
            x.JoinDate <= RoomManagement.Business.Services.VietnamDate.Today && x.LeaveDate == null, ct) ||
        !await _db.TenantProfiles.AnyAsync(x => x.Id == input.TenantId && x.OwnerLandlordUserId == ownerId, ct))
      throw new BusinessException(BusinessErrorType.InvalidOperation, "MOVE_OUT_NOTICE_INVALID", "Người gửi phải đang thuộc hợp đồng của chủ trọ.");
    if (await _db.TenantRequests.AnyAsync(x => x.ContractId == contract.Id &&
        x.RequestedByTenantId == input.TenantId && x.Category == TenantRequestCategory.MoveOutNotice &&
        x.Status != TenantRequestStatus.Resolved, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "MOVE_OUT_NOTICE_OPEN", "Người thuê đã có thông báo rời đang xử lý.");
    var notice = new TenantRequest
    {
      Id = Guid.NewGuid(),
      ContractId = contract.Id,
      RequestedByTenantId = input.TenantId,
      Category = TenantRequestCategory.MoveOutNotice,
      Title = input.Title.Trim(),
      Description = input.Description.Trim(),
      RequestedAt = DateTime.UtcNow,
      Status = TenantRequestStatus.Pending,
      Priority = TenantRequestPriority.Medium
    };
    _db.TenantRequests.Add(notice);
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return notice;
  }

  /// <summary>Liệt kê các thông báo rời trọ của hợp đồng để chủ trọ theo dõi và xử lý.</summary>
  public async Task<IReadOnlyList<TenantRequest>> ListMoveOutNoticesAsync(Guid contractId, CancellationToken ct) =>
      await _db.TenantRequests.AsNoTracking().Where(x => x.ContractId == contractId &&
          x.Category == TenantRequestCategory.MoveOutNotice)
          .OrderByDescending(x => x.RequestedAt).ThenBy(x => x.Id).ToListAsync(ct);

  /// <summary>Đóng thông báo rời và lưu ghi chú quyết định; không tự đổi ngày rời hay tiền hoàn.</summary>
  public async Task<TenantRequest> ResolveMoveOutNoticeAsync(Contract contract, Guid requestId,
      string resolutionNote, string ownerId, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var notice = await _db.TenantRequests.SingleOrDefaultAsync(x => x.Id == requestId &&
        x.ContractId == contract.Id && x.Category == TenantRequestCategory.MoveOutNotice, ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "MOVE_OUT_NOTICE_NOT_FOUND", "Không tìm thấy thông báo rời trọ.");
    if (notice.Status == TenantRequestStatus.Resolved)
      throw new BusinessException(BusinessErrorType.Conflict, "MOVE_OUT_NOTICE_RESOLVED", "Thông báo đã được xử lý.");
    notice.Status = TenantRequestStatus.Resolved;
    notice.ResolutionNote = resolutionNote.Trim();
    notice.AssignedToUserId = ownerId;
    notice.UpdatedAt = DateTime.UtcNow;
    notice.ResolvedAt = notice.UpdatedAt;
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return notice;
  }

  /// <summary>Lấy khoảng tham gia các hợp đồng từng có hiệu lực để tính chuỗi ở của cùng profile và phòng.</summary>
  public async Task<IReadOnlyList<ContractTenurePeriod>> ListTenurePeriodsAsync(Guid tenantId,
      Guid roomId, DateOnly asOf, CancellationToken ct)
  {
    var rows = await (from link in _db.ContractTenants.AsNoTracking()
                      join contract in _db.Contracts.AsNoTracking() on link.ContractId equals contract.Id
                      where link.TenantId == tenantId && contract.RoomId == roomId &&
                          (contract.Status == ContractStatus.Active || contract.Status == ContractStatus.PendingMoveOut ||
                           contract.Status == ContractStatus.PendingSettlement || contract.Status == ContractStatus.Expired ||
                           contract.Status == ContractStatus.Terminated) && contract.StartDate <= asOf &&
                          (contract.Workflow == ContractWorkflow.Invitation &&
                           link.InvitationAcceptedOfferVersion == contract.OfferVersion ||
                           contract.Workflow == ContractWorkflow.LegacyRules &&
                           (link.Role == ContractTenantRole.AuthorizedOccupant && link.ResidenceApprovedAt != null ||
                           _db.ContractRulesAcceptances.Any(a => a.ContractTenantId == link.Id) ||
                           !link.OnlineRulesRequired && _db.MemberCommitments.Any(commitment => commitment.ContractTenantId == link.Id &&
                              commitment.CommitmentType == CommitmentType.RoomRulesAgreement &&
                              commitment.SupersededAt == null &&
                              (commitment.ConfirmedAt != null ||
                               commitment.EvidenceStatus == CommitmentEvidenceStatus.LegacyPendingEvidence))))
                      select new
                      {
                        link.JoinDate,
                        link.LeaveDate,
                        contract.StartDate,
                        contract.EndDate,
                        contract.ClosedOn,
                        contract.HandoverOn
                      }).ToListAsync(ct);
    var periods = new List<ContractTenurePeriod>();
    foreach (var row in rows)
    {
      var from = row.JoinDate > row.StartDate ? row.JoinDate : row.StartDate;
      var to = asOf;
      if (row.LeaveDate is { } left && left < to) to = left;
      if (row.EndDate is { } ended && ended < to) to = ended;
      if (row.ClosedOn is { } closed && closed < to) to = closed;
      if (row.HandoverOn is { } handover && handover < to) to = handover;
      if (from <= to) periods.Add(new ContractTenurePeriod(from, to));
    }
    return periods;
  }

  public async Task<ContractTenant> AddTenantByUserAsync(Contract contract, string userId, DateOnly joinDate,
      bool isContactPerson, ContractTenantRole role, CancellationToken ct, string? actorUserId = null)
  {
    var user = await _db.Users.AsNoTracking()
        .SingleOrDefaultAsync(u => u.Id == userId && u.Role == UserRoles.Tenant && u.IsActive && u.DeletedAt == null, ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "TENANT_NOT_FOUND", "Không tìm thấy tài khoản người thuê.");

    var profile = await _db.TenantProfiles
        .OrderBy(p => p.OwnerLandlordUserId == null ? 0 : 1)
        .FirstOrDefaultAsync(p => p.UserId == user.Id, ct);

    if (profile is null)
    {
      profile = new TenantProfile
      {
        Id = Guid.NewGuid(),
        UserId = user.Id,
        OwnerLandlordUserId = null,
        CreatedByUserId = user.Id,
        FullName = user.FullName ?? user.UserName,
        PhoneNumber = user.PhoneNumber,
        Email = user.Email,
        CitizenId = user.CitizenId,
        DateOfBirth = user.DateOfBirth,
        PermanentAddress = user.Address,
        CreatedAt = DateTime.UtcNow
      };
      _db.TenantProfiles.Add(profile);
      await _db.SaveChangesAsync(ct);
    }

    return await AddProfileCoreAsync(contract, profile.Id, joinDate, isContactPerson, role, actorUserId, ct);
  }

  public async Task<Contract> SendOfferSafelyAsync(Contract contract, string actorUserId, CancellationToken ct)
  {
    if (contract.Workflow == ContractWorkflow.Invitation)
      return await SendInvitationSafelyAsync(contract.Id, actorUserId, ct);
    var roomInfo = await (from r in _db.Rooms.AsNoTracking()
                          join p in _db.Properties.AsNoTracking() on r.PropertyId equals p.Id
                          where r.Id == contract.RoomId
                          select new { r.Id, r.RoomNumber, r.MaxOccupants, r.Status, PropertyId = p.Id, PropertyName = p.Name })
                          .SingleAsync(ct);

    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var lockedRoom = await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var tracked = await _db.Contracts.FromSqlInterpolated($"SELECT * FROM dbo.Contracts WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.Id}")
        .SingleAsync(ct);
    await _db.Entry(tracked).ReloadAsync(ct);
    if (tracked.Status is not (ContractStatus.Draft or ContractStatus.PendingTenantConfirmation or ContractStatus.PendingOperatorConfirmation))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED",
          "Chỉ có thể gửi đề nghị trước khi kích hoạt hợp đồng.");

    ValidateOfferEndDate(tracked);
    await ThrowIfRoomUnavailableAsync(tracked, lockedRoom.Status, ct);

    var rules = await _db.ContractRulesVersions.AsNoTracking()
        .Where(x => x.PropertyId == roomInfo.PropertyId && x.IsActive)
        .OrderByDescending(x => x.VersionNumber)
        .FirstOrDefaultAsync(ct)
        ?? throw new BusinessException(BusinessErrorType.InvalidOperation, "RULES_REQUIRED",
            "Chủ trọ cần lưu nội quy trước khi gửi đề nghị hợp đồng.");

    var parties = await (from link in _db.ContractTenants.AsNoTracking()
                         join profile in _db.TenantProfiles.AsNoTracking() on link.TenantId equals profile.Id
                         where link.ContractId == tracked.Id && link.LeaveDate == null
                         orderby link.TenantId
                         select new
                         {
                           link.Id,
                           link.TenantId,
                           profile.UserId,
                           profile.FullName,
                           link.JoinDate,
                           link.IsContactPerson,
                           link.Role
                         }).ToListAsync(ct);

    if (parties.Count == 0 || parties.Count > roomInfo.MaxOccupants)
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_PARTIES_INVALID",
          "Số lượng người thuê không hợp lệ so với sức chứa phòng.");

    var reps = parties.Where(p => p.IsContactPerson && p.Role == ContractTenantRole.ContractParty).ToList();
    if (reps.Count != 1 || string.IsNullOrWhiteSpace(reps[0].UserId))
      throw new BusinessException(BusinessErrorType.InvalidOperation, "REPRESENTATIVE_ACCOUNT_REQUIRED",
          "Hợp đồng phải có đúng 1 người thuê đại diện đã có tài khoản để xác nhận đề nghị.");

    var snapshot = JsonSerializer.Serialize(new
    {
      roomInfo.PropertyId,
      roomInfo.PropertyName,
      roomInfo.Id,
      roomInfo.RoomNumber,
      tracked.ContractCode,
      tracked.StartDate,
      tracked.EndDate,
      tracked.MonthlyRent,
      tracked.DepositAmount,
      tracked.PaymentDueDay,
      TenancyMode = tracked.TenancyMode.ToString(),
      tracked.Note,
      RulesVersionId = rules.Id,
      rules.VersionNumber,
      rules.Content,
      Parties = parties.Select(p => new
      {
        p.TenantId,
        p.UserId,
        p.FullName,
        p.JoinDate,
        p.IsContactPerson,
        Role = p.Role.ToString()
      })
    });

    var hash = ValidateResentOfferTerms(tracked, snapshot);
    var now = DateTime.UtcNow;

    tracked.OfferVersion += 1;
    tracked.OfferTermsHash = hash;
    tracked.OfferSnapshotJson = snapshot;
    tracked.OfferRulesVersionId = rules.Id;
    tracked.OfferResponseTimedOutAt = null;
    tracked.OfferSentAt = now;
    tracked.OfferSentByUserId = actorUserId;
    tracked.TenantConfirmedAt = null;
    tracked.TenantConfirmedByUserId = null;
    tracked.TenantConfirmedOfferVersion = null;
    tracked.TenantConfirmedTermsHash = null;
    tracked.TenantConfirmedRulesVersionId = null;
    tracked.TenantRejectedAt = null;
    tracked.TenantRejectedByUserId = null;
    tracked.TenantRejectionReason = null;
    tracked.Status = ContractStatus.PendingTenantConfirmation;
    tracked.UpdatedAt = now;

    _db.ContractOfferEvents.Add(new ContractOfferEvent
    {
      Id = Guid.NewGuid(),
      ContractId = tracked.Id,
      OfferVersion = tracked.OfferVersion,
      Action = "Sent",
      TermsHash = hash,
      RulesVersionId = rules.Id,
      SnapshotJson = snapshot,
      ActorUserId = actorUserId,
      CreatedAt = now
    });

    var termText = tracked.EndDate is { } endDate
        ? $"từ {tracked.StartDate:dd/MM/yyyy} đến {endDate:dd/MM/yyyy}"
        : $"từ {tracked.StartDate:dd/MM/yyyy} (không thời hạn)";
    if (tracked.OfferVersion > 1)
      await NotifyResentOfferAsync(tracked, actorUserId, ct);
    else
      await NotificationFactory.AddForContractMembersAsync(_db, tracked.Id,
        "ContractOfferSent", $"Đề nghị hợp đồng {tracked.ContractCode}",
        $"Bạn nhận được đề nghị hợp đồng {tracked.ContractCode} (phiên bản {tracked.OfferVersion}) cho phòng {roomInfo.RoomNumber}. Thời hạn thuê: {termText}. Giá thuê: {tracked.MonthlyRent:N0} đ/tháng. Tiền cọc: {tracked.DepositAmount:N0} đ.",
        $"contract-offer:{tracked.Id}:{tracked.OfferVersion}", null, actorUserId, ct);
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);

    return tracked;
  }

  private async Task<Contract> SendInvitationSafelyAsync(Guid contractId, string actorUserId, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var roomId = await _db.Contracts.AsNoTracking().Where(c => c.Id == contractId)
        .Select(c => c.RoomId).SingleAsync(ct);
    await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {roomId}")
        .AsNoTracking().SingleAsync(ct);
    var tracked = await _db.Contracts.FromSqlInterpolated($"SELECT * FROM dbo.Contracts WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contractId}")
        .SingleAsync(ct);
    if (tracked.Workflow != ContractWorkflow.Invitation || tracked.Status != ContractStatus.Draft)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ALREADY_CHANGED",
          "Chỉ có thể gửi lời mời từ hợp đồng nháp theo luồng mới.");
    var roomInfo = await (from room in _db.Rooms.AsNoTracking()
                          join property in _db.Properties.AsNoTracking() on room.PropertyId equals property.Id
                          where room.Id == tracked.RoomId
                          select new { room.RoomNumber, room.MaxOccupants, room.Status, property.Name }).SingleAsync(ct);
    ValidateOfferEndDate(tracked);
    await ThrowIfRoomUnavailableAsync(tracked, roomInfo.Status, ct);
    var people = await (from link in _db.ContractTenants
                        join profile in _db.TenantProfiles on link.TenantId equals profile.Id
                        where link.ContractId == tracked.Id && link.LeaveDate == null
                        orderby link.TenantId
                        select new { Link = link, profile.UserId, profile.FullName }).ToListAsync(ct);
    var representative = people.Where(x => x.Link.IsContactPerson && x.Link.Role == ContractTenantRole.ContractParty).ToList();
    if (people.Count == 0 || people.Count > roomInfo.MaxOccupants || representative.Count != 1 ||
        people.Any(x => string.IsNullOrWhiteSpace(x.UserId)))
      throw new BusinessException(BusinessErrorType.Validation, "INVITATION_MEMBERS_INVALID",
          "Mỗi người được mời cần có tài khoản và hợp đồng cần đúng một người đại diện.");
    var documents = await _db.ContractDocuments.Where(x => x.ContractId == tracked.Id &&
        x.DocumentType == ContractDocumentType.ContractPage && x.OfferVersion == null)
        .OrderBy(x => x.PageOrder).ThenBy(x => x.Id).ToListAsync(ct);
    var snapshot = JsonSerializer.Serialize(new
    {
      tracked.ContractCode,
      tracked.RoomId,
      roomInfo.RoomNumber,
      PropertyName = roomInfo.Name,
      tracked.StartDate,
      tracked.EndDate,
      tracked.MonthlyRent,
      tracked.DepositAmount,
      tracked.PaymentDueDay,
      tracked.Note,
      TenancyMode = tracked.TenancyMode.ToString(),
      People = people.Select(x => new
      {
        x.Link.TenantId,
        x.UserId,
        x.FullName,
        x.Link.JoinDate,
        x.Link.IsContactPerson,
        Role = x.Link.Role.ToString()
      }),
      Documents = documents.Select(x => new { x.Id, x.Sha256, x.PageOrder, x.FileType })
    });
    var hash = ValidateResentOfferTerms(tracked, snapshot);
    var now = DateTime.UtcNow;
    tracked.OfferVersion++;
    tracked.OfferTermsHash = hash;
    tracked.OfferSnapshotJson = snapshot;
    tracked.OfferRulesVersionId = null;
    tracked.OfferResponseTimedOutAt = null;
    tracked.OfferSentAt = now;
    tracked.OfferSentByUserId = actorUserId;
    tracked.TenantConfirmedAt = null;
    tracked.TenantConfirmedByUserId = null;
    tracked.TenantConfirmedOfferVersion = null;
    tracked.TenantConfirmedTermsHash = null;
    tracked.TenantConfirmedRulesVersionId = null;
    tracked.TenantRejectedAt = null;
    tracked.TenantRejectedByUserId = null;
    tracked.TenantRejectionReason = null;
    tracked.Status = ContractStatus.PendingTenantConfirmation;
    tracked.UpdatedAt = now;
    foreach (var person in people)
    {
      person.Link.InvitationAcceptedOfferVersion = null;
      person.Link.InvitationAcceptedAt = null;
      person.Link.InvitationAcceptedByUserId = null;
    }
    foreach (var document in documents) document.OfferVersion = tracked.OfferVersion;
    _db.ContractOfferEvents.Add(new ContractOfferEvent
    {
      Id = Guid.NewGuid(),
      ContractId = tracked.Id,
      OfferVersion = tracked.OfferVersion,
      Action = "InvitationSent",
      TermsHash = tracked.OfferTermsHash,
      RulesVersionId = Guid.Empty,
      SnapshotJson = snapshot,
      ActorUserId = actorUserId,
      CreatedAt = now
    });
    if (tracked.OfferVersion > 1)
      await NotifyResentOfferAsync(tracked, actorUserId, ct);
    else
      await NotificationFactory.AddForContractMembersAsync(_db, tracked.Id,
        "ContractInvitation", $"Lời mời tham gia hợp đồng {tracked.ContractCode}",
        $"Bạn được mời tham gia hợp đồng phòng {roomInfo.RoomNumber}. Vui lòng xem thông tin và xác nhận lời mời.",
        $"contract-invitation:{tracked.Id}:{tracked.OfferVersion}", null, actorUserId, ct);
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return tracked;
  }

  public async Task<Contract> UpdateOfferTermsSafelyAsync(Contract contract, UpdateContractOfferInput input,
      string actorUserId, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var room = await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.RoomId}")
        .AsNoTracking().SingleAsync(ct);
    var tracked = await _db.Contracts.FromSqlInterpolated($"SELECT * FROM dbo.Contracts WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contract.Id}")
        .SingleAsync(ct);
    await _db.Entry(tracked).ReloadAsync(ct);
    if (tracked.Status is ContractStatus.PendingOperatorConfirmation or ContractStatus.PendingStart)
      throw new BusinessException(BusinessErrorType.InvalidOperation, "CONTRACT_ALREADY_CONFIRMED",
          "Người thuê đã xác nhận hợp đồng, không thể chỉnh sửa điều khoản.");
    if (tracked.Status is not (ContractStatus.Draft or ContractStatus.PendingTenantConfirmation))
      throw new BusinessException(BusinessErrorType.InvalidOperation, "CONTRACT_CANNOT_EDIT",
          "Chỉ có thể chỉnh sửa hợp đồng trước khi kích hoạt và chưa có người thuê xác nhận.");

    var hasTenantApproved = tracked.TenantConfirmedAt is not null ||
        (tracked.Workflow == ContractWorkflow.Invitation && tracked.OfferVersion > 0 &&
         await _db.ContractTenants.AnyAsync(x => x.ContractId == tracked.Id && x.LeaveDate == null &&
             x.InvitationAcceptedOfferVersion == tracked.OfferVersion, ct));
    if (hasTenantApproved)
      throw new BusinessException(BusinessErrorType.InvalidOperation, "CONTRACT_ALREADY_CONFIRMED",
          "Người thuê đã xác nhận hợp đồng, không thể chỉnh sửa điều khoản.");

    if (await _db.InvoiceBalances.AsNoTracking()
        .AnyAsync(x => x.ContractId == tracked.Id && x.Status != "Cancelled" && x.TotalPaid > 0, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_INVOICE_PAID",
          "Hợp đồng đã có hóa đơn ở trạng thái đã thanh toán hoặc thanh toán một phần, không thể chỉnh sửa điều khoản.");

    var wasSent = tracked.Status != ContractStatus.Draft;
    var oldStartDate = tracked.StartDate;
    var oldEndDate = tracked.EndDate;
    var oldDepositAmount = tracked.DepositAmount;
    var oldTenancyMode = tracked.TenancyMode;
    var endDate = input.EndDate!.Value;
    var today = VietnamDate.Today;
    if (endDate < today)
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_END_DATE_INVALID",
          "Ngày kết thúc hợp đồng không được trước hôm nay.");

    if ((oldStartDate != input.StartDate || oldEndDate != endDate) &&
        await _db.Invoices.AnyAsync(x => x.ContractId == tracked.Id && x.InvoiceType == InvoiceType.Monthly &&
            x.Status != InvoiceStatus.Cancelled, ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_PERIOD_ALREADY_INVOICED",
          "Hợp đồng đã có hóa đơn tháng. Hãy xử lý hóa đơn trước khi đổi thời hạn.");

    if ((oldStartDate != input.StartDate || oldEndDate != endDate) &&
        await _db.ContractTenants.AnyAsync(x => x.ContractId == tracked.Id && x.LeaveDate != null &&
            (x.JoinDate < input.StartDate || x.JoinDate > endDate || x.LeaveDate > endDate), ct))
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_MEMBER_OUTSIDE_PERIOD",
          "Thời gian của thành viên không phù hợp với thời hạn mới của hợp đồng.");

    var now = DateTime.UtcNow;

    // Synchronize deposit invoice when DepositAmount or StartDate changes
    if (oldDepositAmount != input.DepositAmount || oldStartDate != input.StartDate)
    {
      var depositId = await _db.Invoices.AsNoTracking()
          .Where(x => x.ContractId == tracked.Id && x.InvoiceType == InvoiceType.Deposit &&
              x.Status != InvoiceStatus.Cancelled)
          .Select(x => (Guid?)x.Id).SingleOrDefaultAsync(ct);

      if (depositId is { } existingDepositId)
      {
        await InvoiceTransactionLock.AcquireAsync(_db, existingDepositId, ct);
        var depositInvoice = await _db.Invoices.SingleAsync(x => x.Id == existingDepositId, ct);
        var hasActivity = await InvoiceFinancialActivity.ExistsAsync(_db, depositInvoice, ct);

        if (oldDepositAmount != input.DepositAmount)
        {
          if (hasActivity)
            throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_DEPOSIT_HAS_FINANCIAL_ACTIVITY",
                "Hóa đơn cọc đã có giao dịch tài chính. Không thể thay đổi số tiền cọc.");

          if (input.DepositAmount == 0)
          {
            depositInvoice.Status = InvoiceStatus.Cancelled;
          }
          else
          {
            depositInvoice.TotalAmount = input.DepositAmount;
            depositInvoice.DueDate = input.StartDate > today ? input.StartDate : today;
            var depositItem = await _db.InvoiceItems
                .FirstOrDefaultAsync(x => x.InvoiceId == depositInvoice.Id && x.ItemType == InvoiceItemType.Deposit, ct);
            if (depositItem is not null)
            {
              depositItem.UnitPrice = input.DepositAmount;
              depositItem.Amount = input.DepositAmount;
            }
          }
        }
        else if (!hasActivity)
        {
          depositInvoice.DueDate = input.StartDate > today ? input.StartDate : today;
        }
      }
      else if (input.DepositAmount > 0)
      {
        var invoiceId = Guid.NewGuid();
        _db.Invoices.Add(new Invoice
        {
          Id = invoiceId,
          ContractId = tracked.Id,
          RoomId = tracked.RoomId,
          InvoiceCode = $"DEP-{invoiceId:N}",
          InvoiceType = InvoiceType.Deposit,
          IssueDate = today,
          DueDate = input.StartDate > today ? input.StartDate : today,
          TotalAmount = input.DepositAmount,
          Status = InvoiceStatus.Issued,
          CreatedAt = now
        });
        _db.InvoiceItems.Add(new InvoiceItem
        {
          Id = Guid.NewGuid(),
          InvoiceId = invoiceId,
          ItemType = InvoiceItemType.Deposit,
          Description = "Tiền đặt cọc",
          Quantity = 1,
          UnitPrice = input.DepositAmount,
          Amount = input.DepositAmount,
          CreatedAt = now
        });
      }
    }

    // Synchronize active members' JoinDate and Role (for TenancyMode changes)
    var activeLinks = await _db.ContractTenants
        .Where(x => x.ContractId == tracked.Id && x.LeaveDate == null)
        .OrderBy(x => x.JoinDate).ThenBy(x => x.Id)
        .ToListAsync(ct);

    if (oldStartDate != input.StartDate || oldEndDate != endDate)
    {
      foreach (var member in activeLinks)
      {
        if (tracked.Workflow == ContractWorkflow.Invitation ||
            member.JoinDate == oldStartDate ||
            member.JoinDate < input.StartDate ||
            member.JoinDate > endDate)
        {
          member.JoinDate = input.StartDate;
        }
      }
    }

    if (oldTenancyMode != input.TenancyMode && activeLinks.Count > 0)
    {
      if (input.TenancyMode == ContractTenancyMode.CoTenancy)
      {
        foreach (var member in activeLinks)
          member.Role = ContractTenantRole.ContractParty;
      }
      else if (input.TenancyMode == ContractTenancyMode.PrimaryTenantWithFamily)
      {
        var primary = activeLinks.FirstOrDefault(x => x.IsContactPerson) ?? activeLinks[0];
        foreach (var member in activeLinks)
        {
          if (member.Id == primary.Id)
          {
            member.Role = ContractTenantRole.ContractParty;
          }
          else
          {
            member.Role = ContractTenantRole.AuthorizedOccupant;
            member.ResidenceApprovedAt ??= now;
            member.ResidenceApprovedByUserId ??= actorUserId;
          }
        }
      }
    }

    // Synchronize contract-scoped RoomServices StartDate if contract start month changed
    if (oldStartDate != input.StartDate)
    {
      var oldServiceStart = new DateOnly(oldStartDate.Year, oldStartDate.Month, 1);
      var newServiceStart = new DateOnly(input.StartDate.Year, input.StartDate.Month, 1);
      if (oldServiceStart != newServiceStart)
      {
        var contractServices = await _db.RoomServices
            .Where(x => x.ContractId == tracked.Id && x.StartDate == oldServiceStart)
            .ToListAsync(ct);
        foreach (var svc in contractServices)
          svc.StartDate = newServiceStart;
      }
    }

    tracked.StartDate = input.StartDate;
    tracked.EndDate = input.EndDate;
    tracked.MonthlyRent = input.MonthlyRent;
    tracked.DepositAmount = input.DepositAmount;
    tracked.PaymentDueDay = input.PaymentDueDay;
    tracked.Note = string.IsNullOrWhiteSpace(input.Note) ? null : input.Note.Trim();
    tracked.TenancyMode = input.TenancyMode;
    tracked.UpdatedAt = now;

    // Preserve latest versioned contract documents into editable draft when editing after an offer was sent
    if (tracked.Workflow == ContractWorkflow.Invitation && tracked.OfferVersion > 0)
    {
      var hasDraftDocs = await _db.ContractDocuments.AnyAsync(x =>
          x.ContractId == tracked.Id &&
          x.DocumentType == ContractDocumentType.ContractPage &&
          x.OfferVersion == null, ct);
      if (!hasDraftDocs)
      {
        var latestDocs = await _db.ContractDocuments.AsNoTracking()
            .Where(x => x.ContractId == tracked.Id &&
                x.DocumentType == ContractDocumentType.ContractPage &&
                x.OfferVersion == tracked.OfferVersion)
            .OrderBy(x => x.PageOrder).ThenBy(x => x.Id)
            .ToListAsync(ct);
        foreach (var doc in latestDocs)
        {
          _db.ContractDocuments.Add(new ContractDocument
          {
            Id = Guid.NewGuid(),
            ContractId = tracked.Id,
            DocumentType = doc.DocumentType,
            OfferVersion = null,
            FileName = doc.FileName,
            StorageKey = doc.StorageKey,
            FileType = doc.FileType,
            SizeBytes = doc.SizeBytes,
            Sha256 = doc.Sha256,
            PageOrder = doc.PageOrder,
            UploadedByUserId = actorUserId,
            UploadedAt = now
          });
        }
      }
    }

    if (wasSent)
    {
      await ThrowIfRoomUnavailableAsync(tracked, room.Status, ct);
      await ThrowIfBackdatedRatesMissingAsync(room.PropertyId, tracked.StartDate, ct);
      tracked.Status = ContractStatus.Draft;
      tracked.OfferResponseDeadline = null;
      tracked.OfferResponseTimedOutAt = null;
      tracked.TenantConfirmedAt = null;
      tracked.TenantConfirmedByUserId = null;
      tracked.TenantConfirmedOfferVersion = null;
      tracked.TenantConfirmedTermsHash = null;
      tracked.TenantConfirmedRulesVersionId = null;

      foreach (var member in activeLinks)
      {
        member.InvitationAcceptedOfferVersion = null;
        member.InvitationAcceptedAt = null;
        member.InvitationAcceptedByUserId = null;
      }

      _db.ContractOfferEvents.Add(new ContractOfferEvent
      {
        Id = Guid.NewGuid(),
        ContractId = tracked.Id,
        OfferVersion = tracked.OfferVersion,
        Action = "Reset",
        TermsHash = tracked.OfferTermsHash ?? string.Empty,
        RulesVersionId = tracked.OfferRulesVersionId ?? Guid.Empty,
        SnapshotJson = tracked.OfferSnapshotJson ?? "{}",
        ActorUserId = actorUserId,
        Note = "Nội dung đề nghị đã thay đổi, cần gửi lại để người thuê xác nhận.",
        CreatedAt = now
      });
      await NotifyOfferOutcomeAsync(tracked, "ContractOfferWithdrawn", "Đề nghị được thu hồi để chỉnh sửa",
          $"Phiên bản {tracked.OfferVersion} của hợp đồng {tracked.ContractCode} đã được thu hồi để chỉnh sửa. Chủ trọ sẽ gửi lại phiên bản mới để người thuê xác nhận.", actorUserId, ct);
    }
    else
    {
      await ThrowIfPeriodOverlapsAsync(tracked, ct);
      await ThrowIfBackdatedRatesMissingAsync(room.PropertyId, tracked.StartDate, ct);
    }

    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return tracked;
  }

  public async Task<Contract> ConfirmOfferByTenantAsync(Guid contractId, string tenantUserId,
      ConfirmContractOfferInput input, CancellationToken ct)
  {
    if (await _db.Contracts.AsNoTracking().AnyAsync(c => c.Id == contractId && c.Workflow == ContractWorkflow.Invitation, ct))
      return await ConfirmInvitationRepresentativeAsync(contractId, tenantUserId, input, ct);
    if (!input.AcceptRules)
      throw new BusinessException(BusinessErrorType.Validation, "RULES_ACCEPTANCE_REQUIRED",
          "Bạn cần đồng ý cả điều khoản hợp đồng và nội quy khu trọ.");

    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var tracked = await _db.Contracts.FromSqlInterpolated($"SELECT * FROM dbo.Contracts WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contractId}")
        .SingleOrDefaultAsync(ct) ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");

    if (tracked.Status != ContractStatus.PendingTenantConfirmation)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_NOT_PENDING_CONFIRMATION",
          "Hợp đồng không ở trạng thái chờ người thuê xác nhận.");
    var repLink = await (from link in _db.ContractTenants
                         join profile in _db.TenantProfiles on link.TenantId equals profile.Id
                         where link.ContractId == tracked.Id &&
                               link.LeaveDate == null &&
                               profile.UserId == tenantUserId
                         select new { link.Id, link.IsContactPerson, link.Role })
                         .FirstOrDefaultAsync(ct);

    if (repLink is null)
      throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");

    if (!repLink.IsContactPerson || repLink.Role != ContractTenantRole.ContractParty)
      throw new BusinessException(BusinessErrorType.Forbidden, "ONLY_REPRESENTATIVE_CAN_CONFIRM",
          "Chỉ người thuê đại diện của đề nghị mới được xác nhận hợp đồng và nội quy.");

    if (tracked.OfferVersion != input.OfferVersion ||
        !string.Equals(tracked.OfferTermsHash, input.TermsHash, StringComparison.OrdinalIgnoreCase) ||
        tracked.OfferRulesVersionId != input.RulesVersionId)
    {
      throw new BusinessException(BusinessErrorType.Conflict, "OFFER_VERSION_MISMATCH",
          "Đề nghị hợp đồng hoặc nội quy đã thay đổi. Vui lòng tải lại phiên bản mới nhất.");
    }

    var tenantUser = await _db.Users.AsNoTracking().SingleAsync(u => u.Id == tenantUserId, ct);
    var now = DateTime.UtcNow;

    tracked.TenantConfirmedAt = now;
    tracked.TenantConfirmedByUserId = tenantUserId;
    tracked.TenantConfirmedOfferVersion = tracked.OfferVersion;
    tracked.TenantConfirmedTermsHash = tracked.OfferTermsHash;
    tracked.TenantConfirmedRulesVersionId = tracked.OfferRulesVersionId;
    tracked.Status = ContractStatus.PendingOperatorConfirmation;
    tracked.UpdatedAt = now;

    if (tracked.OfferRulesVersionId is { } rulesVersionId)
    {
      var alreadyAccepted = await _db.ContractRulesAcceptances.AnyAsync(
          a => a.ContractTenantId == repLink.Id && a.RulesVersionId == rulesVersionId, ct);
      if (!alreadyAccepted)
      {
        _db.ContractRulesAcceptances.Add(new ContractRulesAcceptance
        {
          Id = Guid.NewGuid(),
          ContractTenantId = repLink.Id,
          RulesVersionId = rulesVersionId,
          AcceptedByUserId = tenantUserId,
          AcceptedAt = now
        });
      }
    }

    _db.ContractOfferEvents.Add(new ContractOfferEvent
    {
      Id = Guid.NewGuid(),
      ContractId = tracked.Id,
      OfferVersion = tracked.OfferVersion,
      Action = "TenantConfirmed",
      TermsHash = tracked.OfferTermsHash ?? string.Empty,
      RulesVersionId = tracked.OfferRulesVersionId ?? Guid.Empty,
      SnapshotJson = tracked.OfferSnapshotJson ?? "{}",
      ActorUserId = tenantUserId,
      ActorIdentityVerificationStatus = tenantUser.IdentityVerificationStatus,
      CreatedAt = now
    });

    await NotifyOfferOutcomeAsync(tracked, "ContractOfferConfirmed", "Người thuê đã xác nhận đề nghị",
        $"Người thuê đại diện đã xác nhận phiên bản {tracked.OfferVersion} của hợp đồng {tracked.ContractCode}. Hợp đồng chờ chủ trọ duyệt.",
        tenantUserId, ct);
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return tracked;
  }

  private async Task<Contract> ConfirmInvitationRepresentativeAsync(Guid contractId, string userId,
      ConfirmContractOfferInput input, CancellationToken ct)
  {
    var (updated, _) = await AcceptInvitationCoreAsync(contractId, userId, input.OfferVersion, input.TermsHash, ct);
    return updated;
  }

  private async Task ValidateInvitationMembersAsync(Contract contract, int maxOccupants, CancellationToken ct)
  {
    var links = await _db.ContractTenants.Where(x => x.ContractId == contract.Id && x.LeaveDate == null).ToListAsync(ct);
    var partyCount = links.Count(x => x.Role == ContractTenantRole.ContractParty);
    if (links.Count == 0 || links.Count > maxOccupants ||
        contract.TenancyMode == ContractTenancyMode.PrimaryTenantWithFamily && partyCount != 1 ||
        contract.TenancyMode == ContractTenancyMode.CoTenancy && partyCount != links.Count ||
        links.Count(x => x.IsContactPerson && x.Role == ContractTenantRole.ContractParty) != 1 ||
        links.Any(x => x.JoinDate > contract.StartDate))
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_PARTIES_INVALID",
          "Danh sách người tham gia hợp đồng không hợp lệ.");
  }

  public async Task<ContractTenant> AcceptInvitationAsync(Guid contractId, string userId,
      int offerVersion, string termsHash, CancellationToken ct)
  {
    var (_, link) = await AcceptInvitationCoreAsync(contractId, userId, offerVersion, termsHash, ct);
    return link;
  }

  private async Task<(Contract Contract, ContractTenant Link)> AcceptInvitationCoreAsync(Guid contractId, string userId,
      int offerVersion, string termsHash, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var roomId = await _db.Contracts.AsNoTracking().Where(c => c.Id == contractId)
        .Select(c => (Guid?)c.RoomId).SingleOrDefaultAsync(ct)
        ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");
    var room = await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {roomId}")
        .SingleAsync(ct);
    var tracked = await _db.Contracts.FromSqlInterpolated($"SELECT * FROM dbo.Contracts WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contractId}")
        .SingleOrDefaultAsync(ct) ?? throw new BusinessException(BusinessErrorType.NotFound,
            "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");
    await _db.Entry(tracked).ReloadAsync(ct);
    if (tracked.Workflow != ContractWorkflow.Invitation || tracked.Status is not
        (ContractStatus.PendingTenantConfirmation or ContractStatus.PendingOperatorConfirmation or ContractStatus.PendingStart or ContractStatus.Active))
      throw new BusinessException(BusinessErrorType.Conflict, "INVITATION_NOT_OPEN",
          "Lời mời tham gia hợp đồng không còn hiệu lực.");
    if (tracked.OfferVersion != offerVersion ||
        !string.Equals(tracked.OfferTermsHash, termsHash, StringComparison.OrdinalIgnoreCase))
      throw new BusinessException(BusinessErrorType.Conflict, "OFFER_VERSION_MISMATCH",
          "Lời mời đã thay đổi. Vui lòng tải lại phiên bản mới nhất.");
    var link = await (from member in _db.ContractTenants
                      join profile in _db.TenantProfiles on member.TenantId equals profile.Id
                      where member.ContractId == tracked.Id && member.LeaveDate == null && profile.UserId == userId
                      select member).SingleOrDefaultAsync(ct) ?? throw new BusinessException(BusinessErrorType.NotFound,
                          "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");

    var alreadyAccepted = link.InvitationAcceptedOfferVersion == offerVersion;
    var activating = tracked.Status == ContractStatus.PendingTenantConfirmation;
    if (alreadyAccepted && !activating)
    {
      await transaction.CommitAsync(ct);
      return (tracked, link);
    }

    var now = DateTime.UtcNow;
    if (activating)
    {
      var today = VietnamDate.Today;
      if (tracked.EndDate is { } end && end < today)
        throw new BusinessException(BusinessErrorType.InvalidOperation, "CONTRACT_ALREADY_EXPIRED",
            "Hợp đồng đã quá ngày kết thúc.");
      if (room.Status != RoomStatus.Available || await HasOverlappingContractAsync(tracked, ct))
        throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_ROOM_CONFLICT",
            "Phòng đã có hợp đồng trùng thời gian hoặc không khả dụng.");
      await ValidateInvitationMembersAsync(tracked, room.MaxOccupants, ct);

      tracked.TenantConfirmedAt = now;
      tracked.TenantConfirmedByUserId = userId;
      tracked.TenantConfirmedOfferVersion = tracked.OfferVersion;
      tracked.TenantConfirmedTermsHash = tracked.OfferTermsHash;
      tracked.Status = tracked.StartDate > today ? ContractStatus.PendingStart : ContractStatus.Active;
      tracked.UpdatedAt = now;
    }

    if (!alreadyAccepted)
    {
      link.InvitationAcceptedOfferVersion = offerVersion;
      link.InvitationAcceptedAt = now;
      link.InvitationAcceptedByUserId = userId;
    }

    _db.ContractOfferEvents.Add(new ContractOfferEvent
    {
      Id = Guid.NewGuid(),
      ContractId = tracked.Id,
      OfferVersion = tracked.OfferVersion,
      Action = activating ? "InvitationConfirmed" : "MemberJoined",
      TermsHash = tracked.OfferTermsHash ?? string.Empty,
      RulesVersionId = Guid.Empty,
      SnapshotJson = tracked.OfferSnapshotJson ?? "{}",
      ActorUserId = userId,
      CreatedAt = now
    });

    if (activating && tracked.OfferVersion > 1)
    {
      var effectiveText = tracked.Status == ContractStatus.PendingStart
          ? $"Hợp đồng sẽ có hiệu lực từ {tracked.StartDate:dd/MM/yyyy}."
          : "Hợp đồng đã có hiệu lực.";
      await NotifyOfferOutcomeAsync(tracked, "ContractOfferConfirmed", "Người thuê đã xác nhận đề nghị",
          $"Người thuê đã xác nhận phiên bản {tracked.OfferVersion} của hợp đồng {tracked.ContractCode}. {effectiveText}",
          userId, ct);
    }

    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return (tracked, link);
  }

  public async Task<Contract> RejectOfferByTenantAsync(Guid contractId, string tenantUserId, int? offerVersion,
      string reason, CancellationToken ct)
  {
    await using var transaction = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
    var tracked = await _db.Contracts.FromSqlInterpolated($"SELECT * FROM dbo.Contracts WITH (UPDLOCK, HOLDLOCK) WHERE Id = {contractId}")
        .SingleOrDefaultAsync(ct) ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");

    if (tracked.Status != ContractStatus.PendingTenantConfirmation)
      throw new BusinessException(BusinessErrorType.Conflict, "CONTRACT_NOT_PENDING_CONFIRMATION",
          "Hợp đồng không ở trạng thái chờ người thuê xác nhận.");

    if ((tracked.OfferVersion > 1 || offerVersion.HasValue) && offerVersion != tracked.OfferVersion)
      throw new BusinessException(BusinessErrorType.Conflict, "OFFER_VERSION_MISMATCH",
          "Đề nghị đã thay đổi. Vui lòng tải lại phiên bản mới nhất.");
    var repLink = await (from link in _db.ContractTenants
                         join profile in _db.TenantProfiles on link.TenantId equals profile.Id
                         where link.ContractId == tracked.Id &&
                               link.LeaveDate == null &&
                               profile.UserId == tenantUserId
                         select new { link.Id, link.IsContactPerson, link.Role })
                         .FirstOrDefaultAsync(ct);

    if (repLink is null)
      throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");

    if (!repLink.IsContactPerson || repLink.Role != ContractTenantRole.ContractParty)
      throw new BusinessException(BusinessErrorType.Forbidden, "ONLY_REPRESENTATIVE_CAN_CONFIRM",
          "Chỉ người thuê đại diện của đề nghị mới được từ chối đề nghị.");

    var tenantUser = await _db.Users.AsNoTracking().SingleAsync(u => u.Id == tenantUserId, ct);
    var now = DateTime.UtcNow;

    tracked.TenantRejectedAt = now;
    tracked.TenantRejectedByUserId = tenantUserId;
    tracked.TenantRejectionReason = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim();
    tracked.Status = ContractStatus.Draft;
    tracked.OfferResponseDeadline = null;
    tracked.UpdatedAt = now;

    _db.ContractOfferEvents.Add(new ContractOfferEvent
    {
      Id = Guid.NewGuid(),
      ContractId = tracked.Id,
      OfferVersion = tracked.OfferVersion,
      Action = "TenantRejected",
      TermsHash = tracked.OfferTermsHash ?? string.Empty,
      RulesVersionId = tracked.OfferRulesVersionId ?? Guid.Empty,
      SnapshotJson = tracked.OfferSnapshotJson ?? "{}",
      ActorUserId = tenantUserId,
      ActorIdentityVerificationStatus = tenantUser.IdentityVerificationStatus,
      Note = tracked.TenantRejectionReason,
      CreatedAt = now
    });

    await NotifyOfferOutcomeAsync(tracked, "ContractOfferRejected", "Người thuê đã từ chối đề nghị",
        $"Người thuê đại diện đã từ chối phiên bản {tracked.OfferVersion} của hợp đồng {tracked.ContractCode}. Hợp đồng quay về bản nháp.",
        tenantUserId, ct);
    await SaveAsync(ct);
    await transaction.CommitAsync(ct);
    return tracked;
  }

  private async Task NotifyOfferOutcomeAsync(Contract contract, string type, string title, string message,
      string? actorUserId, CancellationToken ct)
  {
    var eventKey = $"{type}:{contract.Id}:{contract.OfferVersion}";
    await NotificationFactory.AddForContractMembersAsync(_db, contract.Id, type, title, message,
        eventKey, null, actorUserId, ct);
    await NotificationFactory.AddForPropertyOperatorsAsync(_db, contract.Id, type + "Operator", title, message,
        eventKey + ":operator", null, actorUserId, ct);
  }

  private static string ValidateResentOfferTerms(Contract contract, string snapshot)
  {
    var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot)));
    if (contract.TenantRejectedAt is not null && hash == contract.OfferTermsHash)
      throw new BusinessException(BusinessErrorType.Conflict, "REJECTED_OFFER_UNCHANGED",
          "Hãy chỉnh sửa nội dung đề nghị đã bị từ chối trước khi gửi lại.");
    return hash;
  }

  private static void ValidateOfferEndDate(Contract contract)
  {
    if (contract.EndDate is { } end && end < VietnamDate.Today)
      throw new BusinessException(BusinessErrorType.Validation, "CONTRACT_END_DATE_INVALID",
          "Cập nhật ngày kết thúc trước khi gửi đề nghị đã quá hạn thuê.");
  }

  private Task NotifyResentOfferAsync(Contract contract, string actorUserId, CancellationToken ct) =>
      NotifyOfferOutcomeAsync(contract, "ContractOfferResent", $"Đề nghị mới cho hợp đồng {contract.ContractCode}",
          contract.Workflow == ContractWorkflow.Invitation
              ? $"Phiên bản {contract.OfferVersion} đã được gửi. Tiền thuê {contract.MonthlyRent:N0} đ/tháng, tiền cọc {contract.DepositAmount:N0} đ, thời hạn {contract.StartDate:dd/MM/yyyy} – {contract.EndDate:dd/MM/yyyy}. Hợp đồng sẽ tự kích hoạt ngay khi có người thuê xác nhận phiên bản này."
              : $"Phiên bản {contract.OfferVersion} đã được gửi. Tiền thuê {contract.MonthlyRent:N0} đ/tháng, tiền cọc {contract.DepositAmount:N0} đ, thời hạn {contract.StartDate:dd/MM/yyyy} – {contract.EndDate:dd/MM/yyyy}. Chủ trọ có thể duyệt sau khi người thuê đại diện xác nhận phiên bản này.",
          actorUserId, ct);

  public async Task NotifyContractTenantsAsync(Guid contractId, string type, string title, string message,
      string? actorUserId, CancellationToken ct)
  {
    var info = await (from c in _db.Contracts.AsNoTracking()
                      join r in _db.Rooms.AsNoTracking() on c.RoomId equals r.Id
                      where c.Id == contractId
                      select new { r.PropertyId }).FirstOrDefaultAsync(ct);

    var userIds = await (from link in _db.ContractTenants.AsNoTracking()
                         join profile in _db.TenantProfiles.AsNoTracking() on link.TenantId equals profile.Id
                         where link.ContractId == contractId && profile.UserId != null
                         select profile.UserId!)
                         .Distinct()
                         .ToListAsync(ct);

    if (userIds.Count == 0)
      return;

    var now = DateTime.UtcNow;
    foreach (var uid in userIds)
    {
      _db.UserNotifications.Add(new UserNotification
      {
        Id = Guid.NewGuid(),
        UserId = uid,
        Type = type,
        Title = title,
        Message = message,
        ContractId = contractId,
        PropertyId = info?.PropertyId,
        ActorUserId = actorUserId,
        IsRead = false,
        CreatedAt = now
      });
    }

    await _db.SaveChangesAsync(ct);
  }

  public async Task RecordClosedActorAsync(Guid contractId, string actorUserId, CancellationToken ct)
  {
    await _db.Contracts.Where(c => c.Id == contractId)
        .ExecuteUpdateAsync(s => s
            .SetProperty(c => c.ClosedByUserId, actorUserId)
            .SetProperty(c => c.ClosedAt, DateTime.UtcNow), ct);
  }
}
