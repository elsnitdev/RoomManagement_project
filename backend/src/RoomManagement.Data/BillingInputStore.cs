using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Business.DTOs;
using RoomManagement.Business.Errors;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;
using RoomManagement.Domain;

namespace RoomManagement.Data;

public sealed class BillingInputStore : IBillingInputStore
{
    private readonly RoomManagementDbContext _db;
    public BillingInputStore(RoomManagementDbContext db) => _db = db;

    /// <inheritdoc />
    public Task<bool> PropertyOwnedAsync(Guid propertyId, string ownerId, CancellationToken ct) =>
        _db.Properties.AnyAsync(p => p.Id == propertyId && p.OwnerUserId == ownerId && p.IsActive, ct);

    /// <inheritdoc />
    public Task<bool> RoomOwnedAsync(Guid propertyId, Guid roomId, string ownerId, CancellationToken ct) =>
        _db.Rooms.AnyAsync(r => r.Id == roomId && r.PropertyId == propertyId &&
            _db.Properties.Any(p => p.Id == propertyId && p.OwnerUserId == ownerId && p.IsActive), ct);

    /// <inheritdoc />
    public async Task<IReadOnlyList<UtilityRate>> ListRatesAsync(Guid propertyId, UtilityType? type, CancellationToken ct)
    {
        var query = _db.UtilityRates.AsNoTracking().Where(x => x.PropertyId == propertyId);
        if (type.HasValue) query = query.Where(x => x.UtilityType == type.Value);
        return await query.OrderBy(x => x.UtilityType).ThenByDescending(x => x.EffectiveFrom).ToListAsync(ct);
    }

    /// <inheritdoc />
    public Task<UtilityRate?> RateAtAsync(Guid propertyId, UtilityType type, DateOnly date, CancellationToken ct) =>
        _db.UtilityRates.AsNoTracking().SingleOrDefaultAsync(x => x.PropertyId == propertyId &&
            x.UtilityType == type && x.EffectiveFrom <= date &&
            (x.EffectiveTo == null || x.EffectiveTo >= date), ct);

    /// <inheritdoc />
    public async Task AddRateAsync(UtilityRate rate, CancellationToken ct)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var overlap = await _db.UtilityRates.AnyAsync(x => x.PropertyId == rate.PropertyId &&
            x.UtilityType == rate.UtilityType &&
            (rate.EffectiveTo == null || x.EffectiveFrom <= rate.EffectiveTo.Value) &&
            (x.EffectiveTo == null || x.EffectiveTo.Value >= rate.EffectiveFrom), ct);
        if (overlap) throw Conflict("UTILITY_RATE_OVERLAP", "Khoảng hiệu lực giá bị chồng lấn.");
        _db.UtilityRates.Add(rate);
        await SaveAsync("UTILITY_RATE_CONFLICT", ct);
        await tx.CommitAsync(ct);
    }

    public async Task ReplaceRateAsync(UtilityRate rate, CancellationToken ct)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var invoiceExists = await (from invoice in _db.Invoices
            join room in _db.Rooms on invoice.RoomId equals room.Id
            where room.PropertyId == rate.PropertyId && invoice.InvoiceType == InvoiceType.Monthly &&
                invoice.Status != InvoiceStatus.Cancelled && invoice.BillingYear != null && invoice.BillingMonth != null &&
                (invoice.BillingYear > rate.EffectiveFrom.Year ||
                 invoice.BillingYear == rate.EffectiveFrom.Year && invoice.BillingMonth >= rate.EffectiveFrom.Month)
            select invoice.Id).AnyAsync(ct);
        if (invoiceExists) throw Conflict("UTILITY_RATE_INVOICE_EXISTS", "Kỳ áp dụng đã có hóa đơn.");
        var current = await _db.UtilityRates.SingleOrDefaultAsync(x => x.PropertyId == rate.PropertyId &&
            x.UtilityType == rate.UtilityType && x.EffectiveFrom < rate.EffectiveFrom &&
            (x.EffectiveTo == null || x.EffectiveTo >= rate.EffectiveFrom), ct);
        if (current is null) throw Conflict("UTILITY_RATE_NOT_FOUND", "Không có giá hiện hành để thay thế.");
        if (await _db.UtilityRates.AnyAsync(x => x.PropertyId == rate.PropertyId &&
            x.UtilityType == rate.UtilityType && x.Id != current.Id && x.EffectiveFrom >= rate.EffectiveFrom, ct))
            throw Conflict("UTILITY_RATE_OVERLAP", "Đã có giá cho kỳ này hoặc kỳ sau.");
        current.EffectiveTo = rate.EffectiveFrom.AddDays(-1);
        await _db.SaveChangesAsync(ct);
        _db.UtilityRates.Add(rate);
        await SaveAsync("UTILITY_RATE_CONFLICT", ct);
        await tx.CommitAsync(ct);
    }

    public async Task<UtilityRate> UpdateRateAsync(Guid propertyId, Guid rateId, decimal unitPrice, string unit,
        DateOnly effectiveFrom, DateOnly currentMonthStart, DateOnly nextMonthStart, CancellationToken ct)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var rate = await _db.UtilityRates.SingleOrDefaultAsync(
            x => x.PropertyId == propertyId && x.Id == rateId, ct)
            ?? throw new BusinessException(BusinessErrorType.NotFound, "UTILITY_RATE_NOT_FOUND", "Không tìm thấy đợt giá điện nước.");

        if (rate.EffectiveFrom < currentMonthStart)
            throw new BusinessException(BusinessErrorType.InvalidOperation, "UTILITY_RATE_LOCKED",
                "Không thể chỉnh sửa đợt giá của các tháng trước. Hãy tạo đợt giá mới cho kỳ sau.");

        var isUpcoming = rate.EffectiveFrom >= nextMonthStart;
        if (isUpcoming && effectiveFrom < nextMonthStart)
            throw new BusinessException(BusinessErrorType.Validation, "UTILITY_RATE_INVALID",
                "Đợt giá kế tiếp phải bắt đầu từ ngày 01 tháng sau trở đi.");
        if (!isUpcoming && effectiveFrom != rate.EffectiveFrom)
            throw new BusinessException(BusinessErrorType.Validation, "UTILITY_RATE_INVALID",
                "Không thể đổi ngày bắt đầu của đợt giá đang áp dụng trong tháng hiện tại.");

        var earliestCheck = effectiveFrom < rate.EffectiveFrom ? effectiveFrom : rate.EffectiveFrom;
        var invoiceExists = await (from invoice in _db.Invoices
            join room in _db.Rooms on invoice.RoomId equals room.Id
            where room.PropertyId == propertyId && invoice.InvoiceType == InvoiceType.Monthly &&
                invoice.Status != InvoiceStatus.Cancelled && invoice.BillingYear != null && invoice.BillingMonth != null &&
                (invoice.BillingYear > earliestCheck.Year ||
                 invoice.BillingYear == earliestCheck.Year && invoice.BillingMonth >= earliestCheck.Month)
            select invoice.Id).AnyAsync(ct);
        if (invoiceExists)
            throw Conflict("UTILITY_RATE_INVOICE_EXISTS",
                "Kỳ áp dụng đã phát sinh hóa đơn tháng nên không thể chỉnh sửa. Hãy tạo đợt giá mới cho tháng sau.");

        if (effectiveFrom != rate.EffectiveFrom)
        {
            if (rate.EffectiveTo is { } end && effectiveFrom > end)
                throw Conflict("UTILITY_RATE_OVERLAP", "Ngày bắt đầu mới vượt quá ngày kết thúc của đợt giá.");

            var overlap = await _db.UtilityRates.AnyAsync(x =>
                x.PropertyId == propertyId && x.UtilityType == rate.UtilityType && x.Id != rate.Id &&
                x.EffectiveFrom >= effectiveFrom && (rate.EffectiveTo == null || x.EffectiveFrom <= rate.EffectiveTo.Value), ct);
            if (overlap)
                throw Conflict("UTILITY_RATE_OVERLAP", "Khoảng hiệu lực giá mới bị chồng lấn với đợt giá khác.");

            var previous = await _db.UtilityRates
                .Where(x => x.PropertyId == propertyId && x.UtilityType == rate.UtilityType &&
                            x.Id != rate.Id && x.EffectiveFrom < rate.EffectiveFrom)
                .OrderByDescending(x => x.EffectiveFrom)
                .FirstOrDefaultAsync(ct);
            if (previous is not null)
            {
                if (effectiveFrom <= previous.EffectiveFrom)
                    throw Conflict("UTILITY_RATE_OVERLAP", "Ngày bắt đầu mới phải sau đợt giá liền trước.");
                previous.EffectiveTo = effectiveFrom.AddDays(-1);
            }
            rate.EffectiveFrom = effectiveFrom;
        }

        rate.UnitPrice = unitPrice;
        rate.Unit = unit;
        await SaveAsync("UTILITY_RATE_CONFLICT", ct);
        await tx.CommitAsync(ct);
        return rate;
    }

    public async Task DeleteUpcomingRateAsync(Guid propertyId, Guid rateId, DateOnly nextMonthStart, CancellationToken ct)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var rate = await _db.UtilityRates.SingleOrDefaultAsync(
            x => x.PropertyId == propertyId && x.Id == rateId, ct)
            ?? throw new BusinessException(BusinessErrorType.NotFound, "UTILITY_RATE_NOT_FOUND", "Không tìm thấy đợt giá điện nước.");

        if (rate.EffectiveFrom < nextMonthStart)
            throw new BusinessException(BusinessErrorType.InvalidOperation, "UTILITY_RATE_CANNOT_DELETE",
                "Chỉ có thể xóa đợt giá áp dụng từ tháng sau trở đi.");

        var invoiceExists = await (from invoice in _db.Invoices
            join room in _db.Rooms on invoice.RoomId equals room.Id
            where room.PropertyId == propertyId && invoice.InvoiceType == InvoiceType.Monthly &&
                invoice.Status != InvoiceStatus.Cancelled && invoice.BillingYear != null && invoice.BillingMonth != null &&
                (invoice.BillingYear > rate.EffectiveFrom.Year ||
                 invoice.BillingYear == rate.EffectiveFrom.Year && invoice.BillingMonth >= rate.EffectiveFrom.Month)
            select invoice.Id).AnyAsync(ct);
        if (invoiceExists)
            throw Conflict("UTILITY_RATE_INVOICE_EXISTS", "Kỳ áp dụng đã phát sinh hóa đơn tháng nên không thể xóa.");

        var previous = await _db.UtilityRates
            .Where(x => x.PropertyId == propertyId && x.UtilityType == rate.UtilityType &&
                        x.Id != rate.Id && x.EffectiveFrom < rate.EffectiveFrom)
            .OrderByDescending(x => x.EffectiveFrom)
            .FirstOrDefaultAsync(ct);
        var next = await _db.UtilityRates
            .Where(x => x.PropertyId == propertyId && x.UtilityType == rate.UtilityType &&
                        x.Id != rate.Id && x.EffectiveFrom > rate.EffectiveFrom)
            .OrderBy(x => x.EffectiveFrom)
            .FirstOrDefaultAsync(ct);

        _db.UtilityRates.Remove(rate);
        if (previous is not null)
            previous.EffectiveTo = next is not null ? next.EffectiveFrom.AddDays(-1) : null;

        await SaveAsync("UTILITY_RATE_CONFLICT", ct);
        await tx.CommitAsync(ct);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<MeterReading>> ListReadingsAsync(Guid roomId, UtilityType? type, CancellationToken ct)
    {
        var query = _db.MeterReadings.AsNoTracking().Where(x => x.RoomId == roomId && x.ContractId == null);
        if (type.HasValue) query = query.Where(x => x.MeterType == type.Value);
        return await query.OrderByDescending(x => x.Year).ThenByDescending(x => x.Month).ToListAsync(ct);
    }

    /// <inheritdoc />
    public Task<MeterReading?> ReadingAtAsync(Guid roomId, UtilityType type, short year, byte month, CancellationToken ct) =>
        _db.MeterReadings.AsNoTracking().SingleOrDefaultAsync(x => x.RoomId == roomId && x.ContractId == null &&
            x.MeterType == type && x.Year == year && x.Month == month, ct);

    public async Task<MeterReading?> ReadingForContractAsync(Contract contract, UtilityType type,
        short year, byte month, CancellationToken ct)
    {
        var scoped = await _db.MeterReadings.AsNoTracking().SingleOrDefaultAsync(x =>
            x.ContractId == contract.Id && x.MeterType == type && x.Year == year && x.Month == month, ct);
        if (scoped is not null) return scoped;
        var periodStart = new DateOnly(year, month, 1);
        var periodEnd = periodStart.AddMonths(1).AddDays(-1);
        var shared = await _db.Contracts.AnyAsync(x => x.Id != contract.Id && x.RoomId == contract.RoomId &&
            x.Status != ContractStatus.Cancelled && x.Status != ContractStatus.Draft &&
            x.StartDate <= periodEnd && (x.HandoverOn ?? x.EndDate ?? DateOnly.MaxValue) >= periodStart, ct);
        return shared ? null : await ReadingAtAsync(contract.RoomId, type, year, month, ct);
    }

    /// <inheritdoc />
    public Task<MeterReading?> LatestReadingBeforeAsync(Guid roomId, UtilityType type, short year, byte month, CancellationToken ct) =>
        _db.MeterReadings.AsNoTracking().Where(x => x.RoomId == roomId && x.ContractId == null && x.MeterType == type &&
            (x.Year < year || (x.Year == year && x.Month < month)))
            .OrderByDescending(x => x.Year).ThenByDescending(x => x.Month).FirstOrDefaultAsync(ct);

    /// <inheritdoc />
    public Task<MeterReading?> NextReadingAfterAsync(Guid roomId, UtilityType type, short year, byte month, CancellationToken ct) =>
        _db.MeterReadings.AsNoTracking().Where(x => x.RoomId == roomId && x.ContractId == null && x.MeterType == type &&
            (x.Year > year || (x.Year == year && x.Month > month)))
            .OrderBy(x => x.Year).ThenBy(x => x.Month).FirstOrDefaultAsync(ct);

    /// <inheritdoc />
    public async Task AddReadingAsync(MeterReading reading, CancellationToken ct)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var room = await _db.Rooms.FromSqlInterpolated($"SELECT * FROM dbo.Rooms WITH (UPDLOCK, HOLDLOCK) WHERE Id = {reading.RoomId}")
            .AsNoTracking().SingleAsync(ct);
        var previous = await LatestReadingBeforeAsync(reading.RoomId, reading.MeterType, reading.Year, reading.Month, ct);
        var next = await NextReadingAfterAsync(reading.RoomId, reading.MeterType, reading.Year, reading.Month, ct);
        if (room.OpeningMeterValue(reading.MeterType) is { } opening && reading.PreviousValue != opening &&
            !await _db.MeterReadings.AnyAsync(x => x.RoomId == reading.RoomId && x.MeterType == reading.MeterType, ct))
            throw Conflict("METER_READING_OPENING_MISMATCH", $"Chỉ số đầu phải bằng số đầu kỳ đã lưu ({opening:0.##}).");
        var period = new DateOnly(reading.Year, reading.Month, 1);
        var periodEnd = period.AddMonths(1).AddDays(-1);
        if (await _db.Invoices.AnyAsync(x => x.RoomId == reading.RoomId &&
                x.InvoiceType == InvoiceType.Monthly && x.Status != InvoiceStatus.Cancelled &&
                x.BillingYear == reading.Year && x.BillingMonth == reading.Month, ct))
            throw Conflict("METER_READING_INVOICE_EXISTS",
                "Kỳ này đã có hóa đơn. Hãy dùng bảng chốt điện nước để cập nhật hóa đơn nháp.");
        if (reading.ContractId is null)
        {
            // An existing scoped reading takes precedence over a room reading for this contract and period.
            var effectiveContracts = await _db.Contracts.AsNoTracking().Where(x => x.RoomId == reading.RoomId &&
                x.Status != ContractStatus.Cancelled && x.Status != ContractStatus.Draft &&
                x.StartDate <= periodEnd && (x.HandoverOn ?? x.EndDate ?? DateOnly.MaxValue) >= period)
                .Select(x => x.Id).Take(2).ToArrayAsync(ct);
            if (effectiveContracts.Length == 1 && await _db.MeterReadings.AnyAsync(x =>
                    x.ContractId == effectiveContracts[0] && x.MeterType == reading.MeterType &&
                    x.Year == reading.Year && x.Month == reading.Month, ct))
                throw Conflict("METER_READING_CONFLICT", "Chỉ số kỳ này đã được ghi theo hợp đồng.");
        }
        if (previous is not null &&
            (new DateOnly(previous.Year, previous.Month, 1).AddMonths(1) != period || previous.CurrentValue != reading.PreviousValue))
            throw Conflict("METER_READING_GAP", "Chỉ số không nối tiếp kỳ trước.");
        if (next is not null &&
            (period.AddMonths(1) != new DateOnly(next.Year, next.Month, 1) || reading.CurrentValue != next.PreviousValue))
            throw Conflict("METER_READING_GAP", "Chỉ số không nối tiếp kỳ sau.");
        _db.MeterReadings.Add(reading);
        await SaveAsync("METER_READING_CONFLICT", ct);
        await tx.CommitAsync(ct);
    }

    /// <inheritdoc />
    public Task<bool> ActiveAdminAsync(string userId, CancellationToken ct) =>
        _db.Users.AnyAsync(x => x.Id == userId && x.Role == UserRoles.Admin && x.IsActive, ct);

    /// <inheritdoc />
    public async Task<IReadOnlyList<Service>> ListServicesAsync(Guid propertyId, CancellationToken ct) =>
        await _db.Services.AsNoTracking().Where(x => x.PropertyId == propertyId).OrderBy(x => x.Name).ToListAsync(ct);

    /// <inheritdoc />
    public Task<Service?> GetServiceAsync(Guid propertyId, Guid serviceId, CancellationToken ct) =>
        _db.Services.AsNoTracking().SingleOrDefaultAsync(x => x.Id == serviceId && x.PropertyId == propertyId, ct);

    /// <inheritdoc />
    public async Task AddServiceAsync(Service service, CancellationToken ct)
    {
        _db.Services.Add(service);
        await SaveAsync("SERVICE_NAME_EXISTS", ct);
    }

    public async Task<Service> UpdateServiceAsync(Guid propertyId, Guid serviceId, string name,
        string? description, string? unit, decimal? defaultPrice, bool isActive, CancellationToken ct)
    {
        var service = await _db.Services.SingleOrDefaultAsync(x => x.Id == serviceId && x.PropertyId == propertyId, ct)
            ?? throw new BusinessException(BusinessErrorType.NotFound, "SERVICE_NOT_FOUND", "Không tìm thấy dịch vụ của khu trọ.");
        service.Name = name; service.Description = description; service.Unit = unit;
        service.DefaultPrice = defaultPrice; service.IsActive = isActive;
        await SaveAsync("SERVICE_NAME_EXISTS", ct);
        return service;
    }

    /// <inheritdoc />
    public Task<IReadOnlyList<RoomServiceResult>> ListRoomServicesAsync(Guid roomId, CancellationToken ct) =>
        ListRoomServicesAsync(roomId, null, ct);

    /// <inheritdoc />
    public async Task<IReadOnlyList<RoomServiceResult>> ListRoomServicesAsync(Guid roomId, Guid? contractId, CancellationToken ct)
    {
        if (contractId is { } explicitContractId)
            return await QueryRoomServicesAsync(roomId, explicitContractId, ct);

        var openContract = await FindCurrentOpenContractAsync(roomId, ct);
        if (openContract is not null)
            return await ListServicesForContractAsync(openContract, ct);

        return await QueryRoomServicesAsync(roomId, null, ct);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<RoomServiceResult>> ListServicesForContractAsync(Contract contract, CancellationToken ct)
    {
        var contractServices = await QueryRoomServicesAsync(contract.RoomId, contract.Id, ct);
        if (contract.HasContractServices || contractServices.Count > 0)
            return contractServices;
        return await QueryRoomServicesAsync(contract.RoomId, null, ct);
    }

    private Task<List<RoomServiceResult>> QueryRoomServicesAsync(Guid roomId, Guid? contractId, CancellationToken ct) =>
        (from assignment in _db.RoomServices.AsNoTracking()
         join service in _db.Services.AsNoTracking() on assignment.ServiceId equals service.Id
         where assignment.RoomId == roomId && assignment.ContractId == contractId
         orderby assignment.StartDate descending, service.Name
         select new RoomServiceResult(assignment, service)).ToListAsync(ct);

    private Task<Contract?> FindCurrentOpenContractAsync(Guid roomId, CancellationToken ct) =>
        _db.Contracts.AsNoTracking()
            .Where(c => c.RoomId == roomId &&
                c.Status != ContractStatus.Terminated &&
                c.Status != ContractStatus.Expired &&
                c.Status != ContractStatus.Cancelled)
            .OrderByDescending(c => c.Status == ContractStatus.Active ||
                c.Status == ContractStatus.PendingMoveOut ||
                c.Status == ContractStatus.PendingSettlement)
            .ThenByDescending(c => c.CreatedAt)
            .FirstOrDefaultAsync(ct);

    /// <inheritdoc />
    public async Task AddRoomServiceAsync(RoomService assignment, CancellationToken ct)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        if (assignment.ContractId is { } explicitContractId)
        {
            if (!await _db.Contracts.AnyAsync(c => c.Id == explicitContractId && c.RoomId == assignment.RoomId, ct))
                throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng của phòng.");
        }
        else
        {
            var openContract = await FindCurrentOpenContractAsync(assignment.RoomId, ct);
            if (openContract is not null)
            {
                var useContractScope = openContract.HasContractServices ||
                    await _db.RoomServices.AnyAsync(x => x.RoomId == assignment.RoomId && x.ContractId == openContract.Id, ct) ||
                    !await _db.RoomServices.AnyAsync(x => x.RoomId == assignment.RoomId && x.ContractId == null, ct);
                if (useContractScope)
                    assignment.ContractId = openContract.Id;
            }
        }

        var hasInvoice = assignment.ContractId is { } targetContractId
            ? await _db.Invoices.AnyAsync(x => x.ContractId == targetContractId &&
                x.InvoiceType == InvoiceType.Monthly && x.Status != InvoiceStatus.Cancelled &&
                x.BillingYear != null && x.BillingMonth != null &&
                (x.BillingYear > assignment.StartDate.Year ||
                 x.BillingYear == assignment.StartDate.Year && x.BillingMonth >= assignment.StartDate.Month), ct)
            : await (from invoice in _db.Invoices
                join contract in _db.Contracts on invoice.ContractId equals contract.Id
                where invoice.RoomId == assignment.RoomId &&
                    !contract.HasContractServices &&
                    contract.Status != ContractStatus.Terminated &&
                    contract.Status != ContractStatus.Expired &&
                    contract.Status != ContractStatus.Cancelled &&
                    invoice.InvoiceType == InvoiceType.Monthly && invoice.Status != InvoiceStatus.Cancelled &&
                    invoice.BillingYear != null && invoice.BillingMonth != null &&
                    (invoice.BillingYear > assignment.StartDate.Year ||
                     invoice.BillingYear == assignment.StartDate.Year && invoice.BillingMonth >= assignment.StartDate.Month)
                select invoice.Id).AnyAsync(ct);
        if (hasInvoice) throw Conflict("ROOM_SERVICE_INVOICE_EXISTS", "Kỳ áp dụng đã có hóa đơn.");
        var overlap = await _db.RoomServices.AnyAsync(x => x.RoomId == assignment.RoomId &&
            x.ContractId == assignment.ContractId &&
            x.ServiceId == assignment.ServiceId &&
            (assignment.EndDate == null || x.StartDate <= assignment.EndDate.Value) &&
            (x.EndDate == null || x.EndDate.Value >= assignment.StartDate), ct);
        if (overlap) throw Conflict("ROOM_SERVICE_OVERLAP", "Dịch vụ đã được gán trong khoảng thời gian này.");
        _db.RoomServices.Add(assignment);
        await SaveAsync("ROOM_SERVICE_CONFLICT", ct);
        await tx.CommitAsync(ct);
    }

    public async Task<RoomService> ReplaceRoomServiceAsync(Guid propertyId, Guid roomId, Guid assignmentId,
        RoomService replacement, CancellationToken ct)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var existing = await _db.RoomServices.SingleOrDefaultAsync(x => x.Id == assignmentId &&
            x.RoomId == roomId && x.ServiceId == replacement.ServiceId, ct)
            ?? throw new BusinessException(BusinessErrorType.NotFound, "ROOM_SERVICE_NOT_FOUND", "Không tìm thấy dịch vụ của phòng.");
        replacement.ContractId = existing.ContractId;
        if (existing.StartDate >= replacement.StartDate ||
            existing.EndDate is { } end && end < replacement.StartDate)
            throw Conflict("ROOM_SERVICE_OVERLAP", "Kỳ áp dụng dịch vụ không hợp lệ.");
        if (await _db.RoomServices.AnyAsync(x => x.RoomId == roomId &&
            x.ContractId == existing.ContractId &&
            x.ServiceId == replacement.ServiceId && x.Id != existing.Id &&
            (x.EndDate == null || x.EndDate >= replacement.StartDate), ct))
            throw Conflict("ROOM_SERVICE_OVERLAP", "Đã có phiên bản dịch vụ khác cho kỳ này.");
        var hasInvoice = existing.ContractId is { } targetContractId
            ? await (from invoice in _db.Invoices
                join room in _db.Rooms on invoice.RoomId equals room.Id
                where room.Id == roomId && room.PropertyId == propertyId &&
                    invoice.ContractId == targetContractId &&
                    invoice.InvoiceType == InvoiceType.Monthly && invoice.Status != InvoiceStatus.Cancelled &&
                    invoice.BillingYear != null && invoice.BillingMonth != null &&
                    (invoice.BillingYear > replacement.StartDate.Year ||
                     invoice.BillingYear == replacement.StartDate.Year && invoice.BillingMonth >= replacement.StartDate.Month)
                select invoice.Id).AnyAsync(ct)
            : await (from invoice in _db.Invoices
                join room in _db.Rooms on invoice.RoomId equals room.Id
                join contract in _db.Contracts on invoice.ContractId equals contract.Id
                where room.Id == roomId && room.PropertyId == propertyId &&
                    !contract.HasContractServices &&
                    contract.Status != ContractStatus.Terminated &&
                    contract.Status != ContractStatus.Expired &&
                    contract.Status != ContractStatus.Cancelled &&
                    invoice.InvoiceType == InvoiceType.Monthly && invoice.Status != InvoiceStatus.Cancelled &&
                    invoice.BillingYear != null && invoice.BillingMonth != null &&
                    (invoice.BillingYear > replacement.StartDate.Year ||
                     invoice.BillingYear == replacement.StartDate.Year && invoice.BillingMonth >= replacement.StartDate.Month)
                select invoice.Id).AnyAsync(ct);
        if (hasInvoice) throw Conflict("ROOM_SERVICE_INVOICE_EXISTS", "Kỳ áp dụng đã có hóa đơn.");
        existing.EndDate = replacement.StartDate.AddDays(-1);
        await _db.SaveChangesAsync(ct);
        _db.RoomServices.Add(replacement);
        await SaveAsync("ROOM_SERVICE_CONFLICT", ct);
        await tx.CommitAsync(ct);
        return replacement;
    }

    public async Task<ContractServicesSnapshot> GetContractServicesSnapshotAsync(Guid propertyId, Guid contractId,
        DateOnly currentMonth, CancellationToken ct)
    {
        var contract = await (from c in _db.Contracts.AsNoTracking()
            join r in _db.Rooms.AsNoTracking() on c.RoomId equals r.Id
            where c.Id == contractId && r.PropertyId == propertyId
            select c).SingleOrDefaultAsync(ct)
            ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");
        return await BuildContractServicesSnapshotAsync(contract, currentMonth, ct);
    }

    public async Task<ContractServicesSnapshot> UpdateContractServicesAsync(Guid propertyId, Guid contractId,
        UpdateContractServicesInput input, DateOnly currentMonth, CancellationToken ct)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        var contract = await (from c in _db.Contracts
            join r in _db.Rooms on c.RoomId equals r.Id
            where c.Id == contractId && r.PropertyId == propertyId
            select c).SingleOrDefaultAsync(ct)
            ?? throw new BusinessException(BusinessErrorType.NotFound, "CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");

        if (IsContractClosed(contract.Status))
            throw new BusinessException(BusinessErrorType.InvalidOperation, "CONTRACT_CLOSED",
                "Hợp đồng đã kết thúc, không thể chỉnh sửa dịch vụ.");

        var (lastInvoicedYear, lastInvoicedMonth, earliestEffectiveDate, _) =
            await ResolveContractServiceEffectiveDatesAsync(contract, currentMonth, ct);

        var contractStartMonth = new DateOnly(contract.StartDate.Year, contract.StartDate.Month, 1);
        var effectiveFrom = input.EffectiveFrom ?? earliestEffectiveDate;
        if (effectiveFrom.Day != 1 || effectiveFrom < contractStartMonth)
            throw new BusinessException(BusinessErrorType.Validation, "ROOM_SERVICE_INVALID",
                "Ngày áp dụng phải là ngày mùng 1 và không trước tháng bắt đầu hợp đồng.");

        if (lastInvoicedYear is { } invYear && lastInvoicedMonth is { } invMonth &&
            (invYear > effectiveFrom.Year || invYear == effectiveFrom.Year && invMonth >= effectiveFrom.Month))
            throw Conflict("ROOM_SERVICE_INVOICE_EXISTS",
                $"Kỳ áp dụng đã có hóa đơn (hóa đơn gần nhất: tháng {invMonth:D2}/{invYear}). Vui lòng chọn từ kỳ chưa lập hóa đơn.");

        var existingRows = await _db.RoomServices
            .Where(x => x.RoomId == contract.RoomId && x.ContractId == contract.Id)
            .ToListAsync(ct);

        if (!contract.HasContractServices && existingRows.Count == 0)
        {
            var legacyRows = await _db.RoomServices.AsNoTracking()
                .Where(x => x.RoomId == contract.RoomId && x.ContractId == null)
                .ToListAsync(ct);
            foreach (var legacy in legacyRows.Where(x => x.StartDate < effectiveFrom))
            {
                var copied = new RoomService
                {
                    Id = Guid.NewGuid(),
                    RoomId = contract.RoomId,
                    ContractId = contract.Id,
                    ServiceId = legacy.ServiceId,
                    Quantity = legacy.Quantity,
                    CustomPrice = legacy.CustomPrice,
                    StartDate = legacy.StartDate,
                    EndDate = legacy.EndDate,
                    CreatedAt = DateTime.UtcNow
                };
                _db.RoomServices.Add(copied);
                existingRows.Add(copied);
            }
        }
        contract.HasContractServices = true;

        var catalog = await _db.Services.AsNoTracking()
            .Where(x => x.PropertyId == propertyId)
            .ToDictionaryAsync(x => x.Id, ct);
        var existingServiceIds = existingRows.Select(x => x.ServiceId).ToHashSet();

        var wantedByServiceId = new Dictionary<Guid, (Guid ServiceId, int Quantity, decimal Price)>();
        foreach (var item in input.Services)
        {
            if (!catalog.TryGetValue(item.ServiceId, out var svc))
                throw new BusinessException(BusinessErrorType.NotFound, "SERVICE_NOT_FOUND",
                    "Không tìm thấy dịch vụ của khu trọ.");
            if (!svc.IsActive && !existingServiceIds.Contains(item.ServiceId))
                throw new BusinessException(BusinessErrorType.NotFound, "SERVICE_NOT_FOUND",
                    "Không tìm thấy dịch vụ đang hoạt động.");
            var resolvedPrice = item.CustomPrice ?? svc.DefaultPrice;
            if (resolvedPrice is null)
                throw new BusinessException(BusinessErrorType.Validation, "SERVICE_PRICE_MISSING",
                    $"Dịch vụ \"{svc.Name}\" chưa có đơn giá.");
            wantedByServiceId[item.ServiceId] = (item.ServiceId, item.Quantity, resolvedPrice.Value);
        }

        var dayBefore = effectiveFrom.AddDays(-1);
        var futureRows = existingRows.Where(x => x.StartDate >= effectiveFrom).ToList();
        if (futureRows.Count > 0)
        {
            _db.RoomServices.RemoveRange(futureRows);
            foreach (var row in futureRows) existingRows.Remove(row);
        }

        var satisfied = new HashSet<Guid>();
        foreach (var row in existingRows.Where(x => x.EndDate == null || x.EndDate >= effectiveFrom))
        {
            if (wantedByServiceId.TryGetValue(row.ServiceId, out var wanted) &&
                row.EndDate == null &&
                row.Quantity == wanted.Quantity &&
                row.CustomPrice == wanted.Price)
            {
                satisfied.Add(row.ServiceId);
            }
            else
            {
                row.EndDate = dayBefore;
            }
        }

        await _db.SaveChangesAsync(ct);

        var now = DateTime.UtcNow;
        foreach (var wanted in wantedByServiceId.Values)
        {
            if (satisfied.Contains(wanted.ServiceId)) continue;
            var reopenable = existingRows.FirstOrDefault(x =>
                x.ServiceId == wanted.ServiceId &&
                x.EndDate == dayBefore &&
                x.Quantity == wanted.Quantity &&
                x.CustomPrice == wanted.Price);
            if (reopenable is not null)
            {
                reopenable.EndDate = null;
            }
            else
            {
                _db.RoomServices.Add(new RoomService
                {
                    Id = Guid.NewGuid(),
                    RoomId = contract.RoomId,
                    ContractId = contract.Id,
                    ServiceId = wanted.ServiceId,
                    Quantity = wanted.Quantity,
                    CustomPrice = wanted.Price,
                    StartDate = effectiveFrom,
                    EndDate = null,
                    CreatedAt = now
                });
            }
        }

        await SaveAsync("ROOM_SERVICE_CONFLICT", ct);
        await tx.CommitAsync(ct);
        return await BuildContractServicesSnapshotAsync(contract, currentMonth, ct);
    }

    private async Task<ContractServicesSnapshot> BuildContractServicesSnapshotAsync(Contract contract,
        DateOnly currentMonth, CancellationToken ct)
    {
        var (lastInvoicedYear, lastInvoicedMonth, earliestEffectiveDate, defaultEffectiveDate) =
            await ResolveContractServiceEffectiveDatesAsync(contract, currentMonth, ct);
        var assignments = await ListServicesForContractAsync(contract, ct);
        return new ContractServicesSnapshot(
            contract.Id,
            contract.RoomId,
            contract.HasContractServices,
            !IsContractClosed(contract.Status),
            earliestEffectiveDate,
            defaultEffectiveDate,
            lastInvoicedYear,
            lastInvoicedMonth,
            assignments);
    }

    private async Task<(short? LastYear, byte? LastMonth, DateOnly Earliest, DateOnly Default)>
        ResolveContractServiceEffectiveDatesAsync(Contract contract, DateOnly currentMonth, CancellationToken ct)
    {
        var lastInvoiced = await _db.Invoices.AsNoTracking()
            .Where(x => x.ContractId == contract.Id &&
                x.InvoiceType == InvoiceType.Monthly &&
                x.Status != InvoiceStatus.Cancelled &&
                x.BillingYear != null && x.BillingMonth != null)
            .OrderByDescending(x => x.BillingYear)
            .ThenByDescending(x => x.BillingMonth)
            .Select(x => new { Year = x.BillingYear!.Value, Month = x.BillingMonth!.Value })
            .FirstOrDefaultAsync(ct);

        var contractStartMonth = new DateOnly(contract.StartDate.Year, contract.StartDate.Month, 1);
        if (lastInvoiced is not null)
        {
            var afterLastInvoice = new DateOnly(lastInvoiced.Year, lastInvoiced.Month, 1).AddMonths(1);
            var earliest = afterLastInvoice > contractStartMonth ? afterLastInvoice : contractStartMonth;
            return (lastInvoiced.Year, lastInvoiced.Month, earliest, earliest);
        }

        var defaultDate = currentMonth > contractStartMonth ? currentMonth : contractStartMonth;
        return (null, null, contractStartMonth, defaultDate);
    }

    private static bool IsContractClosed(ContractStatus status) =>
        status is ContractStatus.Terminated or ContractStatus.Expired or ContractStatus.Cancelled;

    /// <summary>Lưu thay đổi và chuyển lỗi trùng dữ liệu thành lỗi nghiệp vụ.</summary>
    private async Task SaveAsync(string code, CancellationToken ct)
    {
        try { await _db.SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
        {
            throw new BusinessException(BusinessErrorType.Conflict, code, "Dữ liệu đã tồn tại.", ex);
        }
    }

    /// <summary>Tạo lỗi nghiệp vụ khi dữ liệu bị xung đột.</summary>
    private static BusinessException Conflict(string code, string message) =>
        new(BusinessErrorType.Conflict, code, message);
}
