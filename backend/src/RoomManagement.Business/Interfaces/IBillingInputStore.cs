using RoomManagement.Business.DTOs;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;

namespace RoomManagement.Business.Interfaces;

public interface IBillingInputStore
{
    /// <summary>Kiểm tra khu trọ đang hoạt động có thuộc chủ trọ hay không.</summary>
    Task<bool> PropertyOwnedAsync(Guid propertyId, string ownerId, CancellationToken ct);
    /// <summary>Kiểm tra phòng có thuộc khu trọ đang hoạt động của chủ trọ hay không.</summary>
    Task<bool> RoomOwnedAsync(Guid propertyId, Guid roomId, string ownerId, CancellationToken ct);
    /// <summary>Lấy danh sách đơn giá điện nước của khu trọ, có thể lọc theo loại.</summary>
    Task<IReadOnlyList<UtilityRate>> ListRatesAsync(Guid propertyId, UtilityType? type, CancellationToken ct);
    /// <summary>Tìm đơn giá điện hoặc nước có hiệu lực tại ngày chỉ định.</summary>
    Task<UtilityRate?> RateAtAsync(Guid propertyId, UtilityType type, DateOnly date, CancellationToken ct);
    /// <summary>Lưu đơn giá mới nếu thời gian áp dụng không chồng lấn.</summary>
    Task AddRateAsync(UtilityRate rate, CancellationToken ct);
    Task ReplaceRateAsync(UtilityRate rate, CancellationToken ct);
    Task<UtilityRate> UpdateRateAsync(Guid propertyId, Guid rateId, decimal unitPrice, string unit,
        DateOnly effectiveFrom, DateOnly currentMonthStart, DateOnly nextMonthStart, CancellationToken ct)
        => throw new NotSupportedException();
    Task DeleteUpcomingRateAsync(Guid propertyId, Guid rateId, DateOnly nextMonthStart, CancellationToken ct)
        => throw new NotSupportedException();
    /// <summary>Lấy lịch sử chỉ số điện nước của phòng, mới nhất trước.</summary>
    Task<IReadOnlyList<MeterReading>> ListReadingsAsync(Guid roomId, UtilityType? type, CancellationToken ct);
    /// <summary>Tìm chỉ số điện hoặc nước của phòng trong tháng chỉ định.</summary>
    Task<MeterReading?> ReadingAtAsync(Guid roomId, UtilityType type, short year, byte month, CancellationToken ct);
    Task<MeterReading?> ReadingForContractAsync(Contract contract, UtilityType type, short year, byte month, CancellationToken ct);
    /// <summary>Tìm kỳ ghi chỉ số gần nhất trước tháng chỉ định.</summary>
    Task<MeterReading?> LatestReadingBeforeAsync(Guid roomId, UtilityType type, short year, byte month, CancellationToken ct);
    /// <summary>Tìm kỳ ghi chỉ số gần nhất sau tháng chỉ định.</summary>
    Task<MeterReading?> NextReadingAfterAsync(Guid roomId, UtilityType type, short year, byte month, CancellationToken ct);
    /// <summary>Lưu chỉ số mới nếu kỳ và chỉ số nối tiếp các kỳ liền kề.</summary>
    Task AddReadingAsync(MeterReading reading, CancellationToken ct);
    /// <summary>Kiểm tra người dùng có phải quản trị viên đang hoạt động hay không.</summary>
    Task<bool> ActiveAdminAsync(string userId, CancellationToken ct);
    /// <summary>Lấy danh mục dịch vụ, sắp xếp theo tên.</summary>
    Task<IReadOnlyList<Service>> ListServicesAsync(Guid propertyId, CancellationToken ct);
    /// <summary>Tìm dịch vụ theo mã định danh.</summary>
    Task<Service?> GetServiceAsync(Guid propertyId, Guid serviceId, CancellationToken ct);
    /// <summary>Thêm dịch vụ mới vào danh mục.</summary>
    Task AddServiceAsync(Service service, CancellationToken ct);
    Task<Service> UpdateServiceAsync(Guid propertyId, Guid serviceId, string name, string? description,
        string? unit, decimal? defaultPrice, bool isActive, CancellationToken ct);
    /// <summary>Lấy các dịch vụ đã gán cho phòng cùng thông tin dịch vụ.</summary>
    Task<IReadOnlyList<RoomServiceResult>> ListRoomServicesAsync(Guid roomId, CancellationToken ct);
    /// <summary>Lấy các dịch vụ đã gán theo phòng hoặc hợp đồng cụ thể.</summary>
    Task<IReadOnlyList<RoomServiceResult>> ListRoomServicesAsync(Guid roomId, Guid? contractId, CancellationToken ct) =>
        ListRoomServicesAsync(roomId, ct);
    /// <summary>Lấy các dịch vụ áp dụng cho một hợp đồng cụ thể (fallback về dịch vụ cấp phòng nếu là hợp đồng cũ).</summary>
    Task<IReadOnlyList<RoomServiceResult>> ListServicesForContractAsync(Contract contract, CancellationToken ct) =>
        ListRoomServicesAsync(contract.RoomId, ct);
    /// <summary>Gán dịch vụ cho phòng nếu thời gian áp dụng không chồng lấn.</summary>
    Task AddRoomServiceAsync(RoomService assignment, CancellationToken ct);
    Task<RoomService> ReplaceRoomServiceAsync(Guid propertyId, Guid roomId, Guid assignmentId,
        RoomService replacement, CancellationToken ct);
    Task<ContractServicesSnapshot> GetContractServicesSnapshotAsync(Guid propertyId, Guid contractId,
        DateOnly currentMonth, CancellationToken ct) => throw new NotSupportedException();
    Task<ContractServicesSnapshot> UpdateContractServicesAsync(Guid propertyId, Guid contractId,
        UpdateContractServicesInput input, DateOnly currentMonth, CancellationToken ct) => throw new NotSupportedException();
}
