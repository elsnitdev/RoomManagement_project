using RoomManagement.Business.DTOs;
using RoomManagement.Business.Errors;
using RoomManagement.Business.Interfaces;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;
using RoomServiceEntity = RoomManagement.Domain.Entities.RoomService;

namespace RoomManagement.Business.Services;

public sealed class BillingInputService
{
    private readonly ICurrentLandlord _current;
    private readonly ILandlordStore _landlords;
    private readonly IBillingInputStore _store;

    public BillingInputService(ICurrentLandlord current, ILandlordStore landlords, IBillingInputStore store)
    {
        _current = current;
        _landlords = landlords;
        _store = store;
    }

    private async Task<string> OwnerAsync(CancellationToken ct)
    {
        var context = await OperatorAccessGuard.RequireOperatorAsync(_current, _landlords, ct);
        return context.OwnerLandlordUserId;
    }

    private async Task EnsurePropertyAsync(Guid propertyId, string owner, CancellationToken ct)
    {
        var context = await OperatorAccessGuard.RequireOperatorAsync(_current, _landlords, ct);
        if (!await _landlords.HasPropertyAccessAsync(context.ActorUserId, propertyId, ct) ||
            !await _store.PropertyOwnedAsync(propertyId, owner, ct))
            throw NotFound("PROPERTY_NOT_FOUND", "Không tìm thấy khu trọ đang hoạt động.");
    }

    private async Task EnsureRoomAsync(Guid propertyId, Guid roomId, string owner, CancellationToken ct)
    {
        var context = await OperatorAccessGuard.RequireOperatorAsync(_current, _landlords, ct);
        if (!await _landlords.HasPropertyAccessAsync(context.ActorUserId, propertyId, ct) ||
            !await _store.RoomOwnedAsync(propertyId, roomId, owner, ct))
            throw NotFound("ROOM_NOT_FOUND", "Không tìm thấy phòng trong khu trọ đang hoạt động.");
    }

    public async Task<UtilityRate> CreateRateAsync(Guid propertyId, CreateUtilityRateInput input, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsurePropertyAsync(propertyId, owner, ct);
        if (!Enum.IsDefined(input.Type) || input.UnitPrice < 0 || input.UnitPrice != decimal.Round(input.UnitPrice, 2) ||
            string.IsNullOrWhiteSpace(input.Unit) || input.Unit.Trim().Length > 50 ||
            input.EffectiveFrom == default || input.EffectiveTo is { } end && end < input.EffectiveFrom)
            throw Validation("UTILITY_RATE_INVALID", "Đơn giá điện nước không hợp lệ.");
        var rate = new UtilityRate
        {
            Id = Guid.NewGuid(), PropertyId = propertyId, UtilityType = input.Type,
            UnitPrice = input.UnitPrice, Unit = input.Unit.Trim(),
            EffectiveFrom = input.EffectiveFrom, EffectiveTo = input.EffectiveTo,
            CreatedAt = DateTime.UtcNow
        };
        await _store.AddRateAsync(rate, ct);
        return rate;
    }

    public async Task<UtilityRate> ReplaceRateAsync(Guid propertyId, CreateUtilityRateInput input, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsurePropertyAsync(propertyId, owner, ct);
        if (!Enum.IsDefined(input.Type) || input.UnitPrice < 0 || input.UnitPrice != decimal.Round(input.UnitPrice, 2) ||
            string.IsNullOrWhiteSpace(input.Unit) || input.Unit.Trim().Length > 50 ||
            input.EffectiveFrom.Day != 1 || input.EffectiveFrom < NextMonth() || input.EffectiveTo is not null)
            throw Validation("UTILITY_RATE_INVALID", "Giá mới phải bắt đầu từ đầu tháng sau hoặc muộn hơn.");
        var rate = new UtilityRate { Id = Guid.NewGuid(), PropertyId = propertyId, UtilityType = input.Type,
            UnitPrice = input.UnitPrice, Unit = input.Unit.Trim(), EffectiveFrom = input.EffectiveFrom,
            CreatedAt = DateTime.UtcNow };
        await _store.ReplaceRateAsync(rate, ct);
        return rate;
    }

    public async Task<UtilityRate> UpdateRateAsync(Guid propertyId, Guid rateId, UpdateUtilityRateInput input, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsurePropertyAsync(propertyId, owner, ct);
        var currentMonth = CurrentMonth();
        if (input.UnitPrice < 0 || input.UnitPrice != decimal.Round(input.UnitPrice, 2) ||
            string.IsNullOrWhiteSpace(input.Unit) || input.Unit.Trim().Length > 50 ||
            input.EffectiveFrom == default || input.EffectiveFrom.Day != 1 || input.EffectiveFrom < currentMonth)
            throw Validation("UTILITY_RATE_INVALID", "Đơn giá hoặc ngày bắt đầu áp dụng (ngày 01 của tháng) không hợp lệ.");
        return await _store.UpdateRateAsync(propertyId, rateId, input.UnitPrice, input.Unit.Trim(),
            input.EffectiveFrom, currentMonth, NextMonth(), ct);
    }

    public async Task DeleteUpcomingRateAsync(Guid propertyId, Guid rateId, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsurePropertyAsync(propertyId, owner, ct);
        await _store.DeleteUpcomingRateAsync(propertyId, rateId, NextMonth(), ct);
    }

    public async Task<IReadOnlyList<UtilityRate>> ListRatesAsync(Guid propertyId, UtilityType? type, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsurePropertyAsync(propertyId, owner, ct);
        if (type.HasValue && !Enum.IsDefined(type.Value))
            throw Validation("UTILITY_TYPE_INVALID", "Loại tiện ích không hợp lệ.");
        return await _store.ListRatesAsync(propertyId, type, ct);
    }

    public async Task<MeterReading> CreateReadingAsync(Guid propertyId, Guid roomId, CreateMeterReadingInput input, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsureRoomAsync(propertyId, roomId, owner, ct);
        if (!Enum.IsDefined(input.Type) || input.Year is < 2000 or > 2100 || input.Month is < 1 or > 12 ||
            input.PreviousValue < 0 || input.CurrentValue < input.PreviousValue ||
            input.PreviousValue != decimal.Round(input.PreviousValue, 2) ||
            input.CurrentValue != decimal.Round(input.CurrentValue, 2) || input.Note is { Length: > 500 })
            throw Validation("METER_READING_INVALID", "Chỉ số hoặc kỳ không hợp lệ.");
        var reading = new MeterReading
        {
            Id = Guid.NewGuid(), RoomId = roomId, MeterType = input.Type,
            Year = input.Year, Month = input.Month, PreviousValue = input.PreviousValue,
            CurrentValue = input.CurrentValue, Note = input.Note?.Trim(), RecordedAt = DateTime.UtcNow
        };
        await _store.AddReadingAsync(reading, ct);
        return reading;
    }

    public async Task<IReadOnlyList<MeterReading>> ListReadingsAsync(Guid propertyId, Guid roomId, UtilityType? type, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsureRoomAsync(propertyId, roomId, owner, ct);
        if (type.HasValue && !Enum.IsDefined(type.Value))
            throw Validation("UTILITY_TYPE_INVALID", "Loại tiện ích không hợp lệ.");
        return await _store.ListReadingsAsync(roomId, type, ct);
    }

    public async Task<IReadOnlyList<Service>> ListServicesAsync(Guid propertyId, CancellationToken ct)
    {
        await EnsurePropertyAsync(propertyId, await OwnerAsync(ct), ct);
        return await _store.ListServicesAsync(propertyId, ct);
    }

    public async Task<Service> CreateServiceAsync(Guid propertyId, CreateServiceInput input, CancellationToken ct)
    {
        await EnsurePropertyAsync(propertyId, await OwnerAsync(ct), ct);
        if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Trim().Length > 100 ||
            input.Description is { Length: > 500 } || input.Unit is { Length: > 50 } ||
            input.DefaultPrice is < 0 ||
            input.DefaultPrice is { } price && price != decimal.Round(price, 2))
            throw Validation("SERVICE_INVALID", "Thông tin dịch vụ không hợp lệ.");
        var service = new Service
        {
            Id = Guid.NewGuid(), PropertyId = propertyId, Name = input.Name.Trim(), Description = input.Description?.Trim(),
            Unit = input.Unit?.Trim(), DefaultPrice = input.DefaultPrice, IsActive = true,
            CreatedAt = DateTime.UtcNow
        };
        await _store.AddServiceAsync(service, ct);
        return service;
    }

    public async Task<Service> UpdateServiceAsync(Guid propertyId, Guid serviceId, UpdateServiceInput input, CancellationToken ct)
    {
        await EnsurePropertyAsync(propertyId, await OwnerAsync(ct), ct);
        if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Trim().Length > 100 ||
            input.Description is { Length: > 500 } || input.Unit is { Length: > 50 } ||
            input.DefaultPrice is < 0 || input.DefaultPrice is { } price && price != decimal.Round(price, 2))
            throw Validation("SERVICE_INVALID", "Thông tin dịch vụ không hợp lệ.");
        return await _store.UpdateServiceAsync(propertyId, serviceId, input.Name.Trim(), input.Description?.Trim(),
            input.Unit?.Trim(), input.DefaultPrice, input.IsActive, ct);
    }

    public async Task<RoomServiceResult> AssignRoomServiceAsync(Guid propertyId, Guid roomId, AssignRoomServiceInput input, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsureRoomAsync(propertyId, roomId, owner, ct);
        var service = await _store.GetServiceAsync(propertyId, input.ServiceId, ct);
        if (service is null || !service.IsActive)
            throw NotFound("SERVICE_NOT_FOUND", "Không tìm thấy dịch vụ đang hoạt động.");
        if (input.StartDate.Day != 1 || input.StartDate < NextMonth() ||
            input.EndDate is { } end && (end < input.StartDate || end != new DateOnly(end.Year, end.Month, DateTime.DaysInMonth(end.Year, end.Month))) ||
            input.Quantity <= 0 ||
            input.CustomPrice is < 0 ||
            input.CustomPrice is { } price && price != decimal.Round(price, 2) ||
            input.CustomPrice is null && service.DefaultPrice is null)
            throw Validation("ROOM_SERVICE_INVALID", "Thời gian hoặc đơn giá dịch vụ không hợp lệ.");
        var assignment = new RoomServiceEntity
        {
            Id = Guid.NewGuid(), RoomId = roomId, ContractId = input.ContractId, ServiceId = input.ServiceId,
            CustomPrice = input.CustomPrice ?? service.DefaultPrice, Quantity = input.Quantity, StartDate = input.StartDate,
            EndDate = input.EndDate, CreatedAt = DateTime.UtcNow
        };
        await _store.AddRoomServiceAsync(assignment, ct);
        return new RoomServiceResult(assignment, service);
    }

    public async Task<RoomServiceResult> ReplaceRoomServiceAsync(Guid propertyId, Guid roomId, Guid assignmentId,
        AssignRoomServiceInput input, CancellationToken ct)
    {
        await EnsureRoomAsync(propertyId, roomId, await OwnerAsync(ct), ct);
        var service = await _store.GetServiceAsync(propertyId, input.ServiceId, ct);
        if (service is null || !service.IsActive || input.StartDate.Day != 1 || input.StartDate < NextMonth() ||
            input.EndDate is not null || input.Quantity <= 0 || input.CustomPrice is < 0 ||
            input.CustomPrice is { } price && price != decimal.Round(price, 2))
            throw Validation("ROOM_SERVICE_INVALID", "Thông tin thay đổi dịch vụ không hợp lệ.");
        var replacement = new RoomServiceEntity { Id = Guid.NewGuid(), RoomId = roomId,
            ContractId = input.ContractId, ServiceId = input.ServiceId, Quantity = input.Quantity,
            CustomPrice = input.CustomPrice ?? service.DefaultPrice, StartDate = input.StartDate,
            CreatedAt = DateTime.UtcNow };
        if (replacement.CustomPrice is null)
            throw Validation("SERVICE_PRICE_MISSING", "Dịch vụ chưa có đơn giá.");
        var saved = await _store.ReplaceRoomServiceAsync(propertyId, roomId, assignmentId, replacement, ct);
        return new RoomServiceResult(saved, service);
    }

    private static DateOnly CurrentMonth() => new(VietnamDate.Today.Year, VietnamDate.Today.Month, 1);
    private static DateOnly NextMonth() => CurrentMonth().AddMonths(1);

    public Task<IReadOnlyList<RoomServiceResult>> ListRoomServicesAsync(Guid propertyId, Guid roomId, CancellationToken ct) =>
        ListRoomServicesAsync(propertyId, roomId, null, ct);

    public async Task<IReadOnlyList<RoomServiceResult>> ListRoomServicesAsync(Guid propertyId, Guid roomId,
        Guid? contractId, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsureRoomAsync(propertyId, roomId, owner, ct);
        return await _store.ListRoomServicesAsync(roomId, contractId, ct);
    }

    public async Task<ContractServicesSnapshot> GetContractServicesAsync(Guid propertyId, Guid contractId,
        CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsurePropertyAsync(propertyId, owner, ct);
        return await _store.GetContractServicesSnapshotAsync(propertyId, contractId, CurrentMonth(), ct);
    }

    public async Task<ContractServicesSnapshot> UpdateContractServicesAsync(Guid propertyId, Guid contractId,
        UpdateContractServicesInput input, CancellationToken ct)
    {
        var owner = await OwnerAsync(ct);
        await EnsurePropertyAsync(propertyId, owner, ct);
        if (input.Services is null)
            throw Validation("ROOM_SERVICE_INVALID", "Danh sách dịch vụ không hợp lệ.");
        if (input.EffectiveFrom is { } eff && eff.Day != 1)
            throw Validation("ROOM_SERVICE_INVALID", "Ngày áp dụng phải là ngày mùng 1 của tháng.");
        if (input.Services.Select(x => x.ServiceId).Distinct().Count() != input.Services.Count)
            throw Validation("ROOM_SERVICE_INVALID", "Danh sách dịch vụ không được chứa dịch vụ trùng lặp.");
        if (input.Services.Any(x => x.Quantity <= 0 ||
            x.CustomPrice is < 0 ||
            x.CustomPrice is { } price && price != decimal.Round(price, 2)))
            throw Validation("ROOM_SERVICE_INVALID", "Số lượng hoặc đơn giá dịch vụ không hợp lệ.");
        return await _store.UpdateContractServicesAsync(propertyId, contractId, input, CurrentMonth(), ct);
    }

    private static BusinessException Validation(string code, string message) => new(BusinessErrorType.Validation, code, message);
    private static BusinessException Invalid(string code, string message) => new(BusinessErrorType.InvalidOperation, code, message);
    private static BusinessException NotFound(string code, string message) => new(BusinessErrorType.NotFound, code, message);
}
